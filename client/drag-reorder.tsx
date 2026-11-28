/**
 * Paseo-matched vertical pointer sortable engine (`packages/app/src/components/draggable-list.web.tsx`
 * & `packages/app/src/components/drag-reorder/pointer-activation.ts`):
 *
 * - Activates on primary mouse button after 6px movement (never HTML5 `draggable` ghost images,
 *   never conflicts with right-click context menus or `onLongPress`).
 * - Restricts translation to the vertical axis (`x: 0`), lifts the active item in place with
 *   Paseo's `scale(1.02)` + shadow, and slides sibling items smoothly (`180ms ease`) out of the way.
 * - Suppresses the trailing click on pointerup so releasing a drag never toggles collapse.
 * - Supports Escape to cancel cleanly.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Platform, type View } from "react-native";
import { computeVerticalDropIndex } from "../shared/grouping";

const MOVEMENT_DISTANCE_PX = 6;
const GROUP_GAP_PX = 6;
const PROJECT_GAP_PX = 4;

export interface ActivePointerDrag {
  readonly kind: "group" | "project";
  readonly id: string;
  readonly fromGroup: string;
  readonly originalIndex: number;
  readonly deltaY: number;
  readonly draggedHeight: number;
  readonly targetGroup: string;
  readonly targetIndex: number;
}

interface MeasuredBox {
  id: string;
  groupName: string;
  top: number;
  bottom: number;
  height: number;
  centerY: number;
}

interface RegisteredEntry {
  kind: "group" | "project";
  id: string;
  groupName: string;
  node: View;
}

interface DomRectLike {
  top: number;
  bottom: number;
  height: number;
}

interface DomNodeLike {
  getBoundingClientRect?: () => DomRectLike;
  closest?: (selector: string) => unknown;
}

interface WindowLike {
  addEventListener(type: string, fn: (e: unknown) => void, capture?: boolean): void;
  removeEventListener(type: string, fn: (e: unknown) => void, capture?: boolean): void;
  document?: {
    body?: {
      style: {
        userSelect: string;
        cursor: string;
      };
    };
  };
}

interface PointerEvtLike {
  button?: number;
  clientX: number;
  clientY: number;
  target?: DomNodeLike | null;
  preventDefault?: () => void;
  stopPropagation?: () => void;
}

interface KeyEvtLike {
  key?: string;
}

export interface PointerSortableController {
  activeDrag: ActivePointerDrag | null;
  registerGroupBlock: (groupName: string, node: View | null) => void;
  registerProjectBlock: (projectId: string, groupName: string, node: View | null) => void;
  startGroupPointerDown: (groupName: string, event: unknown) => void;
  startProjectPointerDown: (projectId: string, fromGroup: string, event: unknown) => void;
  /** True briefly right after a drag finishes so `onPress` can ignore the release click. */
  wasDraggingRecently: () => boolean;
  /** Returns CSS transform/transition styles for a company block during drag. */
  getGroupDragStyle: (groupName: string, index: number) => object | null;
  /** Returns CSS transform/transition styles for a project block during drag. */
  getProjectDragStyle: (projectId: string, groupName: string, index: number) => object | null;
  /** True when a dragged project is hovering over a different company to move into it. */
  isGroupProjectDropTarget: (groupName: string) => boolean;
}

