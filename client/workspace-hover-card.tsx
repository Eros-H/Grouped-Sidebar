/// <reference lib="dom" />
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Platform } from "react-native";
import {
  openExternalUrl,
  useHosts,
  type PluginSidebarViewProps,
} from "@getpaseo/plugin/client";
import { copyText, Icon, useToast } from "@getpaseo/plugin/client/ui";
import type { PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import { PASEO_UI_FONT_FAMILY } from "./paseo-tokens";

export interface WorkspacePrInfo {
  number: number;
  url: string;
  state: "open" | "merged" | "closed" | "draft";
  checksStatus: "success" | "failure" | "pending" | "none";
  hasChecks: boolean;
  checksUrl: string;
  checkCounts: Record<string, number>;
}

interface Props {
  workspace: PluginWorkspaceSnapshot;
  pr: WorkspacePrInfo | null;
  colors: PluginSidebarViewProps["theme"]["colors"];
  disabled: boolean;
  children: ReactNode;
}

function CardContent({
  workspace,
  colors,
  pr,
}: Pick<Props, "workspace" | "colors" | "pr">) {
  const hosts = useHosts();
  const toast = useToast();
  const [hovered, setHovered] = useState("");
  const [copied, setCopied] = useState("");
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(""), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  const rowStyle = {
    display: "flex",
    alignItems: "center",
    gap: 6,
    color: colors.foregroundMuted,
    font: "inherit",
    background: "transparent",
    border: 0,
    padding: 0,
    maxWidth: "100%",
  };
  function row(
    icon: string,
    value: ReactNode,
    action?: () => Promise<void>,
    label?: string,
    tone = colors.foregroundMuted,
  ) {
    const content = (
      <>
        <Icon
          name={
            copied === label
              ? "Check"
              : hovered === label
                ? label?.startsWith("Copy")
                  ? "Copy"
                  : "ExternalLink"
                : icon
          }
          size={12}
          color={hovered === label ? colors.foreground : tone}
        />
        <span
          style={{
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {value}
        </span>
      </>
    );
    return action ? (
      <button
        type="button"
        aria-label={label}
        onPointerEnter={() => setHovered(label ?? "")}
        onPointerLeave={() => setHovered("")}
        style={{
          ...rowStyle,
          color: hovered === label ? colors.foreground : colors.foregroundMuted,
          cursor: "pointer",
        }}
        onClick={() => void action().catch((err) => toast.error(String(err)))}
      >
        {content}
      </button>
    ) : (
      <div style={rowStyle}>{content}</div>
    );
  }
  function copy(value: string, label: string) {
    return async () => {
      await copyText(value);
      setCopied(label);
    };
  }
  const folder =
    workspace.kind !== "worktree"
      ? workspace.directory.replace(/^\/(?:Users|home)\/[^/]+/, "~")
      : workspace.directory.split(/[/\\]/).filter(Boolean).pop() ||
        workspace.directory;
  const host = hosts.find((item) => item.serverId === workspace.hostId);
  return (
    <>
      <div
        style={{
          fontSize: 14,
          overflowWrap: "anywhere",
          color: colors.foreground,
        }}
      >
        {workspace.name}
      </div>
      {pr &&
        row(
          pr.state === "merged"
            ? "GitMerge"
            : pr.state === "closed"
              ? "GitPullRequestClosed"
              : pr.state === "draft"
                ? "GitPullRequestDraft"
                : "GitPullRequest",
          String(pr.number),
          () => openExternalUrl(pr.url),
          "Open pull request",
          pr.state === "open"
            ? colors.statusSuccess
            : pr.state === "closed"
              ? colors.statusDanger
              : colors.foregroundMuted,
        )}
      {workspace.diffStat && (
        <div style={rowStyle}>
          <Icon name="FileDiff" size={12} color={colors.foregroundMuted} />
          <span style={{ color: colors.statusSuccess }}>
            +{workspace.diffStat.additions}
          </span>
          <span style={{ color: colors.statusDanger }}>
            −{workspace.diffStat.deletions}
          </span>
        </div>
      )}
      {row("Server", host?.label.trim() || workspace.hostId)}
      {workspace.branch &&
        row(
          "GitBranch",
          workspace.branch,
          copy(workspace.branch, "Copy branch name"),
          "Copy branch name",
        )}
      {folder &&
        row(
          "Folder",
          folder,
          copy(workspace.directory, "Copy path"),
          "Copy path",
        )}
      {pr?.hasChecks && (
        <div style={{ borderTop: `1px solid ${colors.border}`, paddingTop: 6 }}>
          {row(
            "ListChecks",
            <span style={{ display: "flex", gap: 6, alignItems: "center" }}>
              Checks
              {Object.entries(pr.checkCounts).map(([status, count]) => {
                const tone =
                  status === "success"
                    ? colors.statusSuccess
                    : status === "failure"
                      ? colors.statusDanger
                      : status === "manual"
                        ? colors.foregroundMuted
                        : colors.statusWarning;
                const icon =
                  status === "success"
                    ? "CircleCheck"
                    : status === "failure" || status === "warning"
                      ? "CircleX"
                      : status === "pending"
                        ? "CircleDot"
                        : "Hand";
                return (
                  <span
                    key={status}
                    title={status.replace("_", " ")}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 3,
                      color: tone,
                    }}
                  >
                    <Icon name={icon} size={12} color={tone} />
                    {count}
                  </span>
                );
              })}
            </span>,
            () => openExternalUrl(pr.checksUrl),
            "Open checks",
          )}
        </div>
      )}
    </>
  );
}

export function WorkspaceHoverCard(props: Props) {
  if (Platform.OS !== "web" || props.disabled) return <>{props.children}</>;
  return <WebCard {...props} />;
}

function WebCard({ children, colors, workspace, pr }: Props) {
  const trigger = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const close = () => {
    clearTimeout(timer.current);
    setOpen(false);
  };
  const show = () => {
    clearTimeout(timer.current);
    setOpen(true);
  };
  const leave = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(close, 100);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  useLayoutEffect(() => {
    if (!open || !trigger.current || !card.current) return;
    const node = card.current;
    node.showPopover?.();
    const position = () => {
      const rect = trigger.current!.getBoundingClientRect();
      node.style.left =
        Math.max(
          4,
          rect.right + node.offsetWidth + 4 <= window.innerWidth
            ? rect.right + 4
            : rect.left - node.offsetWidth - 4,
        ) + "px";
      node.style.top =
        Math.max(
          4,
          Math.min(rect.top, window.innerHeight - node.offsetHeight - 4),
        ) + "px";
    };
    position();
    const observer = new ResizeObserver(position);
    observer.observe(node);
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", keydown);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    window.addEventListener("blur", close);
    return () => {
      observer.disconnect();
      window.removeEventListener("keydown", keydown);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", close);
    };
  }, [open]);
  return (
    <div
      ref={trigger}
      onPointerEnter={(e) => {
        if (e.pointerType !== "touch" && !e.buttons) show();
      }}
      onPointerLeave={leave}
      onFocus={(e) => {
        if (e.target.matches(":focus-visible")) show();
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) leave();
      }}
      onContextMenuCapture={close}
      onPointerDownCapture={(e) => {
        if (!card.current?.contains(e.target as Node)) close();
      }}
    >
      {children}
      {open && (
        <div
          ref={card}
          popover="manual"
          onPointerEnter={show}
          style={{
            position: "fixed",
            inset: "auto",
            margin: 0,
            width: 260,
            maxWidth: "calc(100vw - 8px)",
            boxSizing: "border-box",
            padding: "8px 12px",
            display: "grid",
            gap: 8,
            background: colors.surface1,
            border: `1px solid ${colors.border}`,
            borderRadius: 8,
            font: `12px ${PASEO_UI_FONT_FAMILY}`,
            boxShadow: "0 4px 8px rgba(0,0,0,.2)",
          }}
        >
          <CardContent workspace={workspace} pr={pr} colors={colors} />
        </div>
      )}
    </div>
  );
}
