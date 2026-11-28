import { useCallback, useEffect, useMemo, useState } from "react";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";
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
import { Icon, ScrollView, TextInput } from "@getpaseo/plugin/client/ui";
import { readProjectIconsRpc } from "../shared/contracts";
import { compareGroups, resolveProjectGroup } from "../shared/grouping";
import {
  DEFAULT_SIDEBAR_CONFIG,
  sidebarConfigSettings,
  sidebarDeviceSettings,
  type SidebarConfig,
} from "../shared/settings";
import { formatCompactTime } from "../shared/time";

const AVATAR_COLORS = [
  "#6366f1",
  "#10b981",
  "#f59e0b",
  "#ec4899",
  "#06b6d4",
  "#8b5cf6",
  "#ef4444",
  "#14b8a6",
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

function WorkspaceRow({
  workspaceRef,
  active,
  navigation,
  theme,
}: {
  workspaceRef: WorkspaceRef;
  active: boolean;
  navigation: PluginSidebarViewProps["navigation"];
  theme: PluginSidebarViewProps["theme"];
}) {
  const ws = useWorkspace(workspaceRef);
  const paseo = usePaseo();
  if (!ws || ws.background) return null;

  const colors = theme.colors;
  const label = ws.title?.trim() || ws.branch?.trim() || ws.name;
  const timeText = formatCompactTime(ws.lastPromptAt ?? ws.createdAt);
  const dotColor = indicatorColor(ws.indicator, colors);
  const isActiveState = ws.indicator !== "done";
  const hasDiff = ws.diffStat && (ws.diffStat.additions > 0 || ws.diffStat.deletions > 0);

  return (
    <Pressable
      onPress={() => navigation.openWorkspace(workspaceRef)}
      style={({ pressed }) => [
        styles.workspaceRow,
        active && { backgroundColor: colors.surface2 },
        pressed && { opacity: 0.75 },
      ]}
    >
      <View style={styles.workspaceMain}>
        <View
          style={[
            styles.statusDot,
            { backgroundColor: dotColor, opacity: isActiveState ? 1 : 0.45 },
          ]}
        />
        <View style={styles.workspaceTextCol}>
          <Text
            style={[
              styles.workspaceTitle,
              { color: active ? colors.foreground : colors.foreground },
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
          <Pressable
            accessibilityLabel="Unpin workspace"
            hitSlop={6}
            onPress={(e) => {
              e.stopPropagation?.();
              void paseo.workspaces.ref(workspaceRef).setPinned(false);
            }}
          >
            <Icon name="Pin" size={11} color={colors.foregroundMuted} />
          </Pressable>
        ) : null}
        {timeText ? (
          <Text style={[styles.timeText, { color: colors.foregroundMuted }]} numberOfLines={1}>
            {timeText}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

function ProjectSection({
  projectRef,
  shortName,
  iconUri,
  workspaceRefs,
  collapsed,
  onToggleCollapse,
  activeWorkspaceKey,
  navigation,
  theme,
}: {
  projectRef: ProjectRef;
  shortName: string;
  iconUri?: string;
  workspaceRefs: readonly WorkspaceRef[];
  collapsed: boolean;
  onToggleCollapse: () => void;
  activeWorkspaceKey: string | null;
  navigation: PluginSidebarViewProps["navigation"];
  theme: PluginSidebarViewProps["theme"];
}) {
  const colors = theme.colors;

  return (
    <View style={styles.projectBlock}>
      <View style={styles.projectHeaderRow}>
        <Pressable
          onPress={onToggleCollapse}
          style={({ pressed }) => [styles.projectHeaderBtn, pressed && { opacity: 0.7 }]}
        >
          <ProjectAvatar name={shortName} iconUri={iconUri} />
          <Text style={[styles.projectTitle, { color: colors.foregroundMuted }]} numberOfLines={1}>
            {shortName}
          </Text>
          {collapsed && workspaceRefs.length > 0 ? (
            <Text style={[styles.projectCount, { color: colors.foregroundMuted }]}>
              {workspaceRefs.length}
            </Text>
          ) : null}
        </Pressable>
        <Pressable
          accessibilityLabel={`New workspace in ${shortName}`}
          hitSlop={6}
          onPress={() => navigation.openProject(projectRef)}
          style={({ pressed }) => [styles.newWsIconBtn, pressed && { opacity: 0.6 }]}
        >
          <Icon name="Plus" size={14} color={colors.foregroundMuted} />
        </Pressable>
      </View>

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
              />
            ))}
          </View>
        ) : (
          <Pressable
            onPress={() => navigation.openProject(projectRef)}
            style={({ pressed }) => [styles.emptyNewWsRow, pressed && { opacity: 0.7 }]}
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

/** Collects project snapshot + workspaces to participate in group sorting and status rollups. */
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
    });
  }, [
    ws?.project.key,
    ws?.indicator,
    ws?.pinnedAt,
    ws?.background,
    ws?.title,
    ws?.branch,
    ws?.name,
    workspaceRef.key,
    onResolve,
  ]);
  return null;
}

