import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Platform, Pressable, StyleSheet, Text, View, type GestureResponderEvent } from "react-native";
import type { PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { PASEO_FONT_SIZE, PASEO_RADIUS, PASEO_UI_FONT_FAMILY } from "./paseo-tokens";

interface TooltipPayload {
  label: string;
  anchorLeft: number;
  anchorRight: number;
  anchorBottom: number;
  anchorTop: number;
}

interface TooltipContextValue {
  scheduleShow: (payload: TooltipPayload) => void;
  hide: () => void;
}

const TooltipContext = createContext<TooltipContextValue | null>(null);

const TOOLTIP_DELAY_MS = 260;

/**
 * Provides Paseo-styled floating pill tooltips (`New workspace`, `Archive workspace`, etc.)
 * rendered without RN `<Modal>` so hover never loses focus or triggers feedback loops.
 */
export function TooltipProvider({
  theme,
  children,
}: {
  theme: PluginSidebarViewProps["theme"];
  children: ReactNode;
}) {
  const [active, setActive] = useState<TooltipPayload | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const hide = useCallback(() => {
    clearTimer();
    setActive(null);
  }, [clearTimer]);

  const scheduleShow = useCallback(
    (payload: TooltipPayload) => {
      if (Platform.OS !== "web") return;
      clearTimer();
      timerRef.current = setTimeout(() => {
        setActive(payload);
      }, TOOLTIP_DELAY_MS);
    },
    [clearTimer],
  );

  useEffect(() => {
    if (Platform.OS !== "web") return;
    const target = globalThis as unknown as {
      addEventListener?: (type: string, fn: () => void, capture?: boolean) => void;
      removeEventListener?: (type: string, fn: () => void, capture?: boolean) => void;
    };
    target.addEventListener?.("scroll", hide, true);
    target.addEventListener?.("pointerdown", hide, true);
    target.addEventListener?.("blur", hide);
    return () => {
      clearTimer();
      target.removeEventListener?.("scroll", hide, true);
      target.removeEventListener?.("pointerdown", hide, true);
      target.removeEventListener?.("blur", hide);
    };
  }, [hide, clearTimer]);

  const colors = theme.colors;

  let tooltipLeft = 8;
  let tooltipTop = 0;
  if (active) {
    const win =
      typeof globalThis !== "undefined"
        ? (globalThis as { innerWidth?: number; innerHeight?: number })
        : {};
    const vw = typeof win.innerWidth === "number" ? win.innerWidth : 1200;
    const vh = typeof win.innerHeight === "number" ? win.innerHeight : 800;
    const estWidth = Math.max(64, active.label.length * 7 + 20);
    const centerX = (active.anchorLeft + active.anchorRight) / 2;
    tooltipLeft = Math.max(8, Math.min(centerX - estWidth / 2, vw - estWidth - 8));
    tooltipTop = active.anchorBottom + 6;
    if (tooltipTop + 30 > vh - 8) {
      tooltipTop = Math.max(8, active.anchorTop - 32);
    }
  }

  return (
    <TooltipContext.Provider value={{ scheduleShow, hide }}>
      <View style={styles.providerRoot}>
        {children}
        {active && Platform.OS === "web" ? (
          <View
            pointerEvents="none"
            style={[
              styles.pill,
              {
                position: "fixed" as unknown as "absolute",
                left: tooltipLeft,
                top: tooltipTop,
                backgroundColor: colors.surface1,
                borderColor: colors.border,
              },
            ]}
          >
            <Text style={[styles.pillText, { color: colors.foreground }]} numberOfLines={1}>
              {active.label}
            </Text>
          </View>
        ) : null}
      </View>
    </TooltipContext.Provider>
  );
}

interface DomRectLike {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

interface PointerEventWithTarget {
  currentTarget?: { getBoundingClientRect?: () => DomRectLike };
}

/**
 * Icon button with Paseo-native hover brightness (`foregroundMuted` -> `foreground`),
 * subtle surface highlight, and floating pill tooltip on hover.
 */
export function ActionIconButton({
  icon,
  size = 14,
  tooltip,
  active = false,
  badgeDotColor,
  onPress,
  colors,
  padding = 4,
}: {
  icon: string;
  size?: number;
  tooltip: string;
  active?: boolean;
  badgeDotColor?: string;
  onPress: (e: GestureResponderEvent) => void;
  colors: PluginSidebarViewProps["theme"]["colors"];
  padding?: number;
}) {
  const ctx = useContext(TooltipContext);
  const [hovered, setHovered] = useState(false);
  const anchorRef = useRef<View | null>(null);

  const handleEnter = (e: unknown) => {
    setHovered(true);
    if (!ctx) return;

    const showFromRect = (rect: DomRectLike) => {
      ctx.scheduleShow({
        label: tooltip,
        anchorLeft: rect.left,
        anchorRight: rect.right,
        anchorTop: rect.top,
        anchorBottom: rect.bottom,
      });
    };

    const node = anchorRef.current as
      | (View & {
          getBoundingClientRect?: () => DomRectLike;
          measureInWindow?: (cb: (x: number, y: number, w: number, h: number) => void) => void;
        })
      | null;

    if (node?.getBoundingClientRect) {
      showFromRect(node.getBoundingClientRect());
      return;
    }

    const evtTargetRect = (e as PointerEventWithTarget)?.currentTarget?.getBoundingClientRect?.();
    if (evtTargetRect) {
      showFromRect(evtTargetRect);
      return;
    }

    if (node?.measureInWindow) {
      node.measureInWindow((x, y, w, h) => {
        showFromRect({ left: x, right: x + w, top: y, bottom: y + h });
      });
    }
  };

  const handleLeave = () => {
    setHovered(false);
    ctx?.hide();
  };

  const webNoDragProp =
    Platform.OS === "web" ? ({ dataSet: { noDrag: "true" } } as Record<string, unknown>) : {};

  return (
    <View
      ref={anchorRef}
      onPointerEnter={handleEnter}
      onPointerLeave={handleLeave}
      {...webNoDragProp}
    >
      <Pressable
        accessibilityLabel={tooltip}
        hitSlop={4}
        onPress={(e) => {
          ctx?.hide();
          onPress(e);
        }}
        style={({ pressed }) => [
          styles.iconBtn,
          { padding },
          (hovered || active) && { backgroundColor: colors.surface2 },
          pressed && { opacity: 0.65 },
        ]}
      >
        <View>
          <Icon
            name={icon}
            size={size}
            color={hovered || active ? colors.foreground : colors.foregroundMuted}
          />
          {badgeDotColor ? (
            <View style={[styles.badgeDot, { backgroundColor: badgeDotColor }]} />
          ) : null}
        </View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  providerRoot: {
    flex: 1,
  },
  iconBtn: {
    borderRadius: 5,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeDot: {
    position: "absolute",
    top: -2,
    right: -2,
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
  pill: {
    zIndex: 9999,
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: PASEO_RADIUS.xl,
    borderWidth: 1,
    shadowColor: "#000000",
    shadowOpacity: 0.38,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 12,
  },
  pillText: {
    fontFamily: PASEO_UI_FONT_FAMILY,
    fontSize: PASEO_FONT_SIZE.sm,
    fontWeight: "400",
  },
});
