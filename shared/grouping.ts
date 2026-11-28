/**
 * Pure grouping and display-name normalization for projects in the Grouped Sidebar.
 *
 * Resolution order:
 *  1. Explicit `projectGroups[project.id]` override from host settings
 *  2. Custom `rules` (substring match on rootPath or displayName)
 *  3. Explicit prefix in `displayName` ("Company · Project" or "Company / Project")
 *  4. Folder-path heuristics (e.g. `.../repos/<company>/<repo>`, `paseo-*`, `lookup*`, `lacrux*`)
 *  5. Fallback `defaultGroup` (default: "Personal")
 */
import type { SidebarConfig } from "./settings.ts";

export interface GroupableProject {
  id: string;
  displayName: string;
  rootPath: string;
}

export interface ResolvedProjectGroup {
  group: string;
  /** Clean project label with redundant "<Group> · " prefix removed when enabled. */
  shortName: string;
}

const KNOWN_PATH_GROUPS: ReadonlyArray<{ pattern: RegExp; group: string }> = [
  { pattern: /(?:^|\/)paseo-[^/]+$/i, group: "Paseo" },
  { pattern: /(?:^|\/)lookup(?:-[^/]+)?$/i, group: "LookUp" },
  { pattern: /(?:^|\/)lacrux(?:-[^/]+)?$/i, group: "Lacrux" },
];

const SPECIAL_FOLDER_NAMES: Readonly<Record<string, string>> = {
  bioflore: "Bioflore",
  marcelo: "Marcelo",
  titan: "Titan",
  lookup: "LookUp",
  lacrux: "Lacrux",
  paseo: "Paseo",
  onn: "ONN",
};

function titleCaseSegment(segment: string): string {
  const lower = segment.toLowerCase();
  if (Object.prototype.hasOwnProperty.call(SPECIAL_FOLDER_NAMES, lower)) {
    return SPECIAL_FOLDER_NAMES[lower];
  }
  return segment
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(" ");
}

function normalizePath(rootPath: string): string {
  return rootPath.replace(/\\/g, "/").replace(/\/+$/, "");
}

/** Extracts `"Group"` from `"Group · Name"` or `"Group / Name"`. */
export function splitPrefixedName(displayName: string): { prefix: string; rest: string } | null {
  const match = /^([^·/]{2,32}?)\s*(?:·|\/)\s*(.+)$/.exec(displayName.trim());
  if (!match?.[1] || !match?.[2]) return null;
  const prefix = match[1].trim();
  const rest = match[2].trim();
  if (!prefix || !rest) return null;
  return { prefix, rest };
}

/** Infers a company/group from a nested `/repos/<company>/<repo>` or known project slug. */
export function inferGroupFromPath(rootPath: string): string | null {
  const norm = normalizePath(rootPath);
  if (!norm) return null;

  for (const { pattern, group } of KNOWN_PATH_GROUPS) {
    if (pattern.test(norm)) return group;
  }

  // Match `.../repos/<company>/<repo>` (two segments beneath `repos/`).
  const reposMatch = /(?:^|\/)repos\/([^/]+)\/[^/]+$/i.exec(norm);
  if (reposMatch?.[1]) {
    const parent = reposMatch[1];
    if (!parent.startsWith(".")) {
      return titleCaseSegment(parent);
    }
  }

  return null;
}

/** Strips a redundant leading `<group> · ` or `<group> - ` prefix when it matches the assigned group. */
export function stripMatchingPrefix(displayName: string, group: string): string {
  const trimmed = displayName.trim();
  const split = splitPrefixedName(trimmed);
  if (split && split.prefix.toLowerCase() === group.toLowerCase()) {
    return split.rest;
  }
  const dashRe = new RegExp(`^${group.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*[-:]\\s*(.+)$`, "i");
  const dashMatch = dashRe.exec(trimmed);
  if (dashMatch?.[1]?.trim()) {
    return dashMatch[1].trim();
  }
  return trimmed;
}

