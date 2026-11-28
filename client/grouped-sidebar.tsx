import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Image, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import type { WorkspaceIndicator } from "@getpaseo/plugin";
import {
  openExternalUrl,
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
import {
  compareGroups,
  compareProjectsByOrder,
  reorderKeys,
  resolveProjectGroup,
} from "../shared/grouping";
import {
  DEFAULT_DEVICE_STATE,
  DEFAULT_SIDEBAR_CONFIG,
  sidebarConfigSettings,
  sidebarDeviceSettings,
  type ChecksDisplay,
  type SidebarConfig,
  type SidebarDeviceState,
  type StatusFilter,
  type TitleSource,
  type TrailingDisplay,
} from "../shared/settings";
import { formatCompactTime } from "../shared/time";
import {
  ContextMenuArea,
  ContextMenuHost,
  type ContextMenuItem,
  type ContextMenuState,
} from "./context-menu";
import { DisplayPreferencesPopover, type FilterableProject } from "./display-menu";
import {
  useWebDragAndDrop,
  type DragPayload,
  type DropPlacement,
} from "./drag-reorder";
import {
  getPaseoStatusDotPalette,
  PASEO_FONT_SIZE,
  PASEO_ICON_SIZE,
  PASEO_RADIUS,
  PASEO_ROW_HEIGHT,
  PASEO_SPACING,
  PASEO_TITLE_LINE_HEIGHT,
  PASEO_UI_FONT_FAMILY,
} from "./paseo-tokens";
import { ProjectIconWithStatusBadge, WorkspaceStatusGlyph } from "./status-ring";
import { ActionIconButton, TooltipProvider } from "./tooltip";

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

interface WorkspacePrInfo {
  number: number;
  url: string;
  state: "open" | "merged" | "closed" | "draft";
  checksStatus: "success" | "failure" | "pending" | "none";
}

function extractPrInfo(raw: unknown): WorkspacePrInfo | null {
  if (!raw || typeof raw !== "object") return null;
  const ws = raw as {
    githubRuntime?: {
      pullRequest?: {
        number?: number;
        url?: string;
        state?: string;
        isMerged?: boolean;
        isDraft?: boolean;
        checksStatus?: string;
      } | null;
    } | null;
  };
  const pr = ws.githubRuntime?.pullRequest;
  if (!pr || typeof pr.number !== "number" || typeof pr.url !== "string") return null;

  let state: WorkspacePrInfo["state"] = "open";
  const rawState = (pr.state ?? "").toLowerCase();
  if (pr.isMerged || rawState === "merged") state = "merged";
  else if (rawState === "closed") state = "closed";
  else if (pr.isDraft) state = "draft";

  const rawChecks = pr.checksStatus;
  const checksStatus: WorkspacePrInfo["checksStatus"] =
    rawChecks === "success" || rawChecks === "failure" || rawChecks === "pending"
      ? rawChecks
      : "none";

  return { number: pr.number, url: pr.url, state, checksStatus };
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
      return indicator === "needs_input";
    case "attention":
      return indicator === "attention";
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

/**
 * Self-updating compact timestamp matching Paseo's `WorkspaceTimestamp`:
 * only this tiny `<Text>` re-renders when the relative label actually changes.
 */
const CompactTimestamp = memo(function CompactTimestamp({
  iso,
  color,
}: {
  iso: string | null | undefined;
  color: string;
}) {
  const [label, setLabel] = useState(() => formatCompactTime(iso));

  useEffect(() => {
    setLabel(formatCompactTime(iso));
    if (!iso) return;
    const ts = Date.parse(iso);
    if (!Number.isFinite(ts)) return;
    // Past 7 days the label is a static calendar date ("Nov 20") and never changes.
    if (Date.now() - ts >= 7 * 24 * 60 * 60 * 1000) return;

    const intervalMs = Date.now() - ts < 60 * 60 * 1000 ? 30_000 : 5 * 60_000;
    const id = setInterval(() => {
      const next = formatCompactTime(iso);
      setLabel((prev) => (prev === next ? prev : next));
    }, intervalMs);
    return () => clearInterval(id);
  }, [iso]);

  if (!label) return null;
  return (
    <Text style={[styles.timeText, { color }]} numberOfLines={1}>
      {label}
    </Text>
  );
});

/** Matches Paseo's `SidebarSectionHeader` collapsible title with hover chevron. */
function CollapsibleSectionHeading({
  title,
  collapsed,
  onToggle,
  colors,
}: {
  title: string;
  collapsed: boolean;
  onToggle: () => void;
  colors: PluginSidebarViewProps["theme"]["colors"];
}) {
  const [hovered, setHovered] = useState(false);
  return (
    <View onPointerEnter={() => setHovered(true)} onPointerLeave={() => setHovered(false)}>
      <Pressable onPress={onToggle} style={styles.sectionHeadingBtn}>
        <Text style={[styles.pinnedHeading, { color: colors.foregroundMuted }]}>{title}</Text>
        {hovered || collapsed ? (
          <Icon
            name={collapsed ? "ChevronRight" : "ChevronDown"}
            size={PASEO_ICON_SIZE.xs}
            color={colors.foregroundMuted}
          />
        ) : null}
      </Pressable>
    </View>
  );
}

/**
 * Matches Paseo's `WorkspaceMetaRow` (`packages/app/src/components/sidebar/workspace-meta-row/index.tsx`):
 * renders Branch, PR badge, CI Checks, and Labels as peers on one line separated by `·`.
 */
function WorkspaceMetaRow({
  branch,
  pr,
  labels,
  showBranch,
  showPullRequest,
  showLabels,
  checksDisplay,
  colors,
}: {
  branch: string | null;
  pr: WorkspacePrInfo | null;
  labels: readonly string[];
  showBranch: boolean;
  showPullRequest: boolean;
  showLabels: boolean;
  checksDisplay: ChecksDisplay;
  colors: PluginSidebarViewProps["theme"]["colors"];
}) {
  const [prHovered, setPrHovered] = useState(false);
  const dotPalette = getPaseoStatusDotPalette(colors);

  const visibleBranch = showBranch && branch ? branch : null;
  const visiblePr = showPullRequest && pr ? pr : null;
  const showChecks = Boolean(visiblePr && checksDisplay !== "none" && visiblePr.checksStatus !== "none");
  const visibleLabels = showLabels && labels.length > 0 ? labels : [];

  if (!visibleBranch && !visiblePr && visibleLabels.length === 0) return null;

  const prIconName =
    visiblePr?.state === "merged"
      ? "GitMerge"
      : visiblePr?.state === "closed"
        ? "GitPullRequestClosed"
        : visiblePr?.state === "draft"
          ? "GitPullRequestDraft"
          : "GitPullRequest";

  const prColor =
    visiblePr?.state === "merged"
      ? dotPalette.merged
      : visiblePr?.state === "closed"
        ? colors.statusDanger
        : visiblePr?.state === "draft"
          ? colors.foregroundMuted
          : colors.statusSuccess;

  const checkIconName =
    visiblePr?.checksStatus === "success"
      ? "CircleCheck"
      : visiblePr?.checksStatus === "failure"
        ? "CircleX"
        : "Clock";
  const checkColor =
    visiblePr?.checksStatus === "success"
      ? colors.statusSuccess
      : visiblePr?.checksStatus === "failure"
        ? colors.statusDanger
        : colors.statusWarning;
  const checkLabel =
    visiblePr?.checksStatus === "success"
      ? "passed"
      : visiblePr?.checksStatus === "failure"
        ? "failed"
        : "running";

  const nodes: Array<{ key: string; node: React.ReactNode }> = [];

  if (visibleBranch) {
    nodes.push({
      key: "branch",
      node: (
        <View style={styles.metaItem}>
          <Icon name="GitBranch" size={PASEO_ICON_SIZE.xs} color={colors.foregroundMuted} />
          <Text style={[styles.metaBranchText, { color: colors.foregroundMuted }]} numberOfLines={1}>
            {visibleBranch}
          </Text>
        </View>
      ),
    });
  }

  if (visiblePr) {
    nodes.push({
      key: "pr",
      node: (
        <View onPointerEnter={() => setPrHovered(true)} onPointerLeave={() => setPrHovered(false)}>
          <Pressable
            accessibilityLabel={`Open pull request #${visiblePr.number}`}
            onPress={(e) => {
              e.stopPropagation?.();
              void openExternalUrl(visiblePr.url);
            }}
            style={styles.prBadge}
          >
            <Icon
              name={prHovered ? "ExternalLink" : prIconName}
              size={PASEO_ICON_SIZE.xs}
              color={prHovered ? colors.foreground : prColor}
            />
            <Text
              style={[
                styles.metaText,
                { color: prHovered ? colors.foreground : colors.foregroundMuted },
              ]}
            >
              {visiblePr.number}
            </Text>
          </Pressable>
        </View>
      ),
    });
  }

  if (showChecks) {
    nodes.push({
      key: "checks",
      node: (
        <View style={styles.checkBadge}>
          <Icon name={checkIconName} size={PASEO_ICON_SIZE.xs} color={checkColor} />
          {checksDisplay === "iconAndText" ? (
            <Text style={[styles.metaText, { color: checkColor }]}>{checkLabel}</Text>
          ) : null}
        </View>
      ),
    });
  }

  if (visibleLabels.length > 0) {
    nodes.push({
      key: "labels",
      node: (
        <View style={styles.metaLabelsRow}>
          {visibleLabels.slice(0, 3).map((lbl) => (
            <View
              key={lbl}
              style={[
                styles.labelChip,
                { backgroundColor: colors.surface2, borderColor: colors.border },
              ]}
            >
              <Text style={[styles.labelChipText, { color: colors.foregroundMuted }]} numberOfLines={1}>
                {lbl}
              </Text>
            </View>
          ))}
        </View>
      ),
    });
  }

  return (
    <View style={styles.metaRow}>
      {nodes.map((entry, idx) => (
        <Fragment key={entry.key}>
          {idx > 0 ? <Text style={[styles.metaSep, { color: colors.foregroundMuted }]}>·</Text> : null}
          {entry.node}
        </Fragment>
      ))}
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
  indented,
  pr,
  titleSource,
  showBranch,
  showPullRequest,
  showLabels,
  checksDisplay,
  trailing,
  showBackground,
  navigation,
  theme,
  onOpenMenu,
  onRequestRename,
  onRequestArchive,
}: {
  workspaceRef: WorkspaceRef;
  active: boolean;
  indented: boolean;
  pr: WorkspacePrInfo | null;
  titleSource: TitleSource;
  showBranch: boolean;
  showPullRequest: boolean;
  showLabels: boolean;
  checksDisplay: ChecksDisplay;
  trailing: TrailingDisplay;
  showBackground: boolean;
  navigation: PluginSidebarViewProps["navigation"];
  theme: PluginSidebarViewProps["theme"];
  onOpenMenu: (menu: ContextMenuState) => void;
  onRequestRename: (target: RenameTarget) => void;
  onRequestArchive: (target: ArchiveTarget) => void;
}) {
  const ws = useWorkspace(workspaceRef);
  const paseo = usePaseo();
  const toast = useToast();
  const [hovered, setHovered] = useState(false);

  if (!ws || (!showBackground && ws.background)) return null;

  const colors = theme.colors;
  const isArchiving = Boolean(ws.archivingAt);
  const label =
    titleSource === "branch"
      ? ws.branch?.trim() || ws.title?.trim() || ws.name
      : ws.title?.trim() || ws.branch?.trim() || ws.name;
  const metaBranch =
    showBranch &&
    titleSource === "title" &&
    ws.branch?.trim() &&
    ws.branch.trim() !== label
      ? ws.branch.trim()
      : null;
  const timestampIso = ws.statusEnteredAt ?? ws.lastPromptAt ?? ws.createdAt;
  const hasDiff = Boolean(
    ws.diffStat && (ws.diffStat.additions > 0 || ws.diffStat.deletions > 0),
  );
  const rowBg = active ? colors.surface2 : hovered ? colors.surface1 : colors.surface0;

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

    if (pr) {
      items.push({
        id: "open-pr",
        label: `Open PR #${pr.number}`,
        icon: "ExternalLink",
        separatorBefore: true,
        onPress: () => void openExternalUrl(pr.url),
      });
    }

    if (ws.branch) {
      items.push({
        id: "copy-branch",
        label: "Copy branch name",
        icon: "GitBranch",
        separatorBefore: !pr,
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
        separatorBefore: !pr && !ws.branch,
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
    setHovered(false);
    onOpenMenu({ title: label, x, y, items: buildMenuItems() });
  };

  const scrimWebStyle =
    Platform.OS === "web"
      ? ({
          backgroundImage: `linear-gradient(90deg, transparent 0%, ${rowBg} 44%, ${rowBg} 100%)`,
        } as object)
      : { backgroundColor: rowBg };

  return (
    <ContextMenuArea
      onContextMenu={isArchiving ? undefined : openContextAt}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
    >
      <Pressable
        disabled={isArchiving}
        onPress={() => navigation.openWorkspace(workspaceRef)}
        onLongPress={() => openContextAt(16, 120)}
        style={({ pressed }) => [
          styles.workspaceRow,
          indented && styles.workspaceRowIndented,
          active && { backgroundColor: colors.surface2 },
          !active && hovered && !isArchiving && { backgroundColor: colors.surface1 },
          isArchiving && { opacity: 0.55 },
          pressed && { opacity: 0.8 },
        ]}
      >
        <View style={styles.workspaceMain}>
          <View style={styles.statusDotSlot}>
            <WorkspaceStatusGlyph indicator={ws.indicator} colors={colors} />
          </View>
          <View style={styles.workspaceTextCol}>
            <View style={styles.workspaceTitleRow}>
              <Text
                style={[
                  styles.workspaceTitle,
                  { color: colors.foreground },
                  (hovered || active) && styles.workspaceTitleBright,
                ]}
                numberOfLines={1}
              >
                {label}
              </Text>
              <View style={styles.workspaceTrailingStatic}>
                {isArchiving ? (
                  <Text style={[styles.archivingText, { color: colors.foregroundMuted }]}>
                    Archiving…
                  </Text>
                ) : (
                  <>
                    {ws.pinnedAt ? (
                      <Icon name="Pin" size={11} color={colors.foregroundMuted} />
                    ) : null}
                    {trailing === "timestamp" ? (
                      <CompactTimestamp iso={timestampIso} color={colors.foregroundMuted} />
                    ) : trailing === "diff" && hasDiff ? (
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
                  </>
                )}
              </View>
            </View>

            <WorkspaceMetaRow
              branch={metaBranch}
              pr={pr}
              labels={ws.labels}
              showBranch={showBranch}
              showPullRequest={showPullRequest}
              showLabels={showLabels}
              checksDisplay={checksDisplay}
              colors={colors}
            />
          </View>
        </View>

        {/* Paseo-style trailing action scrim + Archive / More overlay on hover */}
        {hovered && !isArchiving ? (
          <View style={styles.trailingOverlayWrap} pointerEvents="box-none">
            <View style={[styles.trailingScrim, scrimWebStyle]} pointerEvents="none" />
            <View style={styles.trailingOverlayButtons}>
              <ActionIconButton
                icon="Archive"
                size={PASEO_ICON_SIZE.sm}
                tooltip="Archive workspace"
                padding={3}
                colors={colors}
                onPress={(e) => {
                  e.stopPropagation?.();
                  onRequestArchive({ workspaceRef, label });
                }}
              />
              <ActionIconButton
                icon="MoreVertical"
                size={PASEO_ICON_SIZE.sm}
                tooltip="More options"
                padding={3}
                colors={colors}
                onPress={(e) => {
                  e.stopPropagation?.();
                  const ev = e.nativeEvent as {
                    clientX?: number;
                    clientY?: number;
                    pageX?: number;
                    pageY?: number;
                  };
                  openContextAt(ev.clientX ?? ev.pageX ?? 180, ev.clientY ?? ev.pageY ?? 180);
                }}
              />
            </View>
          </View>
        ) : null}
      </Pressable>
    </ContextMenuArea>
  );
}

function ProjectSection({
  projectRef,
  projectId,
  shortName,
  rootPath,
  groupName,
  iconUri,
  topIndicator,
  workspaceRefs,
  prByWorkspaceId,
  titleSource,
  showBranch,
  showPullRequest,
  showLabels,
  checksDisplay,
  trailing,
  showBackground,
  collapsed,
  selected,
  onSelectProject,
  compact,
  canMoveUp,
  canMoveDown,
  activeDrag,
  onDragStart,
  onDragEnd,
  onDropProjectOnProject,
  onMoveProjectStep,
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
  rootPath: string;
  groupName: string;
  iconUri?: string;
  topIndicator: WorkspaceIndicator;
  workspaceRefs: readonly WorkspaceRef[];
  prByWorkspaceId: Readonly<Record<string, WorkspacePrInfo>>;
  titleSource: TitleSource;
  showBranch: boolean;
  showPullRequest: boolean;
  showLabels: boolean;
  checksDisplay: ChecksDisplay;
  trailing: TrailingDisplay;
  showBackground: boolean;
  collapsed: boolean;
  selected: boolean;
  onSelectProject: () => void;
  compact: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  activeDrag: DragPayload | null;
  onDragStart: (payload: DragPayload) => void;
  onDragEnd: () => void;
  onDropProjectOnProject: (
    draggedProjectId: string,
    fromGroup: string,
    targetProjectId: string,
    targetGroup: string,
    placement: "before" | "after",
  ) => void;
  onMoveProjectStep: (groupName: string, projectId: string, delta: -1 | 1) => void;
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
  const toast = useToast();
  const isTouch = compact || Platform.OS !== "web";
  const [hovered, setHovered] = useState(false);
  const [emptyHovered, setEmptyHovered] = useState(false);
  const [dropPlacement, setDropPlacement] = useState<DropPlacement | null>(null);
  const headerRef = useRef<View | null>(null);

  const isDraggingSelf = activeDrag?.kind === "project" && activeDrag.projectId === projectId;
  const projectRowBg = selected ? colors.surface2 : hovered ? colors.surface1 : colors.surface0;

  useWebDragAndDrop({
    ref: headerRef,
    enabled: !compact,
    dragPayload: { kind: "project", projectId, fromGroup: groupName },
    activeDrag,
    onDragStart,
    onDragEnd,
    canDrop: (drag) => drag.kind === "project" && drag.projectId !== projectId,
    resolvePlacement: (_drag, ratioY) => (ratioY < 0.5 ? "before" : "after"),
    onHoverTarget: setDropPlacement,
    onDropPayload: (drag, placement) => {
      if (drag.kind !== "project") return;
      onDropProjectOnProject(
        drag.projectId,
        drag.fromGroup,
        projectId,
        groupName,
        placement === "after" ? "after" : "before",
      );
    },
  });

  const openProjectMenu = (x: number, y: number) => {
    setHovered(false);
    const items: ContextMenuItem[] = [
      {
        id: "new-ws",
        label: "New workspace",
        icon: "Plus",
        onPress: () => {
          onSelectProject();
          navigation.openProject(projectRef);
        },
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
    ];

    if (canMoveUp) {
      items.push({
        id: "move-up",
        label: "Move up",
        icon: "ArrowUp",
        onPress: () => onMoveProjectStep(groupName, projectId, -1),
      });
    }
    if (canMoveDown) {
      items.push({
        id: "move-down",
        label: "Move down",
        icon: "ArrowDown",
        onPress: () => onMoveProjectStep(groupName, projectId, 1),
      });
    }

    if (rootPath) {
      items.push({
        id: "copy-project-path",
        label: "Copy path",
        icon: "Copy",
        separatorBefore: true,
        onPress: () => {
          void copyText(rootPath)
            .then(() => toast.show("Copied project path", { variant: "info" }))
            .catch(() => toast.error("Could not copy path"));
        },
      });
    }

    items.push({
      id: "hide",
      label: "Hide project from sidebar",
      icon: "EyeOff",
      separatorBefore: !rootPath,
      onPress: () => onHideProject(projectId),
    });

    onOpenMenu({ title: shortName, x, y, items });
  };

  return (
    <View style={styles.projectBlock}>
      {dropPlacement === "before" ? (
        <View style={[styles.dropIndicatorLine, { backgroundColor: colors.foreground }]} />
      ) : null}

      <ContextMenuArea
        containerRef={headerRef}
        onContextMenu={openProjectMenu}
        onPointerEnter={() => setHovered(true)}
        onPointerLeave={() => setHovered(false)}
      >
        <Pressable
          onPress={onToggleCollapse}
          onLongPress={() => openProjectMenu(16, 120)}
          style={[
            styles.projectHeaderRow,
            selected && { backgroundColor: colors.surface2 },
            !selected && hovered && { backgroundColor: colors.surface1 },
            isDraggingSelf && styles.draggingRow,
          ]}
        >
          <View style={styles.projectHeaderBtn}>
            {hovered ? (
              <View style={styles.projectIconSlot}>
                <Icon
                  name={collapsed ? "ChevronRight" : "ChevronDown"}
                  size={PASEO_ICON_SIZE.sm}
                  color={colors.foregroundMuted}
                />
              </View>
            ) : (
              <View style={styles.projectIconSlot}>
                <ProjectIconWithStatusBadge
                  indicator={collapsed ? topIndicator : null}
                  backdropColor={projectRowBg}
                  colors={colors}
                >
                  <ProjectAvatar name={shortName} iconUri={iconUri} />
                </ProjectIconWithStatusBadge>
              </View>
            )}
            <Text
              style={[
                styles.projectTitle,
                { color: hovered || selected ? colors.foreground : colors.foregroundMuted },
              ]}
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
              <ActionIconButton
                icon="Plus"
                size={PASEO_ICON_SIZE.sm}
                tooltip="New workspace"
                padding={4}
                colors={colors}
                onPress={(e) => {
                  e.stopPropagation?.();
                  onSelectProject();
                  navigation.openProject(projectRef);
                }}
              />
              <ActionIconButton
                icon="MoreVertical"
                size={PASEO_ICON_SIZE.sm}
                tooltip="Project options"
                padding={4}
                colors={colors}
                onPress={(e) => {
                  e.stopPropagation?.();
                  const ev = e.nativeEvent as {
                    clientX?: number;
                    clientY?: number;
                    pageX?: number;
                    pageY?: number;
                  };
                  openProjectMenu(ev.clientX ?? ev.pageX ?? 180, ev.clientY ?? ev.pageY ?? 180);
                }}
              />
            </View>
          ) : null}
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
                indented={true}
                pr={prByWorkspaceId[wsRef.id] ?? null}
                titleSource={titleSource}
                showBranch={showBranch}
                showPullRequest={showPullRequest}
                showLabels={showLabels}
                checksDisplay={checksDisplay}
                trailing={trailing}
                showBackground={showBackground}
                navigation={navigation}
                theme={theme}
                onOpenMenu={onOpenMenu}
                onRequestRename={onRequestRename}
                onRequestArchive={onRequestArchive}
              />
            ))}
          </View>
        ) : (
          <View
            onPointerEnter={() => setEmptyHovered(true)}
            onPointerLeave={() => setEmptyHovered(false)}
          >
            <Pressable
              onPress={() => {
                onSelectProject();
                navigation.openProject(projectRef);
              }}
              style={({ pressed }) => [
                styles.emptyNewWsRow,
                emptyHovered && { backgroundColor: colors.surface1 },
                pressed && { opacity: 0.75 },
              ]}
            >
              <View style={styles.projectIconSlot}>
                <Icon
                  name="Plus"
                  size={PASEO_ICON_SIZE.sm}
                  color={emptyHovered ? colors.foreground : colors.foregroundMuted}
                />
              </View>
              <Text
                style={[
                  styles.emptyNewWsText,
                  { color: emptyHovered ? colors.foreground : colors.foregroundMuted },
                ]}
              >
                New workspace
              </Text>
            </Pressable>
          </View>
        )
      ) : null}

      {dropPlacement === "after" ? (
        <View style={[styles.dropIndicatorLine, { backgroundColor: colors.foreground }]} />
      ) : null}
    </View>
  );
}

