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

// 把 Magpie 写给 Claude Code 的 modelPicker.options 转成 Paseo provider 的 models
export function buildModels(settings: unknown, excludePatterns: readonly string[]): { models: ProviderModel[]; skipped: number } {
  const root = asObject(settings);
  const options = asObject(root?.modelPicker)?.options;
  if (!Array.isArray(options)) throw new Error("settings.json 里没有 modelPicker.options");
  const capabilities = parseCapabilities(asObject(root?.env)?.CLAUDE_CODE_MODEL_CAPABILITIES);
  const defaultModel = typeof root?.model === "string" ? root.model : "";
  const excludes = compilePatterns(excludePatterns);
  const models: ProviderModel[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  for (const item of options) {
    const option = asObject(item);
    const id = typeof option?.model === "string" ? option.model.trim() : "";
    const label = typeof option?.label === "string" && option.label.trim() ? option.label.trim() : id;
    // 不含 "/" 的是 opus、sonnet 这类别名，由 settings.json 的默认模型变量解析，不单独列出
    if (!id.includes("/") || seen.has(id) || excludes.some((pattern) => pattern.test(id) || pattern.test(label))) {
      skipped += 1;
      continue;
    }
    seen.add(id);
    // 末尾的 [1m] 是 Claude Code 的 1M 上下文标记，能力表的键不带它
    const thinking = thinkingOptions(capabilities.get(id.replace(/\[1m\]$/, "").toLowerCase()));
    models.push({ id, label, ...(id === defaultModel ? { isDefault: true } : {}), ...(thinking ? { thinkingOptions: thinking } : {}) });
  }
  return { models, skipped };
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
  if (!provider) {
    return { ...result, errors: [`没有找到 provider「${targetProvider}」，请先在 Paseo 配置里创建它（extends: "claude"，env.ANTHROPIC_BASE_URL 指向 Magpie）`] };
  }
  const before = modelIds(provider.models);
  const beforeIds = new Set(before);
  const nextIds = new Set(built.models.map((model) => model.id));
  result.added = built.models.filter((model) => !beforeIds.has(model.id)).length;
  result.existing = built.models.length - result.added;
  result.removed = before.filter((id) => !nextIds.has(id)).length;
  if (JSON.stringify(provider.models ?? []) !== JSON.stringify(built.models)) {
    // daemon 按 provider 浅合并 patch：只替换 models，env、label 等保持不变
    await paseo.config.patch({ providers: { [targetProvider]: { models: built.models } } } as never);
  }
  return result;
}
