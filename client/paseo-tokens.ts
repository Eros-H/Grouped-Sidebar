/**
 * Paseo design tokens mirrored directly from `getpaseo/paseo`:
 * - `packages/app/src/styles/theme.ts`
 * - `packages/app/src/styles/density.ts`
 * - `packages/app/src/utils/status-indicator-geometry.ts`
 */
import { Platform } from "react-native";
import type { PluginTheme } from "@getpaseo/plugin";

export const PASEO_UI_FONT_FAMILY: string =
  Platform.select({
    ios: "system-ui",
    web: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
    default: "sans-serif",
  }) ?? "sans-serif";

export const PASEO_FONT_SIZE = {
  sm: 12,
  base: 14,
  lg: 16,
} as const;

export const PASEO_SPACING = {
  0.5: 2,
  1: 4,
  1.5: 6,
  2: 8,
  3: 12,
} as const;

export const PASEO_RADIUS = {
  sm: 2,
  base: 4,
  md: 6,
  lg: 8,
  xl: 12,
  full: 9999,
} as const;

export const PASEO_ICON_SIZE = {
  xs: 12,
  sm: 14,
  md: 16,
} as const;

export const PASEO_ROW_HEIGHT = 36;
export const PASEO_TITLE_LINE_HEIGHT = 20;
export const PASEO_STATUS_FILLED_DOT_SIZE = 6;
export const PASEO_STATUS_ALERT_SIZE = 12;

export interface PaseoStatusDotPalette {
  isDark: boolean;
  running: string;
  success: string;
  warning: string;
  danger: string;
  merged: string;
}

function isDarkHex(color: string): boolean {
  const m = /^#([0-9a-f]{6})$/i.exec(color.trim());
  if (!m) return true;
  const hex = m[1];
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b < 128;
}

/**
 * Exact `statusDot*` band from Paseo's `theme.ts`:
 * - Dark:  L=0.72, chroma 90% of gamut max (`#35c264`, `#f7796d`, `#db932e`, `#5caaf6`)
 * - Light: L=0.62, chroma 90% of gamut max (`#299f51`, `#f12e2f`, `#b37824`, `#268ae0`)
 */
export function getPaseoStatusDotPalette(colors: PluginTheme["colors"]): PaseoStatusDotPalette {
  const dark = isDarkHex(colors.surface0);
  return dark
    ? {
        isDark: true,
        success: "#35c264",
        danger: "#f7796d",
        warning: "#db932e",
        running: "#5caaf6",
        merged: "#a890d5",
      }
    : {
        isDark: false,
        success: "#299f51",
        danger: "#f12e2f",
        warning: "#b37824",
        running: "#268ae0",
        merged: "#7347af",
      };
}
