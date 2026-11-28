import type { PluginClientContext } from "@getpaseo/plugin/client";
import { GroupedSidebarView } from "./client/grouped-sidebar";
import { GroupedSidebarSettingsScreen } from "./client/settings-screen";

export default function contribute(client: PluginClientContext) {
  const removeView = client.addSidebarView({
    id: "grouped-sidebar",
    title: "Grouped by Company",
    description: "Collapsible company/group accordions with automatic folder and prefix grouping.",
    Component: GroupedSidebarView,
  });

  const removeSettings = client.addSettingsScreen({
    id: "grouped-sidebar-settings",
    title: "Grouped Sidebar",
    icon: "FolderTree",
    Component: GroupedSidebarSettingsScreen,
  });

  return () => {
    removeView();
    removeSettings();
  };
}
