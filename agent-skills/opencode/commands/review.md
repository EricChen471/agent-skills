---
description: Run an opencode review against the local git diff (working tree or branch)
argument-hint: '[--wait|--background] [--scope auto|working-tree|branch] [--base <ref>] [--model <provider/model>] [--variant <v>] [focus text]'
disable-model-invocation: true
allowed-tools: Bash(node:*), Bash(git:*), AskUserQuestion
---

Run an opencode-driven code review against the local git state. This command is review-only: do not apply fixes, do not paraphrase, return opencode's stdout verbatim.

Raw arguments: `$ARGUMENTS`

# Execution mode

- If args include `--wait`, run in the foreground.
- If args include `--background`, run via `Bash(..., run_in_background: true)`.
- Otherwise, estimate review size (`git status --short --untracked-files=all` plus `git diff --shortstat` / `git diff --shortstat --cached` / `git diff --shortstat <base>...HEAD` as relevant), then ask once with `AskUserQuestion`:
  - `Wait for results`
  - `Run in background`

  Recommend background for anything beyond ~1–2 small files. Recommend wait only for tiny changes.

# Foreground

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/opencode-companion.mjs" review $ARGUMENTS
```

Return stdout verbatim.

# Background

```typescript
Bash({
  command: `node "${CLAUDE_PLUGIN_ROOT}/scripts/opencode-companion.mjs" review $ARGUMENTS`,
  description: "opencode review",
  run_in_background: true,
})
```

After launching, tell the user: "opencode review started in the background."

# Notes

- Default scope is `auto`: branch review if HEAD is ahead of an inferred base, otherwise working tree.
- Default model comes from `OPENCODE_REVIEW_MODEL` or the script's built-in default. Override with `--model provider/model`.
- This command does **not** support staged-only or unstaged-only review. For broader design challenges, use `/opencode:adversarial-review`. For "verify what I just did" with optional non-git context, use `/opencode:check`.
