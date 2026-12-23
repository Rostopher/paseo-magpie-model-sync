import type { PluginServerContext } from "@getpaseo/plugin/server";
import { syncRpc, statusRpc } from "./shared/rpc";
import { magpieSyncSettings, type SyncResult } from "./shared/settings";
import { MIN_SYNC_INTERVAL_MINUTES, synchronizeMagpieModels } from "./server/sync";

const EMPTY_RESULT: SyncResult = { added: 0, existing: 0, removed: 0, skipped: 0, errors: [], sourceFiles: [], syncedAt: null };

export default function contribute(server: PluginServerContext) {
  const settings = server.registerSettings(magpieSyncSettings);
  let timer: ReturnType<typeof setInterval> | undefined;
  let lastResult = EMPTY_RESULT;
  let running: Promise<SyncResult> | undefined;
  let paseo: Parameters<Parameters<PluginServerContext["addHook"]>[1]>[1]["paseo"] | undefined;
  let initialSyncStarted = false;

  const readValues = async () => {
    const state = await settings.read();
    return state.status === "ready" ? state.values : magpieSyncSettings.schema.parse({});
  };

  const sync = async (): Promise<SyncResult> => {
    if (running) return running;
    if (!paseo) return { ...EMPTY_RESULT, errors: ["Paseo API 尚未就绪，请稍后重试"], syncedAt: new Date().toISOString() };
    running = (async () => {
      try {
        const values = await readValues();
        if (!values.enabled) return lastResult;
        const result = await synchronizeMagpieModels(paseo, {
          settingsPath: values.claudeSettingsPath,
          targetProvider: values.targetProvider,
          excludePatterns: values.excludePatterns,
        });
        lastResult = result;
        return result;
      } catch (error) {
        const result: SyncResult = { ...EMPTY_RESULT, errors: [error instanceof Error ? error.message : String(error)], syncedAt: new Date().toISOString() };
        lastResult = result;
        return result;
      } finally { running = undefined; }
    })();
    return running;
  };

  const schedule = async () => {
    if (timer) clearInterval(timer);
    const values = await readValues();
    if (!values.enabled || !values.autoSync) return;
    const interval = Math.max(MIN_SYNC_INTERVAL_MINUTES, values.intervalMinutes) * 60_000;
    timer = setInterval(() => { void sync(); }, interval);
  };

  void schedule();
  const stopSettings = settings.subscribe(() => { void schedule(); });
  const stopHook = server.addHook("agent.open.before", async (_payload, context) => {
    paseo = context.paseo;
    if (!initialSyncStarted) {
      initialSyncStarted = true;
      void sync();
    }
  });
  server.handle(syncRpc, async (_input, context) => { paseo = context.paseo; return sync(); });
  server.handle(statusRpc, async (_input, context) => { paseo = context.paseo; return lastResult; });
  console.log("[magpie-model-sync] ready");
  return () => { stopSettings(); stopHook(); if (timer) clearInterval(timer); };
}


