import { Fragment, useEffect, useState, type ReactNode, type RefObject } from "react";
import {
  Modal as RNModal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from "react-native";
import type { PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { Icon, Modal } from "@getpaseo/plugin/client/ui";
import {
  PASEO_FONT_SIZE,
  PASEO_ICON_SIZE,
  PASEO_MENU_ITEM_HEIGHT,
  PASEO_RADIUS,
  PASEO_SPACING,
  PASEO_TITLE_LINE_HEIGHT,
  PASEO_UI_FONT_FAMILY,
} from "./paseo-tokens";

export interface ContextMenuItem {
  readonly id: string;
  readonly label: string;
  readonly icon?: string;
  readonly disabled?: boolean;
  readonly danger?: boolean;
  readonly separatorBefore?: boolean;
  onPress(): void;
}

export interface ContextMenuState {
  readonly title: string;
  readonly x: number;
  readonly y: number;
  readonly items: readonly ContextMenuItem[];
}

interface WebContextEvent {
  preventDefault(): void;
  stopPropagation(): void;
  clientX: number;
  clientY: number;
}

/**
 * Intercepts right-click on web/Electron so Paseo's custom menu opens instead
 * of the browser's default Copy/Paste/Select All menu, and attaches hover/pointer
 * listeners cleanly on a `<View>` (matching Paseo's sidebar row wrappers).
 */
export function ContextMenuArea({
  containerRef,
  onContextMenu,
  onPointerDown,
  onPointerEnter,
  onPointerLeave,
  style,
  children,
}: {
  containerRef?: RefObject<View | null>;
  onContextMenu?: (x: number, y: number) => void;
  onPointerDown?: (e: unknown) => void;
  onPointerEnter?: () => void;
  onPointerLeave?: () => void;
  style?: ViewStyle;
  children: ReactNode;
}) {
  const webProps: Record<string, unknown> = {};
  if (Platform.OS === "web") {
    if (onContextMenu) {
      webProps.onContextMenu = (e: WebContextEvent) => {
        e.preventDefault();
        e.stopPropagation();
        onContextMenu(e.clientX, e.clientY);
      };
    }
    if (onPointerDown) {
      webProps.onPointerDown = onPointerDown;
    }
  }

  return (
    <View
      ref={containerRef}
      style={style}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      {...webProps}
    >
      {children}
    </View>
  );
}

const MENU_WIDTH = 220;
const ROW_ESTIMATE = PASEO_MENU_ITEM_HEIGHT + 2;
const VIEWPORT_PAD = 8;

function clampPosition(x: number, y: number, count: number): { left: number; top: number } {
  const win =
    typeof globalThis !== "undefined"
      ? (globalThis as { innerWidth?: number; innerHeight?: number })
      : {};
  const vw = typeof win.innerWidth === "number" ? win.innerWidth : 1200;
  const vh = typeof win.innerHeight === "number" ? win.innerHeight : 800;
  const estHeight = count * ROW_ESTIMATE + 20;
  return {
    left: Math.max(VIEWPORT_PAD, Math.min(x, vw - MENU_WIDTH - VIEWPORT_PAD)),
    top: Math.max(VIEWPORT_PAD, Math.min(y, vh - estHeight - VIEWPORT_PAD)),
  };
}

function ContextMenuRow({
  item,
  onClose,
  colors,
}: {
  item: ContextMenuItem;
  onClose: () => void;
  colors: PluginSidebarViewProps["theme"]["colors"];
}) {
  const [hovered, setHovered] = useState(false);

  return (
    <View onPointerEnter={() => setHovered(true)} onPointerLeave={() => setHovered(false)}>
      <Pressable
        disabled={item.disabled}
        onPress={() => {
          onClose();
          item.onPress();
        }}
        style={({ pressed }) => [
          styles.menuRow,
          (hovered || pressed) && { backgroundColor: colors.surface2 },
          item.disabled && { opacity: 0.5 },
        ]}
      >
        {item.icon ? (
          <View style={styles.leadingSlot}>
            <Icon
              name={item.icon}
              size={PASEO_ICON_SIZE.sm}
              color={item.danger ? colors.statusDanger : colors.foregroundMuted}
            />
          </View>
        ) : null}
        <Text
          style={[
            styles.menuRowText,
            { color: item.danger ? colors.statusDanger : colors.foreground },
          ]}
          numberOfLines={1}
        >
          {item.label}
        </Text>
      </Pressable>
    </View>
  );
}

export function ContextMenuHost({
  menu,
  compact,
  onClose,
  theme,
}: {
  menu: ContextMenuState | null;
  compact: boolean;
  onClose(): void;
  theme: PluginSidebarViewProps["theme"];
}) {
  const colors = theme.colors;

  useEffect(() => {
    if (!menu || Platform.OS !== "web" || compact) return;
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
  }, [menu, compact, onClose]);

  if (!menu) return null;

  // Paseo convention (`menu-surface.tsx`): sheets carry a header title; desktop popovers do not.
  if (compact || Platform.OS !== "web") {
    return (
      <Modal title={menu.title} open={true} onOpenChange={(open) => !open && onClose()}>
        <Modal.Content>
          <View style={styles.sheetList}>
            {menu.items.map((item) => (
              <Fragment key={item.id}>
                {item.separatorBefore ? (
                  <View style={[styles.separator, { backgroundColor: colors.border }]} />
                ) : null}
                <Pressable
                  disabled={item.disabled}
                  onPress={() => {
                    onClose();
                    item.onPress();
                  }}
                  style={({ pressed }) => [
                    styles.sheetItem,
                    pressed && { backgroundColor: colors.surface2 },
                    item.disabled && { opacity: 0.5 },
                  ]}
                >
                  {item.icon ? (
                    <View style={styles.leadingSlot}>
                      <Icon
                        name={item.icon}
                        size={PASEO_ICON_SIZE.md}
                        color={item.danger ? colors.statusDanger : colors.foregroundMuted}
                      />
                    </View>
                  ) : null}
                  <Text
                    style={[
                      styles.sheetItemText,
                      { color: item.danger ? colors.statusDanger : colors.foreground },
                    ]}
                    numberOfLines={1}
                  >
                    {item.label}
                  </Text>
                </Pressable>
              </Fragment>
            ))}
          </View>
        </Modal.Content>
      </Modal>
    );
  }

  const pos = clampPosition(menu.x, menu.y, menu.items.length);

  return (
    <RNModal visible transparent animationType="none" onRequestClose={onClose}>
      <View style={styles.overlayRoot}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          {...({
            onContextMenu: (e: WebContextEvent) => {
              e.preventDefault();
              onClose();
            },
          } as Record<string, unknown>)}
        />
        <View
          style={[
            styles.popover,
            {
              left: pos.left,
              top: pos.top,
              backgroundColor: colors.surface1,
              borderColor: colors.border,
            },
          ]}
        >
          {menu.items.map((item) => (
            <Fragment key={item.id}>
              {item.separatorBefore ? (
                <View style={[styles.separator, { backgroundColor: colors.border }]} />
              ) : null}
              <ContextMenuRow item={item} onClose={onClose} colors={colors} />
            </Fragment>
          ))}
        </View>
      </View>
    </RNModal>
  );
}

const styles = StyleSheet.create({
  overlayRoot: {
    flex: 1,
    backgroundColor: "transparent",
  },
  // Exact Paseo `MenuSurface` tokens (`packages/app/src/components/ui/menu/menu-overlay.tsx`)
  popover: {
    position: "absolute",
    width: MENU_WIDTH,
    borderRadius: PASEO_RADIUS.lg,
    borderWidth: 1,
    paddingVertical: PASEO_SPACING[1],
    shadowColor: "#000000",
    shadowOpacity: 0.25,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
    overflow: "hidden",
  },
  // Exact Paseo `MenuItem` tokens (`packages/app/src/components/ui/menu/menu-item.tsx`)
  menuRow: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: PASEO_MENU_ITEM_HEIGHT,
    gap: PASEO_SPACING[2],
    marginHorizontal: PASEO_SPACING[1],
    paddingHorizontal: PASEO_SPACING[2],
    paddingVertical: PASEO_SPACING[1],
    borderRadius: PASEO_RADIUS.md,
  },
  leadingSlot: {
    width: PASEO_ICON_SIZE.md,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  menuRowText: {
    fontFamily: PASEO_UI_FONT_FAMILY,
    fontSize: PASEO_FONT_SIZE.base,
    lineHeight: PASEO_TITLE_LINE_HEIGHT,
    fontWeight: "400",
    flexShrink: 1,
  },
  // Full-bleed 1px separator matching `menu-item.tsx`
  separator: {
    height: 1,
    marginVertical: PASEO_SPACING[1],
  },
  sheetList: {
    gap: 2,
  },
  sheetItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: PASEO_RADIUS.lg,
  },
  sheetItemText: {
    fontFamily: PASEO_UI_FONT_FAMILY,
    fontSize: PASEO_FONT_SIZE.base,
    fontWeight: "400",
    flexShrink: 1,
  },
});
