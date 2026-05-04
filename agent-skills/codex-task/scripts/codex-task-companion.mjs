#!/usr/bin/env node
// codex-task-companion.mjs
// Wrapper around `codex exec` aimed at *non-code* second-opinion work:
// verifying plans, conclusions, analyses, written content, research notes,
// decisions. Backgrounding is handled by Claude Code's Bash(run_in_background)
// on the caller side, not here.

import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const DEFAULT_EFFORT = process.env.CODEX_TASK_EFFORT || null; // unset by default
const DEFAULT_MODEL = process.env.CODEX_TASK_MODEL || null;   // unset by default — let codex pick
const MAX_ATTACH_BYTES = Number(process.env.CODEX_TASK_MAX_BYTES || 600_000);

function die(msg, code = 1) {
  process.stderr.write(msg.endsWith("\n") ? msg : msg + "\n");
  process.exit(code);
}

function readStdinSync() {
  try { return readFileSync(0, "utf8"); } catch { return ""; }
}

function writeTempFile(name, body) {
  const dir = join(tmpdir(), "codex-task");
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  const path = join(dir, `${name}-${process.pid}-${Date.now()}.txt`);
  writeFileSync(path, body, "utf8");
  return path;
}

function clip(body, label) {
  if (Buffer.byteLength(body, "utf8") <= MAX_ATTACH_BYTES) return body;
  return body.slice(0, MAX_ATTACH_BYTES) + `\n\n... [truncated ${label} at ${MAX_ATTACH_BYTES} bytes by codex-task-companion] ...\n`;
}

function loadFile(path) {
  const st = statSync(path);
  if (!st.isFile()) die(`codex-task: not a file: ${path}`);
  return readFileSync(path, "utf8");
}

// ----- arg parsing helpers ---------------------------------------------------

function consumeFlag(argv, name) {
  const i = argv.indexOf(name);
  if (i === -1) return false;
  argv.splice(i, 1);
  return true;
}

function consumeValue(argv, name) {
  const i = argv.indexOf(name);
  if (i === -1) return null;
  const val = argv[i + 1];
  argv.splice(i, 2);
  return val;
}

function consumeRepeatable(argv, name) {
  const out = [];
  while (true) {
    const v = consumeValue(argv, name);
    if (v == null) break;
    out.push(v);
  }
  return out;
}

// ----- codex invocation ------------------------------------------------------

