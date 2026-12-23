import { homedir } from "node:os";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import type { SyncResult } from "../shared/settings";

type PaseoApi = PluginHandlerContext["paseo"];

const DEFAULT_EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export const MIN_SYNC_INTERVAL_MINUTES = 15;

type MagpieModel = { ID?: unknown; Name?: unknown; Efforts?: unknown };
type AdditionalModel = { id: string; label: string; thinkingOptions?: Array<{ id: string; label: string; isDefault?: boolean }> };

function asObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function displayName(source: "magua" | "tokenhub", id: string, rawName: unknown): string {
  const modelName = typeof rawName === "string" && rawName.trim() ? rawName.trim() : id;
  const cleaned = modelName.replace(/\s*[·•]\s*Claude Code\s*$/i, "").replace(/^Claude\s+/i, "").trim();
  const match = cleaned.match(/\b(Opus|Sonnet|Haiku|Fable)\s+([0-9]+(?:[.-][0-9]+)*)\b/i);
  const shortName = match ? match[1][0].toUpperCase() + match[1].slice(1).toLowerCase() + " " + match[2] : cleaned;
  return source === "magua" ? "麻瓜 · " + shortName : "TokenHub · " + shortName;
}

function thinkingOptions(raw: unknown, fallback = true): AdditionalModel["thinkingOptions"] {
  const source = Array.isArray(raw) ? raw.filter((item): item is string => typeof item === "string") : [];
  const ids = source.length ? Array.from(new Set(source)) : fallback ? Array.from(DEFAULT_EFFORTS) : [];
  if (!ids.length) return undefined;
  const known = new Set(DEFAULT_EFFORTS);
  const ordered = [...ids.filter((id) => known.has(id as (typeof DEFAULT_EFFORTS)[number])), ...ids.filter((id) => !known.has(id as (typeof DEFAULT_EFFORTS)[number]))];
  return ordered.map((id) => ({
    id,
    label: id === "xhigh" ? "Extra High" : id[0].toUpperCase() + id.slice(1),
    ...(id === "high" ? { isDefault: true } : {}),
  }));
}

function parseModels(raw: unknown): MagpieModel[] {
  const object = asObject(raw);
  if (!object || !Array.isArray(object.models)) throw new Error("models 不是数组");
  const models: MagpieModel[] = [];
  for (const item of object.models) {
    const model = asObject(item);
    if (!model || typeof model.ID !== "string" || !model.ID.trim()) throw new Error("models 包含不完整条目");
    models.push(model);
  }
  return models;
}

export function mapMagpieModels(raw: unknown, source: "magua" | "tokenhub"): AdditionalModel[] {
  const result: AdditionalModel[] = [];
  for (const model of parseModels(raw)) {
    const rawId = typeof model.ID === "string" ? model.ID.trim() : "";
    const allowed = source === "magua" ? rawId.startsWith("claude/") : /^claude-/i.test(rawId);
    if (!allowed) continue;
    result.push({ id: source + "/" + rawId, label: displayName(source, rawId, model.Name), thinkingOptions: thinkingOptions(model.Efforts) });
  }
  return result;
}

async function readSource(path: string): Promise<unknown> {
  const text = await readFile(path, "utf8");
  try { return JSON.parse(text) as unknown; } catch { throw new Error("JSON 解析失败: " + path); }
}

function modelPath(dir: string, file: string): string { return join(dir || join(homedir(), ".cache", "magpie", "models"), file); }

function withoutContextSuffix(id: string): string {
  return id.replace(/\[(?:1m|1M)\]$/i, "");
}

function providerPriority(id: string): number {
  const lower = id.toLowerCase();
  if (lower.includes("tokenhub")) return 0;
  if (lower.includes("magua")) return 1;
  if (lower.includes("workbuddy")) return 0;
  if (lower.includes("qwen")) return 1;
  return 2;
}

function modelPriority(id: string): [number, number] {
  const lower = withoutContextSuffix(id).toLowerCase();
  if (lower.includes("claude-opus-5-6")) return [0, providerPriority(id)];
  if (lower.includes("claude-sonnet-5-6")) return [1, providerPriority(id)];
  if (lower.includes("claude-sonnet-5-5")) return [2, providerPriority(id)];
  if (lower.includes("deepseek-v4.1-flash")) return [3, providerPriority(id)];
  return [100, 0];
}

function compareShownModels(left: { id: string; index: number }, right: { id: string; index: number }): number {
  const [leftGroup, leftProvider] = modelPriority(left.id);
  const [rightGroup, rightProvider] = modelPriority(right.id);
  return leftGroup - rightGroup || leftProvider - rightProvider || left.index - right.index;
}

