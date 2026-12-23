import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { mapMagpieModels, synchronizeMagpieModels } from "../server/sync.ts";

const source = {
  models: [
    { ID: "claude/claude-opus-5-6", Name: "Claude Opus 5.6 · Claude Code", Efforts: ["low", "medium", "high", "xhigh", "max"] },
    { ID: "gpt-6.2-sol", Name: "GPT" },
  ],
};

test("maps only Magua Claude Code models", () => {
  assert.deepEqual(mapMagpieModels(source, "magua").map((model) => model.id), ["magua/claude/claude-opus-5-6"]);
  assert.equal(mapMagpieModels(source, "magua")[0]?.label, "麻瓜 · Opus 5.6");
});

test("maps TokenHub Claude IDs", () => {
  assert.equal(mapMagpieModels({ models: [{ ID: "claude-opus-5-6", Name: "Claude Opus 5.6" }] }, "tokenhub")[0]?.id, "tokenhub/claude-opus-5-6");
});

test("does not patch when a source is missing or malformed", async () => {
  let patches = 0;
  const paseo = { config: { get: async () => ({ config: { agents: { providers: { claude: { models: [] } } } } }), patch: async () => { patches += 1; return { config: {} }; } } } as never;
  const result = await synchronizeMagpieModels(paseo, "C:/path-that-does-not-exist");
  assert.ok(result.errors.length > 0);
  assert.equal(patches, 0);
});

test("keeps existing model list and deduplicates", async () => {
  const dir = await mkdtemp(join(tmpdir(), "magpie-sync-test-"));
  await writeFile(join(dir, "magua.json"), JSON.stringify(source));
  await writeFile(join(dir, "tokenhub.json"), JSON.stringify({ models: [{ ID: "claude-opus-5-6", Name: "Claude Opus 5.6" }] }));
  let patch: unknown;
  const paseo = { config: {
    get: async () => ({ config: { agents: { providers: { claude: { models: [{ id: "manual", label: "Manual" }], additionalModels: [{ id: "magua/claude/claude-opus-5-6", label: "Keep" }, { id: "magua/claude/claude-opus-5-6[1m]", label: "Keep long" }], shownModels: ["magua/claude/claude-opus-5-6[1m]"] } } } } }),
    patch: async (value: unknown) => { patch = value; return { config: {} }; },
  } } as never;
  const result = await synchronizeMagpieModels(paseo, dir);
  assert.equal(result.existing, 1);
  assert.equal(result.added, 1);
  assert.ok(patch);
  assert.ok(patch);
  await rm(dir, { recursive: true, force: true });
});

test("adds both long-context routes and preserves claude.models", async () => {
  const dir = await mkdtemp(join(tmpdir(), "magpie-sync-test-"));
  await writeFile(join(dir, "magua.json"), JSON.stringify(source));
  await writeFile(join(dir, "tokenhub.json"), JSON.stringify({ models: [{ ID: "claude-opus-5-6", Name: "Claude Opus 5.6" }] }));
  let patch: any;
  const originalModels = [{ id: "manual", label: "Manual" }];
  const paseo = { config: {
    get: async () => ({ config: { agents: { providers: { claude: { models: originalModels, additionalModels: [], shownModels: [] } } } } }),
    patch: async (value: any) => { patch = value; return { config: {} }; },
  } } as never;
  const result = await synchronizeMagpieModels(paseo, dir);
  assert.equal(result.added, 2);
  assert.deepEqual(originalModels, [{ id: "manual", label: "Manual" }]);
  assert.ok(patch.providers.claude.additionalModels.some((item: any) => item.id === "magua/claude/claude-opus-5-6[1m]"));
  assert.ok(patch.providers.claude.additionalModels.some((item: any) => item.id === "tokenhub/claude-opus-5-6[1m]"));
  assert.deepEqual(patch.providers.claude.shownModels, ["tokenhub/claude-opus-5-6[1m]", "magua/claude/claude-opus-5-6[1m]"]);
  await rm(dir, { recursive: true, force: true });
});

test("sorts all shown model groups by model first, then provider", async () => {
  const dir = await mkdtemp(join(tmpdir(), "magpie-sync-test-"));
  await writeFile(join(dir, "magua.json"), JSON.stringify({ models: [] }));
  await writeFile(join(dir, "tokenhub.json"), JSON.stringify({ models: [] }));
  let patch: any;
  const shown = [
    "fro-at-evomap/qoder/ultimate",
    "fro-at-evomap/workbuddy-ai/deepseek-v4.1-flash",
    "magua/claude/claude-sonnet-5-5[1m]",
    "tokenhub/claude-opus-5-6[1m]",
    "magua/claude/claude-opus-5-6[1m]",
    "tokenhub/claude-sonnet-5-6[1m]",
    "fro-at-evomap/qwen/deepseek-v4.1-flash",
  ];
  const additional = shown.map((id) => ({ id, label: id }));
  const paseo = { config: {
    get: async () => ({ config: { agents: { providers: { claude: { models: [], additionalModels: [...additional], shownModels: shown } } } } }),
    patch: async (value: any) => { patch = value; return { config: {} }; },
  } } as never;
  await synchronizeMagpieModels(paseo, dir);
  assert.deepEqual(patch.providers.claude.shownModels, [
    "tokenhub/claude-opus-5-6[1m]",
    "magua/claude/claude-opus-5-6[1m]",
    "tokenhub/claude-sonnet-5-6[1m]",
    "magua/claude/claude-sonnet-5-5[1m]",
    "fro-at-evomap/workbuddy-ai/deepseek-v4.1-flash",
    "fro-at-evomap/qwen/deepseek-v4.1-flash",
    "fro-at-evomap/qoder/ultimate",
  ]);
  await rm(dir, { recursive: true, force: true });
});
