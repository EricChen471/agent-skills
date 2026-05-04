---
name: opencode-cli-runtime
description: Internal helper contract for calling the opencode-companion runtime from Claude Code. Use only inside the opencode-check subagent or the /opencode:* slash commands.
user-invocable: false
---

# opencode runtime

Use this skill only inside the `opencode-check` subagent or the `/opencode:*` slash commands. End users should not invoke it directly.

## Primary helper

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/opencode-companion.mjs" <subcommand> [args...]
```

Subcommands:
- `setup [--json]` — verify opencode is installed; report binary path, version, default model.
- `check [--model <m>] [--variant <v>] [--include-diff [--scope ...] [--base ...]] [--prompt-file <path>] [-- prompt body...]` — forward a free-form check request to opencode. Default input: stdin.
- `review [...]` / `adversarial-review [...]` — git-diff-scoped review. Flags: `--scope auto|working-tree|branch`, `--base <ref>`, `--model`, `--variant`, trailing focus text (review accepts no focus text; adversarial-review does).

## Forwarder rules

- The subagent and slash commands are forwarders. They do **not**: inspect the repo, read files, run extra `git`, paraphrase output, or apply fixes from opencode's response.
- Exactly one companion call per invocation, except in `/opencode:check` where multiple `--model`s may legitimately produce multiple sequential calls. Concatenate stdouts with `\n\n---\n\n`.
- Strip Claude Code execution flags (`--wait`, `--background`) before forwarding to the script. They control `Bash(run_in_background)`, nothing else.
- Default model is whatever `OPENCODE_REVIEW_MODEL` is set to, or the script's built-in default. Add `--model` only when the user asked for one.
- `--include-diff` attaches the local diff via `opencode run -f <file>`. Use it when the check is grounded in code changes; skip it when the question is purely conceptual.

## Output rules

- Return the companion's stdout to the parent verbatim. No leading/trailing prose.
- If the companion fails, return its stderr verbatim. Do not retry, do not reinterpret.
- If the companion reports `installed: false`, tell the user to run `/opencode:setup`. Do not attempt to install opencode automatically.
