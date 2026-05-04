---
description: Have a different model double-check the task you just finished, via opencode
argument-hint: '[--model <provider/model>] [--include-diff] [--background|--wait] [what to check / what you just did]'
allowed-tools: Agent, Bash(node:*)
---

Delegate a "double-check what I just did" request to the `opencode-check` subagent (via the `Agent` tool, `subagent_type: "opencode-check"`). The subagent forwards to the local `opencode` CLI and returns its output verbatim.

Raw user arguments:
`$ARGUMENTS`

# What to do

1. Build the prompt for the subagent. It must contain enough context for opencode to do the check **without** re-reading the repo:
   - A short paragraph describing what was just done in this Claude Code session (1–4 sentences). Pull from session context, not from re-reading files.
   - The user's specific concern from `$ARGUMENTS`, if any (e.g. "verify the SQL is idempotent", "check error handling on the new endpoint").
   - The model the user requested, if any (`--model <provider/model>`).
   - Whether to attach the working-tree diff (`--include-diff`). Default: include the diff unless the user's question is purely conceptual.

2. Call the subagent with `Agent({ subagent_type: "opencode:opencode-check", prompt: <built prompt> })`.

3. Execution mode:
   - `--wait` → run the Agent call in the foreground (default).
   - `--background` → run the Agent call in a Claude background task. After launching, tell the user: "opencode check started in the background."

4. Return the subagent's response verbatim. Do **not** paraphrase, do **not** add commentary about whether you agree.

# Anti-patterns

- Do not re-do the original task or apply the changes opencode suggests in the same turn. This command is verification-only.
- Do not strip the user's `--model` from `$ARGUMENTS`; forward it to the subagent so it can pass it to the companion script.
- Do not call `opencode` directly via Bash here; route through the subagent so the forwarder contract stays in one place.
- If the user has not given any context and there is nothing in session memory to summarize, ask once: "What should opencode check?"
