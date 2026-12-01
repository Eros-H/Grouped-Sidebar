import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Platform, Pressable, Text, View } from "react-native";
import {
  usePaseo,
  type PluginSidebarViewProps,
  type WorkspaceRef,
} from "@getpaseo/plugin/client";
import { Icon, useToast } from "@getpaseo/plugin/client/ui";
import {
  PASEO_FONT_SIZE,
  PASEO_SPACING,
  PASEO_UI_FONT_FAMILY,
} from "./paseo-tokens";

interface Selection {
  keys: ReadonlySet<string> | null;
  busy: boolean;
  toggle(key: string): void;
}

const SelectionContext = createContext<Selection | null>(null);

export function useWorkspaceSelection() {
  return useContext(SelectionContext)!;
}

export function WorkspaceSelectionProvider({
  children,
  workspaces,
  colors,
}: {
  children: ReactNode;
  workspaces: readonly WorkspaceRef[];
  colors: PluginSidebarViewProps["theme"]["colors"];
}) {
  const paseo = usePaseo();
  const toast = useToast();
  const [keys, setKeys] = useState<Set<string> | null>(null);
  const [busy, setBusy] = useState(false);
  const archiving = useRef(false);
  const selected = keys ? workspaces.filter((ref) => keys.has(ref.key)) : [];
  const active = keys !== null;

  useEffect(() => {
    if (!active || Platform.OS !== "web") return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !archiving.current) {
        event.preventDefault();
        event.stopPropagation();
        setKeys(null);
      }
    };
    window.addEventListener("keydown", escape, true);
    return () => window.removeEventListener("keydown", escape, true);
  }, [active]);

  function toggle(key: string) {
    if (archiving.current) return;
    setKeys((previous) => {
      const next = new Set(previous);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }

  async function archive() {
    if (archiving.current || !selected.length) return;
    archiving.current = true;
    setBusy(true);
    try {
      const results = await Promise.allSettled(
        selected.map(async (ref) => paseo.workspaces.ref(ref).archive()),
      );
      const failures = selected.filter(
        (_, index) => results[index].status === "rejected",
      );
      setKeys(failures.length ? new Set(failures.map((ref) => ref.key)) : null);
      if (failures.length) {
        const first = results.find((result) => result.status === "rejected");
        toast.error(
          failures.length === 1 && first?.reason instanceof Error
            ? first.reason.message
            : `Failed to archive ${failures.length} workspaces`,
        );
      }
    } finally {
      archiving.current = false;
      setBusy(false);
    }
  }

  const textStyle = {
    color: colors.foreground,
    fontFamily: PASEO_UI_FONT_FAMILY,
    fontSize: PASEO_FONT_SIZE.sm,
  };
  return (
    <SelectionContext.Provider value={{ keys, busy, toggle }}>
      {children}
      {active && (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            padding: PASEO_SPACING[2],
            backgroundColor: colors.surface1,
          }}
        >
          <Text style={[textStyle, { flex: 1 }]}>
            {selected.length} selected
          </Text>
          <Pressable
            accessibilityRole="button"
            disabled={busy || !selected.length}
            onPress={archive}
            style={{
              padding: 6,
              borderRadius: 4,
              backgroundColor: colors.surface2,
              opacity: busy || !selected.length ? 0.5 : 1,
            }}
          >
            <Text style={textStyle}>{busy ? "Archiving..." : "Archive"}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Exit selection"
            disabled={busy}
            onPress={() => setKeys(null)}
            style={{ padding: 6 }}
          >
            <Icon name="X" size={14} color={colors.foregroundMuted} />
          </Pressable>
        </View>
      )}
    </SelectionContext.Provider>
  );
}
