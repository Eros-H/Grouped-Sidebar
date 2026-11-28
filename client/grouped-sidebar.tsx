import { useCallback, useEffect, useMemo, useState } from "react";
import { Image, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import type { WorkspaceIndicator } from "@getpaseo/plugin";
import {
  usePaseo,
  useProject,
  useProjects,
  useRpc,
  useSettings,
  useWorkspace,
  useWorkspaces,
  type PluginSidebarViewProps,
  type ProjectRef,
  type WorkspaceRef,
} from "@getpaseo/plugin/client";
import { copyText, Icon, Modal, ScrollView, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { readProjectIconsRpc } from "../shared/contracts";
import { compareGroups, resolveProjectGroup } from "../shared/grouping";
import {
  DEFAULT_DEVICE_STATE,
  DEFAULT_SIDEBAR_CONFIG,
  sidebarConfigSettings,
  sidebarDeviceSettings,
  type SidebarConfig,
  type SidebarDeviceState,
  type SortBy,
  type StatusFilter,
} from "../shared/settings";
import { formatCompactTime } from "../shared/time";
import {
  ContextMenuArea,
  ContextMenuHost,
  type ContextMenuItem,
  type ContextMenuState,
} from "./context-menu";

const AVATAR_COLORS = [
  "#5b6b8a",
  "#4c7a6b",
  "#8a7248",
  "#7d5a73",
  "#4b7485",
  "#6c5e8a",
  "#855757",
  "#4e7a78",
];

function avatarColorFor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

const INDICATOR_PRIORITY: Record<WorkspaceIndicator, number> = {
  needs_input: 4,
  failed: 3,
  running: 2,
  attention: 1,
  done: 0,
};

const STATUS_FILTER_OPTIONS: ReadonlyArray<{ id: StatusFilter; label: string }> = [
  { id: "all", label: "All workspaces" },
  { id: "active", label: "Active only" },
  { id: "needs_input", label: "Needs input" },
  { id: "running", label: "Running" },
  { id: "failed", label: "Failed" },
  { id: "pinned", label: "Pinned" },
];

const SORT_OPTIONS: ReadonlyArray<{ id: SortBy; label: string }> = [
  { id: "recent", label: "Recent activity" },
  { id: "name", label: "Name (A–Z)" },
  { id: "created", label: "Newest created" },
];

function indicatorColor(
  indicator: WorkspaceIndicator,
  colors: PluginSidebarViewProps["theme"]["colors"],
): string {
  switch (indicator) {
    case "needs_input":
      return colors.statusWarning;
    case "failed":
      return colors.statusDanger;
    case "running":
      return colors.accent;
    case "attention":
      return colors.statusWarning;
    default:
      return colors.foregroundMuted;
  }
}

function matchesStatusFilter(
  filter: StatusFilter,
  indicator: WorkspaceIndicator,
  pinned: boolean,
): boolean {
  switch (filter) {
    case "all":
      return true;
    case "active":
      return indicator !== "done";
    case "needs_input":
      return indicator === "needs_input" || indicator === "attention";
    case "running":
      return indicator === "running";
    case "failed":
      return indicator === "failed";
    case "pinned":
      return pinned;
  }
}

function ProjectAvatar({
  name,
  iconUri,
}: {
  name: string;
  iconUri?: string;
}) {
  if (iconUri) {
    return <Image source={{ uri: iconUri }} style={styles.projectIconImg} resizeMode="contain" />;
  }
  const initial = (name.trim()[0] ?? "?").toUpperCase();
  return (
    <View style={[styles.projectAvatar, { backgroundColor: avatarColorFor(name) }]}>
      <Text style={styles.projectAvatarText}>{initial}</Text>
    </View>
  );
}

interface RenameTarget {
  workspaceRef: WorkspaceRef;
  currentTitle: string;
  fallbackName: string;
}

interface ArchiveTarget {
  workspaceRef: WorkspaceRef;
  label: string;
}

interface MoveGroupTarget {
  projectId: string;
  projectName: string;
  currentGroup: string;
}

function WorkspaceRow({
  workspaceRef,
  active,
  navigation,
  theme,
  onOpenMenu,
  onRequestRename,
  onRequestArchive,
}: {
  workspaceRef: WorkspaceRef;
  active: boolean;
  navigation: PluginSidebarViewProps["navigation"];
  theme: PluginSidebarViewProps["theme"];
  onOpenMenu: (menu: ContextMenuState) => void;
  onRequestRename: (target: RenameTarget) => void;
  onRequestArchive: (target: ArchiveTarget) => void;
}) {
  const ws = useWorkspace(workspaceRef);
  const paseo = usePaseo();
  const toast = useToast();
  if (!ws || ws.background) return null;

  const colors = theme.colors;
  const label = ws.title?.trim() || ws.branch?.trim() || ws.name;
  const timeText = formatCompactTime(ws.lastPromptAt ?? ws.createdAt);
  const dotColor = indicatorColor(ws.indicator, colors);
  const isActiveState = ws.indicator !== "done";
  const hasDiff = ws.diffStat && (ws.diffStat.additions > 0 || ws.diffStat.deletions > 0);

  const buildMenuItems = (): ContextMenuItem[] => {
    const items: ContextMenuItem[] = [
      {
        id: "open",
        label: "Open workspace",
        icon: "FolderOpen",
        onPress: () => navigation.openWorkspace(workspaceRef),
      },
      {
        id: "pin",
        label: ws.pinnedAt ? "Unpin" : "Pin to top",
        icon: ws.pinnedAt ? "PinOff" : "Pin",
        onPress: () => {
          void paseo.workspaces
            .ref(workspaceRef)
            .setPinned(!ws.pinnedAt)
            .catch((err) => toast.error(err instanceof Error ? err.message : String(err)));
        },
      },
      {
        id: "rename",
        label: "Rename…",
        icon: "Pencil",
        onPress: () =>
          onRequestRename({
            workspaceRef,
            currentTitle: ws.title ?? "",
            fallbackName: ws.branch ?? ws.name,
          }),
      },
    ];

    if (ws.branch) {
      items.push({
        id: "copy-branch",
        label: "Copy branch name",
        icon: "GitBranch",
        separatorBefore: true,
        onPress: () => {
          void copyText(ws.branch!)
            .then(() => toast.show(`Copied ${ws.branch}`, { variant: "info" }))
            .catch(() => toast.error("Could not copy branch"));
        },
      });
    }

    if (ws.directory) {
      items.push({
        id: "copy-path",
        label: "Copy path",
        icon: "Copy",
        separatorBefore: !ws.branch,
        onPress: () => {
          void copyText(ws.directory)
            .then(() => toast.show("Copied workspace path", { variant: "info" }))
            .catch(() => toast.error("Could not copy path"));
        },
      });
    }

    items.push({
      id: "archive",
      label: "Archive workspace…",
      icon: "Archive",
      danger: true,
      separatorBefore: true,
      onPress: () => onRequestArchive({ workspaceRef, label }),
    });

    return items;
  };

  const openContextAt = (x: number, y: number) => {
    onOpenMenu({ title: label, x, y, items: buildMenuItems() });
  };

  return (
    <ContextMenuArea onContextMenu={openContextAt}>
      <Pressable
        onPress={() => navigation.openWorkspace(workspaceRef)}
        onLongPress={() => openContextAt(16, 120)}
        style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
          styles.workspaceRow,
          active && { backgroundColor: colors.surface2 },
          !active && hovered && { backgroundColor: colors.surface1 },
          pressed && { opacity: 0.72 },
        ]}
      >
        {({ hovered }: { pressed: boolean; hovered?: boolean }) => (
          <>
            <View style={styles.workspaceMain}>
              <View
                style={[
                  styles.statusDot,
                  { backgroundColor: dotColor, opacity: isActiveState ? 1 : 0.4 },
                ]}
              />
              <View style={styles.workspaceTextCol}>
                <Text
                  style={[
                    styles.workspaceTitle,
                    { color: colors.foreground },
                    active && styles.workspaceTitleActive,
                  ]}
                  numberOfLines={1}
                >
                  {label}
                </Text>
                {hasDiff ? (
                  <View style={styles.diffRow}>
                    {ws.diffStat!.additions > 0 ? (
                      <Text style={[styles.diffText, { color: colors.statusSuccess }]}>
                        +{ws.diffStat!.additions}
                      </Text>
                    ) : null}
                    {ws.diffStat!.deletions > 0 ? (
                      <Text style={[styles.diffText, { color: colors.statusDanger }]}>
                        -{ws.diffStat!.deletions}
                      </Text>
                    ) : null}
                  </View>
                ) : null}
              </View>
            </View>
            <View style={styles.workspaceRight}>
              {ws.pinnedAt ? (
                <Icon name="Pin" size={10} color={colors.foregroundMuted} />
              ) : null}
              {hovered ? (
                <Pressable
                  accessibilityLabel={`Actions for ${label}`}
                  hitSlop={6}
                  onPress={(e) => {
                    e.stopPropagation?.();
                    const ev = e.nativeEvent as { pageX?: number; pageY?: number };
                    openContextAt(ev.pageX ?? 180, ev.pageY ?? 180);
                  }}
                  style={styles.rowIconBtn}
                >
                  <Icon name="EllipsisVertical" size={12} color={colors.foregroundMuted} />
                </Pressable>
              ) : timeText ? (
                <Text style={[styles.timeText, { color: colors.foregroundMuted }]} numberOfLines={1}>
                  {timeText}
                </Text>
              ) : null}
            </View>
          </>
        )}
      </Pressable>
    </ContextMenuArea>
  );
}

