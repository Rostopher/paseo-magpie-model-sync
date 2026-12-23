import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { buildModels, parseCapabilities, synchronizeMagpieModels } from "../server/sync.ts";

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
      { model: "fro/magua/claude/claude-sonnet-5-5[1m]", label: "Claude Sonnet 5.5 · 麻瓜 Claude", description: "via magpie" },
      { model: "fro/codex/gpt-6.3-astra", label: "GPT-6.3 Astra · ChatGPT", description: "via magpie" },
      { model: "fro/tokenhub/claude-opus-5-6[1m]", label: "Claude Opus 5.6 · TokenHub", description: "via magpie" },
      { model: "fro/deepseek/deepseek-v4-pro[1M][1m]", label: "DeepSeek V4 Pro [1M] · DeepSeek", description: "via magpie" },
      { model: "fro/zhipu-2/glm-5.4[1m]", label: "GLM-5.4 · glm-coding-plan", description: "via magpie" },
      { model: "magua/claude/claude-haiku-5-5[1m]", label: "Claude Haiku 5.5 · 麻瓜 Claude", description: "via magpie" },
      { model: "fro/example/renamed-model", label: "Proxy of GPT-6 Sol", description: "via magpie" },
      { model: "fro/tokenhub/claude-opus-5-6[1m]", label: "Duplicate", description: "via magpie" },
      { model: "opus", label: "Claude Opus 5.6 (Opus)", description: "via magpie" },
    ],
  },
};

const EXPECTED_IDS = [
  "fro/magua/claude/claude-sonnet-5-5[1m]",
  "fro/tokenhub/claude-opus-5-6[1m]",
  "fro/deepseek/deepseek-v4-pro[1M][1m]",
  "fro/zhipu-2/glm-5.4[1m]",
  "magua/claude/claude-haiku-5-5[1m]",
];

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

test("builds provider models from the Magpie picker and drops GPT, aliases and duplicates", () => {
  const { models, skipped } = buildModels(settings, DEFAULT_EXCLUDES);
  assert.deepEqual(models.map((model) => model.id), EXPECTED_IDS);
  assert.equal(skipped, 4);
  assert.deepEqual(models.filter((model) => model.isDefault).map((model) => model.id), ["fro/magua/claude/claude-sonnet-5-5[1m]"]);
  assert.equal(models[1]?.label, "Claude Opus 5.6 · TokenHub");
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

test("does not patch when the target provider is missing", async () => {
  await withSettingsFile(settings, async (path) => {
    const { paseo, patches } = fakePaseo({ providers: { claude: {} } });
    const result = await synchronizeMagpieModels(paseo, { settingsPath: path, targetProvider: TARGET, excludePatterns: DEFAULT_EXCLUDES });
    assert.match(result.errors.join(""), /claude-magpie/);
    assert.equal(patches.length, 0);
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
    assert.deepEqual({ added: result.added, existing: result.existing, removed: result.removed, skipped: result.skipped }, { added: 4, existing: 1, removed: 1, skipped: 4 });
    assert.deepEqual(patches, [{ providers: { [TARGET]: { models: buildModels(settings, DEFAULT_EXCLUDES).models } } }]);
  });
});

test("skips the patch when the models are already in sync", async () => {
  await withSettingsFile(settings, async (path) => {
    const { paseo, patches } = fakePaseo({ providers: { [TARGET]: { models: buildModels(settings, DEFAULT_EXCLUDES).models } } });
    const result = await synchronizeMagpieModels(paseo, { settingsPath: path, targetProvider: TARGET, excludePatterns: DEFAULT_EXCLUDES });
    assert.deepEqual({ added: result.added, existing: result.existing, removed: result.removed }, { added: 0, existing: 5, removed: 0 });
    assert.equal(patches.length, 0);
  });
});
