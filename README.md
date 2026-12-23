# Paseo Magpie Claude Model Sync

把 Magpie 写给 Claude Code 的模型列表同步到 Paseo 的独立 Claude provider（默认 `claude-magpie`），在 Paseo 里用 Claude Code 时可以直接选 Magpie 的模型。

## 工作方式

- 来源：Claude Code 配置里的 `modelPicker.options`（默认 `~/.claude/settings.json`，由 Magpie 写入）。模型的顺序和名称沿用 Magpie 的。
- 目标：目标 provider 的 `models`，每次同步整体替换。provider 的 `extends`、`label`、`env` 等不动，内置 `claude` provider 也不动。
- 过滤：默认排除 ID 或名称匹配 `gpt`（不区分大小写）的模型。不含 `/` 的别名（`opus`、`sonnet`、`haiku`、`fable`）不同步，重复的 ID 只保留第一个。
- 默认模型：settings.json 的 `model`。
- 思考档位：按 settings.json 里的 `env.CLAUDE_CODE_MODEL_CAPABILITIES` 生成。`effort` 对应 Low、Medium、High，`xhigh_effort` 对应 Extra High，`max_effort` 对应 Max，默认 High。
- 文件读不出来、过滤后没有模型、或者找不到目标 provider 时，不改配置，只在设置页报错。

## 前提

目标 provider 要先在 Paseo 配置（`~/.paseo/config.json` 的 `agents.providers`）里建好，例如：

```json
"claude-magpie": {
  "extends": "claude",
  "label": "Claude · Magpie",
  "env": {
    "ANTHROPIC_BASE_URL": "http://127.0.0.1:3425",
    "ANTHROPIC_AUTH_TOKEN": "magpie",
    "CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST": "1"
  }
}
```

`ANTHROPIC_BASE_URL` 填这台机器上 Claude Code 使用的 Magpie 地址，通常与 settings.json 里的 `env.ANTHROPIC_BASE_URL` 相同。

## 设置

- 目标 provider：默认 `claude-magpie`。
- Claude Code settings.json：留空使用 `~/.claude/settings.json`。
- 排除规则：正则，逗号分隔，不区分大小写，匹配模型 ID 或名称，默认 `gpt`。例如某台机器连不上本机 Magpie 里的 `magua` 上游，可以写 `gpt, ^magua/`。
- 自动同步：默认每 6 小时一次，最短 15 分钟。daemon 启动后第一个 agent 打开时也会同步一次。设置页和 Command Center 可以手动同步。

## 安装

paseo plugin install git:Rostopher/paseo-magpie-model-sync --id paseo-magpie-model-sync
paseo plugin ls paseo-magpie-model-sync --json

插件要求 Paseo 0.22.2 或更高版本。

## 从旧版本升级

旧版本读取 `~/.cache/magpie/models/` 下的 `magua.json` 和 `tokenhub.json`，把模型写进内置 `claude` provider 的 `additionalModels` 和 `shownModels`。新版本不再修改内置 provider，也不会清理旧版本写进去的条目，不需要的话请在 Paseo 设置里手动删除。

## 数据和权限

服务端代码运行在 Paseo daemon 主机上，读取 Claude Code 的 settings.json，并通过 Paseo SDK 读取 daemon 配置、patch 目标 provider 的 `models`。插件不调用外部服务，不导出或打印任何密钥。

## 开发验证

npm install
npm run typecheck
npm test

## 许可证

MIT
