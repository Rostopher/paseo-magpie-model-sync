import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { buildModels, displayLabel, parseCapabilities, sortModels, synchronizeMagpieModels } from "../server/sync.ts";

const TARGET = "claude-magpie";
const DEFAULT_EXCLUDES = ["gpt"];

const settings = {
  model: "fro/magua/claude/claude-sonnet-5-5[1m]",
  env: {
    CLAUDE_CODE_MODEL_CAPABILITIES: [
      "fro/magua/claude/claude-sonnet-5-5=effort,xhigh_effort,max_effort",
      "fro/deepseek/deepseek-v4-pro[1m]=effort",
      "fro/zhipu-2/glm-5.4=effort,xhigh_effort",
    ].join(";"),
  },
  modelPicker: {
    replaceBuiltInOptions: true,
    options: [
      { model: "fro/magua/claude/claude-opus-5-6[1m]", label: "Claude Opus 5.6 · Claude Code · 麻瓜 Claude · Fro magpie", description: "via magpie" },
      { model: "fro/tokenhub/claude-opus-5-6[1m]", label: "Claude Opus 5.6 · TokenHub · Fro magpie", description: "via magpie" },
      { model: "fro/codex/gpt-6.3-astra", label: "GPT-6.3 Astra · ChatGPT · Fro magpie", description: "via magpie" },
      { model: "fro/zhipu-2/glm-5.4[1m]", label: "GLM-5.4 · glm-coding-plan · Fro magpie", description: "via magpie" },
      { model: "fro/fro-at-evomap/workbuddy-ai/deepseek-v4.1-flash[1m]", label: "DeepSeek V4.1 Flash · WorkBuddy AI · Remote magpie · Fro magpie", description: "via magpie" },
      { model: "fro/magua/claude/claude-sonnet-5-5[1m]", label: "Claude Sonnet 5.5 · Claude Code · 麻瓜 Claude · Fro magpie", description: "via magpie" },
      { model: "fro/deepseek/deepseek-v4-pro[1M][1m]", label: "DeepSeek V4 Pro [1M] · DeepSeek · Fro magpie", description: "via magpie" },
      { model: "fro/example/renamed-model", label: "Proxy of GPT-6 Sol · Example · Fro magpie", description: "via magpie" },
      { model: "magua/claude/claude-haiku-5-5[1m]", label: "Claude Haiku 5.5 · 麻瓜 Claude", description: "via magpie" },
      { model: "tokenhub/claude-opus-5-6[1m]", label: "Claude Opus 5.6 · TokenHub", description: "via magpie" },
      { model: "tokenhub/claude-sonnet-5-5[1m]", label: "Claude Sonnet 5.5 · TokenHub", description: "via magpie" },
      { model: "fro/tokenhub/claude-opus-5-6[1m]", label: "Duplicate", description: "via magpie" },
      { model: "opus", label: "Claude Opus 5.6 (Opus)", description: "via magpie" },
    ],
  },
};

// 先按模型（优先模型 → 其余 Claude → 其他），同一模型 TokenHub/WorkBuddy 在前
const EXPECTED = [
  ["fro/tokenhub/claude-opus-5-6[1m]", "TokenHub · Opus 5.6"],
  ["fro/magua/claude/claude-opus-5-6[1m]", "麻瓜 · Opus 5.6"],
  ["tokenhub/claude-sonnet-5-5[1m]", "TokenHub · Sonnet 5.5"],
  ["fro/magua/claude/claude-sonnet-5-5[1m]", "麻瓜 · Sonnet 5.5"],
  ["fro/fro-at-evomap/workbuddy-ai/deepseek-v4.1-flash[1m]", "WorkBuddy AI · DeepSeek V4.1 Flash"],
  ["magua/claude/claude-haiku-5-5[1m]", "麻瓜 · Haiku 5.5"],
  ["fro/zhipu-2/glm-5.4[1m]", "glm-coding-plan · GLM-5.4"],
  ["fro/deepseek/deepseek-v4-pro[1M][1m]", "DeepSeek · DeepSeek V4 Pro [1M]"],
];
const EXPECTED_IDS = EXPECTED.map(([id]) => id);

function thinkingIds(model: { thinkingOptions?: Array<{ id: string }> } | undefined): string[] | undefined {
  return model?.thinkingOptions?.map((option) => option.id);
}

