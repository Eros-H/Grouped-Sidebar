import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const GroupRuleSchema = z.object({
  /** Substring or path segment matched case-insensitively against rootPath or displayName. */
  match: z.string().min(1),
  /** Target accordion group name. */
  group: z.string().min(1),
});

export type GroupRule = z.infer<typeof GroupRuleSchema>;

export const SidebarConfigSchema = z.object({
  /** Strip redundant "<Group> · " prefix from project names inside accordions. */
  stripGroupPrefix: z.boolean().default(true),
  /** Show projects that currently have zero open workspaces. */
  showEmptyProjects: z.boolean().default(true),
  /** Default group name for projects that match no prefix, folder, or custom rule. */
  defaultGroup: z.string().min(1).default("Personal"),
  /** Preferred ordering of company/group accordions (unlisted groups follow alphabetically). */
  groupOrder: z
    .array(z.string())
    .default(["Personal", "Bioflore", "Marcelo", "Titan", "LookUp", "Lacrux", "Paseo"]),
  /** Explicit projectId -> group name overrides. */
  projectGroups: z.record(z.string(), z.string()).default({}),
  /** Explicit per-company project ordering: groupName -> ordered projectIds. */
  projectOrder: z.record(z.string(), z.array(z.string())).default({}),
  /** Additional path/name rules checked before folder heuristics. */
  rules: z.array(GroupRuleSchema).default([]),
});

export type SidebarConfig = z.infer<typeof SidebarConfigSchema>;

export const DEFAULT_SIDEBAR_CONFIG: SidebarConfig = SidebarConfigSchema.parse({});

/** Host-scoped settings so company assignments sync across all connected devices. */
export const sidebarConfigSettings = defineSettings({
  id: "grouped-sidebar-config",
  scope: "host",
  version: 1,
  schema: SidebarConfigSchema,
});

export const StatusFilterSchema = z.enum([
  "all",
  "active",
  "needs_input",
  "attention",
  "running",
  "failed",
  "pinned",
]);

export type StatusFilter = z.infer<typeof StatusFilterSchema>;

export const SortBySchema = z.enum(["recent", "name", "created"]);

export type SortBy = z.infer<typeof SortBySchema>;

export const TitleSourceSchema = z.enum(["title", "branch"]);

export type TitleSource = z.infer<typeof TitleSourceSchema>;

export const ChecksDisplaySchema = z.enum(["iconAndText", "icon", "none"]);

export type ChecksDisplay = z.infer<typeof ChecksDisplaySchema>;

export const TrailingDisplaySchema = z.enum(["timestamp", "diff", "none"]);

export type TrailingDisplay = z.infer<typeof TrailingDisplaySchema>;

export const SidebarDeviceStateSchema = z.object({
  /** Group keys that are currently collapsed on this device. */
  collapsedGroups: z.array(z.string()).default([]),
  /** Project IDs that are currently collapsed on this device. */
  collapsedProjects: z.array(z.string()).default([]),
  /** Whether the Pinned section is collapsed on this device. */
  collapsedPinned: z.boolean().default(false),
  /** Project IDs explicitly included in the project filter (empty = show all projects). */
  filteredProjects: z.array(z.string()).default([]),
  /** Project IDs hidden from the sidebar on this device. */
  hiddenProjects: z.array(z.string()).default([]),
  /** Active workspace status filter. */
  statusFilter: StatusFilterSchema.default("all"),
  /** Workspace sort order within each project. */
  sortBy: SortBySchema.default("recent"),
  /** Primary workspace label source (matching Paseo's Title / Branch preference). */
  titleSource: TitleSourceSchema.default("title"),
  /** Show branch name on the meta row when titleSource is "title". */
  showBranch: z.boolean().default(false),
  /** Show PR number + state icon under workspace title. */
  showPullRequest: z.boolean().default(true),
  /** Show workspace labels on the meta row. */
  showLabels: z.boolean().default(true),
  /** How CI check status is displayed next to the PR badge. */
  checksDisplay: ChecksDisplaySchema.default("iconAndText"),
  /** Trailing slot choice on workspace rows (matching Paseo's Timestamp / Diff / None). */
  trailing: TrailingDisplaySchema.default("timestamp"),
  /** Show background workspaces (matching Paseo's Display -> Show background). */
  showBackground: z.boolean().default(false),
  /** Legacy flag retained for backwards compatibility with v0.3 settings. */
  showDiff: z.boolean().default(false),
});

export type SidebarDeviceState = z.infer<typeof SidebarDeviceStateSchema>;

export const DEFAULT_DEVICE_STATE: SidebarDeviceState = SidebarDeviceStateSchema.parse({});

/** Device-scoped settings so accordion open/closed state and display filters stay per-device. */
export const sidebarDeviceSettings = defineSettings({
  id: "grouped-sidebar-state",
  scope: "device",
  version: 1,
  schema: SidebarDeviceStateSchema,
});
