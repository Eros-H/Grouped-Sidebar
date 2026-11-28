/**
 * Native DOM HTML5 drag-and-drop wiring for reordering Companies and Projects
 * (within a company or across companies) on Web / Electron without relying on
 * React Native Web forwarding non-standard drag props.
 */
import { useEffect, useRef, type RefObject } from "react";
import { Platform, type View } from "react-native";

export type DragPayload =
  | { kind: "group"; groupName: string }
  | { kind: "project"; projectId: string; fromGroup: string };

export type DropPlacement = "before" | "after" | "inside";

export interface DropTargetState {
  targetType: "group" | "project";
  targetId: string;
  placement: DropPlacement;
}

interface DomDragEvent {
  clientY: number;
  preventDefault(): void;
  stopPropagation(): void;
  dataTransfer?: {
    effectAllowed: string;
    dropEffect: string;
    setData(type: string, value: string): void;
  } | null;
}

interface DomElementLike {
  draggable: boolean;
  getBoundingClientRect(): { top: number; bottom: number; height: number };
  addEventListener(type: string, fn: (e: DomDragEvent) => void): void;
  removeEventListener(type: string, fn: (e: DomDragEvent) => void): void;
}

export function useWebDragAndDrop({
  ref,
  enabled,
  dragPayload,
  activeDrag,
  onDragStart,
  onDragEnd,
  canDrop,
  resolvePlacement,
  onHoverTarget,
  onDropPayload,
}: {
  ref: RefObject<View | null>;
  enabled: boolean;
  dragPayload: DragPayload;
  activeDrag: DragPayload | null;
  onDragStart: (payload: DragPayload) => void;
  onDragEnd: () => void;
  canDrop: (drag: DragPayload) => boolean;
  resolvePlacement: (drag: DragPayload, ratioY: number) => DropPlacement;
  onHoverTarget: (placement: DropPlacement | null) => void;
  onDropPayload: (drag: DragPayload, placement: DropPlacement) => void;
}) {
  const latest = useRef({
    dragPayload,
    activeDrag,
    onDragStart,
    onDragEnd,
    canDrop,
    resolvePlacement,
    onHoverTarget,
    onDropPayload,
  });
  latest.current = {
    dragPayload,
    activeDrag,
    onDragStart,
    onDragEnd,
    canDrop,
    resolvePlacement,
    onHoverTarget,
    onDropPayload,
  };

  useEffect(() => {
    if (Platform.OS !== "web" || !enabled) return;
    const el = ref.current as unknown as DomElementLike | null;
    if (!el || typeof el.addEventListener !== "function") return;

    el.draggable = true;

    const handleDragStart = (e: DomDragEvent) => {
      e.stopPropagation();
      const payload = latest.current.dragPayload;
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = "move";
        try {
          e.dataTransfer.setData(
            "text/plain",
            payload.kind === "group" ? `group:${payload.groupName}` : `project:${payload.projectId}`,
          );
        } catch {
          // Some browsers restrict setData in synthetic events.
        }
      }
      latest.current.onDragStart(payload);
    };

    const handleDragOver = (e: DomDragEvent) => {
      const drag = latest.current.activeDrag;
      if (!drag || !latest.current.canDrop(drag)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
      const rect = el.getBoundingClientRect();
      const ratio = rect.height > 0 ? (e.clientY - rect.top) / rect.height : 0.5;
      const placement = latest.current.resolvePlacement(drag, ratio);
      latest.current.onHoverTarget(placement);
    };

    const handleDragLeave = (e: DomDragEvent) => {
      e.stopPropagation();
      latest.current.onHoverTarget(null);
    };

    const handleDrop = (e: DomDragEvent) => {
      const drag = latest.current.activeDrag;
      if (!drag || !latest.current.canDrop(drag)) return;
      e.preventDefault();
      e.stopPropagation();
      const rect = el.getBoundingClientRect();
      const ratio = rect.height > 0 ? (e.clientY - rect.top) / rect.height : 0.5;
      const placement = latest.current.resolvePlacement(drag, ratio);
      latest.current.onHoverTarget(null);
      latest.current.onDropPayload(drag, placement);
      latest.current.onDragEnd();
    };

    const handleDragEnd = () => {
      latest.current.onHoverTarget(null);
      latest.current.onDragEnd();
    };

    el.addEventListener("dragstart", handleDragStart);
    el.addEventListener("dragover", handleDragOver);
    el.addEventListener("dragleave", handleDragLeave);
    el.addEventListener("drop", handleDrop);
    el.addEventListener("dragend", handleDragEnd);

    return () => {
      el.draggable = false;
      el.removeEventListener("dragstart", handleDragStart);
      el.removeEventListener("dragover", handleDragOver);
      el.removeEventListener("dragleave", handleDragLeave);
      el.removeEventListener("drop", handleDrop);
      el.removeEventListener("dragend", handleDragEnd);
    };
  }, [ref, enabled]);
}
