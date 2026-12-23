import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { useRpc, useSettings, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import { SettingsAction, SettingsCard, SettingsInput, SettingsSection, SettingsSwitch } from "@getpaseo/plugin/client/ui";
import { magpieSyncSettings } from "../shared/settings";
import { statusRpc, syncRpc } from "../shared/rpc";

export function SettingsScreen({ theme, layout }: PluginSurfaceProps) {
  const settings = useSettings(magpieSyncSettings);
  const sync = useRpc(syncRpc);
  const getStatus = useRpc(statusRpc);
  const [statusText, setStatusText] = useState<string>("");
  useEffect(() => {
    void getStatus({}).then((result) => {
      if (result.syncedAt) setStatusText("最近同步：" + result.syncedAt);
    }).catch(() => undefined);
  }, [getStatus]);
  if (settings.status !== "ready") return <View style={{ flex: 1, padding: 24, backgroundColor: theme.colors.surface0 }}><Text style={{ color: theme.colors.foreground }}>{settings.status === "error" || settings.status === "invalid" ? settings.error : "正在读取设置…"}</Text></View>;
  const values = settings.values;
  const save = (next: typeof values) => { void settings.save(next, settings.revision); };
  const runSync = async () => {
    setStatusText("同步中…");
    const result = await sync({ force: true });
    const next = { ...values, lastSync: result.syncedAt, lastResult: result };
    await settings.save(next, settings.revision);
    setStatusText(result.errors.length ? result.errors.join("；") : "同步完成，新增 " + result.added + " 个，已存在 " + result.existing + " 个");
  };
  return <View style={{ flex: 1, padding: layout.compact ? 16 : 24, backgroundColor: theme.colors.surface0 }}>
    <SettingsSection title="Magpie Claude 模型同步">
      <SettingsCard>
        <SettingsSwitch label="启用插件" value={values.enabled} onValueChange={(enabled) => save({ ...values, enabled })} />
        <SettingsSwitch label="自动同步" value={values.autoSync} onValueChange={(autoSync) => save({ ...values, autoSync })} />
        <SettingsInput label="同步间隔（分钟，最小 15）" initialValue={String(values.intervalMinutes)} onChangeText={(text) => { const parsed = Number.parseInt(text, 10); if (Number.isFinite(parsed)) save({ ...values, intervalMinutes: Math.max(15, parsed) }); }} />
        <SettingsInput label="Magpie models 目录" hint="留空使用 ~/.cache/magpie/models" initialValue={values.magpieModelsDir} onChangeText={(magpieModelsDir) => save({ ...values, magpieModelsDir })} />
        <SettingsAction label="手动同步" actionLabel="立即同步" onPress={() => { void runSync(); }} disabled={settings.saving} />
      </SettingsCard>
    </SettingsSection>
    <Text style={{ color: theme.colors.foregroundMuted, marginTop: 16 }}>{statusText || (values.lastSync ? "最近同步：" + values.lastSync : "尚未同步")}</Text>
    {values.lastResult ? <Text style={{ color: theme.colors.foregroundMuted, marginTop: 8 }}>新增 {values.lastResult.added}，已存在 {values.lastResult.existing}，跳过 {values.lastResult.skipped}</Text> : null}
  </View>;
}
