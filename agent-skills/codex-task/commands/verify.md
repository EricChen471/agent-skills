---
description: Run a structured codex verification pass against a specific piece of content (plan, analysis, draft, conclusion)
argument-hint: '[--model <model>] [--effort <level>] (--target-file <path> | --target-text "<text>") [--background|--wait] [-- reviewer focus]'
disable-model-invocation: true
allowed-tools: Bash(node:*), AskUserQuestion
---

Run a structured `codex exec` verification pass against a chosen piece of content. The companion script applies a fixed verification template that checks for factual accuracy, internal consistency, hidden assumptions, weak reasoning, missing considerations, and scope/framing problems, and ends with a `SOUND / NEEDS-REVISION / RECONSIDER-PREMISE` verdict.

This command is review-only: return codex's stdout verbatim, do not apply fixes.

Raw arguments: `$ARGUMENTS`

# Picking the target

The companion needs exactly one of:
- `--target-file <path>` — verify the contents of a file (Markdown plan, analysis doc, draft, etc.).
- `--target-text "<text>"` — verify a short inline blob.
- stdin — for piped input.

If the user did not pass either flag and there is no obvious target in session context, ask once with `AskUserQuestion`:
- `Use a file (specify path)`
- `Paste the content inline`
- `Cancel`

# Execution mode

- `--wait` → foreground.
- `--background` → background.
- Otherwise, default to foreground unless the target is clearly very large (e.g. a multi-page document), in which case ask once with `AskUserQuestion`:
  - `Wait for results`
  - `Run in background`

# Foreground

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/codex-task-companion.mjs" verify $ARGUMENTS
```

Return stdout verbatim.

# Background

```typescript
Bash({
  command: `node "${CLAUDE_PLUGIN_ROOT}/scripts/codex-task-companion.mjs" verify $ARGUMENTS`,
  description: "codex-task verify",
  run_in_background: true,
})
```

After launching: "codex-task verify started in the background."

# Notes

- Trailing tokens after `--` are forwarded as **reviewer focus** (e.g. `-- focus on whether the projected revenue numbers reconcile`). Preserve them as-is; do not edit or weaken focus text.
- Default model and effort come from `CODEX_TASK_MODEL` / `CODEX_TASK_EFFORT` if set, otherwise codex's own config defaults.
- For free-form questions where there isn't a single "content blob" to verify, use `/codex-task:check` instead.
