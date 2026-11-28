/**
 * Floating multi-page Display & Filter popover matching Paseo's native
 * `SidebarDisplayPreferencesMenu` (`packages/app/src/components/sidebar/display-preferences/menu.tsx`),
 * extended with Company + Project visibility checkboxes.
 */
import { useEffect, useMemo, useState } from "react";
import { Image, Modal as RNModal, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import type { PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { Icon, Modal, ScrollView } from "@getpaseo/plugin/client/ui";
import { compareGroups, compareProjectsByOrder } from "../shared/grouping";
import type {
  ChecksDisplay,
  SidebarConfig,
  SidebarDeviceState,
  SortBy,
  StatusFilter,
  TitleSource,
} from "../shared/settings";
import { PASEO_FONT_SIZE, PASEO_UI_FONT_FAMILY } from "./paseo-tokens";

type MenuPageId = "root" | "sort" | "title" | "show" | "checks" | "projects" | "status";

export interface FilterableProject {
  id: string;
  name: string;
  group: string;
  iconUri?: string;
}

const MENU_WIDTH = 244;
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
  attention: "Unread",
  running: "Running",
  failed: "Failed",
  pinned: "Pinned",
};

function MenuHoverRow({
  onPress,
  colors,
  style,
  children,
}: {
  onPress: () => void;
  colors: PluginSidebarViewProps["theme"]["colors"];
  style?: object;
  children: React.ReactNode;
}) {
  const [hovered, setHovered] = useState(false);
  return (
    <View onPointerEnter={() => setHovered(true)} onPointerLeave={() => setHovered(false)}>
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [
          styles.menuRow,
          style,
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

function CheckboxIndicator({
  state,
  colors,
}: {
  state: "checked" | "indeterminate" | "unchecked";
  colors: PluginSidebarViewProps["theme"]["colors"];
}) {
  const filled = state !== "unchecked";
  return (
    <View
      style={[
        styles.checkbox,
        {
          borderColor: filled ? colors.foreground : colors.border,
          backgroundColor: filled ? colors.foreground : "transparent",
        },
      ]}
    >
      {state === "checked" ? (
        <Icon name="Check" size={10} color={colors.surface0} />
      ) : state === "indeterminate" ? (
        <Icon name="Minus" size={10} color={colors.surface0} />
      ) : null}
    </View>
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
  const [hovered, setHovered] = useState(false);
  return (
    <View style={[styles.pageHeader, { borderBottomColor: colors.border }]}>
      <View onPointerEnter={() => setHovered(true)} onPointerLeave={() => setHovered(false)}>
        <Pressable
          onPress={onBack}
          hitSlop={6}
          style={({ pressed }) => [
            styles.backBtn,
            hovered && { opacity: 0.85 },
            pressed && { opacity: 0.6 },
          ]}
        >
          <Icon name="ChevronLeft" size={14} color={colors.foregroundMuted} />
          <Text style={[styles.pageTitle, { color: colors.foreground }]}>{title}</Text>
        </Pressable>
      </View>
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

  const groupedProjects = useMemo(() => {
    const byGroup = new Map<string, FilterableProject[]>();
    for (const p of projects) {
      const arr = byGroup.get(p.group) ?? [];
      arr.push(p);
      byGroup.set(p.group, arr);
    }
    return [...byGroup.keys()]
      .sort((a, b) => compareGroups(a, b, config.groupOrder))
      .map((group) => ({
        group,
        items: (byGroup.get(group) ?? []).sort((a, b) =>
          compareProjectsByOrder(
            { id: a.id, shortName: a.name },
            { id: b.id, shortName: b.name },
            config.projectOrder[group],
          ),
        ),
      }));
  }, [projects, config.groupOrder, config.projectOrder]);

  if (!open) return null;

  // Single unified visibility model: a project is checked/visible iff it is NOT in effectiveHidden.
  const effectiveHidden = new Set<string>(deviceState.hiddenProjects);
  if (deviceState.filteredProjects.length > 0) {
    const allowed = new Set(deviceState.filteredProjects);
    for (const p of projects) {
      if (!allowed.has(p.id)) effectiveHidden.add(p.id);
    }
  }

  const totalCount = projects.length;
  const visibleCount = projects.filter((p) => !effectiveHidden.has(p.id)).length;
  const hasProjectFilter = visibleCount < totalCount;
  const allProjectsState: "checked" | "indeterminate" | "unchecked" =
    visibleCount === totalCount
      ? "checked"
      : visibleCount === 0
        ? "unchecked"
        : "indeterminate";

  const applyHiddenSet = (nextHidden: Set<string>) => {
    onUpdateDevice({
      hiddenProjects: [...nextHidden],
      filteredProjects: [],
    });
  };

  const toggleAllProjects = () => {
    if (visibleCount < totalCount) {
      applyHiddenSet(new Set());
    } else {
      applyHiddenSet(new Set(projects.map((p) => p.id)));
    }
  };

  const toggleProjectVisibility = (projectId: string) => {
    const next = new Set(effectiveHidden);
    if (next.has(projectId)) next.delete(projectId);
    else next.add(projectId);
    applyHiddenSet(next);
  };

  const toggleCompanyVisibility = (companyProjects: readonly FilterableProject[]) => {
    const next = new Set(effectiveHidden);
    const anyVisible = companyProjects.some((p) => !next.has(p.id));
    if (anyVisible) {
      for (const p of companyProjects) next.add(p.id);
    } else {
      for (const p of companyProjects) next.delete(p.id);
    }
    applyHiddenSet(next);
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
      const toggleTrailing = (choice: "timestamp" | "diff") => {
        onUpdateDevice({
          trailing: deviceState.trailing === choice ? "none" : choice,
          showDiff: false,
        });
      };

      return (
        <View>
          <PageHeader title="Show on rows" onBack={() => setPage("root")} colors={colors} />
          <CheckOptionRow
            label="Branch"
            icon="GitBranch"
            selected={deviceState.showBranch}
            onPress={() => onUpdateDevice({ showBranch: !deviceState.showBranch })}
            colors={colors}
          />
          <CheckOptionRow
            label="Pull request"
            icon="GitPullRequest"
            selected={deviceState.showPullRequest}
            onPress={() => onUpdateDevice({ showPullRequest: !deviceState.showPullRequest })}
            colors={colors}
          />
          <CheckOptionRow
            label="Labels"
            icon="Tag"
            selected={deviceState.showLabels}
            onPress={() => onUpdateDevice({ showLabels: !deviceState.showLabels })}
            colors={colors}
          />
          <SubTriggerRow
            label="Checks"
            value={CHECKS_LABELS[deviceState.checksDisplay]}
            onPress={() => setPage("checks")}
            colors={colors}
          />
          <View style={[styles.separator, { backgroundColor: colors.border }]} />
          <CheckOptionRow
            label="Timestamp"
            icon="Clock"
            selected={deviceState.trailing === "timestamp"}
            onPress={() => toggleTrailing("timestamp")}
            colors={colors}
          />
          <CheckOptionRow
            label="Diff stats"
            icon="Diff"
            selected={deviceState.trailing === "diff"}
            onPress={() => toggleTrailing("diff")}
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
            label="Background workspaces"
            icon="Layers"
            selected={deviceState.showBackground}
            onPress={() => onUpdateDevice({ showBackground: !deviceState.showBackground })}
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
          {(["all", "active", "needs_input", "attention", "running", "failed", "pinned"] as const).map(
            (id) => (
              <CheckOptionRow
                key={id}
                label={STATUS_LABELS[id]}
                selected={deviceState.statusFilter === id}
                onPress={() => onUpdateDevice({ statusFilter: id })}
                colors={colors}
              />
            ),
          )}
        </View>
      );
    }

    if (page === "projects") {
      return (
        <View>
          <PageHeader title="Projects" onBack={() => setPage("root")} colors={colors} />
          <MenuHoverRow onPress={toggleAllProjects} colors={colors}>
            <View style={styles.rowLeft}>
              <Text style={[styles.rowLabel, { color: colors.foreground, fontWeight: "500" }]}>
                All projects
              </Text>
            </View>
            <View style={styles.rowRight}>
              <Text style={[styles.countHint, { color: colors.foregroundMuted }]}>
                {visibleCount}/{totalCount}
              </Text>
              <CheckboxIndicator state={allProjectsState} colors={colors} />
            </View>
          </MenuHoverRow>
          <View style={[styles.separator, { backgroundColor: colors.border }]} />
          <ScrollView style={styles.projectScroll}>
            {groupedProjects.map(({ group, items }, idx) => {
              const groupVisible = items.filter((p) => !effectiveHidden.has(p.id)).length;
              const groupState: "checked" | "indeterminate" | "unchecked" =
                groupVisible === items.length
                  ? "checked"
                  : groupVisible === 0
                    ? "unchecked"
                    : "indeterminate";

              return (
                <View key={group}>
                  {idx > 0 ? (
                    <View style={[styles.groupDivider, { backgroundColor: colors.border }]} />
                  ) : null}
                  <MenuHoverRow
                    onPress={() => toggleCompanyVisibility(items)}
                    colors={colors}
                    style={styles.companyFilterRow}
                  >
                    <View style={styles.rowLeft}>
                      <Text
                        style={[
                          styles.companyFilterTitle,
                          {
                            color:
                              groupState === "unchecked"
                                ? colors.foregroundMuted
                                : colors.foreground,
                          },
                        ]}
                        numberOfLines={1}
                      >
                        {group}
                      </Text>
                    </View>
                    <View style={styles.rowRight}>
                      <Text style={[styles.countHint, { color: colors.foregroundMuted }]}>
                        {groupVisible}/{items.length}
                      </Text>
                      <CheckboxIndicator state={groupState} colors={colors} />
                    </View>
                  </MenuHoverRow>

                  {items.map((p) => {
                    const isVisible = !effectiveHidden.has(p.id);
                    return (
                      <MenuHoverRow
                        key={p.id}
                        onPress={() => toggleProjectVisibility(p.id)}
                        colors={colors}
                        style={styles.projectFilterRow}
                      >
                        <View style={styles.rowLeft}>
                          {p.iconUri ? (
                            <Image
                              source={{ uri: p.iconUri }}
                              style={[styles.projIcon, !isVisible && { opacity: 0.45 }]}
                              resizeMode="contain"
                            />
                          ) : (
                            <Icon
                              name="Folder"
                              size={13}
                              color={colors.foregroundMuted}
                            />
                          )}
                          <Text
                            style={[
                              styles.rowLabel,
                              { color: isVisible ? colors.foreground : colors.foregroundMuted },
                            ]}
                            numberOfLines={1}
                          >
                            {p.name}
                          </Text>
                        </View>
                        <CheckboxIndicator
                          state={isVisible ? "checked" : "unchecked"}
                          colors={colors}
                        />
                      </MenuHoverRow>
                    );
                  })}
                </View>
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
            value={hasProjectFilter ? `${visibleCount}/${totalCount}` : undefined}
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
  const top = Math.max(VIEWPORT_PAD, Math.min(rawY, vh - 380));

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
    fontFamily: PASEO_UI_FONT_FAMILY,
    fontSize: 13,
    fontWeight: "600",
  },
  menuRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 8,
    paddingVertical: 6.5,
    borderRadius: 6,
    gap: 8,
  },
  companyFilterRow: {
    paddingVertical: 6,
  },
  companyFilterTitle: {
    fontFamily: PASEO_UI_FONT_FAMILY,
    fontSize: 13,
    fontWeight: "600",
    flexShrink: 1,
  },
  projectFilterRow: {
    paddingLeft: 16,
    paddingVertical: 5.5,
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
    gap: 6,
    flexShrink: 0,
  },
  rowLabel: {
    fontFamily: PASEO_UI_FONT_FAMILY,
    fontSize: 13,
    fontWeight: "400",
    flexShrink: 1,
  },
  rowValue: {
    fontFamily: PASEO_UI_FONT_FAMILY,
    fontSize: PASEO_FONT_SIZE.sm,
    maxWidth: 96,
  },
  countHint: {
    fontFamily: PASEO_UI_FONT_FAMILY,
    fontSize: 11,
    fontVariant: ["tabular-nums"],
  },
  checkbox: {
    width: 14,
    height: 14,
    borderRadius: 3.5,
    borderWidth: 1.25,
    alignItems: "center",
    justifyContent: "center",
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
  groupDivider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: 3,
    marginHorizontal: 8,
    opacity: 0.6,
  },
  projectScroll: {
    maxHeight: 320,
  },
  projIcon: {
    width: 14,
    height: 14,
    borderRadius: 3,
  },
});
