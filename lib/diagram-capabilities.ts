import { TABS, type TabId } from "@/store/useDockStore";
import { FREE_MAX_DIAGRAMS, FREE_MAX_TABLES_PER_DIAGRAM } from "./plan-limits";

export const ALL_TAB_IDS = TABS.map((t) => t.id) as TabId[];
// Free plan (and view-only cloud modes) see only the DBML Code tab in the dock.
export const FREE_TAB_IDS: TabId[] = ["code"];

export type CloudDiagramRole = "owner" | "admin" | "editor" | "viewer";

export type ReadOnlyReason =
  | "viewer-role"
  | "owner-plan-lapsed"
  | "free-plan"
  | "loading";

export interface CloudDiagramAccess {
  role: CloudDiagramRole;
  ownerIsPro: boolean;
}

export interface DiagramCapabilities {
  /** Whether the signed-in user personally has an active Pro plan (or the plan gate is off). */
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
  /** Luna AI sidebar + floating button (requires personal Pro credits AND diagram edit access). */
  canUseAiChat: boolean;
  /** DBML Docs workspace mode. */
  canUseDocsMode: boolean;
}

export interface ResolveCapabilitiesInput {
  gateActive: boolean;
  planResolved: boolean;
  userIsPro: boolean;
  isCloudDiagram: boolean;
  cloudAccess?: CloudDiagramAccess | null;
}

export function canRoleEditDiagram(
  role: CloudDiagramRole | null | undefined
): boolean {
  return role === "owner" || role === "admin" || role === "editor";
}

/**
 * Resolves editor capabilities for `/d/[id]` so client UI affordances match
 * Convex's `requireProDiagramEditor` (which checks the caller's diagram role
 * AND the diagram owner's Pro plan) as well as personal account limits.
 */
export function resolveDiagramCapabilities({
  gateActive,
  planResolved,
  userIsPro,
  isCloudDiagram,
  cloudAccess,
}: ResolveCapabilitiesInput): DiagramCapabilities {
  const effectiveUserIsPro = !gateActive || (planResolved && userIsPro);
  const userPlanReady = !gateActive || planResolved;
  const diagramCap = effectiveUserIsPro ? null : FREE_MAX_DIAGRAMS;

  if (!isCloudDiagram) {
    const canEditCanvas = effectiveUserIsPro;
    return {
      isPro: effectiveUserIsPro,
      planResolved: userPlanReady,
      diagramRole: null,
      readOnlyReason: canEditCanvas
        ? null
        : userPlanReady
          ? "free-plan"
          : "loading",
      canEditCanvas,
      // Both Free and Pro may edit their own local diagrams via the Code tab.
      canEditCode: true,
      tableCap: effectiveUserIsPro ? null : FREE_MAX_TABLES_PER_DIAGRAM,
      diagramCap,
      visibleTabs: canEditCanvas ? ALL_TAB_IDS : FREE_TAB_IDS,
      canUseAiChat: effectiveUserIsPro && canEditCanvas,
      canUseDocsMode: effectiveUserIsPro,
    };
  }

  // Cloud diagram: keep both canvas and code locked until membership + owner
  // entitlement resolve (or while a revoked link is being cleared to local).
  if (!cloudAccess) {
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
    canUseAiChat: effectiveUserIsPro && canEditDiagram,
    canUseDocsMode: effectiveOwnerIsPro || effectiveUserIsPro,
  };
}
