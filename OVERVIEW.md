# Magpie Claude 模型同步

这个插件运行在 Paseo daemon 主机上。它读取 Magpie 写进 Claude Code 配置（默认 `~/.claude/settings.json`）的 `modelPicker.options`，整理后写入 Paseo 的 Claude provider（默认内置 `claude`）。在 Paseo 里用 Claude Code 时，模型菜单只显示这份列表。

模型名显示成「来源 · 模型」，例如「TokenHub · Opus 5.6」「麻瓜 · Opus 5.6」。排序先按模型：Opus 5.6、Sonnet 5.6、Sonnet 5.5、DeepSeek V4.1 Flash，然后是其余 Claude 模型，最后是其他模型；同一模型的不同来源，TokenHub、WorkBuddy 排在前面。同一个上游模型有多条线路时，只保留 Magpie 列表里靠前的一条。默认排除 ID 或名称含 `gpt` 的模型，`opus`、`sonnet` 这类别名不同步。思考档位按 Magpie 写在同一文件里的 `CLAUDE_CODE_MODEL_CAPABILITIES` 生成。

每次同步整体替换目标 provider 的 `models`，因此 Paseo 自带的默认模型不再显示；provider 的地址、密钥和名称保持不变。设置页可以手动同步、开关自动同步、调整同步周期（默认 6 小时，最少 15 分钟），以及修改目标 provider、settings.json 路径和排除规则。插件不调用外部服务，不导出或打印任何密钥。