export function usePointerSortable({
  enabled,
  orderedGroupNames,
  orderedProjectIdsByGroup,
  onBeforeDragStart,
  onCommitGroupOrder,
  onCommitProjectMove,
}: {
  enabled: boolean;
  orderedGroupNames: readonly string[];
  orderedProjectIdsByGroup: Readonly<Record<string, readonly string[]>>;
  onBeforeDragStart?: () => void;
  onCommitGroupOrder: (groupName: string, targetIndex: number) => void;
  onCommitProjectMove: (
    projectId: string,
    fromGroup: string,
    targetGroup: string,
    targetIndex: number,
  ) => void;
}): PointerSortableController {
  const [activeDrag, setActiveDrag] = useState<ActivePointerDrag | null>(null);

  const groupNodesRef = useRef<Map<string, RegisteredEntry>>(new Map());
  const projectNodesRef = useRef<Map<string, RegisteredEntry>>(new Map());
  const lastDragEndMsRef = useRef(0);
  const cleanupRef = useRef<(() => void) | null>(null);

  const latestRef = useRef({
    enabled,
    orderedGroupNames,
    orderedProjectIdsByGroup,
    onBeforeDragStart,
    onCommitGroupOrder,
    onCommitProjectMove,
  });
  latestRef.current = {
    enabled,
    orderedGroupNames,
    orderedProjectIdsByGroup,
    onBeforeDragStart,
    onCommitGroupOrder,
    onCommitProjectMove,
  };

  useEffect(() => {
    return () => {
      cleanupRef.current?.();
    };
  }, []);

  const registerGroupBlock = useCallback((groupName: string, node: View | null) => {
    if (node) {
      groupNodesRef.current.set(groupName, { kind: "group", id: groupName, groupName, node });
    } else {
      groupNodesRef.current.delete(groupName);
    }
  }, []);

  const registerProjectBlock = useCallback(
    (projectId: string, groupName: string, node: View | null) => {
      if (node) {
        projectNodesRef.current.set(projectId, { kind: "project", id: projectId, groupName, node });
      } else {
        projectNodesRef.current.delete(projectId);
      }
    },
    [],
  );

  const beginPointerTracking = useCallback(
    (
      kind: "group" | "project",
      id: string,
      fromGroup: string,
      rawEvent: unknown,
    ) => {
      if (Platform.OS !== "web" || !latestRef.current.enabled) return;

      const evt = ((rawEvent as { nativeEvent?: PointerEvtLike })?.nativeEvent ??
        rawEvent) as PointerEvtLike | null;
      if (!evt || typeof evt.clientX !== "number" || typeof evt.clientY !== "number") return;
      // Primary mouse button only (never right-click or middle-click).
      if (typeof evt.button === "number" && evt.button !== 0) return;

      // Ignore pointerdowns originating inside interactive child buttons (+, ⋮, Archive).
      const targetEl = evt.target;
      if (targetEl?.closest?.("[data-no-drag='true']")) return;

      cleanupRef.current?.();

      const win = globalThis as unknown as WindowLike;
      const startX = evt.clientX;
      const startY = evt.clientY;

      let activated = false;
      let draggedStartTop = 0;
      let draggedHeight = 0;
      let originalIndex = 0;
      let groupBoxes: MeasuredBox[] = [];
      let projectBoxesByGroup = new Map<string, MeasuredBox[]>();
      let currentState: ActivePointerDrag | null = null;

      let prevUserSelect = "";
      let prevCursor = "";

      const measureNode = (node: View): DomRectLike | null => {
        const el = node as unknown as DomNodeLike;
        return el?.getBoundingClientRect?.() ?? null;
      };

      const snapshotLayout = () => {
        groupBoxes = [];
        for (const gName of latestRef.current.orderedGroupNames) {
          const entry = groupNodesRef.current.get(gName);
          if (!entry) continue;
          const r = measureNode(entry.node);
          if (!r) continue;
          groupBoxes.push({
            id: gName,
            groupName: gName,
            top: r.top,
            bottom: r.bottom,
            height: r.height,
            centerY: r.top + r.height / 2,
          });
        }

        projectBoxesByGroup = new Map();
        for (const gName of latestRef.current.orderedGroupNames) {
          const ids = latestRef.current.orderedProjectIdsByGroup[gName] ?? [];
          const boxes: MeasuredBox[] = [];
          for (const pid of ids) {
            const entry = projectNodesRef.current.get(pid);
            if (!entry) continue;
            const r = measureNode(entry.node);
            if (!r) continue;
            boxes.push({
              id: pid,
              groupName: gName,
              top: r.top,
              bottom: r.bottom,
              height: r.height,
              centerY: r.top + r.height / 2,
            });
          }
          projectBoxesByGroup.set(gName, boxes);
        }

        if (kind === "group") {
          originalIndex = latestRef.current.orderedGroupNames.indexOf(id);
          const selfBox = groupBoxes.find((b) => b.id === id);
          draggedStartTop = selfBox?.top ?? startY;
          draggedHeight = selfBox?.height ?? 44;
        } else {
          const ids = latestRef.current.orderedProjectIdsByGroup[fromGroup] ?? [];
          originalIndex = ids.indexOf(id);
          const selfBox = (projectBoxesByGroup.get(fromGroup) ?? []).find((b) => b.id === id);
          draggedStartTop = selfBox?.top ?? startY;
          draggedHeight = selfBox?.height ?? 36;
        }
      };

      const computeNextDragState = (clientY: number): ActivePointerDrag => {
        const deltaY = clientY - startY;
        const dragCenterY = draggedStartTop + draggedHeight / 2 + deltaY;

        if (kind === "group") {
          const siblings = groupBoxes.filter((b) => b.id !== id).map((b) => b.centerY);
          const targetIndex = computeVerticalDropIndex(siblings, dragCenterY);
          return {
            kind,
            id,
            fromGroup,
            originalIndex,
            deltaY,
            draggedHeight,
            targetGroup: id,
            targetIndex,
          };
        }

        // Determine target company by containment first, else nearest company vertical edge.
        let targetGroup = fromGroup;
        let bestDist = Number.POSITIVE_INFINITY;
        for (const gb of groupBoxes) {
          if (dragCenterY >= gb.top && dragCenterY <= gb.bottom) {
            targetGroup = gb.id;
            bestDist = 0;
            break;
          }
          const dist = Math.min(Math.abs(dragCenterY - gb.top), Math.abs(dragCenterY - gb.bottom));
          if (dist < bestDist) {
            bestDist = dist;
            targetGroup = gb.id;
          }
        }

        const targetBoxes = (projectBoxesByGroup.get(targetGroup) ?? []).filter((b) => b.id !== id);
        const targetIndex = computeVerticalDropIndex(
          targetBoxes.map((b) => b.centerY),
          dragCenterY,
        );

        return {
          kind,
          id,
          fromGroup,
          originalIndex,
          deltaY,
          draggedHeight,
          targetGroup,
          targetIndex,
        };
      };

      const suppressNextClick = () => {
        const blocker = (e: unknown) => {
          const ce = e as PointerEvtLike;
          ce.preventDefault?.();
          ce.stopPropagation?.();
        };
        win.addEventListener("click", blocker, true);
        setTimeout(() => win.removeEventListener("click", blocker, true), 150);
      };

      const teardown = (commit: boolean) => {
        win.removeEventListener("pointermove", onPointerMove, true);
        win.removeEventListener("pointerup", onPointerUp, true);
        win.removeEventListener("pointercancel", onCancel, true);
        win.removeEventListener("keydown", onKeyDown, true);
        win.removeEventListener("blur", onCancel);
        cleanupRef.current = null;

        if (activated) {
          if (win.document?.body) {
            win.document.body.style.userSelect = prevUserSelect;
            win.document.body.style.cursor = prevCursor;
          }
          lastDragEndMsRef.current = Date.now();
          suppressNextClick();

          const finalState = currentState;
          setActiveDrag(null);
          currentState = null;

          if (commit && finalState) {
            if (finalState.kind === "group") {
              if (finalState.targetIndex !== finalState.originalIndex) {
                latestRef.current.onCommitGroupOrder(finalState.id, finalState.targetIndex);
              }
            } else if (
              finalState.targetGroup !== finalState.fromGroup ||
              finalState.targetIndex !== finalState.originalIndex
            ) {
              latestRef.current.onCommitProjectMove(
                finalState.id,
                finalState.fromGroup,
                finalState.targetGroup,
                finalState.targetIndex,
              );
            }
          }
        }
      };

      const onPointerMove = (moveRaw: unknown) => {
        const me = moveRaw as PointerEvtLike;
        if (!activated) {
          const dist = Math.hypot(me.clientX - startX, me.clientY - startY);
          if (dist < MOVEMENT_DISTANCE_PX) return;
          activated = true;
          latestRef.current.onBeforeDragStart?.();
          snapshotLayout();
          if (win.document?.body) {
            prevUserSelect = win.document.body.style.userSelect;
            prevCursor = win.document.body.style.cursor;
            win.document.body.style.userSelect = "none";
            win.document.body.style.cursor = "grabbing";
          }
        }

        me.preventDefault?.();
        const next = computeNextDragState(me.clientY);
        currentState = next;
        setActiveDrag(next);
      };

      const onPointerUp = () => teardown(true);
      const onCancel = () => teardown(false);
      const onKeyDown = (ke: unknown) => {
        if ((ke as KeyEvtLike)?.key === "Escape") teardown(false);
      };

      win.addEventListener("pointermove", onPointerMove, true);
      win.addEventListener("pointerup", onPointerUp, true);
      win.addEventListener("pointercancel", onCancel, true);
      win.addEventListener("keydown", onKeyDown, true);
      win.addEventListener("blur", onCancel);

      cleanupRef.current = () => teardown(false);
    },
    [],
  );

  const startGroupPointerDown = useCallback(
    (groupName: string, event: unknown) => {
      beginPointerTracking("group", groupName, groupName, event);
    },
    [beginPointerTracking],
  );

  const startProjectPointerDown = useCallback(
    (projectId: string, fromGroup: string, event: unknown) => {
      beginPointerTracking("project", projectId, fromGroup, event);
    },
    [beginPointerTracking],
  );

  const wasDraggingRecently = useCallback(() => {
    return Date.now() - lastDragEndMsRef.current < 220;
  }, []);

  const getGroupDragStyle = useCallback(
    (groupName: string, index: number): object | null => {
      if (!activeDrag) return null;
      if (activeDrag.kind === "project") {
        // Keep the source company elevated so a project dragged downward floats above later companies.
        return activeDrag.fromGroup === groupName ? { zIndex: 30, position: "relative" } : null;
      }

      if (activeDrag.id === groupName) {
        return {
          transform: [{ translateY: activeDrag.deltaY }, { scale: 1.02 }],
          zIndex: 30,
          position: "relative",
        };
      }

      const shift = activeDrag.draggedHeight + GROUP_GAP_PX;
      let offsetY = 0;
      if (activeDrag.originalIndex < activeDrag.targetIndex) {
        if (index > activeDrag.originalIndex && index <= activeDrag.targetIndex) {
          offsetY = -shift;
        }
      } else if (activeDrag.originalIndex > activeDrag.targetIndex) {
        if (index >= activeDrag.targetIndex && index < activeDrag.originalIndex) {
          offsetY = shift;
        }
      }

      return {
        transform: [{ translateY: offsetY }],
        ...(Platform.OS === "web" ? { transition: "transform 180ms ease" } : null),
      };
    },
    [activeDrag],
  );

  const getProjectDragStyle = useCallback(
    (projectId: string, groupName: string, index: number): object | null => {
      if (!activeDrag || activeDrag.kind !== "project") return null;

      if (activeDrag.id === projectId) {
        return {
          transform: [{ translateY: activeDrag.deltaY }, { scale: 1.02 }],
          zIndex: 30,
          position: "relative",
        };
      }

      const shift = activeDrag.draggedHeight + PROJECT_GAP_PX;
      let offsetY = 0;

      if (activeDrag.fromGroup === activeDrag.targetGroup) {
        if (groupName === activeDrag.fromGroup) {
          if (activeDrag.originalIndex < activeDrag.targetIndex) {
            if (index > activeDrag.originalIndex && index <= activeDrag.targetIndex) {
              offsetY = -shift;
            }
          } else if (activeDrag.originalIndex > activeDrag.targetIndex) {
            if (index >= activeDrag.targetIndex && index < activeDrag.originalIndex) {
              offsetY = shift;
            }
          }
        }
      } else {
        // Cross-company drag: close gap in source company, open gap in destination company.
        if (groupName === activeDrag.fromGroup && index > activeDrag.originalIndex) {
          offsetY = -shift;
        } else if (groupName === activeDrag.targetGroup && index >= activeDrag.targetIndex) {
          offsetY = shift;
        }
      }

      return {
        transform: [{ translateY: offsetY }],
        ...(Platform.OS === "web" ? { transition: "transform 180ms ease" } : null),
      };
    },
    [activeDrag],
  );

  const isGroupProjectDropTarget = useCallback(
    (groupName: string) =>
      Boolean(
        activeDrag &&
          activeDrag.kind === "project" &&
          activeDrag.fromGroup !== groupName &&
          activeDrag.targetGroup === groupName,
      ),
    [activeDrag],
  );

  return {
    activeDrag,
    registerGroupBlock,
    registerProjectBlock,
    startGroupPointerDown,
    startProjectPointerDown,
    wasDraggingRecently,
    getGroupDragStyle,
    getProjectDragStyle,
    isGroupProjectDropTarget,
  };
}
