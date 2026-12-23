import { homedir } from "node:os";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import type { SyncResult } from "../shared/settings";

type PaseoApi = PluginHandlerContext["paseo"];
type ThinkingOption = { id: string; label: string; isDefault?: boolean };
export type ProviderModel = { id: string; label: string; isDefault?: boolean; thinkingOptions?: ThinkingOption[] };
export type SyncOptions = { settingsPath: string; targetProvider: string; excludePatterns: readonly string[] };

export const MIN_SYNC_INTERVAL_MINUTES = 15;

const PRIORITY_MODELS = ["claude-opus-5-6", "claude-sonnet-5-6", "claude-sonnet-5-5", "deepseek-v4.1-flash"];
// 内置 Claude provider 在 config.json 里可以没有条目，patch 会新建
const BUILTIN_PROVIDER = "claude";

const EFFORT_LABELS: Record<string, string> = { low: "Low", medium: "Medium", high: "High", xhigh: "Extra High", max: "Max" };

function asObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function defaultClaudeSettingsPath(): string {
  return join(homedir(), ".claude", "settings.json");
}

// Magpie 写入的 CLAUDE_CODE_MODEL_CAPABILITIES 形如 "model=effort,xhigh_effort;model2=effort"
export function parseCapabilities(raw: unknown): Map<string, string[]> {
  const capabilities = new Map<string, string[]>();
  if (typeof raw !== "string") return capabilities;
  for (const entry of raw.split(";")) {
    const [id = "", flags = ""] = entry.split("=");
    if (!id.trim()) continue;
    capabilities.set(id.trim().toLowerCase(), flags.split(",").map((flag) => flag.trim()).filter(Boolean));
  }
  return capabilities;
}

function thinkingOptions(flags: readonly string[] | undefined): ThinkingOption[] | undefined {
  if (!flags?.includes("effort")) return undefined;
  const levels = ["low", "medium", "high"];
  if (flags.includes("xhigh_effort")) levels.push("xhigh");
  if (flags.includes("max_effort")) levels.push("max");
  return levels.map((id) => ({ id, label: EFFORT_LABELS[id] ?? id, ...(id === "high" ? { isDefault: true } : {}) }));
}

function compilePatterns(patterns: readonly string[]): RegExp[] {
  return patterns.map((pattern) => pattern.trim()).filter(Boolean).map((pattern) => {
    try { return new RegExp(pattern, "i"); } catch { throw new Error("排除规则不是合法的正则表达式: " + pattern); }
  });
}

// Magpie 的名称形如「Claude Opus 5.6 · Claude Code · 麻瓜 Claude · Fro magpie」：最前是模型，后面是从内到外经过的 provider。
// 显示成「来源 · 模型」：来源取最后一个不是 Magpie 中转（名称以 magpie 结尾）的 provider。
// 菜单本身就是 Claude，所以去掉模型名开头和来源末尾的 Claude。
export function displayLabel(label: string): string {
  const [model = "", ...hops] = label.split(/[·•]/).map((part) => part.trim()).filter(Boolean);
  const shortModel = model.replace(/^Claude\s+/i, "") || model;
  const source = [...hops].reverse().find((hop) => !/magpie$/i.test(hop));
  if (!source) return shortModel;
  return (source.replace(/\s+Claude$/i, "") || source) + " · " + shortModel;
}

function modelKey(id: string): string {
  return (id.split("/").pop() ?? id).replace(/\[1m\]$/i, "").toLowerCase();
}

// 依次排在最前的模型，其余 Claude 模型随后，其他模型最后
function tier(id: string): number {
  const key = modelKey(id);
  const index = PRIORITY_MODELS.findIndex((name) => key.includes(name));
  if (index !== -1) return index;
  return key.startsWith("claude-") ? PRIORITY_MODELS.length : PRIORITY_MODELS.length + 1;
}

// 同一模型的不同来源：TokenHub、WorkBuddy 在前，麻瓜、Qwen 其次
function sourceRank(id: string): number {
  const lower = id.toLowerCase();
  if (lower.includes("tokenhub") || lower.includes("workbuddy")) return 0;
  if (lower.includes("magua") || lower.includes("qwen")) return 1;
  return 2;
}

// 先按模型分组（组的先后看优先级，同级看在 Magpie 列表里第一次出现的位置），组内再按来源
export function sortModels<T extends { id: string }>(models: readonly T[]): T[] {
  const firstSeen = new Map<string, number>();
  models.forEach((model, index) => { const key = modelKey(model.id); if (!firstSeen.has(key)) firstSeen.set(key, index); });
  const position = (id: string) => firstSeen.get(modelKey(id)) ?? 0;
  return models
    .map((model, index) => ({ model, index }))
    .sort((left, right) =>
      tier(left.model.id) - tier(right.model.id)
      || position(left.model.id) - position(right.model.id)
      || sourceRank(left.model.id) - sourceRank(right.model.id)
      || left.index - right.index)
    .map((entry) => entry.model);
}

