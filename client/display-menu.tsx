/**
 * Floating multi-page Display & Filter popover matching Paseo's native
 * `SidebarDisplayPreferencesMenu` (`packages/app/src/components/sidebar/display-preferences/menu.tsx`).
 */
import { useEffect, useState } from "react";
import { Image, Modal as RNModal, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import type { PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { Icon, Modal, ScrollView } from "@getpaseo/plugin/client/ui";
import type {
  ChecksDisplay,
  SidebarConfig,
  SidebarDeviceState,
  SortBy,
  StatusFilter,
  TitleSource,
} from "../shared/settings";

type MenuPageId = "root" | "sort" | "title" | "show" | "checks" | "projects" | "status";

export interface FilterableProject {
  id: string;
  name: string;
  group: string;
  iconUri?: string;
}

const MENU_WIDTH = 232;
const VIEWPORT_PAD = 8;

const SORT_LABELS: Record<SortBy, string> = {
  recent: "Last prompt",
  created: "Created",
  name: "Name",
};

const TITLE_LABELS: Record<TitleSource, string> = {
  title: "Title",
  branch: "Branch",
};

const CHECKS_LABELS: Record<ChecksDisplay, string> = {
  iconAndText: "Icon & text",
  icon: "Icon only",
  none: "Hidden",
};

const STATUS_LABELS: Record<StatusFilter, string> = {
  all: "All",
  active: "Active",
  needs_input: "Needs input",
  running: "Running",
  failed: "Failed",
  pinned: "Pinned",
};

function MenuHoverRow({
  onPress,
  colors,
  children,
}: {
  onPress: () => void;
  colors: PluginSidebarViewProps["theme"]["colors"];
  children: React.ReactNode;
}) {
  const [hovered, setHovered] = useState(false);
  return (
    <View onPointerEnter={() => setHovered(true)} onPointerLeave={() => setHovered(false)}>
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [
          styles.menuRow,
          (hovered || pressed) && { backgroundColor: colors.surface2 },
        ]}
      >
        {children}
      </Pressable>
    </View>
  );
}

function SubTriggerRow({
  label,
  value,
  indicator,
  onPress,
  colors,
}: {
  label: string;
  value?: string;
  indicator?: boolean;
  onPress: () => void;
  colors: PluginSidebarViewProps["theme"]["colors"];
}) {
  return (
    <MenuHoverRow onPress={onPress} colors={colors}>
      <View style={styles.rowLeft}>
        <Text style={[styles.rowLabel, { color: colors.foreground }]} numberOfLines={1}>
          {label}
        </Text>
        {indicator ? <View style={[styles.indicatorDot, { backgroundColor: colors.accent }]} /> : null}
      </View>
      <View style={styles.rowRight}>
        {value ? (
          <Text style={[styles.rowValue, { color: colors.foregroundMuted }]} numberOfLines={1}>
            {value}
          </Text>
        ) : null}
        <Icon name="ChevronRight" size={13} color={colors.foregroundMuted} />
      </View>
    </MenuHoverRow>
  );
}

function CheckOptionRow({
  label,
  icon,
  selected,
  onPress,
  colors,
}: {
  label: string;
  icon?: string;
  selected: boolean;
  onPress: () => void;
  colors: PluginSidebarViewProps["theme"]["colors"];
}) {
  return (
    <MenuHoverRow onPress={onPress} colors={colors}>
      <View style={styles.rowLeft}>
        {icon ? <Icon name={icon} size={14} color={colors.foregroundMuted} /> : null}
        <Text style={[styles.rowLabel, { color: colors.foreground }]} numberOfLines={1}>
          {label}
        </Text>
      </View>
      {selected ? <Icon name="Check" size={14} color={colors.foreground} /> : null}
    </MenuHoverRow>
  );
}

function PageHeader({
  title,
  onBack,
  colors,
}: {
  title: string;
  onBack: () => void;
  colors: PluginSidebarViewProps["theme"]["colors"];
}) {
  return (
    <View style={[styles.pageHeader, { borderBottomColor: colors.border }]}>
      <Pressable
        onPress={onBack}
        hitSlop={6}
        style={({ pressed }) => [styles.backBtn, pressed && { opacity: 0.6 }]}
      >
        <Icon name="ChevronLeft" size={14} color={colors.foregroundMuted} />
        <Text style={[styles.pageTitle, { color: colors.foreground }]}>{title}</Text>
      </Pressable>
    </View>
  );
}

export function DisplayPreferencesPopover({
  open,
  anchor,
  compact,
  onClose,
  config,
  deviceState,
  projects,
  onUpdateDevice,
  onUpdateConfig,
  onResetFilters,
  hasActiveFilters,
  theme,
}: {
  open: boolean;
  anchor: { x: number; y: number } | null;
  compact: boolean;
  onClose: () => void;
  config: SidebarConfig;
  deviceState: SidebarDeviceState;
  projects: readonly FilterableProject[];
  onUpdateDevice: (patch: Partial<SidebarDeviceState>) => void;
  onUpdateConfig: (patch: Partial<SidebarConfig>) => void;
  onResetFilters: () => void;
  hasActiveFilters: boolean;
  theme: PluginSidebarViewProps["theme"];
}) {
  const colors = theme.colors;
  const [page, setPage] = useState<MenuPageId>("root");

  useEffect(() => {
    if (!open) setPage("root");
  }, [open]);

  useEffect(() => {
    if (!open || Platform.OS !== "web" || compact) return;
    const target = globalThis as unknown as {
      addEventListener?: (type: string, fn: (e: { key?: string }) => void) => void;
      removeEventListener?: (type: string, fn: (e: { key?: string }) => void) => void;
    };
    const onKey = (e: { key?: string }) => {
      if (e.key === "Escape") onClose();
    };
    target.addEventListener?.("keydown", onKey);
    target.addEventListener?.("resize", onClose);
    target.addEventListener?.("blur", onClose);
    return () => {
      target.removeEventListener?.("keydown", onKey);
      target.removeEventListener?.("resize", onClose);
      target.removeEventListener?.("blur", onClose);
    };
  }, [open, compact, onClose]);

  if (!open) return null;

  const filteredSet = new Set(deviceState.filteredProjects);
  const hiddenSet = new Set(deviceState.hiddenProjects);
  const hasProjectFilter = filteredSet.size > 0 || hiddenSet.size > 0;

  const toggleProjectFilter = (projectId: string) => {
    // Unhide if hidden, otherwise toggle inclusion in filteredProjects
    if (hiddenSet.has(projectId)) {
      const nextHidden = [...hiddenSet].filter((id) => id !== projectId);
      onUpdateDevice({ hiddenProjects: nextHidden });
      return;
    }
    const next = new Set(filteredSet);
    if (next.has(projectId)) next.delete(projectId);
    else next.add(projectId);
    onUpdateDevice({ filteredProjects: [...next] });
  };

  const renderContent = () => {
    if (page === "sort") {
      return (
        <View>
          <PageHeader title="Sort" onBack={() => setPage("root")} colors={colors} />
          {(["recent", "created", "name"] as const).map((id) => (
            <CheckOptionRow
              key={id}
              label={SORT_LABELS[id]}
              selected={deviceState.sortBy === id}
              onPress={() => onUpdateDevice({ sortBy: id })}
              colors={colors}
            />
          ))}
        </View>
      );
    }

    if (page === "title") {
      return (
        <View>
          <PageHeader title="Workspace title" onBack={() => setPage("root")} colors={colors} />
          <CheckOptionRow
            label="Title"
            icon="Type"
            selected={deviceState.titleSource === "title"}
            onPress={() => onUpdateDevice({ titleSource: "title" })}
            colors={colors}
          />
          <CheckOptionRow
            label="Branch"
            icon="GitBranch"
            selected={deviceState.titleSource === "branch"}
            onPress={() => onUpdateDevice({ titleSource: "branch" })}
            colors={colors}
          />
        </View>
      );
    }

    if (page === "show") {
      return (
        <View>
          <PageHeader title="Show on rows" onBack={() => setPage("root")} colors={colors} />
          <CheckOptionRow
            label="Pull request"
            icon="GitPullRequest"
            selected={deviceState.showPullRequest}
            onPress={() => onUpdateDevice({ showPullRequest: !deviceState.showPullRequest })}
            colors={colors}
          />
          <CheckOptionRow
            label="Diff stats"
            icon="Diff"
            selected={deviceState.showDiff}
            onPress={() => onUpdateDevice({ showDiff: !deviceState.showDiff })}
            colors={colors}
          />
          <View style={[styles.separator, { backgroundColor: colors.border }]} />
          <SubTriggerRow
            label="Checks"
            value={CHECKS_LABELS[deviceState.checksDisplay]}
            onPress={() => setPage("checks")}
            colors={colors}
          />
          <View style={[styles.separator, { backgroundColor: colors.border }]} />
          <CheckOptionRow
            label="Empty projects"
            icon="Folder"
            selected={config.showEmptyProjects}
            onPress={() => onUpdateConfig({ showEmptyProjects: !config.showEmptyProjects })}
            colors={colors}
          />
          <CheckOptionRow
            label="Strip company prefix"
            icon="Scissors"
            selected={config.stripGroupPrefix}
            onPress={() => onUpdateConfig({ stripGroupPrefix: !config.stripGroupPrefix })}
            colors={colors}
          />
        </View>
      );
    }

    if (page === "checks") {
      return (
        <View>
          <PageHeader title="Checks" onBack={() => setPage("show")} colors={colors} />
          <CheckOptionRow
            label="Icon & text"
            icon="Captions"
            selected={deviceState.checksDisplay === "iconAndText"}
            onPress={() => onUpdateDevice({ checksDisplay: "iconAndText" })}
            colors={colors}
          />
          <CheckOptionRow
            label="Icon only"
            icon="CircleCheck"
            selected={deviceState.checksDisplay === "icon"}
            onPress={() => onUpdateDevice({ checksDisplay: "icon" })}
            colors={colors}
          />
          <CheckOptionRow
            label="Hidden"
            icon="EyeOff"
            selected={deviceState.checksDisplay === "none"}
            onPress={() => onUpdateDevice({ checksDisplay: "none" })}
            colors={colors}
          />
        </View>
      );
    }

    if (page === "status") {
      return (
        <View>
          <PageHeader title="Status" onBack={() => setPage("root")} colors={colors} />
          {(["all", "active", "needs_input", "running", "failed", "pinned"] as const).map((id) => (
            <CheckOptionRow
              key={id}
              label={STATUS_LABELS[id]}
              selected={deviceState.statusFilter === id}
              onPress={() => onUpdateDevice({ statusFilter: id })}
              colors={colors}
            />
          ))}
        </View>
      );
    }

    if (page === "projects") {
      return (
        <View>
          <PageHeader title="Projects" onBack={() => setPage("root")} colors={colors} />
          <CheckOptionRow
            label="All projects"
            selected={!hasProjectFilter}
            onPress={() => onUpdateDevice({ filteredProjects: [], hiddenProjects: [] })}
            colors={colors}
          />
          <View style={[styles.separator, { backgroundColor: colors.border }]} />
          <ScrollView style={styles.projectScroll}>
            {projects.map((p) => {
              const isHidden = hiddenSet.has(p.id);
              const isSelected = !isHidden && (filteredSet.size === 0 ? false : filteredSet.has(p.id));
              return (
                <MenuHoverRow key={p.id} onPress={() => toggleProjectFilter(p.id)} colors={colors}>
                  <View style={styles.rowLeft}>
                    {p.iconUri ? (
                      <Image source={{ uri: p.iconUri }} style={styles.projIcon} resizeMode="contain" />
                    ) : (
                      <Icon name="Folder" size={13} color={colors.foregroundMuted} />
                    )}
                    <Text
                      style={[
                        styles.rowLabel,
                        { color: isHidden ? colors.foregroundMuted : colors.foreground },
                      ]}
                      numberOfLines={1}
                    >
                      {p.name}
                    </Text>
                  </View>
                  {isSelected ? (
                    <Icon name="Check" size={14} color={colors.foreground} />
                  ) : isHidden ? (
                    <Icon name="EyeOff" size={12} color={colors.foregroundMuted} />
                  ) : null}
                </MenuHoverRow>
              );
            })}
          </ScrollView>
        </View>
      );
    }

    // Root menu — mirrors Paseo's exact root Display Preferences structure
    return (
      <View>
        <SubTriggerRow
          label="Sort"
          value={SORT_LABELS[deviceState.sortBy]}
          onPress={() => setPage("sort")}
          colors={colors}
        />
        <SubTriggerRow
          label="Title"
          value={TITLE_LABELS[deviceState.titleSource]}
          onPress={() => setPage("title")}
          colors={colors}
        />
        <SubTriggerRow label="Show" onPress={() => setPage("show")} colors={colors} />
        <View style={[styles.separator, { backgroundColor: colors.border }]} />
        {projects.length > 1 ? (
          <SubTriggerRow
            label="Projects"
            indicator={hasProjectFilter}
            onPress={() => setPage("projects")}
            colors={colors}
          />
        ) : null}
        <SubTriggerRow
          label="Status"
          value={deviceState.statusFilter !== "all" ? STATUS_LABELS[deviceState.statusFilter] : undefined}
          indicator={deviceState.statusFilter !== "all"}
          onPress={() => setPage("status")}
          colors={colors}
        />
        {hasActiveFilters ? (
          <>
            <View style={[styles.separator, { backgroundColor: colors.border }]} />
            <MenuHoverRow
              onPress={() => {
                onResetFilters();
                onClose();
              }}
              colors={colors}
            >
              <Text style={[styles.rowLabel, { color: colors.foregroundMuted }]}>Clear filters</Text>
            </MenuHoverRow>
          </>
        ) : null}
      </View>
    );
  };

  if (compact || Platform.OS !== "web") {
    return (
      <Modal title="Display" open={true} onOpenChange={(next) => !next && onClose()}>
        <Modal.Content>{renderContent()}</Modal.Content>
      </Modal>
    );
  }

  const win =
    typeof globalThis !== "undefined"
      ? (globalThis as { innerWidth?: number; innerHeight?: number })
      : {};
  const vw = typeof win.innerWidth === "number" ? win.innerWidth : 1200;
  const vh = typeof win.innerHeight === "number" ? win.innerHeight : 800;
  const rawX = (anchor?.x ?? 220) - MENU_WIDTH + 18;
  const rawY = (anchor?.y ?? 70) + 14;
  const left = Math.max(VIEWPORT_PAD, Math.min(rawX, vw - MENU_WIDTH - VIEWPORT_PAD));
  const top = Math.max(VIEWPORT_PAD, Math.min(rawY, vh - 340));

  return (
    <RNModal visible transparent animationType="none" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View
          style={[
            styles.popover,
            {
              left,
              top,
              backgroundColor: colors.surface1,
              borderColor: colors.border,
            },
          ]}
        >
          {renderContent()}
        </View>
      </View>
    </RNModal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "transparent",
  },
  popover: {
    position: "absolute",
    width: MENU_WIDTH,
    borderRadius: 10,
    borderWidth: 1,
    paddingVertical: 5,
    paddingHorizontal: 4,
    shadowColor: "#000000",
    shadowOpacity: 0.38,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 12,
  },
  pageHeader: {
    paddingBottom: 5,
    marginBottom: 4,
    paddingHorizontal: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingVertical: 3,
  },
  pageTitle: {
    fontSize: 12.5,
    fontWeight: "600",
  },
  menuRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 8,
    paddingVertical: 7,
    borderRadius: 6,
    gap: 8,
  },
  rowLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  rowRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    flexShrink: 0,
  },
  rowLabel: {
    fontSize: 12.5,
    fontWeight: "400",
    flexShrink: 1,
  },
  rowValue: {
    fontSize: 12,
    maxWidth: 96,
  },
  indicatorDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  separator: {
    height: StyleSheet.hairlineWidth,
    marginVertical: 4,
    marginHorizontal: 6,
  },
  projectScroll: {
    maxHeight: 260,
  },
  projIcon: {
    width: 14,
    height: 14,
    borderRadius: 3,
  },
});