function GroupHeaderButton({
  name,
  isCollapsed,
  hasAttention,
  topIndicator,
  countText,
  compact,
  activeDrag,
  onDragStart,
  onDragEnd,
  onDropOnGroup,
  onPress,
  onOpenMenu,
  theme,
}: {
  name: string;
  isCollapsed: boolean;
  hasAttention: boolean;
  topIndicator: WorkspaceIndicator;
  countText: string;
  compact: boolean;
  activeDrag: DragPayload | null;
  onDragStart: (payload: DragPayload) => void;
  onDragEnd: () => void;
  onDropOnGroup: (drag: DragPayload, targetGroup: string, placement: DropPlacement) => void;
  onPress: () => void;
  onOpenMenu: (x: number, y: number) => void;
  theme: PluginSidebarViewProps["theme"];
}) {
  const colors = theme.colors;
  const [hovered, setHovered] = useState(false);
  const [dropPlacement, setDropPlacement] = useState<DropPlacement | null>(null);
  const headerRef = useRef<View | null>(null);

  const isDraggingSelf = activeDrag?.kind === "group" && activeDrag.groupName === name;

  useWebDragAndDrop({
    ref: headerRef,
    enabled: !compact,
    dragPayload: { kind: "group", groupName: name },
    activeDrag,
    onDragStart,
    onDragEnd,
    canDrop: (drag) => {
      if (drag.kind === "group") return drag.groupName !== name;
      if (drag.kind === "project") return drag.fromGroup !== name;
      return false;
    },
    resolvePlacement: (drag, ratioY) => {
      if (drag.kind === "project") return "inside";
      return ratioY < 0.5 ? "before" : "after";
    },
    onHoverTarget: setDropPlacement,
    onDropPayload: (drag, placement) => onDropOnGroup(drag, name, placement),
  });

  return (
    <View>
      {dropPlacement === "before" ? (
        <View style={[styles.dropIndicatorLine, { backgroundColor: colors.foreground }]} />
      ) : null}
      <ContextMenuArea
        containerRef={headerRef}
        onContextMenu={onOpenMenu}
        onPointerEnter={() => setHovered(true)}
        onPointerLeave={() => setHovered(false)}
      >
        <Pressable
          onPress={onPress}
          onLongPress={() => onOpenMenu(16, 120)}
          style={({ pressed }) => [
            styles.groupHeader,
            {
              backgroundColor:
                dropPlacement === "inside" || hovered ? colors.surface2 : colors.surface1,
              borderColor: dropPlacement === "inside" ? colors.foreground : colors.border,
            },
            isDraggingSelf && styles.draggingRow,
            pressed && { opacity: 0.8 },
          ]}
        >
          <View style={styles.groupHeaderLeft}>
            <Icon
              name={isCollapsed ? "ChevronRight" : "ChevronDown"}
              size={PASEO_ICON_SIZE.md}
              color={hovered ? colors.foreground : colors.foregroundMuted}
            />
            <Text style={[styles.groupTitle, { color: colors.foreground }]} numberOfLines={1}>
              {name}
            </Text>
          </View>

          <View style={styles.groupHeaderRight}>
            {isCollapsed && hasAttention ? (
              <WorkspaceStatusGlyph indicator={topIndicator} colors={colors} />
            ) : null}
            <Text style={[styles.groupCountText, { color: colors.foregroundMuted }]}>
              {countText}
            </Text>
          </View>
        </Pressable>
      </ContextMenuArea>
      {dropPlacement === "after" ? (
        <View style={[styles.dropIndicatorLine, { backgroundColor: colors.foreground }]} />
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

  const [localConfig, setLocalConfig] = useState<SidebarConfig | null>(null);
  const config: SidebarConfig = useMemo(() => {
    if (localConfig) return localConfig;
    if (hostSettings.status === "ready") return hostSettings.values;
    return DEFAULT_SIDEBAR_CONFIG;
  }, [localConfig, hostSettings]);

  // Clear optimistic config once host settings settle to a newer revision.
  useEffect(() => {
    if (hostSettings.status === "ready") {
      setLocalConfig(null);
    }
  }, [hostSettings.status === "ready" ? hostSettings.revision : ""]);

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
  const filteredProjects = useMemo(
    () => new Set(deviceState.filteredProjects),
    [deviceState.filteredProjects],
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
      const next: SidebarConfig = { ...config, ...patch };
      setLocalConfig(next);
      if (hostSettings.status !== "ready") return;
      const ok = await hostSettings.save(next, hostSettings.revision);
      if (!ok) {
        setLocalConfig(null);
        toast.error("Could not save Grouped Sidebar settings");
      }
    },
    [config, hostSettings, toast],
  );

  const projectRefs = useProjects({ orderBy: "displayName" });
  const workspaceRefs = useWorkspaces({ orderBy: ["lastPromptAt", "desc"] });

  const [filterText, setFilterText] = useState("");
  const [showSearch, setShowSearch] = useState(false);
  const [displayMenuAnchor, setDisplayMenuAnchor] = useState<{ x: number; y: number } | null>(null);
  const [iconsByProjectId, setIconsByProjectId] = useState<Record<string, string>>({});
  const [prByWorkspaceId, setPrByWorkspaceId] = useState<Record<string, WorkspacePrInfo>>({});
  const [activeDrag, setActiveDrag] = useState<DragPayload | null>(null);

  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [renameTarget, setRenameTarget] = useState<RenameTarget | null>(null);
  const [renameInput, setRenameInput] = useState("");
  const [archiveTarget, setArchiveTarget] = useState<ArchiveTarget | null>(null);
  const [moveTarget, setMoveTarget] = useState<MoveGroupTarget | null>(null);
  const [customGroupInput, setCustomGroupInput] = useState("");

  // Subscribe to Paseo's workspace directory to get live `githubRuntime.pullRequest` & CI checks
  useEffect(() => {
    let disposed = false;
    let releaseSub: (() => Promise<void>) | null = null;

    const applyList = (entries: readonly unknown[]) => {
      if (disposed) return;
      const next: Record<string, WorkspacePrInfo> = {};
      for (const raw of entries) {
        if (!raw || typeof raw !== "object") continue;
        const id = (raw as { id?: unknown }).id;
        if (typeof id !== "string") continue;
        const pr = extractPrInfo(raw);
        if (pr) next[id] = pr;
      }
      setPrByWorkspaceId(next);
    };

    void (async () => {
      try {
        const result = await paseo.workspaces.list({ subscribe: {}, page: { limit: 200 } });
        if (disposed) {
          await result.subscription?.release().catch(() => undefined);
          return;
        }
        applyList(result.entries);
        if (result.subscription) {
          releaseSub = () => result.subscription!.release();
          result.subscription.subscribe({
            snapshot: ({ entries }) => applyList(entries),
            update: (msg) => {
              if (disposed || msg.type !== "workspace_update") return;
              const payload = msg.payload as {
                kind?: string;
                workspace?: { id?: string };
                workspaceId?: string;
              };
              if (payload.kind === "upsert" && payload.workspace?.id) {
                const wsId = payload.workspace.id;
                const pr = extractPrInfo(payload.workspace);
                setPrByWorkspaceId((prev) => {
                  if (!pr) {
                    if (!prev[wsId]) return prev;
                    const copy = { ...prev };
                    delete copy[wsId];
                    return copy;
                  }
                  const cur = prev[wsId];
                  if (
                    cur &&
                    cur.number === pr.number &&
                    cur.state === pr.state &&
                    cur.checksStatus === pr.checksStatus &&
                    cur.url === pr.url
                  ) {
                    return prev;
                  }
                  return { ...prev, [wsId]: pr };
                });
              } else if (payload.kind === "remove" && payload.workspaceId) {
                const wsId = payload.workspaceId;
                setPrByWorkspaceId((prev) => {
                  if (!prev[wsId]) return prev;
                  const copy = { ...prev };
                  delete copy[wsId];
                  return copy;
                });
              }
            },
          });
        }
      } catch {
        // Older host or subscription unavailable: PR badges simply stay omitted.
      }
    })();

    return () => {
      disposed = true;
      if (releaseSub) void releaseSub().catch(() => undefined);
    };
  }, [paseo]);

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
    filteredProjects.size > 0 ||
    hiddenProjects.size > 0 ||
    query.length > 0;

  const allKnownGroups = useMemo(() => {
    const set = new Set<string>(config.groupOrder);
    for (const m of Object.values(projectMeta)) set.add(m.group);
    return [...set].sort((a, b) => compareGroups(a, b, config.groupOrder));
  }, [config.groupOrder, projectMeta]);

  const filterableProjects: FilterableProject[] = useMemo(() => {
    return Object.values(projectMeta)
      .map((m) => ({
        id: m.id,
        name: m.shortName,
        group: m.group,
        iconUri: iconsByProjectId[m.id],
      }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  }, [projectMeta, iconsByProjectId]);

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
      if (!m || (!deviceState.showBackground && m.background) || !m.pinned) return false;
      const proj = projectMeta[m.projectKey];
      if (proj) {
        if (hiddenProjects.has(proj.id)) return false;
        if (filteredProjects.size > 0 && !filteredProjects.has(proj.id)) return false;
      }
      if (!matchesStatusFilter(statusFilter, m.indicator, m.pinned)) return false;
      if (!query) return true;
      return m.searchable.includes(query);
    });
    return sortWorkspaceRefs(list);
  }, [
    workspaceRefs,
    workspaceMeta,
    projectMeta,
    hiddenProjects,
    filteredProjects,
    deviceState.showBackground,
    statusFilter,
    query,
    sortWorkspaceRefs,
  ]);

  const groups = useMemo(() => {
    const wsByProject = new Map<string, WorkspaceRef[]>();
    for (const ref of workspaceRefs) {
      const m = workspaceMeta[ref.key];
      if (!m || (!deviceState.showBackground && m.background)) continue;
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
      if (filteredProjects.size > 0 && !filteredProjects.has(m.id)) continue;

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
        compareProjectsByOrder(a, b, config.projectOrder[name]),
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
    filteredProjects,
    hiddenProjects,
    deviceState.showBackground,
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
    updateDeviceState({ hiddenProjects: [...next], filteredProjects: [] });
    toast.show("Project hidden (restore from Display → Projects)", { variant: "info" });
  };

  const toggleAllGroups = () => {
    const next = allCollapsed ? [] : groups.map((g) => g.name);
    updateDeviceState({ collapsedGroups: next });
  };

  const resetAllFilters = () => {
    setFilterText("");
    updateDeviceState({
      statusFilter: "all",
      filteredProjects: [],
      hiddenProjects: [],
    });
  };

  /** Computes the complete ordered list of all project IDs belonging to a company. */
  const getOrderedProjectIdsForGroup = useCallback(
    (groupName: string): string[] => {
      const entries = Object.values(projectMeta)
        .filter((m) => m.group === groupName)
        .sort((a, b) => compareProjectsByOrder(a, b, config.projectOrder[groupName]));
      return entries.map((e) => e.id);
    },
    [projectMeta, config.projectOrder],
  );

  /** Handles dragging a company onto another company, or a project onto a company header. */
  const handleDropOnGroup = useCallback(
    (drag: DragPayload, targetGroup: string, placement: DropPlacement) => {
      if (drag.kind === "group") {
        if (drag.groupName === targetGroup) return;
        const baseOrder = [...allKnownGroups];
        const nextOrder = reorderKeys(
          baseOrder,
          drag.groupName,
          targetGroup,
          placement === "after" ? "after" : "before",
        );
        void saveHostConfig({ groupOrder: nextOrder });
        return;
      }

      if (drag.kind === "project") {
        if (drag.fromGroup === targetGroup) return;
        const nextGroups = { ...config.projectGroups, [drag.projectId]: targetGroup };
        const fromList = getOrderedProjectIdsForGroup(drag.fromGroup).filter(
          (id) => id !== drag.projectId,
        );
        const targetList = [
          ...getOrderedProjectIdsForGroup(targetGroup).filter((id) => id !== drag.projectId),
          drag.projectId,
        ];
        const nextProjectOrder = {
          ...config.projectOrder,
          [drag.fromGroup]: fromList,
          [targetGroup]: targetList,
        };
        void saveHostConfig({ projectGroups: nextGroups, projectOrder: nextProjectOrder });
        toast.show(`Moved project to ${targetGroup}`, { variant: "success" });
      }
    },
    [allKnownGroups, config.projectGroups, config.projectOrder, getOrderedProjectIdsForGroup, saveHostConfig, toast],
  );

  /** Handles dragging a project above/below another project (within or across companies). */
  const handleDropProjectOnProject = useCallback(
    (
      draggedProjectId: string,
      fromGroup: string,
      targetProjectId: string,
      targetGroup: string,
      placement: "before" | "after",
    ) => {
      if (draggedProjectId === targetProjectId) return;
      const targetOrder = getOrderedProjectIdsForGroup(targetGroup);
      const nextTargetOrder = reorderKeys(targetOrder, draggedProjectId, targetProjectId, placement);

      if (fromGroup === targetGroup) {
        void saveHostConfig({
          projectOrder: { ...config.projectOrder, [targetGroup]: nextTargetOrder },
        });
        return;
      }

      const nextFromOrder = getOrderedProjectIdsForGroup(fromGroup).filter(
        (id) => id !== draggedProjectId,
      );
      void saveHostConfig({
        projectGroups: { ...config.projectGroups, [draggedProjectId]: targetGroup },
        projectOrder: {
          ...config.projectOrder,
          [fromGroup]: nextFromOrder,
          [targetGroup]: nextTargetOrder,
        },
      });
      toast.show(`Moved project to ${targetGroup}`, { variant: "success" });
    },
    [config.projectGroups, config.projectOrder, getOrderedProjectIdsForGroup, saveHostConfig, toast],
  );

  const handleMoveGroupStep = useCallback(
    (groupName: string, delta: -1 | 1) => {
      const visibleNames = groups.map((g) => g.name);
      const idx = visibleNames.indexOf(groupName);
      const targetIdx = idx + delta;
      if (idx === -1 || targetIdx < 0 || targetIdx >= visibleNames.length) return;
      const targetName = visibleNames[targetIdx];
      const nextOrder = reorderKeys(
        allKnownGroups,
        groupName,
        targetName,
        delta > 0 ? "after" : "before",
      );
      void saveHostConfig({ groupOrder: nextOrder });
    },
    [groups, allKnownGroups, saveHostConfig],
  );

  const handleMoveProjectStep = useCallback(
    (groupName: string, projectId: string, delta: -1 | 1) => {
      const group = groups.find((g) => g.name === groupName);
      if (!group) return;
      const ids = group.projects.map((p) => p.id);
      const idx = ids.indexOf(projectId);
      const targetIdx = idx + delta;
      if (idx === -1 || targetIdx < 0 || targetIdx >= ids.length) return;
      const base = getOrderedProjectIdsForGroup(groupName);
      const next = reorderKeys(base, projectId, ids[targetIdx], delta > 0 ? "after" : "before");
      void saveHostConfig({
        projectOrder: { ...config.projectOrder, [groupName]: next },
      });
    },
    [groups, getOrderedProjectIdsForGroup, config.projectOrder, saveHostConfig],
  );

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
  const [selectedProjectKey, setSelectedProjectKey] = useState<string | null>(null);
  useEffect(() => {
    if (activeWorkspaceKey) setSelectedProjectKey(null);
  }, [activeWorkspaceKey]);
  const effectiveTrailing: TrailingDisplay =
    deviceState.trailing === "timestamp" && deviceState.showDiff ? "diff" : deviceState.trailing;

  return (
    <TooltipProvider theme={theme}>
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
            <ActionIconButton
              icon="Search"
              size={PASEO_ICON_SIZE.sm}
              tooltip="Search sidebar"
              active={showSearch || Boolean(query)}
              padding={5}
              colors={colors}
              onPress={() => {
                setShowSearch((v) => !v);
                if (showSearch) setFilterText("");
              }}
            />
            <ActionIconButton
              icon={allCollapsed ? "ChevronsDownUp" : "ChevronsUpDown"}
              size={PASEO_ICON_SIZE.sm}
              tooltip={allCollapsed ? "Expand all companies" : "Collapse all companies"}
              padding={5}
              colors={colors}
              onPress={toggleAllGroups}
            />
            <ActionIconButton
              icon="Settings2"
              size={PASEO_ICON_SIZE.sm}
              tooltip="Display options"
              active={Boolean(displayMenuAnchor) || hasActiveFilters}
              badgeDotColor={hasActiveFilters && !displayMenuAnchor ? colors.accent : undefined}
              padding={5}
              colors={colors}
              onPress={(e) => {
                const ev = e.nativeEvent as {
                  clientX?: number;
                  clientY?: number;
                  pageX?: number;
                  pageY?: number;
                };
                setDisplayMenuAnchor({
                  x: ev.clientX ?? ev.pageX ?? 240,
                  y: ev.clientY ?? ev.pageY ?? 72,
                });
              }}
            />
          </View>
        </View>

        {showSearch ? (
          <View
            style={[
              styles.searchBox,
              { backgroundColor: colors.surface0, borderColor: colors.border },
            ]}
          >
            <Icon name="Search" size={PASEO_ICON_SIZE.xs} color={colors.foregroundMuted} />
            <TextInput
              value={filterText}
              onChangeText={setFilterText}
              placeholder="Filter company, project, branch…"
              placeholderTextColor={colors.foregroundMuted}
              style={[styles.searchInput, { color: colors.foreground }]}
              autoFocus
            />
            {filterText ? (
              <Pressable onPress={() => setFilterText("")} hitSlop={6}>
                <Icon name="X" size={PASEO_ICON_SIZE.xs} color={colors.foregroundMuted} />
              </Pressable>
            ) : null}
          </View>
        ) : null}

        <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
          {pinnedWorkspaceRefs.length > 0 ? (
            <View style={[styles.pinnedSection, { borderBottomColor: colors.border }]}>
              <CollapsibleSectionHeading
                title="Pinned"
                collapsed={deviceState.collapsedPinned}
                onToggle={() =>
                  updateDeviceState({ collapsedPinned: !deviceState.collapsedPinned })
                }
                colors={colors}
              />
              {!deviceState.collapsedPinned
                ? pinnedWorkspaceRefs.map((ref) => (
                    <WorkspaceRow
                      key={`pin:${ref.key}`}
                      workspaceRef={ref}
                      active={activeWorkspaceKey === ref.key}
                      indented={false}
                      pr={prByWorkspaceId[ref.id] ?? null}
                      titleSource={deviceState.titleSource}
                      showBranch={deviceState.showBranch}
                      showPullRequest={deviceState.showPullRequest}
                      showLabels={deviceState.showLabels}
                      checksDisplay={deviceState.checksDisplay}
                      trailing={effectiveTrailing}
                      showBackground={deviceState.showBackground}
                      navigation={navigation}
                      theme={theme}
                      onOpenMenu={setContextMenu}
                      onRequestRename={(t) => {
                        setRenameTarget(t);
                        setRenameInput(t.currentTitle);
                      }}
                      onRequestArchive={setArchiveTarget}
                    />
                  ))
                : null}
            </View>
          ) : null}

          {groups.map((group, groupIdx) => {
            const isCollapsed = !query && statusFilter === "all" && collapsedGroups.has(group.name);
            const hasAttention = group.topIndicator !== "done";

            const openGroupMenu = (x: number, y: number) => {
              const items: ContextMenuItem[] = [
                {
                  id: "toggle-group",
                  label: isCollapsed ? "Expand company" : "Collapse company",
                  icon: isCollapsed ? "ChevronDown" : "ChevronRight",
                  onPress: () => toggleGroup(group.name),
                },
              ];
              if (groupIdx > 0) {
                items.push({
                  id: "move-group-up",
                  label: "Move company up",
                  icon: "ArrowUp",
                  separatorBefore: true,
                  onPress: () => handleMoveGroupStep(group.name, -1),
                });
              }
              if (groupIdx < groups.length - 1) {
                items.push({
                  id: "move-group-down",
                  label: "Move company down",
                  icon: "ArrowDown",
                  separatorBefore: groupIdx === 0,
                  onPress: () => handleMoveGroupStep(group.name, 1),
                });
              }
              items.push({
                id: "toggle-all",
                label: allCollapsed ? "Expand all" : "Collapse all",
                icon: allCollapsed ? "ChevronsDownUp" : "ChevronsUpDown",
                separatorBefore: true,
                onPress: toggleAllGroups,
              });
              setContextMenu({ title: group.name, x, y, items });
            };

            return (
              <View key={group.name} style={styles.groupBlock}>
                <GroupHeaderButton
                  name={group.name}
                  isCollapsed={isCollapsed}
                  hasAttention={hasAttention}
                  topIndicator={group.topIndicator}
                  countText={
                    group.totalWorkspaces > 0
                      ? `${group.projects.length} · ${group.totalWorkspaces}`
                      : String(group.projects.length)
                  }
                  compact={layout.compact}
                  activeDrag={activeDrag}
                  onDragStart={setActiveDrag}
                  onDragEnd={() => setActiveDrag(null)}
                  onDropOnGroup={handleDropOnGroup}
                  onPress={() => toggleGroup(group.name)}
                  onOpenMenu={openGroupMenu}
                  theme={theme}
                />

                {!isCollapsed ? (
                  <View style={[styles.groupBody, { borderLeftColor: colors.border }]}>
                    {group.projects.map((proj, projIdx) => (
                      <ProjectSection
                        key={proj.projectRef.key}
                        projectRef={proj.projectRef}
                        projectId={proj.id}
                        shortName={proj.shortName}
                        rootPath={proj.rootPath}
                        groupName={group.name}
                        iconUri={iconsByProjectId[proj.id]}
                        topIndicator={proj.topIndicator}
                        workspaceRefs={proj.workspaceRefs}
                        prByWorkspaceId={prByWorkspaceId}
                        titleSource={deviceState.titleSource}
                        showBranch={deviceState.showBranch}
                        showPullRequest={deviceState.showPullRequest}
                        showLabels={deviceState.showLabels}
                        checksDisplay={deviceState.checksDisplay}
                        trailing={effectiveTrailing}
                        showBackground={deviceState.showBackground}
                        collapsed={!query && statusFilter === "all" && collapsedProjects.has(proj.id)}
                        selected={selectedProjectKey === proj.projectRef.key && !activeWorkspaceKey}
                        onSelectProject={() => setSelectedProjectKey(proj.projectRef.key)}
                        compact={layout.compact}
                        canMoveUp={projIdx > 0}
                        canMoveDown={projIdx < group.projects.length - 1}
                        activeDrag={activeDrag}
                        onDragStart={setActiveDrag}
                        onDragEnd={() => setActiveDrag(null)}
                        onDropProjectOnProject={handleDropProjectOnProject}
                        onMoveProjectStep={handleMoveProjectStep}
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
            <View style={styles.emptyWrap}>
              <Text style={[styles.emptyState, { color: colors.foregroundMuted }]}>
                {hasActiveFilters ? "No matching workspaces." : "No projects yet."}
              </Text>
              {hasActiveFilters ? (
                <Pressable onPress={resetAllFilters}>
                  <Text style={[styles.clearLink, { color: colors.foreground }]}>
                    Clear filters
                  </Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}
        </ScrollView>

        <DisplayPreferencesPopover
          open={Boolean(displayMenuAnchor)}
          anchor={displayMenuAnchor}
          compact={layout.compact}
          onClose={() => setDisplayMenuAnchor(null)}
          config={config}
          deviceState={deviceState}
          projects={filterableProjects}
          onUpdateDevice={updateDeviceState}
          onUpdateConfig={(patch) => void saveHostConfig(patch)}
          onResetFilters={resetAllFilters}
          hasActiveFilters={hasActiveFilters}
          theme={theme}
        />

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
    </TooltipProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  toolbar: {
    minHeight: PASEO_ROW_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingLeft: PASEO_SPACING[3],
    paddingRight: PASEO_SPACING[2],
    userSelect: "none",
  },
  toolbarLabel: {
    fontFamily: PASEO_UI_FONT_FAMILY,
    fontSize: PASEO_FONT_SIZE.sm,
    fontWeight: "500",
  },
  toolbarActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: PASEO_SPACING[2],
    marginBottom: PASEO_SPACING[1.5],
    paddingHorizontal: PASEO_SPACING[2],
    paddingVertical: PASEO_SPACING[1.5],
    borderRadius: PASEO_RADIUS.md,
    borderWidth: StyleSheet.hairlineWidth,
    gap: PASEO_SPACING[1.5],
  },
  searchInput: {
    flex: 1,
    fontFamily: PASEO_UI_FONT_FAMILY,
    fontSize: PASEO_FONT_SIZE.sm,
    padding: 0,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: PASEO_SPACING[2],
    paddingBottom: 24,
    gap: PASEO_SPACING[1.5],
  },
  pinnedSection: {
    paddingBottom: PASEO_SPACING[2],
    marginBottom: PASEO_SPACING[1],
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: PASEO_SPACING[0.5],
  },
  sectionHeadingBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: PASEO_SPACING[2],
    paddingVertical: PASEO_SPACING[1],
    userSelect: "none",
  },
  pinnedHeading: {
    fontFamily: PASEO_UI_FONT_FAMILY,
    fontSize: PASEO_FONT_SIZE.sm,
    fontWeight: "500",
  },
  groupBlock: {
    gap: PASEO_SPACING[1],
  },
  groupHeader: {
    minHeight: 40,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: PASEO_RADIUS.lg,
    borderWidth: StyleSheet.hairlineWidth,
    userSelect: "none",
  },
  groupHeaderLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: PASEO_SPACING[2],
    flex: 1,
    minWidth: 0,
  },
  groupTitle: {
    fontFamily: PASEO_UI_FONT_FAMILY,
    fontSize: 15.5,
    fontWeight: "600",
    lineHeight: 20,
    letterSpacing: -0.1,
    flexShrink: 1,
  },
  groupHeaderRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: PASEO_SPACING[2],
  },
  groupCountText: {
    fontFamily: PASEO_UI_FONT_FAMILY,
    fontSize: PASEO_FONT_SIZE.sm,
    fontWeight: "400",
    fontVariant: ["tabular-nums"],
  },
  groupBody: {
    marginLeft: 10,
    paddingLeft: 8,
    borderLeftWidth: StyleSheet.hairlineWidth,
    gap: PASEO_SPACING[1],
    paddingTop: 2,
    paddingBottom: 6,
  },
  projectBlock: {
    gap: 2,
  },
  projectHeaderRow: {
    minHeight: PASEO_ROW_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: PASEO_SPACING[2],
    paddingVertical: PASEO_SPACING[2],
    borderRadius: PASEO_RADIUS.lg,
    gap: PASEO_SPACING[2],
    userSelect: "none",
  },
  projectHeaderBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: PASEO_SPACING[2],
    flex: 1,
    minWidth: 0,
  },
  projectIconSlot: {
    width: PASEO_ICON_SIZE.md,
    height: PASEO_TITLE_LINE_HEIGHT,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  projectHeaderActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    marginRight: -4,
  },
  projectIconImg: {
    width: PASEO_ICON_SIZE.md,
    height: PASEO_ICON_SIZE.md,
    borderRadius: 4,
  },
  projectAvatar: {
    width: PASEO_ICON_SIZE.md,
    height: PASEO_ICON_SIZE.md,
    borderRadius: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  projectAvatarText: {
    fontFamily: PASEO_UI_FONT_FAMILY,
    fontSize: 9.5,
    fontWeight: "700",
    color: "#ffffff",
  },
  projectTitle: {
    fontFamily: PASEO_UI_FONT_FAMILY,
    fontSize: PASEO_FONT_SIZE.base,
    fontWeight: "400",
    lineHeight: PASEO_TITLE_LINE_HEIGHT,
    flexShrink: 1,
  },
  projectCount: {
    fontFamily: PASEO_UI_FONT_FAMILY,
    fontSize: PASEO_FONT_SIZE.sm,
    fontVariant: ["tabular-nums"],
  },
  workspaceList: {
    gap: PASEO_SPACING[0.5],
  },
  workspaceRow: {
    position: "relative",
    minHeight: PASEO_ROW_HEIGHT,
    paddingVertical: PASEO_SPACING[2],
    paddingLeft: PASEO_SPACING[2],
    paddingRight: PASEO_SPACING[3],
    borderRadius: PASEO_RADIUS.lg,
    justifyContent: "center",
    userSelect: "none",
    overflow: "hidden",
  },
  workspaceRowIndented: {
    paddingLeft: PASEO_SPACING[2] + PASEO_SPACING[2],
  },
  workspaceMain: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: PASEO_SPACING[2],
    width: "100%",
  },
  statusDotSlot: {
    width: PASEO_ICON_SIZE.md,
    height: PASEO_TITLE_LINE_HEIGHT,
    justifyContent: "center",
    alignItems: "center",
    flexShrink: 0,
  },
  workspaceTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  workspaceTitleRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: PASEO_SPACING[2],
  },
  workspaceTitle: {
    fontFamily: PASEO_UI_FONT_FAMILY,
    fontSize: PASEO_FONT_SIZE.base,
    lineHeight: PASEO_TITLE_LINE_HEIGHT,
    fontWeight: "400",
    opacity: 0.76,
    flex: 1,
    minWidth: 0,
  },
  workspaceTitleBright: {
    opacity: 1,
  },
  workspaceTrailingStatic: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    height: PASEO_TITLE_LINE_HEIGHT,
    flexShrink: 0,
  },
  timeText: {
    fontFamily: PASEO_UI_FONT_FAMILY,
    fontSize: PASEO_FONT_SIZE.sm,
    lineHeight: PASEO_TITLE_LINE_HEIGHT,
    fontWeight: "400",
    opacity: 0.72,
    fontVariant: ["tabular-nums"],
  },
  trailingOverlayWrap: {
    position: "absolute",
    top: 0,
    bottom: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "center",
  },
  trailingScrim: {
    position: "absolute",
    top: 0,
    bottom: 0,
    right: 0,
    width: 78,
  },
  trailingOverlayButtons: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingRight: 8,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "nowrap",
    gap: 5,
    minWidth: 0,
  },
  metaItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    minWidth: 0,
    flexShrink: 1,
  },
  metaBranchText: {
    fontFamily: PASEO_UI_FONT_FAMILY,
    fontSize: PASEO_FONT_SIZE.sm,
    lineHeight: 16,
    fontWeight: "400",
    flexShrink: 1,
  },
  prBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    flexShrink: 0,
  },
  checkBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    flexShrink: 0,
  },
  metaLabelsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    minWidth: 0,
    flexShrink: 1,
  },
  labelChip: {
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: PASEO_RADIUS.sm + 2,
    borderWidth: StyleSheet.hairlineWidth,
    maxWidth: 80,
  },
  labelChipText: {
    fontFamily: PASEO_UI_FONT_FAMILY,
    fontSize: 10.5,
    lineHeight: 13,
    fontWeight: "400",
  },
  metaText: {
    fontFamily: PASEO_UI_FONT_FAMILY,
    fontSize: PASEO_FONT_SIZE.sm,
    lineHeight: 16,
    fontWeight: "400",
    fontVariant: ["tabular-nums"],
  },
  metaSep: {
    fontFamily: PASEO_UI_FONT_FAMILY,
    fontSize: PASEO_FONT_SIZE.sm,
    lineHeight: 16,
    opacity: 0.65,
    flexShrink: 0,
  },
  archivingText: {
    fontFamily: PASEO_UI_FONT_FAMILY,
    fontSize: PASEO_FONT_SIZE.sm,
    lineHeight: PASEO_TITLE_LINE_HEIGHT,
    fontWeight: "500",
  },
  diffRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    height: PASEO_TITLE_LINE_HEIGHT,
  },
  diffText: {
    fontFamily: PASEO_UI_FONT_FAMILY,
    fontSize: PASEO_FONT_SIZE.sm,
    lineHeight: PASEO_TITLE_LINE_HEIGHT,
    fontWeight: "400",
    fontVariant: ["tabular-nums"],
  },
  emptyNewWsRow: {
    minHeight: PASEO_ROW_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    gap: PASEO_SPACING[2],
    paddingLeft: PASEO_SPACING[2] + PASEO_SPACING[2],
    paddingRight: PASEO_SPACING[2],
    paddingVertical: PASEO_SPACING[2],
    borderRadius: PASEO_RADIUS.lg,
    userSelect: "none",
  },
  emptyNewWsText: {
    fontFamily: PASEO_UI_FONT_FAMILY,
    fontSize: PASEO_FONT_SIZE.base,
    lineHeight: PASEO_TITLE_LINE_HEIGHT,
    fontWeight: "400",
  },
  draggingRow: {
    opacity: 0.45,
  },
  dropIndicatorLine: {
    height: 2,
    borderRadius: 1,
    marginHorizontal: 6,
    marginVertical: 1,
  },
  emptyWrap: {
    alignItems: "center",
    paddingVertical: 20,
    gap: 6,
  },
  emptyState: {
    fontFamily: PASEO_UI_FONT_FAMILY,
    fontSize: PASEO_FONT_SIZE.base,
    textAlign: "center",
  },
  clearLink: {
    fontFamily: PASEO_UI_FONT_FAMILY,
    fontSize: PASEO_FONT_SIZE.sm,
    fontWeight: "500",
  },
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  subtleChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: PASEO_RADIUS.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  subtleChipText: {
    fontFamily: PASEO_UI_FONT_FAMILY,
    fontSize: PASEO_FONT_SIZE.sm,
    fontWeight: "500",
  },
  modalBody: {
    gap: 12,
  },
  modalHint: {
    fontFamily: PASEO_UI_FONT_FAMILY,
    fontSize: PASEO_FONT_SIZE.sm,
  },
  modalText: {
    fontFamily: PASEO_UI_FONT_FAMILY,
    fontSize: PASEO_FONT_SIZE.base,
    lineHeight: 20,
  },
  modalInput: {
    fontFamily: PASEO_UI_FONT_FAMILY,
    fontSize: PASEO_FONT_SIZE.base,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: PASEO_RADIUS.md,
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
    borderRadius: PASEO_RADIUS.md,
  },
  modalBtnText: {
    fontFamily: PASEO_UI_FONT_FAMILY,
    fontSize: 13,
    fontWeight: "600",
  },
});
