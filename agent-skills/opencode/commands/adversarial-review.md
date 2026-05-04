---
description: Run an opencode review that challenges the implementation approach and design choices
argument-hint: '[--wait|--background] [--scope auto|working-tree|branch] [--base <ref>] [--model <provider/model>] [--variant <v>] [focus text]'
disable-model-invocation: true
allowed-tools: Bash(node:*), Bash(git:*), AskUserQuestion
---

Run an adversarial opencode review. The framing challenges the chosen approach, design, tradeoffs, and assumptions — not just defects in the implementation.

Raw arguments: `$ARGUMENTS`

This command is review-only: return opencode's stdout verbatim, do not apply fixes.

# Execution mode

Same backgrounding logic as `/opencode:review`:
- `--wait` → foreground.
- `--background` → background.
- Otherwise, size the change with `git status --short --untracked-files=all` + `git diff --shortstat[/--cached]` (or `git diff --shortstat <base>...HEAD` for branch scope), then ask once with `AskUserQuestion`:
  - `Wait for results`
  - `Run in background`

# Foreground

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/opencode-companion.mjs" adversarial-review $ARGUMENTS
```

Return stdout verbatim.

# Background

```typescript
Bash({
  command: `node "${CLAUDE_PLUGIN_ROOT}/scripts/opencode-companion.mjs" adversarial-review $ARGUMENTS`,
  description: "opencode adversarial review",
  run_in_background: true,
})
```

After launching, tell the user: "opencode adversarial review started in the background."

# Notes

- Adversarial review accepts trailing focus text ("focus on locking", "challenge the choice of polling over events", etc.) — preserve it as-is.
- Do not soften the framing. The point is to question the design.
