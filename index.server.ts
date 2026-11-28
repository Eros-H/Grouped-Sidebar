import type { PluginServerContext } from "@getpaseo/plugin/server";
import { readProjectIconsRpc } from "./shared/contracts.ts";
import { sidebarConfigSettings } from "./shared/settings.ts";
import { ProjectIconLoader } from "./server/project-icons.ts";

export default function contribute(server: PluginServerContext) {
  server.registerSettings(sidebarConfigSettings);
  const iconLoader = new ProjectIconLoader();

  server.handle(readProjectIconsRpc, async ({ projectIds }) => ({
    icons: await iconLoader.readBatch(projectIds),
  }));

  return () => {
    iconLoader.clear();
  };
}
