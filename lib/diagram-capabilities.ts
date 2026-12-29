import { TABS, type TabId } from "@/store/useDockStore";
import { FREE_MAX_DIAGRAMS, FREE_MAX_TABLES_PER_DIAGRAM } from "./plan-limits";

export const ALL_TAB_IDS = TABS.map((t) => t.id) as TabId[];
// View-only cloud modes (e.g. viewer role, lapsed owner, or signed-out cloud
// snapshot) expose only the read-only Code tab in the dock.
export const FREE_TAB_IDS: TabId[] = ["code"];

export type CloudDiagramRole = "owner" | "admin" | "editor" | "viewer";

export type ReadOnlyReason =
  | "viewer-role"
  | "owner-plan-lapsed"
  | "sign-in-required"
  | "loading";

export interface CloudDiagramAccess {
  role: CloudDiagramRole;
  ownerIsPro: boolean;
}

export interface DiagramCapabilities {
  /** Whether the user personally has an active Pro plan (or the plan gate is off). */
  isPro: boolean;
  /** False while user plan (or cloud diagram access, for cloud diagrams) is still in-flight. */
  planResolved: boolean;
  /** Caller's role on the active cloud diagram, or null on local diagrams / while loading. */
  diagramRole: CloudDiagramRole | null;
  /** Why canvas editing is locked, or null when editable (or outside the provider, e.g. /d/view). */
  readOnlyReason: ReadOnlyReason | null;
  /** Canvas gestures: drag, click-to-add, inline edit, drag-to-connect, auto-arrange. */
  canEditCanvas: boolean;
  /** Typing in the Code tab and committing parsed DBML/JSON to the store. */
  canEditCode: boolean;
  /** Max tables per diagram on the active diagram; null == unlimited. */
  tableCap: number | null;
  /** Max personal diagrams in MyDiagramsDialog; null == unlimited. */
  diagramCap: number | null;
  /** Dock tabs rendered at all (not just enabled). */
  visibleTabs: TabId[];
  /**
   * Luna AI may edit this diagram: plain edit access, no plan check. Whether
   * the user pays with credits or their own key, or is asked for one, is
   * decided in the panel (lib/ai/ai-access.ts).
   */
  canUseAiChat: boolean;
  /** DBML Docs workspace mode (every local diagram; cloud diagrams need a Pro owner or user). */
  canUseDocsMode: boolean;
}

export interface ResolveCapabilitiesInput {
  gateActive: boolean;
  planResolved: boolean;
  userIsPro: boolean;
  isCloudDiagram: boolean;
  isAuthenticated?: boolean;
  isAuthLoading?: boolean;
  cloudAccess?: CloudDiagramAccess | null;
}

export function canRoleEditDiagram(
  role: CloudDiagramRole | null | undefined
): boolean {
  return role === "owner" || role === "admin" || role === "editor";
}

/**
 * Resolves editor capabilities for `/d/[id]`:
 * - Local diagrams (`!isCloudDiagram`): both anonymous visitors and signed-in
 *   Free accounts get the full visual canvas, two-way Code editor, all side
 *   panels, DBML Docs, local exports, local file imports and URL share links,
 *   capped at `FREE_MAX_DIAGRAMS` (5) and `FREE_MAX_TABLES_PER_DIAGRAM` (20).
 *   Pro unlocks unlimited diagrams/tables, Cloud Sync, Collaboration, Version
 *   History, server-side imports (live databases, BACPAC) and Luna AI credits
 *   (Luna with their own key is open to anyone signed in).
 * - Cloud diagrams (`isCloudDiagram`): matches `requireProDiagramEditor`
 *   (caller's diagram role + diagram owner's Pro plan), and cleanly locks a
 *   cached cloud diagram if the browser signs out (`sign-in-required`).
 */
export function resolveDiagramCapabilities({
  gateActive,
  planResolved,
  userIsPro,
  isCloudDiagram,
  isAuthenticated = true,
  isAuthLoading = false,
  cloudAccess,
}: ResolveCapabilitiesInput): DiagramCapabilities {
  const effectiveUserIsPro = !gateActive || (planResolved && userIsPro);
  const userPlanReady = !gateActive || planResolved;
  const diagramCap = effectiveUserIsPro ? null : FREE_MAX_DIAGRAMS;

  if (!isCloudDiagram) {
    return {
      isPro: effectiveUserIsPro,
      planResolved: userPlanReady,
      diagramRole: null,
      readOnlyReason: null,
      canEditCanvas: true,
      canEditCode: true,
      tableCap: effectiveUserIsPro ? null : FREE_MAX_TABLES_PER_DIAGRAM,
      diagramCap,
      visibleTabs: ALL_TAB_IDS,
      canUseAiChat: true,
      // Built in the browser from the local diagram; costs us nothing.
      canUseDocsMode: true,
    };
  }

  // Signed out while viewing a locally cached cloud diagram: keep it locked
  // rather than letting unauthenticated edits drift from the cloud copy.
  if (!isAuthLoading && !isAuthenticated) {
    return {
      isPro: false,
      planResolved: true,
      diagramRole: null,
      readOnlyReason: "sign-in-required",
      canEditCanvas: false,
      canEditCode: false,
      tableCap: null,
      diagramCap: FREE_MAX_DIAGRAMS,
      visibleTabs: FREE_TAB_IDS,
      canUseAiChat: false,
      canUseDocsMode: false,
    };
  }

  // Cloud diagram: keep both canvas and code locked until membership + owner
  // entitlement resolve (or while a revoked link is being cleared to local).
  if (isAuthLoading || !cloudAccess) {
    return {
      isPro: effectiveUserIsPro,
      planResolved: false,
      diagramRole: null,
      readOnlyReason: "loading",
      canEditCanvas: false,
      canEditCode: false,
      tableCap: null,
      diagramCap,
      visibleTabs: FREE_TAB_IDS,
      canUseAiChat: false,
      canUseDocsMode: false,
    };
  }

  const effectiveOwnerIsPro = !gateActive || cloudAccess.ownerIsPro;
  const hasEditRole = canRoleEditDiagram(cloudAccess.role);
  const canEditDiagram = hasEditRole && effectiveOwnerIsPro;

  const readOnlyReason: ReadOnlyReason | null = canEditDiagram
    ? null
    : !hasEditRole
      ? "viewer-role"
      : "owner-plan-lapsed";

  return {
    isPro: effectiveUserIsPro,
    planResolved: userPlanReady,
    diagramRole: cloudAccess.role,
    readOnlyReason,
    canEditCanvas: canEditDiagram,
    canEditCode: canEditDiagram,
    tableCap: effectiveOwnerIsPro ? null : FREE_MAX_TABLES_PER_DIAGRAM,
    diagramCap,
    visibleTabs: canEditDiagram ? ALL_TAB_IDS : FREE_TAB_IDS,
    canUseAiChat: canEditDiagram,
    canUseDocsMode: effectiveOwnerIsPro || effectiveUserIsPro,
  };
}