async function withSettingsFile(value: unknown, run: (path: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "magpie-sync-test-"));
  try {
    const path = join(dir, "settings.json");
    await writeFile(path, JSON.stringify(value));
    await run(path);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function fakePaseo(config: unknown) {
  const patches: unknown[] = [];
  const paseo = {
    config: {
      get: async () => ({ config }),
      patch: async (value: unknown) => { patches.push(value); return { config: {} }; },
    },
  } as never;
  return { paseo, patches };
}

test("shortens Magpie names to source · model", () => {
  assert.equal(displayLabel("Claude Opus 5.6 · Claude Code · 麻瓜 Claude · Fro magpie"), "麻瓜 · Opus 5.6");
  assert.equal(displayLabel("Claude Opus 5.6 · TokenHub · Fro magpie"), "TokenHub · Opus 5.6");
  assert.equal(displayLabel("Fast · Qoder · Remote magpie · Fro magpie"), "Qoder · Fast");
  assert.equal(displayLabel("Claude Fable 5.2 · TokenHub"), "TokenHub · Fable 5.2");
  assert.equal(displayLabel("Claude Opus 5.6 · Fro magpie"), "Opus 5.6");
  assert.equal(displayLabel("plain/model-id"), "plain/model-id");
});

test("builds sorted models and drops GPT, aliases, duplicate IDs and duplicate names", () => {
  const { models, skipped } = buildModels(settings, DEFAULT_EXCLUDES);
  assert.deepEqual(models.map((model) => [model.id, model.label]), EXPECTED);
  assert.equal(skipped, 5);
  assert.deepEqual(models.filter((model) => model.isDefault).map((model) => model.id), ["fro/magua/claude/claude-sonnet-5-5[1m]"]);
});

test("sorts by model group first, then by source", () => {
  const ids = [
    "fro-at-evomap/qoder/ultimate",
    "fro-at-evomap/qwen/deepseek-v4.1-flash",
    "magua/claude/claude-sonnet-5-5[1m]",
    "fro-at-evomap/workbuddy-ai/deepseek-v4.1-flash",
    "magua/claude/claude-opus-5-5[1m]",
    "tokenhub/claude-opus-5-6[1m]",
    "magua/claude/claude-opus-5-6[1m]",
    "tokenhub/claude-sonnet-5-6[1m]",
    "tokenhub/claude-opus-5-5[1m]",
  ];
  assert.deepEqual(sortModels(ids.map((id) => ({ id }))).map((model) => model.id), [
    "tokenhub/claude-opus-5-6[1m]",
    "magua/claude/claude-opus-5-6[1m]",
    "tokenhub/claude-sonnet-5-6[1m]",
    "magua/claude/claude-sonnet-5-5[1m]",
    "fro-at-evomap/workbuddy-ai/deepseek-v4.1-flash",
    "fro-at-evomap/qwen/deepseek-v4.1-flash",
    "tokenhub/claude-opus-5-5[1m]",
    "magua/claude/claude-opus-5-5[1m]",
    "fro-at-evomap/qoder/ultimate",
  ]);
});

test("derives thinking options from the capability table", () => {
  const byId = new Map(buildModels(settings, DEFAULT_EXCLUDES).models.map((model) => [model.id, model]));
  assert.deepEqual(thinkingIds(byId.get("fro/magua/claude/claude-sonnet-5-5[1m]")), ["low", "medium", "high", "xhigh", "max"]);
  assert.deepEqual(thinkingIds(byId.get("fro/deepseek/deepseek-v4-pro[1M][1m]")), ["low", "medium", "high"]);
  assert.deepEqual(thinkingIds(byId.get("fro/zhipu-2/glm-5.4[1m]")), ["low", "medium", "high", "xhigh"]);
  assert.equal(byId.get("fro/tokenhub/claude-opus-5-6[1m]")?.thinkingOptions, undefined);
  assert.equal(byId.get("fro/magua/claude/claude-sonnet-5-5[1m]")?.thinkingOptions?.find((option) => option.isDefault)?.id, "high");
});

test("applies custom exclude patterns to model IDs", () => {
  const ids = buildModels(settings, ["gpt", "^magua/"]).models.map((model) => model.id);
  assert.ok(!ids.includes("magua/claude/claude-haiku-5-5[1m]"));
  assert.ok(ids.includes("fro/magua/claude/claude-sonnet-5-5[1m]"));
});

test("rejects invalid exclude patterns and settings without a picker", () => {
  assert.throws(() => buildModels(settings, ["("]), /排除规则/);
  assert.throws(() => buildModels({ model: "x" }, DEFAULT_EXCLUDES), /modelPicker/);
});

test("parses the capability table case-insensitively", () => {
  const capabilities = parseCapabilities("Fro/MiniMax-Code/DeepSeek-Flash=effort,max_effort;bare=;;");
  assert.deepEqual(capabilities.get("fro/minimax-code/deepseek-flash"), ["effort", "max_effort"]);
  assert.deepEqual(capabilities.get("bare"), []);
  assert.equal(capabilities.size, 2);
});

test("does not patch when the settings file is missing", async () => {
  await withSettingsFile(settings, async (path) => {
    const { paseo, patches } = fakePaseo({ providers: { [TARGET]: { models: [] } } });
    const result = await synchronizeMagpieModels(paseo, { settingsPath: path + ".missing", targetProvider: TARGET, excludePatterns: DEFAULT_EXCLUDES });
    assert.ok(result.errors.length > 0);
    assert.equal(patches.length, 0);
  });
});

test("does not patch when a custom target provider is missing", async () => {
  await withSettingsFile(settings, async (path) => {
    const { paseo, patches } = fakePaseo({ providers: { claude: {} } });
    const result = await synchronizeMagpieModels(paseo, { settingsPath: path, targetProvider: TARGET, excludePatterns: DEFAULT_EXCLUDES });
    assert.match(result.errors.join(""), /claude-magpie/);
    assert.equal(patches.length, 0);
  });
});

test("writes the built-in claude provider even without a config entry", async () => {
  await withSettingsFile(settings, async (path) => {
    const { paseo, patches } = fakePaseo({ agents: { providers: { codex: {} } } });
    const result = await synchronizeMagpieModels(paseo, { settingsPath: path, targetProvider: "claude", excludePatterns: DEFAULT_EXCLUDES });
    assert.deepEqual(result.errors, []);
    assert.equal(result.added, EXPECTED.length);
    assert.deepEqual(patches, [{ providers: { claude: { models: buildModels(settings, DEFAULT_EXCLUDES).models } } }]);
  });
});

test("does not patch when filtering leaves no models", async () => {
  await withSettingsFile(settings, async (path) => {
    const { paseo, patches } = fakePaseo({ providers: { [TARGET]: { models: [{ id: "keep", label: "Keep" }] } } });
    const result = await synchronizeMagpieModels(paseo, { settingsPath: path, targetProvider: TARGET, excludePatterns: ["."] });
    assert.match(result.errors.join(""), /没有可同步的模型/);
    assert.equal(patches.length, 0);
  });
});

test("replaces only the target provider models and reports the changes", async () => {
  await withSettingsFile(settings, async (path) => {
    const { paseo, patches } = fakePaseo({
      agents: {
        providers: {
          [TARGET]: {
            extends: "claude",
            env: { ANTHROPIC_BASE_URL: "http://127.0.0.1:3425" },
            models: [{ id: "claude/claude-sonnet-5-5", label: "Old" }, { id: "fro/zhipu-2/glm-5.4[1m]", label: "GLM-5.4 · glm-coding-plan" }],
          },
        },
      },
    });
    const result = await synchronizeMagpieModels(paseo, { settingsPath: path, targetProvider: TARGET, excludePatterns: DEFAULT_EXCLUDES });
    assert.deepEqual(result.errors, []);
    assert.deepEqual({ added: result.added, existing: result.existing, removed: result.removed, skipped: result.skipped }, { added: 7, existing: 1, removed: 1, skipped: 5 });
    assert.deepEqual(patches, [{ providers: { [TARGET]: { models: buildModels(settings, DEFAULT_EXCLUDES).models } } }]);
  });
});

test("skips the patch when the models are already in sync", async () => {
  await withSettingsFile(settings, async (path) => {
    const { paseo, patches } = fakePaseo({ providers: { [TARGET]: { models: buildModels(settings, DEFAULT_EXCLUDES).models } } });
    const result = await synchronizeMagpieModels(paseo, { settingsPath: path, targetProvider: TARGET, excludePatterns: DEFAULT_EXCLUDES });
    assert.deepEqual({ added: result.added, existing: result.existing, removed: result.removed }, { added: 0, existing: EXPECTED_IDS.length, removed: 0 });
    assert.equal(patches.length, 0);
  });
});
