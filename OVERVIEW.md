# Magpie Claude 模型同步

这个插件运行在 Paseo daemon 主机上，读取 `~/.cache/magpie/models/magua.json` 和 `tokenhub.json`，把其中的 Claude Code 模型增量加入 Paseo Claude provider。它只维护 `additionalModels` 和 `shownModels`，不会替换已有的 `models`。

设置页可以手动同步、启用或停用自动同步、调整同步周期，以及指定 Magpie models 目录。默认周期为 6 小时，最小周期为 15 分钟。
