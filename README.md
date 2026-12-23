# Paseo Magpie Claude Model Sync

把 Magpie 的 Magua 和 TokenHub Claude Code 模型同步到 Paseo 的 Claude provider。

插件只维护 additionalModels 和 shownModels，保留 Paseo 原有的 claude.models。它运行在 Paseo daemon 主机上，读取 Magpie models 目录，提供设置页、手动同步和定时同步。

模型选择器按以下模型组排序：

1. Claude Opus 5.6
2. Claude Sonnet 5.6
3. Claude Sonnet 5.5
4. DeepSeek V4.1 Flash
5. 其他模型

同一模型按 provider 排序。Claude 优先 TokenHub、再 Magua，DeepSeek 优先 WorkBuddy、再 Qwen。

## 安装

paseo plugin install git:Rostopher/paseo-magpie-model-sync --id paseo-magpie-model-sync
paseo plugin ls paseo-magpie-model-sync --json

插件要求 Paseo 0.22.2 或更高版本。

## 数据和权限

服务端代码运行在 Paseo daemon 主机上，会读取 Magpie 模型缓存，并通过 Paseo SDK 读取和 patch Claude provider 配置。插件不调用外部 API，不包含 API key、LAN key、认证 token 或环境变量导出逻辑。

默认不会修改 agents.providers.claude.models，只修改 additionalModels 和 shownModels。插件不会删除已有模型。

## 开发验证

npm install
npm run typecheck
npm test

## 许可证

MIT
