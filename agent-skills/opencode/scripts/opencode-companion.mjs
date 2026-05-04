#!/usr/bin/env node
// opencode-companion.mjs
// Thin wrapper that builds a review prompt from local git state and invokes
// `opencode run` so Claude Code skills/commands can return a second-opinion
// review verbatim. Modeled after the codex plugin's codex-companion.mjs but
// intentionally smaller — opencode has no built-in job tracking, so this
// only owns prompt construction and process invocation. Backgrounding is
// handled by Claude Code's Bash(run_in_background) on the caller side.

import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const DEFAULT_MODEL = process.env.OPENCODE_REVIEW_MODEL || "default/deepseek-v4-pro";
const MAX_DIFF_BYTES = Number(process.env.OPENCODE_REVIEW_MAX_BYTES || 400_000);

function die(msg, code = 1) {
  process.stderr.write(msg.endsWith("\n") ? msg : msg + "\n");
  process.exit(code);
}

function git(args, { allowFail = false } = {}) {
  const r = spawnSync("git", args, { encoding: "utf8" });
  if (r.status !== 0 && !allowFail) {
    die(`git ${args.join(" ")} failed:\n${r.stderr || r.stdout}`);
  }
  return { code: r.status ?? 1, stdout: r.stdout || "", stderr: r.stderr || "" };
}

function ensureRepo() {
  const r = git(["rev-parse", "--is-inside-work-tree"], { allowFail: true });
  if (r.code !== 0 || r.stdout.trim() !== "true") {
    die("opencode review: not inside a git repository");
  }
}

function parseArgs(argv) {
  const opts = {
    wait: false,
    background: false,
    base: null,
    scope: "auto",
    model: DEFAULT_MODEL,
    variant: null,
    focus: [],
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    switch (a) {
      case "--wait": opts.wait = true; break;
      case "--background": opts.background = true; break;
      case "--base": opts.base = argv[++i]; break;
      case "--scope": opts.scope = argv[++i]; break;
      case "--model": opts.model = argv[++i]; break;
      case "--variant": opts.variant = argv[++i]; break;
      default:
        // Anything else is treated as free-form focus text.
        opts.focus.push(a);
    }
  }
  return opts;
}

function detectBase() {
  // Prefer origin/HEAD's target, fall back to common defaults.
  const r = git(["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"], { allowFail: true });
  if (r.code === 0 && r.stdout.trim()) return r.stdout.trim();
  for (const candidate of ["origin/main", "origin/master", "main", "master"]) {
    const probe = git(["rev-parse", "--verify", "--quiet", candidate], { allowFail: true });
    if (probe.code === 0) return candidate;
  }
  return null;
}

function resolveScope(opts) {
  if (opts.scope === "branch" || opts.base) {
    const base = opts.base || detectBase();
    if (!base) die("opencode review: --scope branch requested but no base branch found");
    return { kind: "branch", base };
  }
  if (opts.scope === "working-tree") return { kind: "working-tree" };
  // auto: use branch if HEAD is ahead of a detected base, else working-tree.
  const base = detectBase();
  if (base) {
    const ahead = git(["rev-list", "--count", `${base}..HEAD`], { allowFail: true });
    if (ahead.code === 0 && Number(ahead.stdout.trim()) > 0) {
      return { kind: "branch", base };
    }
  }
  return { kind: "working-tree" };
}

function collectDiff(scope) {
  if (scope.kind === "branch") {
    const r = git(["diff", `${scope.base}...HEAD`]);
    return { label: `branch (${scope.base}...HEAD)`, diff: r.stdout };
  }
  // working-tree: tracked changes (staged + unstaged) vs HEAD.
  const head = git(["rev-parse", "--verify", "--quiet", "HEAD"], { allowFail: true });
  const tracked = head.code === 0
    ? git(["diff", "HEAD"]).stdout
    : git(["diff", "--cached"]).stdout;
  // Untracked files: emit a synthetic "new file" diff so the reviewer sees them.
  const untrackedList = git(["ls-files", "--others", "--exclude-standard"]).stdout
    .split("\n").map(s => s.trim()).filter(Boolean);
  let synthetic = "";
  for (const f of untrackedList) {
    const r = spawnSync("git", ["diff", "--no-index", "--", "/dev/null", f], { encoding: "utf8" });
    if (r.stdout) synthetic += r.stdout;
  }
  return { label: "working tree (tracked + untracked vs HEAD)", diff: tracked + synthetic };
}