export function GroupedSidebarView(props: PluginSidebarViewProps) {
  const { active, navigation, theme } = props;
  const colors = theme.colors;

  const hostSettings = useSettings(sidebarConfigSettings);
  const deviceSettings = useSettings(sidebarDeviceSettings);
  const readIcons = useRpc(readProjectIconsRpc);

  const config: SidebarConfig =
    hostSettings.status === "ready" ? hostSettings.values : DEFAULT_SIDEBAR_CONFIG;

  const projectRefs = useProjects({ orderBy: "displayName" });
  const workspaceRefs = useWorkspaces({ orderBy: ["lastPromptAt", "desc"] });

  const [filterText, setFilterText] = useState("");
  const [showFilter, setShowFilter] = useState(false);
  const [iconsByProjectId, setIconsByProjectId] = useState<Record<string, string>>({});

  // Local optimistic collapse state synced with device settings
  const [localCollapsedGroups, setLocalCollapsedGroups] = useState<Set<string> | null>(null);
  const [localCollapsedProjects, setLocalCollapsedProjects] = useState<Set<string> | null>(null);

  const collapsedGroups = useMemo(() => {
    if (localCollapsedGroups) return localCollapsedGroups;
    if (deviceSettings.status === "ready") return new Set(deviceSettings.values.collapsedGroups);
    return new Set<string>();
  }, [localCollapsedGroups, deviceSettings]);

  const collapsedProjects = useMemo(() => {
    if (localCollapsedProjects) return localCollapsedProjects;
    if (deviceSettings.status === "ready") return new Set(deviceSettings.values.collapsedProjects);
    return new Set<string>();
  }, [localCollapsedProjects, deviceSettings]);

  const persistDeviceState = useCallback(
    (nextGroups: Set<string>, nextProjects: Set<string>) => {
      setLocalCollapsedGroups(nextGroups);
      setLocalCollapsedProjects(nextProjects);
      if (deviceSettings.status === "ready") {
        void deviceSettings.save(
          {
            collapsedGroups: [...nextGroups],
            collapsedProjects: [...nextProjects],
          },
          deviceSettings.revision,
        );
      }
    },
    [deviceSettings],
  );

  // Maintain lightweight lookup maps fed by per-entity subscribers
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
    }) => {
      setWorkspaceMeta((prev) => {
        const cur = prev[entry.key];
        if (
          cur &&
          cur.projectKey === entry.projectKey &&
          cur.indicator === entry.indicator &&
          cur.pinned === entry.pinned &&
          cur.background === entry.background &&
          cur.searchable === entry.searchable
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
          },
        };
      });
    },
    [],
  );

  // Load real project icons whenever projects or icon revisions change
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

  // Pinned workspaces (shown at the very top, matching Paseo default)
  const pinnedWorkspaceRefs = useMemo(() => {
    return workspaceRefs.filter((ref) => {
      const m = workspaceMeta[ref.key];
      if (!m || m.background || !m.pinned) return false;
      if (!query) return true;
      return m.searchable.includes(query);
    });
  }, [workspaceRefs, workspaceMeta, query]);

  // Build sorted company accordions
  const groups = useMemo(() => {
    const wsByProject = new Map<string, WorkspaceRef[]>();
    for (const ref of workspaceRefs) {
      const m = workspaceMeta[ref.key];
      if (!m || m.background) continue;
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
      const wsList = wsByProject.get(projectRef.key) ?? [];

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
  }, [projectRefs, workspaceRefs, projectMeta, workspaceMeta, config, query]);

  const allCollapsed = groups.length > 0 && groups.every((g) => collapsedGroups.has(g.name));

  const toggleGroup = (name: string) => {
    const next = new Set(collapsedGroups);
    if (next.has(name)) next.delete(name);
    else next.add(name);
    persistDeviceState(next, collapsedProjects);
  };

  const toggleProject = (projectId: string) => {
    const next = new Set(collapsedProjects);
    if (next.has(projectId)) next.delete(projectId);
    else next.add(projectId);
    persistDeviceState(collapsedGroups, next);
  };

  const toggleAllGroups = () => {
    const next = allCollapsed ? new Set<string>() : new Set(groups.map((g) => g.name));
    persistDeviceState(next, collapsedProjects);
  };

  const activeWorkspaceKey = active.workspace?.key ?? null;

  return (
    <View style={styles.root}>
      {/* Hidden per-entity hooks keep updates reactive without full-list churn */}
      {projectRefs.map((ref) => (
        <ProjectCollector key={`pc:${ref.key}`} projectRef={ref} config={config} onResolve={onProjectResolve} />
      ))}
      {workspaceRefs.map((ref) => (
        <WorkspaceCollector key={`wc:${ref.key}`} workspaceRef={ref} onResolve={onWorkspaceResolve} />
      ))}

      <View style={styles.toolbar}>
        <Text style={[styles.toolbarLabel, { color: colors.foregroundMuted }]}>Workspaces</Text>
        <View style={styles.toolbarActions}>
          <Pressable
            accessibilityLabel="Filter workspaces"
            hitSlop={6}
            onPress={() => {
              setShowFilter((v) => !v);
              if (showFilter) setFilterText("");
            }}
            style={({ pressed }) => [styles.toolbarBtn, pressed && { opacity: 0.6 }]}
          >
            <Icon name="Search" size={14} color={showFilter ? colors.accent : colors.foregroundMuted} />
          </Pressable>
          <Pressable
            accessibilityLabel={allCollapsed ? "Expand all groups" : "Collapse all groups"}
            hitSlop={6}
            onPress={toggleAllGroups}
            style={({ pressed }) => [styles.toolbarBtn, pressed && { opacity: 0.6 }]}
          >
            <Icon
              name={allCollapsed ? "ChevronsDownUp" : "ChevronsUpDown"}
              size={14}
              color={colors.foregroundMuted}
            />
          </Pressable>
        </View>
      </View>

      {showFilter ? (
        <View style={[styles.filterBox, { backgroundColor: colors.surface2, borderColor: colors.border }]}>
          <TextInput
            value={filterText}
            onChangeText={setFilterText}
            placeholder="Filter company, project, or branch…"
            placeholderTextColor={colors.foregroundMuted}
            style={[styles.filterInput, { color: colors.foreground }]}
            autoFocus
          />
          {filterText ? (
            <Pressable onPress={() => setFilterText("")} hitSlop={6}>
              <Icon name="X" size={13} color={colors.foregroundMuted} />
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
              />
            ))}
          </View>
        ) : null}

        {groups.map((group) => {
          const isCollapsed = !query && collapsedGroups.has(group.name);
          const hasAttention = group.topIndicator !== "done";

          return (
            <View key={group.name} style={styles.groupBlock}>
              <Pressable
                onPress={() => toggleGroup(group.name)}
                style={({ pressed }) => [
                  styles.groupHeader,
                  pressed && { opacity: 0.75 },
                ]}
              >
                <View style={styles.groupHeaderLeft}>
                  <Icon
                    name={isCollapsed ? "ChevronRight" : "ChevronDown"}
                    size={14}
                    color={colors.foregroundMuted}
                  />
                  <Text style={[styles.groupTitle, { color: colors.foreground }]} numberOfLines={1}>
                    {group.name}
                  </Text>
                </View>

                <View style={styles.groupHeaderRight}>
                  {isCollapsed && hasAttention ? (
                    <View
                      style={[
                        styles.statusDot,
                        { backgroundColor: indicatorColor(group.topIndicator, colors) },
                      ]}
                    />
                  ) : null}
                  <View style={[styles.countPill, { backgroundColor: colors.surface2 }]}>
                    <Text style={[styles.countPillText, { color: colors.foregroundMuted }]}>
                      {group.totalWorkspaces > 0
                        ? `${group.projects.length} · ${group.totalWorkspaces}`
                        : String(group.projects.length)}
                    </Text>
                  </View>
                </View>
              </Pressable>

              {!isCollapsed ? (
                <View style={[styles.groupBody, { borderLeftColor: colors.border }]}>
                  {group.projects.map((proj) => (
                    <ProjectSection
                      key={proj.projectRef.key}
                      projectRef={proj.projectRef}
                      shortName={proj.shortName}
                      iconUri={iconsByProjectId[proj.id]}
                      workspaceRefs={proj.workspaceRefs}
                      collapsed={!query && collapsedProjects.has(proj.id)}
                      onToggleCollapse={() => toggleProject(proj.id)}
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
            {query ? "No matching projects or workspaces." : "No projects yet."}
          </Text>
        ) : null}
      </ScrollView>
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
    paddingHorizontal: 12,
    paddingTop: 6,
    paddingBottom: 6,
  },
  toolbarLabel: {
    fontSize: 12,
    fontWeight: "500",
  },
  toolbarActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  toolbarBtn: {
    padding: 3,
    borderRadius: 5,
  },
  filterBox: {
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: 10,
    marginBottom: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  filterInput: {
    flex: 1,
    fontSize: 12,
    padding: 0,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 6,
    paddingBottom: 16,
    gap: 4,
  },
  pinnedSection: {
    paddingBottom: 8,
    marginBottom: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 2,
  },
  pinnedHeading: {
    fontSize: 11,
    fontWeight: "600",
    paddingHorizontal: 8,
    paddingBottom: 3,
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  groupBlock: {
    marginBottom: 2,
  },
  groupHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 6,
    paddingVertical: 6,
    borderRadius: 6,
  },
  groupHeaderLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flex: 1,
    minWidth: 0,
  },
  groupTitle: {
    fontSize: 13,
    fontWeight: "600",
    flexShrink: 1,
  },
  groupHeaderRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  countPill: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 999,
  },
  countPillText: {
    fontSize: 10,
    fontWeight: "500",
    fontVariant: ["tabular-nums"],
  },
  groupBody: {
    marginLeft: 12,
    paddingLeft: 6,
    borderLeftWidth: StyleSheet.hairlineWidth,
    gap: 4,
    paddingTop: 2,
    paddingBottom: 4,
  },
  projectBlock: {
    gap: 2,
  },
  projectHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 4,
    paddingVertical: 4,
    gap: 6,
  },
  projectHeaderBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    flex: 1,
    minWidth: 0,
  },
  projectIconImg: {
    width: 16,
    height: 16,
    borderRadius: 4,
  },
  projectAvatar: {
    width: 16,
    height: 16,
    borderRadius: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  projectAvatarText: {
    fontSize: 10,
    fontWeight: "700",
    color: "#ffffff",
  },
  projectTitle: {
    fontSize: 13,
    fontWeight: "500",
    flexShrink: 1,
  },
  projectCount: {
    fontSize: 11,
    fontVariant: ["tabular-nums"],
  },
  newWsIconBtn: {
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
    paddingVertical: 6,
    borderRadius: 6,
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
    width: 6,
    height: 6,
    borderRadius: 3,
    flexShrink: 0,
  },
  workspaceTitle: {
    fontSize: 13,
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
    gap: 6,
    flexShrink: 0,
  },
  timeText: {
    fontSize: 11,
    fontVariant: ["tabular-nums"],
  },
  emptyNewWsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  emptyNewWsText: {
    fontSize: 12,
  },
  emptyState: {
    fontSize: 12,
    textAlign: "center",
    paddingVertical: 20,
  },
});
