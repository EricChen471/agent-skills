# agent-skills

A small Claude Code plugin marketplace that wires the **opencode** and **codex** CLIs into Claude Code as second-opinion reviewers. Each plugin is a thin forwarder — it builds a prompt, shells out, and returns the other model's stdout verbatim. No paraphrasing, no auto-fix, no shadow analysis on top.

[中文文档 / Chinese README](./README.zh.md)

## What's inside

| Plugin       | Backend CLI | Use it for                                                                |
| ------------ | ----------- | ------------------------------------------------------------------------- |
| `opencode`   | `opencode`  | Code review and design challenges grounded in the local git diff.         |
| `codex-task` | `codex`     | Non-code verification: plans, analyses, drafts, research, recommendations.|

Both plugins ship a slash command, a sub-agent, a `setup` command, and an internal CLI-runtime skill.

### `opencode` — code-side second opinion

| Surface                          | Purpose                                                                 |
| -------------------------------- | ----------------------------------------------------------------------- |
| `/opencode:setup`                | Verify `opencode` is installed and report binary, version, default model. |
| `/opencode:review`               | Run a defect-focused review against the working tree or branch diff.    |
| `/opencode:adversarial-review`   | Same scope, but the framing challenges the design and approach.         |
| `/opencode:check`                | Free-form "double-check what I just did" — optionally attaches the diff.|
| Sub-agent `opencode:opencode-check` | Used by `/opencode:check`; can also be invoked directly via the Agent tool. |

### `codex-task` — non-code second opinion

| Surface                              | Purpose                                                                       |
| ------------------------------------ | ----------------------------------------------------------------------------- |
| `/codex-task:setup`                  | Verify `codex` is installed and report binary, version, default model/effort. |
| `/codex-task:check`                  | Free-form forward to `codex exec` (sandbox: `read-only`).                     |
| `/codex-task:verify`                 | Template-driven verification of a chosen file/text — ends with `SOUND / NEEDS-REVISION / RECONSIDER-PREMISE`. |
| Sub-agent `codex-task:codex-task-check` | Used by the slash commands; can also be invoked directly via the Agent tool. |

For source-code review of a git diff, prefer the existing `codex` plugin's review surfaces over `codex-task`.

## Installation

Both plugins are distributed as a Claude Code marketplace from this repository. Inside Claude Code:

```
/plugin marketplace add https://github.com/EricChen471/agent-skills.git
/plugin install opencode@agent-skills
/plugin install codex-task@agent-skills
```

If you only want one of the two plugins, install just that one.

To update later:

```
/plugin marketplace update agent-skills
```

## Prerequisites

Each plugin shells out to a third-party CLI. You install those yourself; the plugins do **not** auto-install them.

- **opencode** — install via the official installer at <https://opencode.ai/> or your package manager. After installing, run `opencode providers login` for the providers you intend to use.
- **codex** — install the OpenAI codex CLI (`npm i -g @openai/codex` or another supported method), then run `codex login`.
- **node** — required by both plugins' companion scripts. Use any reasonably recent Node.js (18+).
- **git** — required by `/opencode:review` and `/opencode:adversarial-review` (they collect a diff from the local repo).

After install, run the setup commands inside Claude Code to confirm everything is wired up:

```
/opencode:setup
/codex-task:setup
```

## Configuration

Defaults can be overridden via environment variables:

| Variable                  | Plugin       | Effect                                                            |
| ------------------------- | ------------ | ----------------------------------------------------------------- |
| `OPENCODE_REVIEW_MODEL`   | `opencode`   | Default `--model` passed to `opencode run`.                        |
| `OPENCODE_REVIEW_MAX_BYTES` | `opencode` | Truncation cap for the diff attached to `opencode run -f`.        |
| `CODEX_TASK_MODEL`        | `codex-task` | Default `-m` passed to `codex exec`.                               |
| `CODEX_TASK_EFFORT`       | `codex-task` | Default `model_reasoning_effort` for `codex exec`.                 |
| `CODEX_TASK_MAX_BYTES`    | `codex-task` | Truncation cap for attached files / target text.                   |

Per-call overrides with `--model` / `--effort` always win.

## Design principles

- **Forwarder-only.** The sub-agents and slash commands do not re-read the repo, do not paraphrase, and do not apply fixes from the other model's response. One Bash call per invocation.
- **Read-only by construction.** `codex-task` runs `codex exec -s read-only`. `opencode` is invoked via `opencode run` with `--dangerously-skip-permissions` solely so it doesn't prompt for an interactive sandbox decision; it is still a one-shot stdout call and writes nothing back to your repo.
- **Backgrounding belongs to Claude Code.** `--wait` / `--background` are stripped from forwarded args; Claude Code itself decides via `Bash(run_in_background)`.

## Layout

```
.
├── .claude-plugin/marketplace.json
└── agent-skills/
    ├── opencode/
    │   ├── .claude-plugin/plugin.json
    │   ├── agents/opencode-check.md
    │   ├── commands/{setup,review,adversarial-review,check}.md
    │   ├── scripts/opencode-companion.mjs
    │   └── skills/opencode-cli-runtime/SKILL.md
    └── codex-task/
        ├── .claude-plugin/plugin.json
        ├── agents/codex-task-check.md
        ├── commands/{setup,check,verify}.md
        ├── scripts/codex-task-companion.mjs
        └── skills/codex-task-cli-runtime/SKILL.md
```

## License

MIT
