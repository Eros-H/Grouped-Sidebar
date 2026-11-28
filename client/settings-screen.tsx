import { useState } from "react";
import { Text, View } from "react-native";
import { useSettings, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import {
  ScrollView,
  SettingsAction,
  SettingsCard,
  SettingsInput,
  SettingsSection,
  SettingsSwitch,
  useToast,
} from "@getpaseo/plugin/client/ui";
import {
  DEFAULT_SIDEBAR_CONFIG,
  sidebarConfigSettings,
  type SidebarConfig,
} from "../shared/settings";

export function GroupedSidebarSettingsScreen({ theme }: PluginSurfaceProps) {
  const settings = useSettings(sidebarConfigSettings);
  const toast = useToast();
  const colors = theme.colors;

  const current: SidebarConfig =
    settings.status === "ready" ? settings.values : DEFAULT_SIDEBAR_CONFIG;

  const [orderText, setOrderText] = useState<string | null>(null);
  const [defaultGroupText, setDefaultGroupText] = useState<string | null>(null);

  const savePatch = async (patch: Partial<SidebarConfig>) => {
    if (settings.status !== "ready") return;
    const ok = await settings.save({ ...settings.values, ...patch }, settings.revision);
    if (ok) toast.show("Saved Grouped Sidebar settings", { variant: "success" });
    else toast.error("Could not save settings");
  };

  if (settings.status === "loading") {
    return (
      <View style={{ padding: 20 }}>
        <Text style={{ color: colors.foregroundMuted }}>Loading settings…</Text>
      </View>
    );
  }

  const displayedOrder = orderText ?? current.groupOrder.join(", ");
  const displayedDefault = defaultGroupText ?? current.defaultGroup;

  return (
    <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
      <SettingsSection title="Display">
        <SettingsCard>
          <SettingsSwitch
            label="Strip company prefix inside accordions"
            hint='Hides redundant prefixes like "Bioflore · " when the project is inside the Bioflore accordion.'
            value={current.stripGroupPrefix}
            onValueChange={(value) => void savePatch({ stripGroupPrefix: value })}
          />
          <SettingsSwitch
            label="Show empty projects"
            hint="Display projects that currently have no open workspaces."
            value={current.showEmptyProjects}
            onValueChange={(value) => void savePatch({ showEmptyProjects: value })}
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title="Grouping & Order">
        <SettingsCard>
          <SettingsInput
            label="Accordion order"
            hint="Comma-separated list of company/group names shown first; unlisted groups follow alphabetically."
            initialValue={displayedOrder}
            onChangeText={setOrderText}
          />
          <SettingsInput
            label="Default group"
            hint="Accordion used for projects without a company folder or prefix."
            initialValue={displayedDefault}
            onChangeText={setDefaultGroupText}
          />
          <SettingsAction
            label="Apply group order & default"
            hint="Saves your custom accordion ordering across all connected devices."
            actionLabel="Save"
            onPress={() => {
              const groupOrder = (orderText ?? current.groupOrder.join(", "))
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean);
              const defaultGroup = (defaultGroupText ?? current.defaultGroup).trim() || "Personal";
              void savePatch({ groupOrder, defaultGroup });
            }}
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title="Reset">
        <SettingsCard>
          <SettingsAction
            label="Restore defaults"
            hint="Resets accordion order and display options to defaults."
            actionLabel="Reset"
            onPress={async () => {
              const ok = await settings.reset();
              if (ok) {
                setOrderText(null);
                setDefaultGroupText(null);
                toast.show("Settings reset", { variant: "info" });
              }
            }}
          />
        </SettingsCard>
      </SettingsSection>
    </ScrollView>
  );
}