function buildPrompt({ kind, scope, diffLabel, focus }) {
  const adversarial = kind === "adversarial-review";
  const header = adversarial
    ? `You are an adversarial senior reviewer. Challenge the implementation approach and design choices in the diff below. Question assumptions, identify failure modes under real-world conditions, and call out where the chosen design is the wrong shape for the problem. This is a design challenge, not a style audit.`
    : `You are a senior code reviewer. Audit the diff below for concrete bugs, security issues, race conditions, broken invariants, and API misuse. Skip style nits. Findings only — do not produce a fix patch.`;

  const rules = [
    `Scope: ${diffLabel}.`,
    `Output format: bullet list of findings, each with (a) file:line if knowable, (b) one-sentence problem statement, (c) why it matters. End with a one-line verdict: SHIP / FIX-FIRST / RECONSIDER-DESIGN.`,
    `If the diff is empty or unreviewable, say so plainly and stop.`,
  ];

  const focusText = focus && focus.length ? `\nReviewer focus: ${focus.join(" ")}\n` : "";
  return `${header}\n\n${rules.join("\n")}\n${focusText}\nThe diff is attached as a file. Read it before responding.`;
}

function writeDiffFile(diff) {
  const dir = join(tmpdir(), "opencode-review");
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  const path = join(dir, `diff-${process.pid}-${Date.now()}.diff`);
  let body = diff;
  if (Buffer.byteLength(body, "utf8") > MAX_DIFF_BYTES) {
    body = body.slice(0, MAX_DIFF_BYTES) + `\n\n... [truncated at ${MAX_DIFF_BYTES} bytes by opencode-companion] ...\n`;
  }
  writeFileSync(path, body, "utf8");
  return path;
}

function runOpencode({ model, variant, prompt, diffPath }) {
  return runOpencodeRaw({ model, variant, prompt, extraArgs: ["-f", diffPath] });
}

async function cmdReview(kind, argv) {
  ensureRepo();
  const opts = parseArgs(argv);
  const scope = resolveScope(opts);
  const { label, diff } = collectDiff(scope);

  if (!diff.trim()) {
    process.stdout.write(`opencode ${kind}: nothing to review (scope: ${label}).\n`);
    return 0;
  }

  const prompt = buildPrompt({ kind, scope, diffLabel: label, focus: opts.focus });
  const diffPath = writeDiffFile(diff);

  process.stdout.write(`# opencode ${kind}\n`);
  process.stdout.write(`scope: ${label}\nmodel: ${opts.model}${opts.variant ? ` (variant=${opts.variant})` : ""}\ndiff:  ${diffPath}\n\n---\n`);

  const r = await runOpencode({ model: opts.model, variant: opts.variant, prompt, diffPath });
  return r.code;
}

function readStdinSync() {
  try {
    return readFileSync(0, "utf8");
  } catch {
    return "";
  }
}

async function cmdCheck(argv) {
  // Free-form "have a different model double-check what was just done".
  // Used by the opencode-check subagent. Accepts:
  //   --model <provider/model>
  //   --variant <v>
  //   --include-diff [--scope auto|working-tree|branch] [--base <ref>]
  //   --prompt-file <path>      read prompt body from file
  //   --                        everything after is treated as the prompt body
  // If neither --prompt-file nor a trailing prompt is given, stdin is used.
  const opts = {
    model: DEFAULT_MODEL,
    variant: null,
    includeDiff: false,
    scope: "auto",
    base: null,
    promptFile: null,
    promptParts: [],
  };
  let collectingPrompt = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (collectingPrompt) { opts.promptParts.push(a); continue; }
    switch (a) {
      case "--model": opts.model = argv[++i]; break;
      case "--variant": opts.variant = argv[++i]; break;
      case "--include-diff": opts.includeDiff = true; break;
      case "--scope": opts.scope = argv[++i]; break;
      case "--base": opts.base = argv[++i]; break;
      case "--prompt-file": opts.promptFile = argv[++i]; break;
      case "--wait":
      case "--background":
        break; // execution control, handled by caller
      case "--": collectingPrompt = true; break;
      default: opts.promptParts.push(a);
    }
  }

  let body = "";
  if (opts.promptFile) {
    body = readFileSync(opts.promptFile, "utf8");
  } else if (opts.promptParts.length) {
    body = opts.promptParts.join(" ");
  } else {
    body = readStdinSync();
  }
  body = body.trim();
  if (!body) die("opencode check: no prompt provided (use --prompt-file, trailing args, or stdin)");

  const attachArgs = [];
  let diffPath = null;
  if (opts.includeDiff) {
    ensureRepo();
    const scope = resolveScope({ scope: opts.scope, base: opts.base });
    const { label, diff } = collectDiff(scope);
    if (diff.trim()) {
      diffPath = writeDiffFile(diff);
      attachArgs.push("-f", diffPath);
      body += `\n\nA diff of the local change is attached (scope: ${label}). Read it and ground your check in it.`;
    } else {
      body += `\n\n(No diff was available in scope ${label}; rely on the description above.)`;
    }
  }

  process.stdout.write(`# opencode check\n`);
  process.stdout.write(`model: ${opts.model}${opts.variant ? ` (variant=${opts.variant})` : ""}\n`);
  if (diffPath) process.stdout.write(`diff:  ${diffPath}\n`);
  process.stdout.write(`\n---\n`);

  const r = await runOpencodeRaw({
    model: opts.model,
    variant: opts.variant,
    prompt: body,
    extraArgs: attachArgs,
  });
  return r.code;
}

