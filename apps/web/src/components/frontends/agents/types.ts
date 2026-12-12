import type { AgentColor } from "@/components/ui/agent-tone";

export type AgentActivity = "writing" | "reading";

export type AgentEntry = {
  id: string;
  name: string;
  tool: string;
  tone: AgentColor;
  activity: AgentActivity;
  lastActiveAt: number;
  pageId?: string;
  pageName?: string;
};

export const agentActiveWindowMs = 15_000;

export type AgentsProps = {
  agents: readonly AgentEntry[];
  now?: number;
  clock?: () => number;
  activeWindowMs?: number;
  onFocusAgent: (id: string) => void;
  onOpenPage?: (pageId: string, agentId: string) => void;
  /** The agent the camera follows (`null`: none). */
  followingId?: string | null;
  /** Follows an agent, or stops (`null`) when its button is pressed again. */
  onFollowAgent?: (id: string | null) => void;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Opens the "Connect your agent" panel from the roster footer. */
  onConnectAgent?: () => void;
  className?: string;
};
