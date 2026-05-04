---
description: Check whether the local opencode CLI is installed and authenticated
argument-hint: ''
allowed-tools: Bash(node:*), Bash(which:*), Bash(opencode:*), AskUserQuestion
---

Run:

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/opencode-companion.mjs" setup --json
```

Present the result to the user.

If `installed: false`:
- Tell the user opencode is not on PATH and point them to https://opencode.ai/ for the installer (or their package manager). Do **not** auto-install — opencode's installer is a curl-pipe script and the user should run it themselves.

If `installed: true` but the user has never run `opencode providers login`:
- Tell them to authenticate the providers they intend to use, e.g. `! opencode providers login` for the ones they need.

Always show the resolved binary path, version, and default model so the user can confirm.