export function resolveProjectGroup(
  project: GroupableProject,
  config: SidebarConfig,
): ResolvedProjectGroup {
  let group: string | null = null;

  // 1. Explicit projectId override
  const explicit = config.projectGroups[project.id]?.trim();
  if (explicit) {
    group = explicit;
  }

  // 2. Custom rules
  if (!group && config.rules.length > 0) {
    const haystack = `${normalizePath(project.rootPath)} ${project.displayName}`.toLowerCase();
    for (const rule of config.rules) {
      if (haystack.includes(rule.match.toLowerCase())) {
        group = rule.group.trim();
        break;
      }
    }
  }

  // 3. Display name prefix ("Bioflore · Maká" -> "Bioflore")
  if (!group) {
    const prefixed = splitPrefixedName(project.displayName);
    if (prefixed) {
      group = prefixed.prefix;
    }
  }

  // 4. Folder-path heuristic ("/root/repos/bioflore/maka" -> "Bioflore")
  if (!group) {
    group = inferGroupFromPath(project.rootPath);
  }

  // 5. Fallback
  const resolvedGroup = group || config.defaultGroup || "Personal";
  const shortName = config.stripGroupPrefix
    ? stripMatchingPrefix(project.displayName, resolvedGroup)
    : project.displayName;

  return { group: resolvedGroup, shortName };
}

export function compareGroups(a: string, b: string, preferredOrder: readonly string[]): number {
  const normOrder = preferredOrder.map((g) => g.toLowerCase());
  const idxA = normOrder.indexOf(a.toLowerCase());
  const idxB = normOrder.indexOf(b.toLowerCase());
  if (idxA !== -1 && idxB !== -1) return idxA - idxB;
  if (idxA !== -1) return -1;
  if (idxB !== -1) return 1;
  return a.localeCompare(b, undefined, { sensitivity: "base" });
}

export function compareProjectsByOrder(
  a: { id: string; shortName: string },
  b: { id: string; shortName: string },
  orderedIds: readonly string[] | undefined,
): number {
  if (orderedIds && orderedIds.length > 0) {
    const idxA = orderedIds.indexOf(a.id);
    const idxB = orderedIds.indexOf(b.id);
    if (idxA !== -1 && idxB !== -1) return idxA - idxB;
    if (idxA !== -1) return -1;
    if (idxB !== -1) return 1;
  }
  return a.shortName.localeCompare(b.shortName, undefined, { sensitivity: "base" });
}

export function reorderKeys(
  currentKeys: readonly string[],
  movedKey: string,
  targetKey: string,
  position: "before" | "after",
): string[] {
  if (movedKey === targetKey) return [...currentKeys];
  const withoutMoved = currentKeys.filter((k) => k !== movedKey);
  const targetIdx = withoutMoved.indexOf(targetKey);
  if (targetIdx === -1) {
    return [...withoutMoved, movedKey];
  }
  const insertAt = position === "after" ? targetIdx + 1 : targetIdx;
  const next = [...withoutMoved];
  next.splice(insertAt, 0, movedKey);
  return next;
}

/** Moves `movedKey` to exact 0-based `targetIndex` within `currentKeys` (appending if absent). */
export function moveKeyToIndex(
  currentKeys: readonly string[],
  movedKey: string,
  targetIndex: number,
): string[] {
  const withoutMoved = currentKeys.filter((k) => k !== movedKey);
  const clamped = Math.max(0, Math.min(targetIndex, withoutMoved.length));
  const next = [...withoutMoved];
  next.splice(clamped, 0, movedKey);
  return next;
}

/**
 * Given sibling midpoints (excluding the dragged item) and the dragged item's live centerY,
 * returns the 0-based insertion index where the dragged item should land.
 */
export function computeVerticalDropIndex(
  siblingCentersY: readonly number[],
  dragCenterY: number,
): number {
  let index = 0;
  for (const centerY of siblingCentersY) {
    if (dragCenterY > centerY) index += 1;
  }
  return index;
}
