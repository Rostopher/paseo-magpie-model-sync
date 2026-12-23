import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const syncResultSchema = z.object({
  added: z.number().int().nonnegative(),
  existing: z.number().int().nonnegative(),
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
    magpieModelsDir: z.string().default(""),
    managedIds: z.array(z.string()).default([]),
    lastSync: z.string().nullable().default(null),
    lastResult: syncResultSchema.nullable().default(null),
  }),
});

