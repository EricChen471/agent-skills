# agent-skills

把 **opencode** 和 **codex** 两个本地 CLI 接进 Claude Code 当"第二意见"评审员的小型插件市场（marketplace）。每个插件都只是一层很薄的转发器——拼提示、起子进程、把另一个模型的 stdout 原样吐回。不做改写、不自动 apply、不在转发外面再叠一层"分析"。

[English README](./README.md)

## 内容一览

| 插件         | 后端 CLI    | 适用场景                                                                |
| ------------ | ----------- | ----------------------------------------------------------------------- |
| `opencode`   | `opencode`  | 围绕本地 git diff 的代码评审与设计挑战。                                |
| `codex-task` | `codex`     | 非代码评审：计划、分析、文稿、研究结论、决策建议。                       |

两个插件都包含 slash 命令、子代理（sub-agent）、`setup` 命令，以及一个供内部使用的 CLI runtime skill。

### `opencode` —— 代码侧第二意见

| 入口                              | 作用                                                                  |
| --------------------------------- | --------------------------------------------------------------------- |
| `/opencode:setup`                 | 检查 `opencode` 是否已安装，输出二进制路径、版本、默认模型。           |
| `/opencode:review`                | 针对工作区或分支 diff 跑一次"找缺陷"评审。                             |
| `/opencode:adversarial-review`    | 同样的范围，但提示语会主动质疑设计与方案选择。                          |
| `/opencode:check`                 | 自由式"帮我复核刚才做的事"——可附上 diff。                               |
| 子代理 `opencode:opencode-check`  | `/opencode:check` 在用；也可以直接通过 Agent 工具调用。                 |

### `codex-task` —— 非代码第二意见

| 入口                                    | 作用                                                                       |
| --------------------------------------- | -------------------------------------------------------------------------- |
| `/codex-task:setup`                     | 检查 `codex` 是否已安装，输出二进制路径、版本、默认 model / effort。       |
| `/codex-task:check`                     | 自由式转发到 `codex exec`（sandbox 固定为 `read-only`）。                   |
| `/codex-task:verify`                    | 模板化校验某个文件 / 文本，结尾给出 `SOUND / NEEDS-REVISION / RECONSIDER-PREMISE` 判定。 |
| 子代理 `codex-task:codex-task-check`    | slash 命令在用；也可直接通过 Agent 工具调用。                               |

如果你想做的是 git diff 的源码评审，请优先用已有的 `codex` 插件的 review 入口，而不是 `codex-task`。

## 安装

两个插件以 Claude Code marketplace 的形式从这个仓库分发。在 Claude Code 内执行：

```
/plugin marketplace add https://github.com/EricChen471/agent-skills.git
/plugin install opencode@agent-skills
/plugin install codex-task@agent-skills
```

如果只需要其中一个插件，单独装那一个即可。

后续更新：

```
/plugin marketplace update agent-skills
```

## 前置依赖

每个插件都会调用一个第三方 CLI——这些需要你自己安装，插件**不会**自动装。

- **opencode** —— 用 <https://opencode.ai/> 上的官方安装脚本或包管理器装。装好后运行 `opencode providers login` 给你要用的 provider 登录。
- **codex** —— 装 OpenAI 的 codex CLI（`npm i -g @openai/codex` 或其他官方方式），再运行 `codex login`。
- **node** —— 两个插件的 companion 脚本都需要。任何较新的 Node.js（18+）即可。
- **git** —— `/opencode:review` 与 `/opencode:adversarial-review` 需要从本地仓库收 diff。

装好后在 Claude Code 内跑一次 setup 确认链路通：

```
/opencode:setup
/codex-task:setup
```

## 配置

默认值可以通过环境变量覆盖：

| 环境变量                    | 插件         | 作用                                                            |
| --------------------------- | ------------ | --------------------------------------------------------------- |
| `OPENCODE_REVIEW_MODEL`     | `opencode`   | 传给 `opencode run` 的默认 `--model`。                          |
| `OPENCODE_REVIEW_MAX_BYTES` | `opencode`   | 通过 `opencode run -f` 附带的 diff 截断阈值。                    |
| `CODEX_TASK_MODEL`          | `codex-task` | 传给 `codex exec` 的默认 `-m`。                                  |
| `CODEX_TASK_EFFORT`         | `codex-task` | `codex exec` 的默认 `model_reasoning_effort`。                   |
| `CODEX_TASK_MAX_BYTES`      | `codex-task` | 附件文件 / target text 的截断阈值。                              |

调用时显式传入的 `--model` / `--effort` 始终优先。

## 设计原则

- **只转发，不解读。** 子代理和 slash 命令不会再去读仓库、不会改写另一个模型的回答、也不会在同一轮里直接 apply 它建议的改动。每次调用对应一次 Bash。
- **结构性只读。** `codex-task` 跑的是 `codex exec -s read-only`。`opencode` 通过 `opencode run --dangerously-skip-permissions` 调用，仅是为了不弹交互式 sandbox 提示——它依然是一次性 stdout 调用，不会回写你的仓库。
- **后台调度归 Claude Code。** `--wait` / `--background` 在转发前会被剥掉；要不要后台执行由 Claude Code 自己用 `Bash(run_in_background)` 决定。

## 目录结构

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

## 许可证

MIT
