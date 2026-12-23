# Magpie Claude 模型同步

这个插件运行在 Paseo daemon 主机上。它读取 Magpie 写进 Claude Code 配置（默认 `~/.claude/settings.json`）的 `modelPicker.options`，把其中的模型同步到 Paseo 的一个独立 Claude provider（默认 `claude-magpie`）。这样在 Paseo 里用 Claude Code 时，可以直接选 Magpie 的模型。

每次同步整体替换这个 provider 的 `models`，不改它的地址、密钥和名称，也不改内置的 `claude` provider。默认排除 ID 或名称含 `gpt` 的模型，`opus`、`sonnet` 这类别名不同步。思考档位按 Magpie 写在同一文件里的 `CLAUDE_CODE_MODEL_CAPABILITIES` 生成。

目标 provider 需要事先在 Paseo 配置里建好（`extends: "claude"`，`env.ANTHROPIC_BASE_URL` 指向 Magpie）。设置页可以手动同步、开关自动同步、调整同步周期（默认 6 小时，最少 15 分钟），以及修改目标 provider、settings.json 路径和排除规则。插件不调用外部服务，不导出或打印任何密钥。
