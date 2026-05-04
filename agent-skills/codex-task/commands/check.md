---
description: Have codex double-check a non-code task or piece of content you just finished
argument-hint: '[--model <model>] [--effort <level>] [--target-file <path>...] [--background|--wait] [what should codex check]'
allowed-tools: Agent, Bash(node:*)
---

Delegate a free-form "check what I just did" request to the `codex-task-check` subagent. The subagent forwards to the local `codex` CLI (sandbox: read-only) and returns its output verbatim.

This command is for **non-code work**: plans, analyses, written pieces, research conclusions, recommendations, decisions. For source-code review of a git diff, use the existing `/codex:review` or `/codex:adversarial-review`.

Raw user arguments:
`$ARGUMENTS`

# What to do

1. Build the prompt for the subagent. It must contain enough context for codex to do the check **without** re-reading the repo:
   - 1–4 sentences describing what was just done in this Claude Code session (the task, the result, the key claims). Pull from session context, not from re-reading files.
   - The user's specific concern from `$ARGUMENTS`, if any.
   - Forward any `--model`, `--effort`, or `--target-file` flags from the user.

2. Call the subagent: `Agent({ subagent_type: "codex-task:codex-task-check", prompt: <built prompt> })`.

3. Execution mode:
   - `--wait` → foreground (default).
   - `--background` → background `Agent` call. After launching, tell the user: "codex-task check started in the background."

4. Return the subagent's response verbatim. Do **not** paraphrase, do **not** add commentary about whether you agree.

# Anti-patterns

- Do not redo the original task or apply codex's suggested fixes in this turn. This command is verification-only.
- Do not strip the user's `--model`/`--effort` from `$ARGUMENTS`; forward them.
- Do not call `codex` directly via Bash here; route through the subagent so the forwarder contract stays in one place.
- If the user has not given any context and there is nothing in session memory to summarize, ask once: "What should codex check?"
