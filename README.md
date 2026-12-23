# Paseo Magpie Claude Model Sync

把 Magpie 写给 Claude Code 的模型列表整理好，同步到 Paseo 的 Claude provider（默认内置 `claude`），在 Paseo 里用 Claude Code 时可以直接选 Magpie 的模型。

## 工作方式

- 来源：Claude Code 配置里的 `modelPicker.options`（默认 `~/.claude/settings.json`，由 Magpie 写入）。
- 目标：目标 provider 的 `models`，每次同步整体替换。Paseo 自带的默认模型（Opus 5.5、Fable 5.2 等）随之不再显示。provider 的 `extends`、`label`、`env` 等不动。
- 名称：Magpie 的名称形如「Claude Opus 5.6 · Claude Code · 麻瓜 Claude · Fro magpie」，显示成「来源 · 模型」，例如「麻瓜 · Opus 5.6」。来源取最后一个不是 Magpie 中转（名称以 magpie 结尾）的 provider；模型名开头和来源末尾的 `Claude` 会去掉。
- 排序：先按模型分组，依次是 Opus 5.6、Sonnet 5.6、Sonnet 5.5、DeepSeek V4.1 Flash，然后是其余 Claude 模型，最后是其他模型；后两组按在 Magpie 列表里出现的先后。同一模型的不同来源，TokenHub、WorkBuddy 在前，麻瓜、Qwen 其次。
- 去重：名称相同说明是同一个上游模型走了不同线路，只保留 Magpie 列表里靠前的那条；重复的 ID 也只保留第一个。
- 过滤：默认排除 ID 或 Magpie 名称匹配 `gpt`（不区分大小写）的模型。不含 `/` 的别名（`opus`、`sonnet`、`haiku`、`fable`）不同步。
- 默认模型：settings.json 的 `model`。
- 思考档位：按 settings.json 里的 `env.CLAUDE_CODE_MODEL_CAPABILITIES` 生成。`effort` 对应 Low、Medium、High，`xhigh_effort` 对应 Extra High，`max_effort` 对应 Max，默认 High。
- 文件读不出来、过滤后没有模型、或者找不到自定义的目标 provider 时，不改配置，只在设置页报错。

如果目标 provider 设了 `shownModels`（在模型菜单里点铅笔挑选过），Paseo 会按 `shownModels` 的顺序只显示挑中的模型。

## 目标 provider

默认写入内置 `claude`，不需要事先建条目。这时 Claude Code 走哪个网关由 `~/.claude/settings.json` 的 `env.ANTHROPIC_BASE_URL` 决定，通常就是 Magpie。

也可以写入自定义 provider，但要先在 `~/.paseo/config.json` 的 `agents.providers` 里建好，例如：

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

## 设置

- 目标 provider：默认 `claude`。
- Claude Code settings.json：留空使用 `~/.claude/settings.json`。
- 排除规则：正则，逗号分隔，不区分大小写，匹配模型 ID 或 Magpie 名称，默认 `gpt`。
- 自动同步：默认每 6 小时一次，最短 15 分钟。daemon 启动后第一个 agent 打开时也会同步一次。设置页和 Command Center 可以手动同步。

## 安装

paseo plugin install git:Rostopher/paseo-magpie-model-sync --id paseo-magpie-model-sync
paseo plugin ls paseo-magpie-model-sync --json

插件要求 Paseo 0.22.2 或更高版本。

## 从旧版本升级

- 0.1.x：读取 `~/.cache/magpie/models/` 下的 `magua.json`、`tokenhub.json`，把模型追加进内置 `claude` 的 `additionalModels` 和 `shownModels`。新版改为替换 `models`，不会清理旧版写入的 `additionalModels` 和 `shownModels`，Paseo 仍会按 `shownModels` 显示。想完全按新版的列表和顺序显示，请先删掉这两项。
- 0.2.x：默认目标是自定义 provider `claude-magpie`，名称照抄 Magpie。新版默认目标改回内置 `claude`，`claude-magpie` 不再更新。不需要的话请删掉它，或者在设置里把目标改回 `claude-magpie`。

## 数据和权限

服务端代码运行在 Paseo daemon 主机上，读取 Claude Code 的 settings.json，并通过 Paseo SDK 读取 daemon 配置、patch 目标 provider 的 `models`。插件不调用外部服务，不导出或打印任何密钥。

## 开发验证

npm install
npm run typecheck
npm test

## 许可证

MIT
