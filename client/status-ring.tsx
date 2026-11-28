/**
 * Exact port of Paseo's animated `StatusRing` and `WorkspaceStatusIndicator`
 * (`packages/app/src/components/status-ring/` and `sidebar-workspace-row-content.tsx`).
 */
import { memo, useCallback, useLayoutEffect, useRef } from "react";
import { Platform, StyleSheet, Text, View, type View as NativeView } from "react-native";
import type { PluginTheme, WorkspaceIndicator } from "@getpaseo/plugin";
import {
  getPaseoStatusDotPalette,
  PASEO_RADIUS,
  PASEO_STATUS_ALERT_SIZE,
  PASEO_STATUS_FILLED_DOT_SIZE,
  PASEO_UI_FONT_FAMILY,
} from "./paseo-tokens";

const STATUS_RING_GAP = 1.5;
const STATUS_RING_STROKE = 1.5;
const STATUS_RING_SIZE = PASEO_STATUS_FILLED_DOT_SIZE + (STATUS_RING_GAP + STATUS_RING_STROKE) * 2;
const STATUS_RING_HALO_INSET = 1;
const STATUS_RING_FRAME_SIZE = STATUS_RING_SIZE + STATUS_RING_HALO_INSET * 2;
const STATUS_RING_TRACK_OPACITY = 0.3;
const STATUS_RING_HEAD_OPACITY = 0.9;
const STATUS_RING_PERIOD_MS = 900;

interface AnimatableElement {
  animate?: (
    keyframes: Array<Record<string, string>>,
    options: { duration: number; easing: string; iterations: number },
  ) => { startTime: number; cancel(): void };
}

/**
 * Paseo's blue running indicator: 6px solid blue center dot + 12px faint track +
 * 90-degree rotating arc synced to the document timeline (`startTime = 0`).
 */
export const StatusRing = memo(function StatusRing({
  color,
  backdropColor,
}: {
  color: string;
  backdropColor?: string;
}) {
  const rotatorRef = useRef<AnimatableElement | null>(null);
  const setRotatorRef = useCallback((instance: NativeView | null) => {
    rotatorRef.current = instance as unknown as AnimatableElement | null;
  }, []);

  useLayoutEffect(() => {
    if (Platform.OS !== "web") return;
    const el = rotatorRef.current;
    if (!el?.animate) return;
    const anim = el.animate(
      [{ transform: "rotate(0deg)" }, { transform: "rotate(360deg)" }],
      {
        duration: STATUS_RING_PERIOD_MS,
        easing: "linear",
        iterations: Number.POSITIVE_INFINITY,
      },
    );
    try {
      anim.startTime = 0;
    } catch {
      // Ignore if timeline doesn't support startTime override.
    }
    return () => {
      anim.cancel();
    };
  }, []);

  return (
    <View
      style={[
        styles.ringFrame,
        backdropColor ? { backgroundColor: backdropColor } : null,
      ]}
    >
      <View style={[styles.ringTrack, { borderColor: color }]} />
      <View ref={setRotatorRef} style={styles.ringRotator}>
        <View style={[styles.ringArc, { borderTopColor: color }]} />
      </View>
      <View style={[styles.centerDot, { backgroundColor: color }]} />
    </View>
  );
});

/** Renders Paseo's exact leading status indicator for a workspace or collapsed company rollup. */
export const WorkspaceStatusGlyph = memo(function WorkspaceStatusGlyph({
  indicator,
  colors,
  backdropColor,
}: {
  indicator: WorkspaceIndicator;
  colors: PluginTheme["colors"];
  backdropColor?: string;
}) {
  const palette = getPaseoStatusDotPalette(colors);

  if (indicator === "running") {
    return <StatusRing color={palette.running} backdropColor={backdropColor} />;
  }

  if (indicator === "needs_input") {
    return (
      <View style={[styles.alertCircle, { backgroundColor: palette.warning }]}>
        <Text style={[styles.alertExclamation, { color: colors.surface0 }]}>!</Text>
      </View>
    );
  }

  if (indicator === "failed") {
    return <View style={[styles.filledDot, { backgroundColor: palette.danger }]} />;
  }

  if (indicator === "attention") {
    return <View style={[styles.filledDot, { backgroundColor: palette.success }]} />;
  }

  return (
    <View
      style={[
        styles.filledDot,
        { backgroundColor: colors.foregroundMuted, opacity: 0.3 },
      ]}
    />
  );
});

const styles = StyleSheet.create({
  ringFrame: {
    width: STATUS_RING_FRAME_SIZE,
    height: STATUS_RING_FRAME_SIZE,
    borderRadius: PASEO_RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  ringTrack: {
    position: "absolute",
    width: STATUS_RING_SIZE,
    height: STATUS_RING_SIZE,
    borderRadius: PASEO_RADIUS.full,
    borderWidth: STATUS_RING_STROKE,
    opacity: STATUS_RING_TRACK_OPACITY,
  },
  ringRotator: {
    position: "absolute",
    width: STATUS_RING_SIZE,
    height: STATUS_RING_SIZE,
  },
  ringArc: {
    width: STATUS_RING_SIZE,
    height: STATUS_RING_SIZE,
    borderRadius: PASEO_RADIUS.full,
    borderWidth: STATUS_RING_STROKE,
    borderColor: "transparent",
    opacity: STATUS_RING_HEAD_OPACITY,
  },
  centerDot: {
    width: PASEO_STATUS_FILLED_DOT_SIZE,
    height: PASEO_STATUS_FILLED_DOT_SIZE,
    borderRadius: PASEO_RADIUS.full,
  },
  filledDot: {
    width: PASEO_STATUS_FILLED_DOT_SIZE,
    height: PASEO_STATUS_FILLED_DOT_SIZE,
    borderRadius: PASEO_RADIUS.full,
    flexShrink: 0,
  },
  alertCircle: {
    width: PASEO_STATUS_ALERT_SIZE,
    height: PASEO_STATUS_ALERT_SIZE,
    borderRadius: PASEO_RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  alertExclamation: {
    fontFamily: PASEO_UI_FONT_FAMILY,
    fontSize: 9,
    lineHeight: 11,
    fontWeight: "800",
    textAlign: "center",
  },
});
