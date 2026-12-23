import type { PluginClientContext } from "@getpaseo/plugin/client";
import { SettingsScreen } from "./client/settings-screen";
import { syncRpc } from "./shared/rpc";

export default function contribute(client: PluginClientContext) {
  client.addSettingsScreen({ id: "settings", title: "模型同步", icon: "RefreshCw", Component: SettingsScreen });
  client.addCommandCenterItem({
    id: "sync-magpie-models",
    title: "立即同步 Magpie Claude 模型",
    icon: "RefreshCw",
    context: "global",
    onSelect: async ({ rpc }) => {
      await rpc(syncRpc, { force: true });
    },
  });
  return () => {};
}
