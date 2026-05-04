---
description: Check whether the local codex CLI is installed and authenticated for non-code task verification
argument-hint: ''
allowed-tools: Bash(node:*), Bash(which:*), Bash(codex:*)
---

Run:

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/codex-task-companion.mjs" setup --json
```

Present the result to the user.

If `installed: false`:
- Tell the user codex is not on PATH and point them to the codex installer. Do not auto-install.

If `installed: true`:
- Remind the user to run `! codex login` if they have not authenticated yet (the wrapper has no way to detect auth state without an actual call).

Always show the resolved binary path, version, and the configured default model/effort (or `(codex config default)` if unset).