function runOpencodeRaw({ model, variant, prompt, extraArgs = [] }) {
  const args = ["run", "-m", model, "--dangerously-skip-permissions"];
  if (variant) args.push("--variant", variant);
  args.push(...extraArgs);
  args.push(prompt);
  return new Promise((resolve) => {
    const proc = spawn("opencode", args, { stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "";
    proc.stdout.on("data", (b) => { out += b.toString(); process.stdout.write(b); });
    proc.stderr.on("data", (b) => { err += b.toString(); process.stderr.write(b); });
    proc.on("error", (e) => resolve({ code: 1, out, err: err + `\n[spawn error] ${e.message}` }));
    proc.on("close", (code) => resolve({ code: code ?? 1, out, err }));
  });
}

function cmdSetup(argv) {
  const json = argv.includes("--json");
  const which = spawnSync("which", ["opencode"], { encoding: "utf8" });
  const installed = which.status === 0 && which.stdout.trim().length > 0;
  let version = null;
  if (installed) {
    const v = spawnSync("opencode", ["--version"], { encoding: "utf8" });
    version = (v.stdout || v.stderr || "").trim().split("\n")[0] || null;
  }
  const result = {
    installed,
    binary: installed ? which.stdout.trim() : null,
    version,
    defaultModel: DEFAULT_MODEL,
    note: installed
      ? "opencode is available. Use /opencode:review or /opencode:adversarial-review."
      : "opencode not found on PATH. Install via the opencode installer (https://opencode.ai/) or your package manager.",
  };
  if (json) {
    process.stdout.write(JSON.stringify(result, null, 2) + "\n");
  } else {
    process.stdout.write(
      `opencode CLI: ${installed ? "OK" : "MISSING"}\n` +
      (installed ? `  binary: ${result.binary}\n  version: ${version || "unknown"}\n` : "") +
      `  default model: ${DEFAULT_MODEL}\n` +
      `  ${result.note}\n`
    );
  }
  return installed ? 0 : 2;
}

function help() {
  process.stdout.write(`opencode-companion — driver for the opencode review skill

Usage:
  opencode-companion review              [--scope auto|working-tree|branch] [--base <ref>] [--model <provider/model>] [--variant <v>] [focus text...]
  opencode-companion adversarial-review  [same flags as review]
  opencode-companion check               [--model <m>] [--variant <v>] [--include-diff [--scope ...] [--base ...]] [--prompt-file <path>] [-- prompt body...]
  opencode-companion setup               [--json]

Notes:
  --wait / --background are accepted and ignored here; Claude Code handles backgrounding via Bash(run_in_background).
  Default model: ${DEFAULT_MODEL} (override with --model or OPENCODE_REVIEW_MODEL).
`);
}

async function main() {
  const [, , cmd, ...rest] = process.argv;
  switch (cmd) {
    case "review":
    case "adversarial-review":
      process.exit(await cmdReview(cmd, rest));
    case "check":
      process.exit(await cmdCheck(rest));
    case "setup":
      process.exit(cmdSetup(rest));
    case "help":
    case "--help":
    case "-h":
    case undefined:
      help();
      process.exit(0);
    default:
      die(`unknown subcommand: ${cmd}\n`);
  }
}

main().catch((e) => die(e.stack || String(e)));
