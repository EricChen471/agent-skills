---
name: codex-task-cli-runtime
description: Internal helper contract for calling the codex-task-companion runtime from Claude Code. Use only inside the codex-task-check subagent or the /codex-task:* slash commands.
user-invocable: false
---

# codex-task runtime

Use this skill only inside the `codex-task-check` subagent or the `/codex-task:*` slash commands. End users should not invoke it directly.

## Primary helper

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/codex-task-companion.mjs" <subcommand> [args...]
```

Subcommands:
- `setup [--json]` — verify codex is installed; report binary path, version, configured default model/effort.
- `check [--model <m>] [--effort <e>] [--target-file <p>...] [--prompt-file <p>] [-- prompt body...]` — free-form forward to `codex exec`. Default input: stdin.
- `verify [--model <m>] [--effort <e>] (--target-file <p> | --target-text <text> | stdin) [-- focus...]` — template-driven content verification (factual accuracy, consistency, assumptions, reasoning, missing considerations, framing).

## Forwarder rules

- The subagent and slash commands are forwarders. They do **not**: inspect the repo, read files, run extra `git`, paraphrase output, or apply fixes from codex's response.
- Exactly one companion call per invocation.
- Strip Claude Code execution flags (`--wait`, `--background`) before forwarding to the script. They control `Bash(run_in_background)`, nothing else.
- Add `--model` / `--effort` only when the user asked for one. Otherwise let codex use its own config defaults.
- Sandbox is fixed at `read-only`. Codex cannot write from this wrapper. If the user wants codex to make changes, they should use the existing `codex` plugin's `/codex:rescue` instead.

## Choosing `check` vs `verify`

- `verify` — there is a discrete piece of content to audit (a plan in `plan.md`, an analysis paragraph, a recommendation). The script wraps it in a structured verification template and produces a verdict line.
- `check` — the request is conversational or multi-part ("does this approach make sense given X", "look at these three options"). Pass the full context in the prompt body; attach files with `--target-file` if relevant.

## Output rules

- Return the companion's stdout to the parent verbatim. No leading/trailing prose.
- If the companion fails, return its stderr verbatim. Do not retry, do not reinterpret.
- If the companion reports `installed: false`, tell the user to run `/codex-task:setup`. Do not attempt to install codex automatically.

## Boundary with the existing `codex` plugin

The `codex` plugin owns code review and code-writing delegation:
- `/codex:review`, `/codex:adversarial-review` — git-diff scoped code review.
- `/codex:rescue` — write-capable delegation for coding tasks.

The `codex-task` plugin owns *non-code* second-opinion work. If a request is really about a git diff, route the user back to `/codex:review` instead of running `verify` here.