function ProjectSection({
  projectRef,
  projectId,
  shortName,
  groupName,
  iconUri,
  workspaceRefs,
  collapsed,
  compact,
  onToggleCollapse,
  onOpenMenu,
  onRequestMoveGroup,
  onHideProject,
  onRequestRename,
  onRequestArchive,
  activeWorkspaceKey,
  navigation,
  theme,
}: {
  projectRef: ProjectRef;
  projectId: string;
  shortName: string;
  groupName: string;
  iconUri?: string;
  workspaceRefs: readonly WorkspaceRef[];
  collapsed: boolean;
  compact: boolean;
  onToggleCollapse: () => void;
  onOpenMenu: (menu: ContextMenuState) => void;
  onRequestMoveGroup: (target: MoveGroupTarget) => void;
  onHideProject: (projectId: string) => void;
  onRequestRename: (target: RenameTarget) => void;
  onRequestArchive: (target: ArchiveTarget) => void;
  activeWorkspaceKey: string | null;
  navigation: PluginSidebarViewProps["navigation"];
  theme: PluginSidebarViewProps["theme"];
}) {
  const colors = theme.colors;
  const isTouch = compact || Platform.OS !== "web";

  const openProjectMenu = (x: number, y: number) => {
    onOpenMenu({
      title: shortName,
      x,
      y,
      items: [
        {
          id: "new-ws",
          label: "New workspace",
          icon: "Plus",
          onPress: () => navigation.openProject(projectRef),
        },
        {
          id: "toggle",
          label: collapsed ? "Expand project" : "Collapse project",
          icon: collapsed ? "ChevronDown" : "ChevronRight",
          onPress: onToggleCollapse,
        },
        {
          id: "move",
          label: "Move to company…",
          icon: "FolderInput",
          separatorBefore: true,
          onPress: () =>
            onRequestMoveGroup({
              projectId,
              projectName: shortName,
              currentGroup: groupName,
            }),
        },
        {
          id: "hide",
          label: "Hide project from sidebar",
          icon: "EyeOff",
          onPress: () => onHideProject(projectId),
        },
      ],
    });
  };

  return (
    <View style={styles.projectBlock}>
      <ContextMenuArea onContextMenu={openProjectMenu}>
        <Pressable
          onPress={onToggleCollapse}
          onLongPress={() => openProjectMenu(16, 120)}
          style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [
            styles.projectHeaderRow,
            hovered && { backgroundColor: colors.surface1 },
          ]}
        >
          {({ hovered }: { pressed: boolean; hovered?: boolean }) => (
            <>
              <View style={styles.projectHeaderBtn}>
                {hovered ? (
                  <View style={styles.projectIconSlot}>
                    <Icon
                      name={collapsed ? "ChevronRight" : "ChevronDown"}
                      size={13}
                      color={colors.foregroundMuted}
                    />
                  </View>
                ) : (
                  <ProjectAvatar name={shortName} iconUri={iconUri} />
                )}
                <Text
                  style={[styles.projectTitle, { color: colors.foregroundMuted }]}
                  numberOfLines={1}
                >
                  {shortName}
                </Text>
                {collapsed && workspaceRefs.length > 0 ? (
                  <Text style={[styles.projectCount, { color: colors.foregroundMuted }]}>
                    {workspaceRefs.length}
                  </Text>
                ) : null}
              </View>
              {hovered || isTouch ? (
                <View style={styles.projectHeaderActions}>
                  <Pressable
                    accessibilityLabel={`New workspace in ${shortName}`}
                    hitSlop={6}
                    onPress={(e) => {
                      e.stopPropagation?.();
                      navigation.openProject(projectRef);
                    }}
                    style={({ pressed }) => [styles.rowIconBtn, pressed && { opacity: 0.6 }]}
                  >
                    <Icon name="Plus" size={14} color={colors.foregroundMuted} />
                  </Pressable>
                  <Pressable
                    accessibilityLabel={`Project options for ${shortName}`}
                    hitSlop={6}
                    onPress={(e) => {
                      e.stopPropagation?.();
                      const ev = e.nativeEvent as { pageX?: number; pageY?: number };
                      openProjectMenu(ev.pageX ?? 180, ev.pageY ?? 180);
                    }}
                    style={({ pressed }) => [styles.rowIconBtn, pressed && { opacity: 0.6 }]}
                  >
                    <Icon name="EllipsisVertical" size={13} color={colors.foregroundMuted} />
                  </Pressable>
                </View>
              ) : null}
            </>
          )}
        </Pressable>
      </ContextMenuArea>

      {!collapsed ? (
        workspaceRefs.length > 0 ? (
          <View style={styles.workspaceList}>
            {workspaceRefs.map((wsRef) => (
              <WorkspaceRow
                key={wsRef.key}
                workspaceRef={wsRef}
                active={activeWorkspaceKey === wsRef.key}
                navigation={navigation}
                theme={theme}
                onOpenMenu={onOpenMenu}
                onRequestRename={onRequestRename}
                onRequestArchive={onRequestArchive}
              />
            ))}
          </View>
        ) : (
          <Pressable
            onPress={() => navigation.openProject(projectRef)}
            style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
              styles.emptyNewWsRow,
              hovered && { backgroundColor: colors.surface1 },
              pressed && { opacity: 0.7 },
            ]}
          >
            <Icon name="Plus" size={13} color={colors.foregroundMuted} />
            <Text style={[styles.emptyNewWsText, { color: colors.foregroundMuted }]}>
              New workspace
            </Text>
          </Pressable>
        )
      ) : null}
    </View>
  );
}