// 把 Magpie 写给 Claude Code 的 modelPicker.options 转成 Paseo provider 的 models
export function buildModels(settings: unknown, excludePatterns: readonly string[]): { models: ProviderModel[]; skipped: number } {
  const root = asObject(settings);
  const options = asObject(root?.modelPicker)?.options;
  if (!Array.isArray(options)) throw new Error("settings.json 里没有 modelPicker.options");
  const capabilities = parseCapabilities(asObject(root?.env)?.CLAUDE_CODE_MODEL_CAPABILITIES);
  const defaultModel = typeof root?.model === "string" ? root.model : "";
  const excludes = compilePatterns(excludePatterns);
  const models: ProviderModel[] = [];
  const seenIds = new Set<string>();
  const seenLabels = new Set<string>();
  let skipped = 0;
  for (const item of options) {
    const option = asObject(item);
    const id = typeof option?.model === "string" ? option.model.trim() : "";
    const rawLabel = typeof option?.label === "string" && option.label.trim() ? option.label.trim() : id;
    const label = displayLabel(rawLabel);
    // 不含 "/" 的是 opus、sonnet 这类别名，由 settings.json 的默认模型变量解析，不单独列出。
    // 名称相同说明是同一个上游模型走了不同路线，只保留 Magpie 列表里靠前的那条。
    if (!id.includes("/") || seenIds.has(id) || seenLabels.has(label) || excludes.some((pattern) => pattern.test(id) || pattern.test(rawLabel))) {
      skipped += 1;
      continue;
    }
    seenIds.add(id);
    seenLabels.add(label);
    // 末尾的 [1m] 是 Claude Code 的 1M 上下文标记，能力表的键不带它
    const thinking = thinkingOptions(capabilities.get(id.replace(/\[1m\]$/, "").toLowerCase()));
    models.push({ id, label, ...(id === defaultModel ? { isDefault: true } : {}), ...(thinking ? { thinkingOptions: thinking } : {}) });
  }
  return { models: sortModels(models), skipped };
}

async function readJson(path: string): Promise<unknown> {
  const text = await readFile(path, "utf8");
  try { return JSON.parse(text) as unknown; } catch { throw new Error("JSON 解析失败: " + path); }
}

function modelIds(models: unknown): string[] {
  if (!Array.isArray(models)) return [];
  return models.flatMap((item) => {
    const id = asObject(item)?.id;
    return typeof id === "string" ? [id] : [];
  });
}

export async function synchronizeMagpieModels(paseo: PaseoApi, options: SyncOptions): Promise<SyncResult> {
  const settingsPath = options.settingsPath.trim() || defaultClaudeSettingsPath();
  const targetProvider = options.targetProvider.trim();
  const result: SyncResult = { added: 0, existing: 0, removed: 0, skipped: 0, errors: [], sourceFiles: [settingsPath], syncedAt: new Date().toISOString() };
  if (!targetProvider) return { ...result, errors: ["目标 provider 为空"] };
  let built: ReturnType<typeof buildModels>;
  try {
    built = buildModels(await readJson(settingsPath), options.excludePatterns);
  } catch (error) {
    return { ...result, errors: [errorMessage(error)] };
  }
  result.skipped = built.skipped;
  // 过滤后为空时不写配置，避免把 provider 的模型清空
  if (!built.models.length) return { ...result, errors: ["过滤后没有可同步的模型，未改动配置"] };

  const config = asObject((await paseo.config.get()).config);
  const providers = asObject(config?.providers) ?? asObject(asObject(config?.agents)?.providers);
  const provider = asObject(providers?.[targetProvider]);
  if (!provider && targetProvider !== BUILTIN_PROVIDER) {
    return { ...result, errors: [`没有找到 provider「${targetProvider}」，请先在 Paseo 配置里创建它（extends: "claude"，env.ANTHROPIC_BASE_URL 指向 Magpie）`] };
  }
  const before = modelIds(provider?.models);
  const beforeIds = new Set(before);
  const nextIds = new Set(built.models.map((model) => model.id));
  result.added = built.models.filter((model) => !beforeIds.has(model.id)).length;
  result.existing = built.models.length - result.added;
  result.removed = before.filter((id) => !nextIds.has(id)).length;
  if (JSON.stringify(provider?.models ?? []) !== JSON.stringify(built.models)) {
    // daemon 按 provider 浅合并 patch：只替换 models，env、label 等保持不变
    await paseo.config.patch({ providers: { [targetProvider]: { models: built.models } } } as never);
  }
  return result;
}
