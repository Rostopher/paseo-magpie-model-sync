import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const DEFAULT_TARGET_PROVIDER = "claude-magpie";

export const syncResultSchema = z.object({
  added: z.number().int().nonnegative(),
  existing: z.number().int().nonnegative(),
  removed: z.number().int().nonnegative().default(0),
  skipped: z.number().int().nonnegative(),
  errors: z.array(z.string()),
  sourceFiles: z.array(z.string()),
  syncedAt: z.string().nullable(),
});

export type SyncResult = z.infer<typeof syncResultSchema>;

export const magpieSyncSettings = defineSettings({
  id: "preferences",
  scope: "host",
  version: 1,
  schema: z.object({
    enabled: z.boolean().default(true),
    autoSync: z.boolean().default(true),
    intervalMinutes: z.number().int().min(15).default(360),
    // 留空使用 ~/.claude/settings.json
    claudeSettingsPath: z.string().default(""),
    targetProvider: z.string().default(DEFAULT_TARGET_PROVIDER),
    // 正则，不区分大小写；模型 ID 或名称匹配任一规则即不同步
    excludePatterns: z.array(z.string()).default(["gpt"]),
    lastSync: z.string().nullable().default(null),
    lastResult: syncResultSchema.nullable().default(null),
  }),
});
