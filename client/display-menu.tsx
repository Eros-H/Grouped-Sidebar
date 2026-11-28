/**
 * Paseo-matched Display & Filter cascading flyout menu mirroring:
 * - `packages/app/src/components/ui/menu/menu-surface.tsx` (90ms hover open, 260ms close grace, 5px overlap)
 * - `packages/app/src/components/ui/menu/menu-item.tsx` (14px base text, 32px item height, 4px inset hover chip, subtle trailing ✓)
 * - `packages/app/src/components/sidebar/display-preferences/menu.tsx` (root layout + cascading submenus)
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import {
  avatarColorFor,
  PASEO_FONT_SIZE,
  PASEO_ICON_SIZE,
  PASEO_MENU_ITEM_HEIGHT,
  PASEO_RADIUS,
  PASEO_SPACING,
  PASEO_TITLE_LINE_HEIGHT,
  PASEO_UI_FONT_FAMILY,
} from "./paseo-tokens";

type SubPageId = "sort" | "title" | "show" | "checks" | "projects" | "status";
type SheetPageId = "root" | SubPageId;

export interface FilterableProject {
  id: string;
  name: string;
  group: string;
  iconUri?: string;
}

export interface AnchorRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const ROOT_MENU_WIDTH = 232;
const SUB_MENU_WIDTH = 224;
const PROJECT_SUB_WIDTH = 264;
const SUBMENU_OVERLAP = 5;
const HOVER_OPEN_DELAY_MS = 90;
const HOVER_CLOSE_GRACE_MS = 260;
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

interface DomRectLike {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

function MenuItemRow({
  active = false,
  muted = false,
  onPress,
  onPointerEnter,
  onPointerLeave,
  rowRef,
  colors,
  style,
  children,
}: {
  active?: boolean;
  muted?: boolean;
  onPress: () => void;
  onPointerEnter?: () => void;
  onPointerLeave?: () => void;
  rowRef?: (node: View | null) => void;
  colors: PluginSidebarViewProps["theme"]["colors"];
  style?: object;
  children: React.ReactNode;
}) {
  const [hovered, setHovered] = useState(false);

  return (
    <View
      ref={rowRef}
      onPointerEnter={() => {
        setHovered(true);
        onPointerEnter?.();
      }}
      onPointerLeave={() => {
        setHovered(false);
        onPointerLeave?.();
      }}
    >
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [
          styles.menuItem,
          style,
          (hovered || pressed || active) && { backgroundColor: colors.surface2 },
          muted && styles.itemMuted,
        ]}
      >
        {children}
      </Pressable>
    </View>
  );
}

function MenuSubTriggerRow({
  id,
  label,
  value,
  indicator,
  active,
  onHoverEnter,
  onHoverLeave,
  onPress,
  registerRowRef,
  colors,
}: {
  id: SubPageId;
  label: string;
  value?: string;
  indicator?: boolean;
  active: boolean;
  onHoverEnter?: (id: SubPageId) => void;
  onHoverLeave?: () => void;
  onPress: () => void;
  registerRowRef?: (id: SubPageId, node: View | null) => void;
  colors: PluginSidebarViewProps["theme"]["colors"];
}) {
  return (
    <MenuItemRow
      active={active}
      onPress={onPress}
      onPointerEnter={onHoverEnter ? () => onHoverEnter(id) : undefined}
      onPointerLeave={onHoverLeave}
      rowRef={registerRowRef ? (node) => registerRowRef(id, node) : undefined}
      colors={colors}
    >
      <Text style={[styles.itemText, { color: colors.foreground }]} numberOfLines={1}>
        {label}
      </Text>
      <View style={styles.subTrailing}>
        {value ? (
          <Text style={[styles.subValueText, { color: colors.foregroundMuted }]} numberOfLines={1}>
            {value}
          </Text>
        ) : null}
        {indicator ? (
          <View style={[styles.subIndicatorDot, { backgroundColor: colors.accent }]} />
        ) : null}
        <Icon name="ChevronRight" size={PASEO_ICON_SIZE.sm} color={colors.foregroundMuted} />
      </View>
    </MenuItemRow>
  );
}

function MenuCheckOptionRow({
  label,
  icon,
  selected,
  onPress,
  onPointerEnter,
  colors,
}: {
  label: string;
  icon?: string;
  selected: boolean;
  onPress: () => void;
  onPointerEnter?: () => void;
  colors: PluginSidebarViewProps["theme"]["colors"];
}) {
  return (
    <MenuItemRow onPress={onPress} onPointerEnter={onPointerEnter} colors={colors}>
      {icon ? (
        <View style={styles.leadingSlot}>
          <Icon name={icon} size={PASEO_ICON_SIZE.sm} color={colors.foregroundMuted} />
        </View>
      ) : null}
      <Text style={[styles.itemText, { color: colors.foreground }]} numberOfLines={1}>
        {label}
      </Text>
      <View style={styles.checkSlot}>
        {selected ? (
          <Icon name="Check" size={PASEO_ICON_SIZE.sm} color={colors.foregroundMuted} />
        ) : null}
      </View>
    </MenuItemRow>
  );
}

function ProjectMenuAvatar({ name, iconUri }: { name: string; iconUri?: string }) {
  if (iconUri) {
    return <Image source={{ uri: iconUri }} style={styles.projIconImg} resizeMode="contain" />;
  }
  const initial = (name.trim()[0] ?? "?").toUpperCase();
  return (
    <View style={[styles.projAvatar, { backgroundColor: avatarColorFor(name) }]}>
      <Text style={styles.projAvatarText}>{initial}</Text>
    </View>
  );
}

function SheetHeader({
  title,
  onBack,
  colors,
}: {
  title: string;
  onBack: () => void;
  colors: PluginSidebarViewProps["theme"]["colors"];
}) {
  return (
    <View style={[styles.sheetHeader, { borderBottomColor: colors.border }]}>
      <Pressable onPress={onBack} hitSlop={8} style={styles.sheetBackBtn}>
        <Icon name="ChevronLeft" size={16} color={colors.foregroundMuted} />
        <Text style={[styles.sheetTitle, { color: colors.foreground }]}>{title}</Text>
      </Pressable>
    </View>
  );
}

function getViewport(): { vw: number; vh: number } {
  const win =
    typeof globalThis !== "undefined"
      ? (globalThis as { innerWidth?: number; innerHeight?: number })
      : {};
  return {
    vw: typeof win.innerWidth === "number" ? win.innerWidth : 1200,
    vh: typeof win.innerHeight === "number" ? win.innerHeight : 800,
  };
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
  anchor: AnchorRect | null;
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

  // Compact/mobile uses stacked page navigation; desktop uses cascading flyout submenus.
  const [sheetPage, setSheetPage] = useState<SheetPageId>("root");
  const [activeSub1, setActiveSub1] = useState<SubPageId | null>(null);
  const [activeSub2, setActiveSub2] = useState<SubPageId | null>(null);
  const [sub1Top, setSub1Top] = useState<number>(0);
  const [sub2Top, setSub2Top] = useState<number>(0);

  const rowRefs = useRef<Partial<Record<SubPageId, View | null>>>({});
  const openTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimers = useCallback(() => {
    if (openTimerRef.current !== null) {
      clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current !== null) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!open) {
      clearTimers();
      setSheetPage("root");
      setActiveSub1(null);
      setActiveSub2(null);
    }
  }, [open, clearTimers]);

  useEffect(() => {
    return clearTimers;
  }, [clearTimers]);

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

  const registerRowRef = useCallback((id: SubPageId, node: View | null) => {
    rowRefs.current[id] = node;
  }, []);

  const measureRowTop = useCallback((id: SubPageId, fallback: number): number => {
    const node = rowRefs.current[id] as unknown as {
      getBoundingClientRect?: () => DomRectLike;
    } | null;
    const rect = node?.getBoundingClientRect?.();
    return rect ? rect.top - PASEO_SPACING[1] : fallback;
  }, []);

  const openSub1Now = useCallback(
    (id: SubPageId) => {
      clearTimers();
      setSub1Top(measureRowTop(id, (anchor?.bottom ?? 72) + 6));
      setActiveSub1(id);
      if (id !== "show") setActiveSub2(null);
    },
    [anchor, clearTimers, measureRowTop],
  );

  const openSub2Now = useCallback(
    (id: SubPageId) => {
      clearTimers();
      setSub2Top(measureRowTop(id, sub1Top));
      setActiveSub2(id);
    },
    [clearTimers, measureRowTop, sub1Top],
  );

  const scheduleHoverOpen1 = useCallback(
    (id: SubPageId) => {
      clearTimers();
      openTimerRef.current = setTimeout(() => {
        setSub1Top(measureRowTop(id, (anchor?.bottom ?? 72) + 6));
        setActiveSub1(id);
        if (id !== "show") setActiveSub2(null);
      }, HOVER_OPEN_DELAY_MS);
    },
    [anchor, clearTimers, measureRowTop],
  );

  const scheduleHoverOpen2 = useCallback(
    (id: SubPageId) => {
      clearTimers();
      openTimerRef.current = setTimeout(() => {
        setSub2Top(measureRowTop(id, sub1Top));
        setActiveSub2(id);
      }, HOVER_OPEN_DELAY_MS);
    },
    [clearTimers, measureRowTop, sub1Top],
  );

  const scheduleHoverClose = useCallback(
    (depth: 1 | 2) => {
      if (openTimerRef.current !== null) {
        clearTimeout(openTimerRef.current);
        openTimerRef.current = null;
      }
      if (closeTimerRef.current !== null) clearTimeout(closeTimerRef.current);
      closeTimerRef.current = setTimeout(() => {
        if (depth === 1) {
          setActiveSub1(null);
          setActiveSub2(null);
        } else {
          setActiveSub2(null);
        }
      }, HOVER_CLOSE_GRACE_MS);
    },
    [],
  );

  const cancelHoverClose = useCallback(() => {
    if (closeTimerRef.current !== null) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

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

  const toggleTrailing = (choice: "timestamp" | "diff") => {
    onUpdateDevice({
      trailing: deviceState.trailing === choice ? "none" : choice,
      showDiff: false,
    });
  };

  const renderSubPage = (pageId: SubPageId, isSheet: boolean, maxSurfaceHeight?: number) => {
    if (pageId === "sort") {
      return (
        <View>
          {(["recent", "created", "name"] as const).map((id) => (
            <MenuCheckOptionRow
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

    if (pageId === "title") {
      return (
        <View>
          <MenuCheckOptionRow
            label="Title"
            icon="Type"
            selected={deviceState.titleSource === "title"}
            onPress={() => onUpdateDevice({ titleSource: "title" })}
            colors={colors}
          />
          <MenuCheckOptionRow
            label="Branch"
            icon="GitBranch"
            selected={deviceState.titleSource === "branch"}
            onPress={() => onUpdateDevice({ titleSource: "branch" })}
            colors={colors}
          />
        </View>
      );
    }

    if (pageId === "show") {
      const hoverOtherRow = !isSheet ? () => scheduleHoverClose(2) : undefined;
      return (
        <View>
          <MenuCheckOptionRow
            label="Branch"
            icon="GitBranch"
            selected={deviceState.showBranch}
            onPress={() => onUpdateDevice({ showBranch: !deviceState.showBranch })}
            onPointerEnter={hoverOtherRow}
            colors={colors}
          />
          <MenuCheckOptionRow
            label="Pull request"
            icon="GitPullRequest"
            selected={deviceState.showPullRequest}
            onPress={() => onUpdateDevice({ showPullRequest: !deviceState.showPullRequest })}
            onPointerEnter={hoverOtherRow}
            colors={colors}
          />
          <MenuCheckOptionRow
            label="Labels"
            icon="Tag"
            selected={deviceState.showLabels}
            onPress={() => onUpdateDevice({ showLabels: !deviceState.showLabels })}
            onPointerEnter={hoverOtherRow}
            colors={colors}
          />
          <MenuSubTriggerRow
            id="checks"
            label="Checks"
            value={CHECKS_LABELS[deviceState.checksDisplay]}
            active={!isSheet && activeSub2 === "checks"}
            onHoverEnter={!isSheet ? scheduleHoverOpen2 : undefined}
            onHoverLeave={!isSheet ? () => scheduleHoverClose(2) : undefined}
            registerRowRef={!isSheet ? registerRowRef : undefined}
            onPress={() => (isSheet ? setSheetPage("checks") : openSub2Now("checks"))}
            colors={colors}
          />
          <View style={[styles.separator, { backgroundColor: colors.border }]} />
          <MenuCheckOptionRow
            label="Timestamp"
            icon="Clock"
            selected={deviceState.trailing === "timestamp"}
            onPress={() => toggleTrailing("timestamp")}
            onPointerEnter={hoverOtherRow}
            colors={colors}
          />
          <MenuCheckOptionRow
            label="Diff"
            icon="Diff"
            selected={deviceState.trailing === "diff"}
            onPress={() => toggleTrailing("diff")}
            onPointerEnter={hoverOtherRow}
            colors={colors}
          />
          <View style={[styles.separator, { backgroundColor: colors.border }]} />
          <MenuCheckOptionRow
            label="Empty projects"
            icon="Folder"
            selected={config.showEmptyProjects}
            onPress={() => onUpdateConfig({ showEmptyProjects: !config.showEmptyProjects })}
            onPointerEnter={hoverOtherRow}
            colors={colors}
          />
          <MenuCheckOptionRow
            label="Strip company prefix"
            icon="Scissors"
            selected={config.stripGroupPrefix}
            onPress={() => onUpdateConfig({ stripGroupPrefix: !config.stripGroupPrefix })}
            onPointerEnter={hoverOtherRow}
            colors={colors}
          />
        </View>
      );
    }

    if (pageId === "checks") {
      return (
        <View>
          <MenuCheckOptionRow
            label="Icon & text"
            icon="Captions"
            selected={deviceState.checksDisplay === "iconAndText"}
            onPress={() => onUpdateDevice({ checksDisplay: "iconAndText" })}
            colors={colors}
          />
          <MenuCheckOptionRow
            label="Icon only"
            icon="CircleCheck"
            selected={deviceState.checksDisplay === "icon"}
            onPress={() => onUpdateDevice({ checksDisplay: "icon" })}
            colors={colors}
          />
          <MenuCheckOptionRow
            label="Hidden"
            icon="EyeOff"
            selected={deviceState.checksDisplay === "none"}
            onPress={() => onUpdateDevice({ checksDisplay: "none" })}
            colors={colors}
          />
        </View>
      );
    }

    if (pageId === "status") {
      return (
        <View>
          {(["all", "active", "needs_input", "attention", "running", "failed", "pinned"] as const).map(
            (id) => (
              <MenuCheckOptionRow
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

    // Projects filter — Paseo's subtle trailing checkmarks, real project avatars, and checkable company groups
    // Reserve ~49px for the pinned "All projects" row + separator + surface vertical padding so the
    // ScrollView always terminates cleanly inside the viewport and scrolls smoothly to the last company.
    const { vh } = getViewport();
    const listMaxHeight = isSheet
      ? 380
      : Math.max(140, (maxSurfaceHeight ?? vh - VIEWPORT_PAD * 2) - 52);

    return (
      <View style={styles.projectsPageWrap}>
        <MenuItemRow onPress={toggleAllProjects} colors={colors}>
          <Text style={[styles.itemText, { color: colors.foreground }]} numberOfLines={1}>
            All projects
          </Text>
          <View style={styles.checkSlot}>
            {allProjectsState === "checked" ? (
              <Icon name="Check" size={PASEO_ICON_SIZE.sm} color={colors.foregroundMuted} />
            ) : allProjectsState === "indeterminate" ? (
              <Icon name="Minus" size={PASEO_ICON_SIZE.sm} color={colors.foregroundMuted} />
            ) : null}
          </View>
        </MenuItemRow>

        <View style={[styles.separator, { backgroundColor: colors.border }]} />

        <ScrollView
          style={{ maxHeight: listMaxHeight }}
          contentContainerStyle={styles.projectScrollContent}
          showsVerticalScrollIndicator={false}
        >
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
                  <View style={[styles.separator, { backgroundColor: colors.border }]} />
                ) : null}

                <MenuItemRow
                  onPress={() => toggleCompanyVisibility(items)}
                  muted={groupState === "unchecked"}
                  colors={colors}
                >
                  <Text
                    style={[
                      styles.companyItemText,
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
                  <View style={styles.companyTrailing}>
                    <Text style={[styles.countHint, { color: colors.foregroundMuted }]}>
                      {groupVisible}/{items.length}
                    </Text>
                    <View style={styles.checkSlot}>
                      {groupState === "checked" ? (
                        <Icon
                          name="Check"
                          size={PASEO_ICON_SIZE.sm}
                          color={colors.foregroundMuted}
                        />
                      ) : groupState === "indeterminate" ? (
                        <Icon
                          name="Minus"
                          size={PASEO_ICON_SIZE.sm}
                          color={colors.foregroundMuted}
                        />
                      ) : null}
                    </View>
                  </View>
                </MenuItemRow>

                {items.map((p) => {
                  const isVisible = !effectiveHidden.has(p.id);
                  return (
                    <MenuItemRow
                      key={p.id}
                      onPress={() => toggleProjectVisibility(p.id)}
                      muted={!isVisible}
                      colors={colors}
                      style={styles.projectFilterRow}
                    >
                      <View style={styles.leadingSlot}>
                        <ProjectMenuAvatar name={p.name} iconUri={p.iconUri} />
                      </View>
                      <Text
                        style={[
                          styles.itemText,
                          { color: isVisible ? colors.foreground : colors.foregroundMuted },
                        ]}
                        numberOfLines={1}
                      >
                        {p.name}
                      </Text>
                      <View style={styles.checkSlot}>
                        {isVisible ? (
                          <Icon
                            name="Check"
                            size={PASEO_ICON_SIZE.sm}
                            color={colors.foregroundMuted}
                          />
                        ) : null}
                      </View>
                    </MenuItemRow>
                  );
                })}
              </View>
            );
          })}
        </ScrollView>
      </View>
    );
  };

  const renderRootPage = (isSheet: boolean) => {
    const hoverLeafRow = !isSheet ? () => scheduleHoverClose(1) : undefined;
    return (
      <View>
        <MenuSubTriggerRow
          id="sort"
          label="Sort"
          value={SORT_LABELS[deviceState.sortBy]}
          active={!isSheet && activeSub1 === "sort"}
          onHoverEnter={!isSheet ? scheduleHoverOpen1 : undefined}
          onHoverLeave={!isSheet ? () => scheduleHoverClose(1) : undefined}
          registerRowRef={!isSheet ? registerRowRef : undefined}
          onPress={() => (isSheet ? setSheetPage("sort") : openSub1Now("sort"))}
          colors={colors}
        />
        <MenuSubTriggerRow
          id="title"
          label="Title"
          value={TITLE_LABELS[deviceState.titleSource]}
          active={!isSheet && activeSub1 === "title"}
          onHoverEnter={!isSheet ? scheduleHoverOpen1 : undefined}
          onHoverLeave={!isSheet ? () => scheduleHoverClose(1) : undefined}
          registerRowRef={!isSheet ? registerRowRef : undefined}
          onPress={() => (isSheet ? setSheetPage("title") : openSub1Now("title"))}
          colors={colors}
        />
        <MenuSubTriggerRow
          id="show"
          label="Show"
          active={!isSheet && activeSub1 === "show"}
          onHoverEnter={!isSheet ? scheduleHoverOpen1 : undefined}
          onHoverLeave={!isSheet ? () => scheduleHoverClose(1) : undefined}
          registerRowRef={!isSheet ? registerRowRef : undefined}
          onPress={() => (isSheet ? setSheetPage("show") : openSub1Now("show"))}
          colors={colors}
        />
        <View style={[styles.separator, { backgroundColor: colors.border }]} />
        {projects.length > 1 ? (
          <MenuSubTriggerRow
            id="projects"
            label="Project"
            indicator={hasProjectFilter}
            active={!isSheet && activeSub1 === "projects"}
            onHoverEnter={!isSheet ? scheduleHoverOpen1 : undefined}
            onHoverLeave={!isSheet ? () => scheduleHoverClose(1) : undefined}
            registerRowRef={!isSheet ? registerRowRef : undefined}
            onPress={() => (isSheet ? setSheetPage("projects") : openSub1Now("projects"))}
            colors={colors}
          />
        ) : null}
        <MenuSubTriggerRow
          id="status"
          label="Status"
          value={
            deviceState.statusFilter !== "all" ? STATUS_LABELS[deviceState.statusFilter] : undefined
          }
          indicator={deviceState.statusFilter !== "all"}
          active={!isSheet && activeSub1 === "status"}
          onHoverEnter={!isSheet ? scheduleHoverOpen1 : undefined}
          onHoverLeave={!isSheet ? () => scheduleHoverClose(1) : undefined}
          registerRowRef={!isSheet ? registerRowRef : undefined}
          onPress={() => (isSheet ? setSheetPage("status") : openSub1Now("status"))}
          colors={colors}
        />
        <View style={[styles.separator, { backgroundColor: colors.border }]} />
        <MenuCheckOptionRow
          label="Show background"
          selected={deviceState.showBackground}
          onPress={() => onUpdateDevice({ showBackground: !deviceState.showBackground })}
          onPointerEnter={hoverLeafRow}
          colors={colors}
        />
        {hasActiveFilters ? (
          <>
            <View style={[styles.separator, { backgroundColor: colors.border }]} />
            <MenuItemRow
              onPress={() => {
                onResetFilters();
                onClose();
              }}
              onPointerEnter={hoverLeafRow}
              colors={colors}
            >
              <Text style={[styles.itemText, { color: colors.foregroundMuted }]}>Clear filters</Text>
            </MenuItemRow>
          </>
        ) : null}
      </View>
    );
  };

  if (compact || Platform.OS !== "web") {
    const pageTitle: Record<SheetPageId, string> = {
      root: "Display",
      sort: "Sort",
      title: "Title",
      show: "Show",
      checks: "Checks",
      projects: "Project",
      status: "Status",
    };

    return (
      <Modal title="Display" open={true} onOpenChange={(next) => !next && onClose()}>
        <Modal.Content>
          {sheetPage === "root" ? (
            renderRootPage(true)
          ) : (
            <View>
              <SheetHeader
                title={pageTitle[sheetPage]}
                onBack={() => setSheetPage(sheetPage === "checks" ? "show" : "root")}
                colors={colors}
              />
              {renderSubPage(sheetPage, true)}
            </View>
          )}
        </Modal.Content>
      </Modal>
    );
  }

  // Desktop cascading flyout layout (matches Paseo's `MenuSurface`)
  const { vw, vh } = getViewport();
  const rootRawLeft = (anchor?.right ?? 260) - ROOT_MENU_WIDTH;
  const rootLeft = Math.max(VIEWPORT_PAD, Math.min(rootRawLeft, vw - ROOT_MENU_WIDTH - VIEWPORT_PAD));
  const rootTop = Math.max(VIEWPORT_PAD, Math.min((anchor?.bottom ?? 64) + 6, vh - 300));

  const sub1Width = activeSub1 === "projects" ? PROJECT_SUB_WIDTH : SUB_MENU_WIDTH;
  const sub1RightCandidate = rootLeft + ROOT_MENU_WIDTH - SUBMENU_OVERLAP;
  const sub1Left =
    sub1RightCandidate + sub1Width + VIEWPORT_PAD <= vw
      ? sub1RightCandidate
      : Math.max(VIEWPORT_PAD, rootLeft - sub1Width + SUBMENU_OVERLAP);
  const sub1MaxSurfaceHeight = Math.max(220, vh - VIEWPORT_PAD * 2);
  const sub1DesiredHeight =
    activeSub1 === "projects" ? Math.min(sub1MaxSurfaceHeight, 620) : 280;
  const clampedSub1Top = Math.max(
    VIEWPORT_PAD,
    Math.min(sub1Top || rootTop, vh - sub1DesiredHeight - VIEWPORT_PAD),
  );
  const sub1AvailableHeight = Math.max(180, vh - clampedSub1Top - VIEWPORT_PAD);

  const sub2RightCandidate = sub1Left + sub1Width - SUBMENU_OVERLAP;
  const sub2Left =
    sub2RightCandidate + SUB_MENU_WIDTH + VIEWPORT_PAD <= vw
      ? sub2RightCandidate
      : Math.max(VIEWPORT_PAD, sub1Left - SUB_MENU_WIDTH + SUBMENU_OVERLAP);
  const clampedSub2Top = Math.max(
    VIEWPORT_PAD,
    Math.min(sub2Top || clampedSub1Top, vh - 150),
  );

  return (
    <RNModal visible transparent animationType="none" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />

        {/* Root MenuSurface */}
        <View
          onPointerEnter={cancelHoverClose}
          style={[
            styles.surface,
            {
              width: ROOT_MENU_WIDTH,
              left: rootLeft,
              top: rootTop,
              backgroundColor: colors.surface1,
              borderColor: colors.border,
            },
          ]}
        >
          {renderRootPage(false)}
        </View>

        {/* Level 1 cascading flyout */}
        {activeSub1 ? (
          <View
            onPointerEnter={cancelHoverClose}
            onPointerLeave={() => scheduleHoverClose(1)}
            style={[
              styles.surface,
              {
                width: sub1Width,
                left: sub1Left,
                top: clampedSub1Top,
                maxHeight: sub1AvailableHeight,
                backgroundColor: colors.surface1,
                borderColor: colors.border,
              },
            ]}
          >
            {renderSubPage(activeSub1, false, sub1AvailableHeight)}
          </View>
        ) : null}

        {/* Level 2 cascading flyout (Show -> Checks) */}
        {activeSub1 === "show" && activeSub2 ? (
          <View
            onPointerEnter={cancelHoverClose}
            onPointerLeave={() => scheduleHoverClose(2)}
            style={[
              styles.surface,
              {
                width: SUB_MENU_WIDTH,
                left: sub2Left,
                top: clampedSub2Top,
                backgroundColor: colors.surface1,
                borderColor: colors.border,
              },
            ]}
          >
            {renderSubPage(activeSub2, false, vh - clampedSub2Top - VIEWPORT_PAD)}
          </View>
        ) : null}
      </View>
    </RNModal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "transparent",
  },
  // Exact Paseo `MenuSurface` tokens (`packages/app/src/components/ui/menu/menu-overlay.tsx`)
  surface: {
    position: "absolute",
    borderRadius: PASEO_RADIUS.lg,
    borderWidth: 1,
    paddingVertical: PASEO_SPACING[1],
    shadowColor: "#000000",
    shadowOpacity: 0.25,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 10,
    overflow: "hidden",
  },
  projectsPageWrap: {
    flexShrink: 1,
    minHeight: 0,
  },
  projectScrollContent: {
    paddingBottom: PASEO_SPACING[1],
  },
  // Exact Paseo `MenuItem` tokens (`packages/app/src/components/ui/menu/menu-item.tsx`)
  menuItem: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: PASEO_MENU_ITEM_HEIGHT,
    gap: PASEO_SPACING[2],
    marginHorizontal: PASEO_SPACING[1],
    paddingHorizontal: PASEO_SPACING[2],
    paddingVertical: PASEO_SPACING[1],
    borderRadius: PASEO_RADIUS.md,
  },
  projectFilterRow: {
    paddingLeft: PASEO_SPACING[2] + PASEO_SPACING[2],
  },
  itemMuted: {
    opacity: 0.62,
  },
  itemText: {
    fontFamily: PASEO_UI_FONT_FAMILY,
    fontSize: PASEO_FONT_SIZE.base,
    lineHeight: PASEO_TITLE_LINE_HEIGHT,
    fontWeight: "400",
    flex: 1,
    minWidth: 0,
  },
  companyItemText: {
    fontFamily: PASEO_UI_FONT_FAMILY,
    fontSize: PASEO_FONT_SIZE.base,
    lineHeight: PASEO_TITLE_LINE_HEIGHT,
    fontWeight: "600",
    flex: 1,
    minWidth: 0,
  },
  leadingSlot: {
    width: PASEO_ICON_SIZE.md,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  checkSlot: {
    width: PASEO_ICON_SIZE.md,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    marginLeft: "auto",
  },
  subTrailing: {
    flexDirection: "row",
    alignItems: "center",
    gap: PASEO_SPACING[1.5],
    marginLeft: "auto",
    flexShrink: 0,
  },
  companyTrailing: {
    flexDirection: "row",
    alignItems: "center",
    gap: PASEO_SPACING[1.5],
    marginLeft: "auto",
    flexShrink: 0,
  },
  subValueText: {
    fontFamily: PASEO_UI_FONT_FAMILY,
    fontSize: PASEO_FONT_SIZE.base,
    lineHeight: PASEO_TITLE_LINE_HEIGHT,
    fontWeight: "400",
    maxWidth: 96,
  },
  subIndicatorDot: {
    width: 6,
    height: 6,
    borderRadius: PASEO_RADIUS.full,
  },
  countHint: {
    fontFamily: PASEO_UI_FONT_FAMILY,
    fontSize: PASEO_FONT_SIZE.sm,
    fontVariant: ["tabular-nums"],
  },
  // Full-bleed 1px separator matching `menu-item.tsx`
  separator: {
    height: 1,
    marginVertical: PASEO_SPACING[1],
  },
  projIconImg: {
    width: PASEO_ICON_SIZE.md,
    height: PASEO_ICON_SIZE.md,
    borderRadius: 4,
  },
  projAvatar: {
    width: PASEO_ICON_SIZE.md,
    height: PASEO_ICON_SIZE.md,
    borderRadius: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  projAvatarText: {
    fontFamily: PASEO_UI_FONT_FAMILY,
    fontSize: 9.5,
    fontWeight: "700",
    color: "#ffffff",
  },
  sheetHeader: {
    paddingBottom: PASEO_SPACING[2],
    marginBottom: PASEO_SPACING[1],
    paddingHorizontal: PASEO_SPACING[2],
    borderBottomWidth: 1,
  },
  sheetBackBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: PASEO_SPACING[1.5],
  },
  sheetTitle: {
    fontFamily: PASEO_UI_FONT_FAMILY,
    fontSize: PASEO_FONT_SIZE.base,
    fontWeight: "500",
  },
});