interface ResolvedProjectEntry {
  projectRef: ProjectRef;
  id: string;
  displayName: string;
  rootPath: string;
  iconRevision: string | null;
  group: string;
  shortName: string;
  workspaceRefs: WorkspaceRef[];
  topIndicator: WorkspaceIndicator;
  activeCount: number;
}

function ProjectCollector({
  projectRef,
  config,
  onResolve,
}: {
  projectRef: ProjectRef;
  config: SidebarConfig;
  onResolve: (entry: {
    key: string;
    id: string;
    displayName: string;
    rootPath: string;
    iconRevision: string | null;
    group: string;
    shortName: string;
  }) => void;
}) {
  const project = useProject(projectRef);
  useEffect(() => {
    if (!project) return;
    const projectId = project.ref.id;
    const resolved = resolveProjectGroup(
      { id: projectId, displayName: project.displayName, rootPath: project.rootPath },
      config,
    );
    onResolve({
      key: projectRef.key,
      id: projectId,
      displayName: project.displayName,
      rootPath: project.rootPath,
      iconRevision: project.iconRevision,
      group: resolved.group,
      shortName: resolved.shortName,
    });
  }, [
    project?.ref.id,
    project?.displayName,
    project?.rootPath,
    project?.iconRevision,
    projectRef.key,
    config,
    onResolve,
  ]);
  return null;
}

function WorkspaceCollector({
  workspaceRef,
  onResolve,
}: {
  workspaceRef: WorkspaceRef;
  onResolve: (entry: {
    key: string;
    projectKey: string;
    indicator: WorkspaceIndicator;
    pinned: boolean;
    background: boolean;
    searchable: string;
    sortName: string;
    sortRecent: string;
    sortCreated: string;
  }) => void;
}) {
  const ws = useWorkspace(workspaceRef);
  useEffect(() => {
    if (!ws) return;
    onResolve({
      key: workspaceRef.key,
      projectKey: ws.project.key,
      indicator: ws.indicator,
      pinned: Boolean(ws.pinnedAt),
      background: ws.background,
      searchable: `${ws.title ?? ""} ${ws.branch ?? ""} ${ws.name}`.toLowerCase(),
      sortName: (ws.title ?? ws.branch ?? ws.name).toLowerCase(),
      sortRecent: ws.lastPromptAt ?? ws.createdAt ?? "",
      sortCreated: ws.createdAt ?? "",
    });
  }, [
    ws?.project.key,
    ws?.indicator,
    ws?.pinnedAt,
    ws?.background,
    ws?.title,
    ws?.branch,
    ws?.name,
    ws?.lastPromptAt,
    ws?.createdAt,
    workspaceRef.key,
    onResolve,
  ]);
  return null;
}