function prioritizedAdditionalIds(additional: readonly unknown[]): string[] {
  return additional
    .flatMap((item) => {
      const object = asObject(item);
      const id = typeof object?.id === "string" ? object.id : null;
      if (!id) return [];
      const lower = withoutContextSuffix(id).toLowerCase();
      const isPriorityModel =
        lower.includes("claude-opus-5-6") ||
        lower.includes("claude-sonnet-5-6") ||
        lower.includes("claude-sonnet-5-5") ||
        lower.includes("deepseek-v4.1-flash");
      if (!isPriorityModel) return [];
      if (lower.includes("deepseek-v4.1-flash") && !/(workbuddy|qwen)/i.test(id)) return [];
      if (lower.includes("deepseek-v4.1-flash")) return [id];
      return /\[(?:1m|1M)\]$/i.test(id) ? [id] : [];
    })
    .sort((left, right) => compareShownModels({ id: left, index: 0 }, { id: right, index: 0 }));
}

function sortShownModels(shown: readonly string[], additional: readonly unknown[]): string[] {
  const next = [...shown];
  const shownIds = new Set(next);
  for (const id of prioritizedAdditionalIds(additional)) {
    if (!shownIds.has(id)) {
      next.push(id);
      shownIds.add(id);
    }
  }
  return next
    .map((id, index) => ({ id, index }))
    .sort(compareShownModels)
    .map((entry) => entry.id);
}

export async function synchronizeMagpieModels(paseo: PaseoApi, configuredDir?: string): Promise<SyncResult> {
  const dir = configuredDir?.trim() || join(homedir(), ".cache", "magpie", "models");
  const sourceFiles = [modelPath(dir, "magua.json"), modelPath(dir, "tokenhub.json")];
  const errors: string[] = [];
  const candidates: AdditionalModel[] = [];
  let skipped = 0;
  for (const entry of [["magua", sourceFiles[0]], ["tokenhub", sourceFiles[1]]] as const) {
    try {
      const raw = await readSource(entry[1]);
      const mapped = mapMagpieModels(raw, entry[0]);
      const total = parseModels(raw).length;
      skipped += Math.max(0, total - mapped.length);
      candidates.push(...mapped);
    }
    catch (error) { errors.push(error instanceof Error ? error.message : String(error)); }
  }
  const syncedAt = new Date().toISOString();
  if (errors.length) return { added: 0, existing: 0, skipped, errors, sourceFiles, syncedAt };

  const current = await paseo.config.get();
  const root = asObject(current.config);
  const agents = asObject(root?.agents);
  const providers = asObject(root?.providers) ?? asObject(agents?.providers);
  const claude = asObject(providers?.claude);
  if (!claude) throw new Error("agents.providers.claude 配置结构不符合预期");
  if (claude.models !== undefined && !Array.isArray(claude.models)) throw new Error("claude.models 不是数组");
  if (claude.additionalModels !== undefined && !Array.isArray(claude.additionalModels)) throw new Error("additionalModels 不是数组");
  if (claude.shownModels !== undefined && !Array.isArray(claude.shownModels)) throw new Error("shownModels 不是数组");
  const additional = Array.isArray(claude.additionalModels) ? [...claude.additionalModels] : [];
  const shown = Array.isArray(claude.shownModels) ? [...claude.shownModels] : [];
  const additionalIds = new Set(additional.flatMap((item) => { const object = asObject(item); return typeof object?.id === "string" ? [object.id] : []; }));
  const shownIds = new Set(shown.filter((item): item is string => typeof item === "string"));
  let added = 0;
  let existing = 0;
  const shownStrings = shown.filter((item): item is string => typeof item === "string");
  const sortedShown = sortShownModels(shownStrings, additional);
  const shownChanged = sortedShown.length !== shownStrings.length || sortedShown.some((id, index) => id !== shownStrings[index]);
  let changed = shownChanged;
  candidates.sort((left, right) => compareShownModels({ id: left.id, index: 0 }, { id: right.id, index: 0 }));
  for (const model of candidates) {
    const baseId = model.id;
    const longId = baseId + "[1m]";
    if (additionalIds.has(baseId) && additionalIds.has(longId)) existing += 1;
    else {
      if (!additionalIds.has(baseId)) { additional.push(model); additionalIds.add(baseId); }
      if (!additionalIds.has(longId)) { additional.push({ ...model, id: longId, thinkingOptions: thinkingOptions(undefined) }); additionalIds.add(longId); }
      added += 1;
    }
    if (!shownIds.has(longId)) { shown.push(longId); shownIds.add(longId); changed = true; }
  }
  if (added > 0 || changed) {
    await paseo.config.patch({
      providers: {
        claude: {
          additionalModels: additional,
          shownModels: sortShownModels(shown, additional),
        },
      },
    } as never);
  }
  return { added, existing, skipped, errors, sourceFiles, syncedAt };
}