function runCodexExec({ model, effort, prompt, stdin = null }) {
  const args = ["exec", "--skip-git-repo-check", "-s", "read-only", "--color", "never"];
  if (model) args.push("-m", model);
  if (effort) args.push("-c", `model_reasoning_effort="${effort}"`);
  // Always pass the prompt via stdin so we don't blow argv limits and don't fight shell quoting.
  args.push("-");

  return new Promise((resolve) => {
    const proc = spawn("codex", args, { stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "";
    proc.stdout.on("data", (b) => { out += b.toString(); process.stdout.write(b); });
    proc.stderr.on("data", (b) => { err += b.toString(); process.stderr.write(b); });
    proc.on("error", (e) => resolve({ code: 1, out, err: err + `\n[spawn error] ${e.message}` }));
    proc.on("close", (code) => resolve({ code: code ?? 1, out, err }));
    proc.stdin.write(prompt);
    if (stdin) proc.stdin.write("\n\n" + stdin);
    proc.stdin.end();
  });
}

// ----- subcommand: setup -----------------------------------------------------

function cmdSetup(argv) {
  const json = argv.includes("--json");
  const which = spawnSync("which", ["codex"], { encoding: "utf8" });
  const installed = which.status === 0 && which.stdout.trim().length > 0;
  let version = null;
  if (installed) {
    const v = spawnSync("codex", ["--version"], { encoding: "utf8" });
    version = (v.stdout || v.stderr || "").trim().split("\n")[0] || null;
  }
  const result = {
    installed,
    binary: installed ? which.stdout.trim() : null,
    version,
    defaultModel: DEFAULT_MODEL,
    defaultEffort: DEFAULT_EFFORT,
    note: installed
      ? "codex is available. Use /codex-task:check or /codex-task:verify."
      : "codex CLI not on PATH. Install via the codex installer (https://codex.openai.com/) or your package manager, then run `codex login`.",
  };
  if (json) {
    process.stdout.write(JSON.stringify(result, null, 2) + "\n");
  } else {
    process.stdout.write(
      `codex CLI: ${installed ? "OK" : "MISSING"}\n` +
      (installed ? `  binary: ${result.binary}\n  version: ${version || "unknown"}\n` : "") +
      `  default model: ${DEFAULT_MODEL || "(codex config default)"}\n` +
      `  default effort: ${DEFAULT_EFFORT || "(codex config default)"}\n` +
      `  ${result.note}\n`
    );
  }
  return installed ? 0 : 2;
}

// ----- subcommand: check (free-form forward) --------------------------------

async function cmdCheck(argv) {
  // codex-task check [--model <m>] [--effort <e>]
  //                  [--target-file <p> ...] [--prompt-file <p>]
  //                  [-- prompt body...]
  // If no prompt body and no --prompt-file, read prompt from stdin.

  const a = [...argv];
  consumeFlag(a, "--wait");
  consumeFlag(a, "--background");
  const model = consumeValue(a, "--model") ?? DEFAULT_MODEL;
  const effort = consumeValue(a, "--effort") ?? DEFAULT_EFFORT;
  const targetFiles = consumeRepeatable(a, "--target-file");
  const promptFile = consumeValue(a, "--prompt-file");
  // Everything after `--` (or remaining tokens) is the prompt body.
  const dashIdx = a.indexOf("--");
  let promptParts;
  if (dashIdx >= 0) {
    promptParts = a.slice(dashIdx + 1);
  } else {
    promptParts = a;
  }

  let body = "";
  if (promptFile) body = loadFile(promptFile);
  else if (promptParts.length) body = promptParts.join(" ");
  else body = readStdinSync();
  body = body.trim();
  if (!body) die("codex-task check: no prompt provided (use --prompt-file, trailing args after --, or stdin)");

  let attachments = "";
  for (const f of targetFiles) {
    const content = clip(loadFile(f), `attachment ${f}`);
    attachments += `\n\n--- attached: ${f} ---\n${content}\n--- end ${f} ---\n`;
  }

  const prompt = body + (attachments ? `\n\nReference material follows. Read it before responding.${attachments}` : "");

  process.stdout.write(`# codex-task check\n`);
  process.stdout.write(`model:  ${model || "(codex default)"}\n`);
  process.stdout.write(`effort: ${effort || "(codex default)"}\n`);
  if (targetFiles.length) process.stdout.write(`files:  ${targetFiles.join(", ")}\n`);
  process.stdout.write(`\n---\n`);

  const r = await runCodexExec({ model, effort, prompt });
  return r.code;
}

// ----- subcommand: verify (template-driven content verification) -------------

const VERIFY_TEMPLATE = `You are a careful, skeptical reviewer. The content below is the output of a task someone just finished — a plan, an analysis, a written piece, a research conclusion, a decision, or a recommendation. It is not source code.

Verify it for:
1. Factual accuracy — flag claims that look wrong, unsourced, or out of date.
2. Internal consistency — contradictions between sections, numbers that don't reconcile.
3. Hidden assumptions — premises asserted without justification.
4. Weak reasoning — logical gaps, leaps, or conclusions not supported by the stated evidence.
5. Missing considerations — risks, edge cases, alternative framings the author skipped.
6. Scope / framing problems — wrong question being answered, scope creep, missing stakeholders.

Output format:
- Bullet list of findings. Each finding: (a) one-sentence problem statement, (b) why it matters, (c) concrete fix or follow-up.
- End with a single-line verdict: SOUND / NEEDS-REVISION / RECONSIDER-PREMISE.
- No restatement of the content. No praise. No padding.

If extra reviewer focus was given, weight it but do not ignore the other axes.
`;

async function cmdVerify(argv) {
  // codex-task verify [--model <m>] [--effort <e>]
  //                   (--target-file <p> | --target-text "<text>" | stdin)
  //                   [-- focus instructions...]

  const a = [...argv];
  consumeFlag(a, "--wait");
  consumeFlag(a, "--background");
  const model = consumeValue(a, "--model") ?? DEFAULT_MODEL;
  const effort = consumeValue(a, "--effort") ?? DEFAULT_EFFORT;
  const targetFile = consumeValue(a, "--target-file");
  const targetText = consumeValue(a, "--target-text");

  const dashIdx = a.indexOf("--");
  const focus = (dashIdx >= 0 ? a.slice(dashIdx + 1) : a).join(" ").trim();

  let content = "";
  let source = "(stdin)";
  if (targetFile) { content = loadFile(targetFile); source = targetFile; }
  else if (targetText) { content = targetText; source = "(--target-text)"; }
  else { content = readStdinSync(); }
  content = content.trim();
  if (!content) die("codex-task verify: no content to verify (use --target-file, --target-text, or stdin)");
  content = clip(content, "verification target");

  const focusBlock = focus ? `\nReviewer focus: ${focus}\n` : "";
  const prompt = `${VERIFY_TEMPLATE}${focusBlock}\nSource: ${source}\n\n--- content begin ---\n${content}\n--- content end ---\n`;

  process.stdout.write(`# codex-task verify\n`);
  process.stdout.write(`model:  ${model || "(codex default)"}\n`);
  process.stdout.write(`effort: ${effort || "(codex default)"}\n`);
  process.stdout.write(`source: ${source}\n`);
  process.stdout.write(`\n---\n`);

  const r = await runCodexExec({ model, effort, prompt });
  return r.code;
}

// ----- entrypoint ------------------------------------------------------------

function help() {
  process.stdout.write(`codex-task-companion — codex-driven verification for tasks and content (non-code)

Usage:
  codex-task-companion setup   [--json]
  codex-task-companion check   [--model <m>] [--effort <e>] [--target-file <p>...] [--prompt-file <p>] [-- prompt body...]
  codex-task-companion verify  [--model <m>] [--effort <e>] (--target-file <p> | --target-text <text> | stdin) [-- focus...]

Notes:
  --wait / --background are accepted and ignored here; Claude Code controls backgrounding via Bash(run_in_background).
  Defaults are taken from the user's codex config unless CODEX_TASK_MODEL / CODEX_TASK_EFFORT are set.
  Sandbox: read-only. Codex never writes from this wrapper.
`);
}

async function main() {
  const [, , cmd, ...rest] = process.argv;
  switch (cmd) {
    case "setup":
      process.exit(cmdSetup(rest));
    case "check":
      process.exit(await cmdCheck(rest));
    case "verify":
      process.exit(await cmdVerify(rest));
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