export function GroupedSidebarView(props: PluginSidebarViewProps) {
  const { active, navigation, theme, layout } = props;
  const colors = theme.colors;
  const paseo = usePaseo();
  const toast = useToast();

  const hostSettings = useSettings(sidebarConfigSettings);
  const deviceSettings = useSettings(sidebarDeviceSettings);
  const readIcons = useRpc(readProjectIconsRpc);

  const config: SidebarConfig =
    hostSettings.status === "ready" ? hostSettings.values : DEFAULT_SIDEBAR_CONFIG;

  const [localDevice, setLocalDevice] = useState<SidebarDeviceState | null>(null);
  const deviceState: SidebarDeviceState = useMemo(() => {
    if (localDevice) return localDevice;
    if (deviceSettings.status === "ready") return deviceSettings.values;
    return DEFAULT_DEVICE_STATE;
  }, [localDevice, deviceSettings]);

  const collapsedGroups = useMemo(
    () => new Set(deviceState.collapsedGroups),
    [deviceState.collapsedGroups],
  );
  const collapsedProjects = useMemo(
    () => new Set(deviceState.collapsedProjects),
    [deviceState.collapsedProjects],
  );
  const hiddenProjects = useMemo(
    () => new Set(deviceState.hiddenProjects),
    [deviceState.hiddenProjects],
  );

  const updateDeviceState = useCallback(
    (patch: Partial<SidebarDeviceState>) => {
      const next: SidebarDeviceState = { ...deviceState, ...patch };
      setLocalDevice(next);
      if (deviceSettings.status === "ready") {
        void deviceSettings.save(next, deviceSettings.revision);
      }
    },
    [deviceState, deviceSettings],
  );

  const saveHostConfig = useCallback(
    async (patch: Partial<SidebarConfig>) => {
      if (hostSettings.status !== "ready") return;
      const ok = await hostSettings.save({ ...hostSettings.values, ...patch }, hostSettings.revision);
      if (!ok) toast.error("Could not save Grouped Sidebar settings");
    },
    [hostSettings, toast],
  );

  const projectRefs = useProjects({ orderBy: "displayName" });
  const workspaceRefs = useWorkspaces({ orderBy: ["lastPromptAt", "desc"] });

  const [filterText, setFilterText] = useState("");
  const [showFilterPanel, setShowFilterPanel] = useState(false);
  const [iconsByProjectId, setIconsByProjectId] = useState<Record<string, string>>({});

  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [renameTarget, setRenameTarget] = useState<RenameTarget | null>(null);
  const [renameInput, setRenameInput] = useState("");
  const [archiveTarget, setArchiveTarget] = useState<ArchiveTarget | null>(null);
  const [moveTarget, setMoveTarget] = useState<MoveGroupTarget | null>(null);
  const [customGroupInput, setCustomGroupInput] = useState("");

  const [projectMeta, setProjectMeta] = useState<
    Record<
      string,
      {
        id: string;
        displayName: string;
        rootPath: string;
        iconRevision: string | null;
        group: string;
        shortName: string;
      }
    >
  >({});

  const [workspaceMeta, setWorkspaceMeta] = useState<
    Record<
      string,
      {
        projectKey: string;
        indicator: WorkspaceIndicator;
        pinned: boolean;
        background: boolean;
        searchable: string;
        sortName: string;
        sortRecent: string;
        sortCreated: string;
      }
    >
  >({});

  const onProjectResolve = useCallback(
    (entry: {
      key: string;
      id: string;
      displayName: string;
      rootPath: string;
      iconRevision: string | null;
      group: string;
      shortName: string;
    }) => {
      setProjectMeta((prev) => {
        const cur = prev[entry.key];
        if (
          cur &&
          cur.id === entry.id &&
          cur.displayName === entry.displayName &&
          cur.rootPath === entry.rootPath &&
          cur.iconRevision === entry.iconRevision &&
          cur.group === entry.group &&
          cur.shortName === entry.shortName
        ) {
          return prev;
        }
        return {
          ...prev,
          [entry.key]: {
            id: entry.id,
            displayName: entry.displayName,
            rootPath: entry.rootPath,
            iconRevision: entry.iconRevision,
            group: entry.group,
            shortName: entry.shortName,
          },
        };
      });
    },
    [],
  );

  const onWorkspaceResolve = useCallback(
    (entry: {
      key: string;
      projectKey: string;
      indicator: WorkspaceIndicator;
      pinned: boolean;
      background: boolean;
      searchable: string;
      sortName: string;
      sortRecent: string;
      sortCreated: string;
    }) => {
      setWorkspaceMeta((prev) => {
        const cur = prev[entry.key];
        if (
          cur &&
          cur.projectKey === entry.projectKey &&
          cur.indicator === entry.indicator &&
          cur.pinned === entry.pinned &&
          cur.background === entry.background &&
          cur.searchable === entry.searchable &&
          cur.sortName === entry.sortName &&
          cur.sortRecent === entry.sortRecent &&
          cur.sortCreated === entry.sortCreated
        ) {
          return prev;
        }
        return {
          ...prev,
          [entry.key]: {
            projectKey: entry.projectKey,
            indicator: entry.indicator,
            pinned: entry.pinned,
            background: entry.background,
            searchable: entry.searchable,
            sortName: entry.sortName,
            sortRecent: entry.sortRecent,
            sortCreated: entry.sortCreated,
          },
        };
      });
    },
    [],
  );

  const iconSignature = useMemo(() => {
    return projectRefs
      .map((r) => {
        const m = projectMeta[r.key];
        return m ? `${m.id}:${m.iconRevision ?? ""}` : "";
      })
      .filter(Boolean)
      .join("|");
  }, [projectRefs, projectMeta]);

  useEffect(() => {
    const ids = projectRefs
      .map((r) => projectMeta[r.key]?.id)
      .filter((id): id is string => Boolean(id));
    if (ids.length === 0) return;

    let cancelled = false;
    void readIcons({ projectIds: ids })
      .then((res) => {
        if (!cancelled && res?.icons) {
          setIconsByProjectId(res.icons);
        }
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [iconSignature, readIcons]);

  const query = filterText.trim().toLowerCase();
  const statusFilter = deviceState.statusFilter;
  const sortBy = deviceState.sortBy;

  const hasActiveFilters =
    statusFilter !== "all" ||
    sortBy !== "recent" ||
    hiddenProjects.size > 0 ||
    !config.showEmptyProjects ||
    query.length > 0;

  const allKnownGroups = useMemo(() => {
    const set = new Set<string>(config.groupOrder);
    for (const m of Object.values(projectMeta)) set.add(m.group);
    return [...set].sort((a, b) => compareGroups(a, b, config.groupOrder));
  }, [config.groupOrder, projectMeta]);

  const hiddenProjectEntries = useMemo(() => {
    return Object.values(projectMeta).filter((m) => hiddenProjects.has(m.id));
  }, [projectMeta, hiddenProjects]);

  const sortWorkspaceRefs = useCallback(
    (refs: WorkspaceRef[]): WorkspaceRef[] => {
      return [...refs].sort((a, b) => {
        const ma = workspaceMeta[a.key];
        const mb = workspaceMeta[b.key];
        if (!ma || !mb) return 0;
        if (sortBy === "name") return ma.sortName.localeCompare(mb.sortName);
        if (sortBy === "created") return mb.sortCreated.localeCompare(ma.sortCreated);
        return mb.sortRecent.localeCompare(ma.sortRecent);
      });
    },
    [workspaceMeta, sortBy],
  );

  const pinnedWorkspaceRefs = useMemo(() => {
    const list = workspaceRefs.filter((ref) => {
      const m = workspaceMeta[ref.key];
      if (!m || m.background || !m.pinned) return false;
      if (!matchesStatusFilter(statusFilter, m.indicator, m.pinned)) return false;
      if (!query) return true;
      return m.searchable.includes(query);
    });
    return sortWorkspaceRefs(list);
  }, [workspaceRefs, workspaceMeta, statusFilter, query, sortWorkspaceRefs]);

  const groups = useMemo(() => {
    const wsByProject = new Map<string, WorkspaceRef[]>();
    for (const ref of workspaceRefs) {
      const m = workspaceMeta[ref.key];
      if (!m || m.background) continue;
      if (!matchesStatusFilter(statusFilter, m.indicator, m.pinned)) continue;
      if (query && !m.searchable.includes(query)) {
        const proj = projectMeta[m.projectKey];
        const projMatches =
          proj &&
          (proj.shortName.toLowerCase().includes(query) ||
            proj.displayName.toLowerCase().includes(query) ||
            proj.group.toLowerCase().includes(query));
        if (!projMatches) continue;
      }
      const list = wsByProject.get(m.projectKey) ?? [];
      list.push(ref);
      wsByProject.set(m.projectKey, list);
    }

    const byGroup = new Map<string, ResolvedProjectEntry[]>();
    for (const projectRef of projectRefs) {
      const m = projectMeta[projectRef.key];
      if (!m) continue;
      if (hiddenProjects.has(m.id)) continue;

      const wsList = sortWorkspaceRefs(wsByProject.get(projectRef.key) ?? []);

      if (statusFilter !== "all" && wsList.length === 0) continue;

      if (query) {
        const projMatches =
          m.shortName.toLowerCase().includes(query) ||
          m.displayName.toLowerCase().includes(query) ||
          m.group.toLowerCase().includes(query);
        if (!projMatches && wsList.length === 0) continue;
      } else if (!config.showEmptyProjects && wsList.length === 0) {
        continue;
      }

      let topIndicator: WorkspaceIndicator = "done";
      let activeCount = 0;
      for (const wsRef of wsList) {
        const wm = workspaceMeta[wsRef.key];
        if (!wm) continue;
        if (wm.indicator !== "done") activeCount += 1;
        if (INDICATOR_PRIORITY[wm.indicator] > INDICATOR_PRIORITY[topIndicator]) {
          topIndicator = wm.indicator;
        }
      }

      const entry: ResolvedProjectEntry = {
        projectRef,
        id: m.id,
        displayName: m.displayName,
        rootPath: m.rootPath,
        iconRevision: m.iconRevision,
        group: m.group,
        shortName: m.shortName,
        workspaceRefs: wsList,
        topIndicator,
        activeCount,
      };
      const arr = byGroup.get(m.group) ?? [];
      arr.push(entry);
      byGroup.set(m.group, arr);
    }

    const groupNames = [...byGroup.keys()].sort((a, b) =>
      compareGroups(a, b, config.groupOrder),
    );

    return groupNames.map((name) => {
      const projects = (byGroup.get(name) ?? []).sort((a, b) =>
        a.shortName.localeCompare(b.shortName, undefined, { sensitivity: "base" }),
      );
      let topIndicator: WorkspaceIndicator = "done";
      let totalWorkspaces = 0;
      let activeCount = 0;
      for (const p of projects) {
        totalWorkspaces += p.workspaceRefs.length;
        activeCount += p.activeCount;
        if (INDICATOR_PRIORITY[p.topIndicator] > INDICATOR_PRIORITY[topIndicator]) {
          topIndicator = p.topIndicator;
        }
      }
      return { name, projects, topIndicator, totalWorkspaces, activeCount };
    });
  }, [
    projectRefs,
    workspaceRefs,
    projectMeta,
    workspaceMeta,
    config,
    hiddenProjects,
    statusFilter,
    query,
    sortWorkspaceRefs,
  ]);

  const allCollapsed = groups.length > 0 && groups.every((g) => collapsedGroups.has(g.name));

  const toggleGroup = (name: string) => {
    const next = new Set(collapsedGroups);
    if (next.has(name)) next.delete(name);
    else next.add(name);
    updateDeviceState({ collapsedGroups: [...next] });
  };

  const toggleProject = (projectId: string) => {
    const next = new Set(collapsedProjects);
    if (next.has(projectId)) next.delete(projectId);
    else next.add(projectId);
    updateDeviceState({ collapsedProjects: [...next] });
  };

  const hideProject = (projectId: string) => {
    const next = new Set(hiddenProjects);
    next.add(projectId);
    updateDeviceState({ hiddenProjects: [...next] });
    toast.show("Project hidden (restore from Filter menu)", { variant: "info" });
  };

  const unhideProject = (projectId: string) => {
    const next = new Set(hiddenProjects);
    next.delete(projectId);
    updateDeviceState({ hiddenProjects: [...next] });
  };

  const toggleAllGroups = () => {
    const next = allCollapsed ? [] : groups.map((g) => g.name);
    updateDeviceState({ collapsedGroups: next });
  };

  const handleConfirmRename = async (resetToDefault = false) => {
    if (!renameTarget) return;
    const nextTitle = resetToDefault ? null : renameInput.trim() || null;
    try {
      await paseo.workspaces.ref(renameTarget.workspaceRef).setTitle(nextTitle);
      toast.show(nextTitle ? "Workspace renamed" : "Workspace title reset", { variant: "success" });
      setRenameTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  const handleConfirmArchive = async () => {
    if (!archiveTarget) return;
    try {
      await paseo.workspaces.ref(archiveTarget.workspaceRef).archive();
      toast.show(`Archived ${archiveTarget.label}`, { variant: "info" });
      setArchiveTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  const handleMoveToGroup = async (groupName: string) => {
    if (!moveTarget) return;
    const trimmed = groupName.trim();
    if (!trimmed) return;
    const nextMap = { ...config.projectGroups, [moveTarget.projectId]: trimmed };
    await saveHostConfig({ projectGroups: nextMap });
    toast.show(`Moved ${moveTarget.projectName} to ${trimmed}`, { variant: "success" });
    setMoveTarget(null);
    setCustomGroupInput("");
  };

  const activeWorkspaceKey = active.workspace?.key ?? null;

  return (
    <View style={styles.root}>
      {projectRefs.map((ref) => (
        <ProjectCollector
          key={`pc:${ref.key}`}
          projectRef={ref}
          config={config}
          onResolve={onProjectResolve}
        />
      ))}
      {workspaceRefs.map((ref) => (
        <WorkspaceCollector
          key={`wc:${ref.key}`}
          workspaceRef={ref}
          onResolve={onWorkspaceResolve}
        />
      ))}

      {/* Paseo-native Workspaces header bar */}
      <View style={styles.toolbar}>
        <Text style={[styles.toolbarLabel, { color: colors.foregroundMuted }]}>Workspaces</Text>
        <View style={styles.toolbarActions}>
          <Pressable
            accessibilityLabel={allCollapsed ? "Expand all groups" : "Collapse all groups"}
            hitSlop={6}
            onPress={toggleAllGroups}
            style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
              styles.toolbarBtn,
              hovered && { backgroundColor: colors.surface1 },
              pressed && { opacity: 0.6 },
            ]}
          >
            <Icon
              name={allCollapsed ? "ChevronsDownUp" : "ChevronsUpDown"}
              size={14}
              color={colors.foregroundMuted}
            />
          </Pressable>
          <Pressable
            accessibilityLabel="Filter workspaces"
            hitSlop={6}
            onPress={() => setShowFilterPanel((v) => !v)}
            style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
              styles.toolbarBtn,
              (showFilterPanel || hovered) && { backgroundColor: colors.surface2 },
              pressed && { opacity: 0.6 },
            ]}
          >
            <View>
              <Icon
                name="SlidersHorizontal"
                size={14}
                color={showFilterPanel || hasActiveFilters ? colors.foreground : colors.foregroundMuted}
              />
              {hasActiveFilters && !showFilterPanel ? (
                <View style={[styles.filterBadgeDot, { backgroundColor: colors.foreground }]} />
              ) : null}
            </View>
          </Pressable>
        </View>
      </View>

      {/* Monochrome Paseo-style filter panel */}
      {showFilterPanel ? (
        <View
          style={[
            styles.filterPanel,
            { backgroundColor: colors.surface1, borderColor: colors.border },
          ]}
        >
          <View
            style={[
              styles.filterSearchBox,
              { backgroundColor: colors.surface0, borderColor: colors.border },
            ]}
          >
            <Icon name="Search" size={12} color={colors.foregroundMuted} />
            <TextInput
              value={filterText}
              onChangeText={setFilterText}
              placeholder="Filter projects or workspaces…"
              placeholderTextColor={colors.foregroundMuted}
              style={[styles.filterInput, { color: colors.foreground }]}
            />
            {filterText ? (
              <Pressable onPress={() => setFilterText("")} hitSlop={6}>
                <Icon name="X" size={12} color={colors.foregroundMuted} />
              </Pressable>
            ) : null}
          </View>

          <View style={styles.filterSection}>
            <Text style={[styles.filterHeading, { color: colors.foregroundMuted }]}>Show</Text>
            <View style={styles.filterMenuList}>
              {STATUS_FILTER_OPTIONS.map((opt) => {
                const selected = statusFilter === opt.id;
                return (
                  <Pressable
                    key={opt.id}
                    onPress={() => updateDeviceState({ statusFilter: opt.id })}
                    style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [
                      styles.filterMenuRow,
                      (selected || hovered) && { backgroundColor: colors.surface2 },
                    ]}
                  >
                    <Text
                      style={[
                        styles.filterMenuText,
                        { color: selected ? colors.foreground : colors.foregroundMuted },
                        selected && styles.filterMenuTextActive,
                      ]}
                    >
                      {opt.label}
                    </Text>
                    {selected ? <Icon name="Check" size={13} color={colors.foreground} /> : null}
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={[styles.filterDivider, { backgroundColor: colors.border }]} />

          <View style={styles.filterSection}>
            <Text style={[styles.filterHeading, { color: colors.foregroundMuted }]}>Sort by</Text>
            <View style={styles.filterMenuList}>
              {SORT_OPTIONS.map((opt) => {
                const selected = sortBy === opt.id;
                return (
                  <Pressable
                    key={opt.id}
                    onPress={() => updateDeviceState({ sortBy: opt.id })}
                    style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [
                      styles.filterMenuRow,
                      (selected || hovered) && { backgroundColor: colors.surface2 },
                    ]}
                  >
                    <Text
                      style={[
                        styles.filterMenuText,
                        { color: selected ? colors.foreground : colors.foregroundMuted },
                        selected && styles.filterMenuTextActive,
                      ]}
                    >
                      {opt.label}
                    </Text>
                    {selected ? <Icon name="Check" size={13} color={colors.foreground} /> : null}
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={[styles.filterDivider, { backgroundColor: colors.border }]} />

          <View style={styles.filterMenuList}>
            <Pressable
              onPress={() => void saveHostConfig({ showEmptyProjects: !config.showEmptyProjects })}
              style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [
                styles.filterMenuRow,
                hovered && { backgroundColor: colors.surface2 },
              ]}
            >
              <Text style={[styles.filterMenuText, { color: colors.foreground }]}>
                Show empty projects
              </Text>
              {config.showEmptyProjects ? (
                <Icon name="Check" size={13} color={colors.foreground} />
              ) : null}
            </Pressable>
            <Pressable
              onPress={() => void saveHostConfig({ stripGroupPrefix: !config.stripGroupPrefix })}
              style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [
                styles.filterMenuRow,
                hovered && { backgroundColor: colors.surface2 },
              ]}
            >
              <Text style={[styles.filterMenuText, { color: colors.foreground }]}>
                Strip company prefix
              </Text>
              {config.stripGroupPrefix ? (
                <Icon name="Check" size={13} color={colors.foreground} />
              ) : null}
            </Pressable>
          </View>

          {hiddenProjectEntries.length > 0 ? (
            <>
              <View style={[styles.filterDivider, { backgroundColor: colors.border }]} />
              <View style={styles.filterSection}>
                <View style={styles.filterSectionHeader}>
                  <Text style={[styles.filterHeading, { color: colors.foregroundMuted }]}>
                    Hidden ({hiddenProjectEntries.length})
                  </Text>
                  <Pressable onPress={() => updateDeviceState({ hiddenProjects: [] })}>
                    <Text style={[styles.resetLink, { color: colors.foreground }]}>Show all</Text>
                  </Pressable>
                </View>
                <View style={styles.chipRow}>
                  {hiddenProjectEntries.map((p) => (
                    <Pressable
                      key={p.id}
                      onPress={() => unhideProject(p.id)}
                      style={[
                        styles.subtleChip,
                        { backgroundColor: colors.surface2, borderColor: colors.border },
                      ]}
                    >
                      <Text style={[styles.subtleChipText, { color: colors.foreground }]}>
                        + {p.shortName}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            </>
          ) : null}

          {hasActiveFilters ? (
            <Pressable
              onPress={() => {
                setFilterText("");
                updateDeviceState({
                  statusFilter: "all",
                  sortBy: "recent",
                  hiddenProjects: [],
                });
                if (!config.showEmptyProjects) {
                  void saveHostConfig({ showEmptyProjects: true });
                }
              }}
              style={[styles.clearFiltersBtn, { borderTopColor: colors.border }]}
            >
              <Text style={[styles.resetLink, { color: colors.foregroundMuted }]}>Clear filters</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
        {pinnedWorkspaceRefs.length > 0 ? (
          <View style={[styles.pinnedSection, { borderBottomColor: colors.border }]}>
            <Text style={[styles.pinnedHeading, { color: colors.foregroundMuted }]}>Pinned</Text>
            {pinnedWorkspaceRefs.map((ref) => (
              <WorkspaceRow
                key={`pin:${ref.key}`}
                workspaceRef={ref}
                active={activeWorkspaceKey === ref.key}
                navigation={navigation}
                theme={theme}
                onOpenMenu={setContextMenu}
                onRequestRename={(t) => {
                  setRenameTarget(t);
                  setRenameInput(t.currentTitle);
                }}
                onRequestArchive={setArchiveTarget}
              />
            ))}
          </View>
        ) : null}

        {groups.map((group) => {
          const isCollapsed = !query && statusFilter === "all" && collapsedGroups.has(group.name);
          const hasAttention = group.topIndicator !== "done";

          const openGroupMenu = (x: number, y: number) => {
            setContextMenu({
              title: group.name,
              x,
              y,
              items: [
                {
                  id: "toggle-group",
                  label: isCollapsed ? "Expand company" : "Collapse company",
                  icon: isCollapsed ? "ChevronDown" : "ChevronRight",
                  onPress: () => toggleGroup(group.name),
                },
                {
                  id: "toggle-all",
                  label: allCollapsed ? "Expand all" : "Collapse all",
                  icon: allCollapsed ? "ChevronsDownUp" : "ChevronsUpDown",
                  separatorBefore: true,
                  onPress: toggleAllGroups,
                },
              ],
            });
          };

          return (
            <View key={group.name} style={styles.groupBlock}>
              <ContextMenuArea onContextMenu={openGroupMenu}>
                <Pressable
                  onPress={() => toggleGroup(group.name)}
                  onLongPress={() => openGroupMenu(16, 120)}
                  style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
                    styles.groupHeader,
                    {
                      backgroundColor: hovered ? colors.surface2 : colors.surface1,
                      borderColor: colors.border,
                    },
                    pressed && { opacity: 0.78 },
                  ]}
                >
                  <View style={styles.groupHeaderLeft}>
                    <Icon
                      name={isCollapsed ? "ChevronRight" : "ChevronDown"}
                      size={16}
                      color={colors.foregroundMuted}
                    />
                    <Text
                      style={[styles.groupTitle, { color: colors.foreground }]}
                      numberOfLines={1}
                    >
                      {group.name}
                    </Text>
                  </View>

                  <View style={styles.groupHeaderRight}>
                    {isCollapsed && hasAttention ? (
                      <View
                        style={[
                          styles.groupAttentionDot,
                          { backgroundColor: indicatorColor(group.topIndicator, colors) },
                        ]}
                      />
                    ) : null}
                    <Text style={[styles.groupCountText, { color: colors.foregroundMuted }]}>
                      {group.totalWorkspaces > 0
                        ? `${group.projects.length} · ${group.totalWorkspaces}`
                        : String(group.projects.length)}
                    </Text>
                  </View>
                </Pressable>
              </ContextMenuArea>

              {!isCollapsed ? (
                <View style={[styles.groupBody, { borderLeftColor: colors.border }]}>
                  {group.projects.map((proj) => (
                    <ProjectSection
                      key={proj.projectRef.key}
                      projectRef={proj.projectRef}
                      projectId={proj.id}
                      shortName={proj.shortName}
                      groupName={group.name}
                      iconUri={iconsByProjectId[proj.id]}
                      workspaceRefs={proj.workspaceRefs}
                      collapsed={!query && statusFilter === "all" && collapsedProjects.has(proj.id)}
                      compact={layout.compact}
                      onToggleCollapse={() => toggleProject(proj.id)}
                      onOpenMenu={setContextMenu}
                      onRequestMoveGroup={(t) => {
                        setMoveTarget(t);
                        setCustomGroupInput("");
                      }}
                      onHideProject={hideProject}
                      onRequestRename={(t) => {
                        setRenameTarget(t);
                        setRenameInput(t.currentTitle);
                      }}
                      onRequestArchive={setArchiveTarget}
                      activeWorkspaceKey={activeWorkspaceKey}
                      navigation={navigation}
                      theme={theme}
                    />
                  ))}
                </View>
              ) : null}
            </View>
          );
        })}

        {groups.length === 0 ? (
          <Text style={[styles.emptyState, { color: colors.foregroundMuted }]}>
            {hasActiveFilters ? "No matching workspaces." : "No projects yet."}
          </Text>
        ) : null}
      </ScrollView>

      <ContextMenuHost
        menu={contextMenu}
        compact={layout.compact}
        onClose={() => setContextMenu(null)}
        theme={theme}
      />

      <Modal
        title="Rename workspace"
        open={Boolean(renameTarget)}
        onOpenChange={(open) => !open && setRenameTarget(null)}
      >
        <Modal.Content>
          <View style={styles.modalBody}>
            <Text style={[styles.modalHint, { color: colors.foregroundMuted }]}>
              Default: {renameTarget?.fallbackName}
            </Text>
            <TextInput
              value={renameInput}
              onChangeText={setRenameInput}
              placeholder="Workspace title…"
              placeholderTextColor={colors.foregroundMuted}
              style={[
                styles.modalInput,
                {
                  color: colors.foreground,
                  backgroundColor: colors.surface0,
                  borderColor: colors.border,
                },
              ]}
              autoFocus
              onSubmitEditing={() => void handleConfirmRename(false)}
            />
            <View style={styles.modalActions}>
              <Pressable
                onPress={() => void handleConfirmRename(true)}
                style={[
                  styles.modalBtn,
                  { backgroundColor: colors.surface2, borderColor: colors.border, borderWidth: 1 },
                ]}
              >
                <Text style={[styles.modalBtnText, { color: colors.foreground }]}>Reset</Text>
              </Pressable>
              <Pressable
                onPress={() => void handleConfirmRename(false)}
                style={[styles.modalBtn, { backgroundColor: colors.foreground }]}
              >
                <Text style={[styles.modalBtnText, { color: colors.surface0 }]}>Save</Text>
              </Pressable>
            </View>
          </View>
        </Modal.Content>
      </Modal>

      <Modal
        title="Archive workspace"
        open={Boolean(archiveTarget)}
        onOpenChange={(open) => !open && setArchiveTarget(null)}
      >
        <Modal.Content>
          <View style={styles.modalBody}>
            <Text style={[styles.modalText, { color: colors.foreground }]}>
              Archive "{archiveTarget?.label}"? Its local branch is kept; any active agents in it
              will be archived.
            </Text>
            <View style={styles.modalActions}>
              <Pressable
                onPress={() => setArchiveTarget(null)}
                style={[
                  styles.modalBtn,
                  { backgroundColor: colors.surface2, borderColor: colors.border, borderWidth: 1 },
                ]}
              >
                <Text style={[styles.modalBtnText, { color: colors.foreground }]}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={() => void handleConfirmArchive()}
                style={[styles.modalBtn, { backgroundColor: colors.statusDanger }]}
              >
                <Text style={[styles.modalBtnText, { color: "#ffffff" }]}>Archive</Text>
              </Pressable>
            </View>
          </View>
        </Modal.Content>
      </Modal>

      <Modal
        title={moveTarget ? `Move "${moveTarget.projectName}"` : "Move project"}
        open={Boolean(moveTarget)}
        onOpenChange={(open) => !open && setMoveTarget(null)}
      >
        <Modal.Content>
          <View style={styles.modalBody}>
            <Text style={[styles.modalHint, { color: colors.foregroundMuted }]}>
              Choose a company or enter a new name:
            </Text>
            <View style={styles.chipRow}>
              {allKnownGroups.map((g) => {
                const isCurrent = moveTarget?.currentGroup === g;
                return (
                  <Pressable
                    key={g}
                    onPress={() => void handleMoveToGroup(g)}
                    style={[
                      styles.subtleChip,
                      {
                        backgroundColor: isCurrent ? colors.foreground : colors.surface2,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.subtleChipText,
                        { color: isCurrent ? colors.surface0 : colors.foreground },
                      ]}
                    >
                      {g}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <TextInput
              value={customGroupInput}
              onChangeText={setCustomGroupInput}
              placeholder="Or type a new company name…"
              placeholderTextColor={colors.foregroundMuted}
              style={[
                styles.modalInput,
                {
                  color: colors.foreground,
                  backgroundColor: colors.surface0,
                  borderColor: colors.border,
                },
              ]}
              onSubmitEditing={() => void handleMoveToGroup(customGroupInput)}
            />
            <View style={styles.modalActions}>
              <Pressable
                onPress={() => setMoveTarget(null)}
                style={[
                  styles.modalBtn,
                  { backgroundColor: colors.surface2, borderColor: colors.border, borderWidth: 1 },
                ]}
              >
                <Text style={[styles.modalBtnText, { color: colors.foreground }]}>Cancel</Text>
              </Pressable>
              <Pressable
                disabled={!customGroupInput.trim()}
                onPress={() => void handleMoveToGroup(customGroupInput)}
                style={[
                  styles.modalBtn,
                  {
                    backgroundColor: colors.foreground,
                    opacity: customGroupInput.trim() ? 1 : 0.4,
                  },
                ]}
              >
                <Text style={[styles.modalBtnText, { color: colors.surface0 }]}>Move</Text>
              </Pressable>
            </View>
          </View>
        </Modal.Content>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  toolbar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingTop: 8,
    paddingBottom: 6,
  },
  toolbarLabel: {
    fontSize: 12,
    fontWeight: "500",
  },
  toolbarActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  toolbarBtn: {
    padding: 5,
    borderRadius: 6,
  },
  filterBadgeDot: {
    position: "absolute",
    top: -2,
    right: -2,
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
  filterPanel: {
    marginHorizontal: 10,
    marginBottom: 8,
    padding: 8,
    borderRadius: 10,
    borderWidth: 1,
    gap: 6,
  },
  filterSearchBox: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  filterInput: {
    flex: 1,
    fontSize: 12,
    padding: 0,
  },
  filterSection: {
    gap: 2,
  },
  filterSectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 6,
    paddingBottom: 2,
  },
  filterHeading: {
    fontSize: 11,
    fontWeight: "500",
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  filterMenuList: {
    gap: 1,
  },
  filterMenuRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 6,
  },
  filterMenuText: {
    fontSize: 12,
    fontWeight: "400",
  },
  filterMenuTextActive: {
    fontWeight: "500",
  },
  filterDivider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: 2,
  },
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    paddingHorizontal: 4,
  },
  subtleChip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  subtleChipText: {
    fontSize: 11.5,
    fontWeight: "500",
  },
  clearFiltersBtn: {
    paddingTop: 6,
    marginTop: 2,
    borderTopWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
  },
  resetLink: {
    fontSize: 11.5,
    fontWeight: "500",
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 8,
    paddingBottom: 20,
    gap: 6,
  },
  pinnedSection: {
    paddingBottom: 8,
    marginBottom: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 2,
  },
  pinnedHeading: {
    fontSize: 11,
    fontWeight: "500",
    paddingHorizontal: 8,
    paddingBottom: 3,
  },
  groupBlock: {
    gap: 4,
  },
  /* Prominent company accordion header — visually larger than nested projects & workspaces */
  groupHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  groupHeaderLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  groupTitle: {
    fontSize: 15,
    fontWeight: "700",
    letterSpacing: -0.1,
    flexShrink: 1,
  },
  groupHeaderRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  groupAttentionDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  groupCountText: {
    fontSize: 11,
    fontWeight: "500",
    fontVariant: ["tabular-nums"],
  },
  groupBody: {
    marginLeft: 12,
    paddingLeft: 8,
    borderLeftWidth: StyleSheet.hairlineWidth,
    gap: 6,
    paddingTop: 2,
    paddingBottom: 6,
  },
  projectBlock: {
    gap: 2,
  },
  projectHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 6,
    paddingVertical: 4,
    borderRadius: 6,
    gap: 6,
  },
  projectHeaderBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    flex: 1,
    minWidth: 0,
  },
  projectIconSlot: {
    width: 15,
    height: 15,
    alignItems: "center",
    justifyContent: "center",
  },
  projectHeaderActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },
  projectIconImg: {
    width: 15,
    height: 15,
    borderRadius: 3.5,
  },
  projectAvatar: {
    width: 15,
    height: 15,
    borderRadius: 3.5,
    alignItems: "center",
    justifyContent: "center",
  },
  projectAvatarText: {
    fontSize: 9.5,
    fontWeight: "700",
    color: "#ffffff",
  },
  projectTitle: {
    fontSize: 12.5,
    fontWeight: "500",
    flexShrink: 1,
  },
  projectCount: {
    fontSize: 11,
    fontVariant: ["tabular-nums"],
  },
  rowIconBtn: {
    padding: 3,
    borderRadius: 4,
  },
  workspaceList: {
    gap: 1,
  },
  workspaceRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 7,
    gap: 8,
  },
  workspaceMain: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  workspaceTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  statusDot: {
    width: 5.5,
    height: 5.5,
    borderRadius: 3,
    flexShrink: 0,
  },
  workspaceTitle: {
    fontSize: 12,
    fontWeight: "400",
  },
  workspaceTitleActive: {
    fontWeight: "600",
  },
  diffRow: {
    flexDirection: "row",
    gap: 6,
  },
  diffText: {
    fontSize: 10,
    fontWeight: "500",
    fontVariant: ["tabular-nums"],
  },
  workspaceRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    flexShrink: 0,
  },
  timeText: {
    fontSize: 10.5,
    fontVariant: ["tabular-nums"],
  },
  emptyNewWsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 7,
  },
  emptyNewWsText: {
    fontSize: 11.5,
  },
  emptyState: {
    fontSize: 12,
    textAlign: "center",
    paddingVertical: 20,
  },
  modalBody: {
    gap: 12,
  },
  modalHint: {
    fontSize: 12,
  },
  modalText: {
    fontSize: 13,
    lineHeight: 19,
  },
  modalInput: {
    fontSize: 13,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 6,
    borderWidth: 1,
  },
  modalActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 8,
    marginTop: 4,
  },
  modalBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 6,
  },
  modalBtnText: {
    fontSize: 12.5,
    fontWeight: "600",
  },
});
