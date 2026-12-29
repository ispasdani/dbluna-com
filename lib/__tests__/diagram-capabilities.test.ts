import { describe, expect, it } from "vitest";
import {
  ALL_TAB_IDS,
  FREE_TAB_IDS,
  canRoleEditDiagram,
  resolveDiagramCapabilities,
} from "../diagram-capabilities";
import { FREE_MAX_DIAGRAMS, FREE_MAX_TABLES_PER_DIAGRAM } from "../plan-limits";

describe("plan-limits", () => {
  it("defines Free limits at 5 diagrams and 20 tables per diagram", () => {
    expect(FREE_MAX_DIAGRAMS).toBe(5);
    expect(FREE_MAX_TABLES_PER_DIAGRAM).toBe(20);
  });
});

describe("canRoleEditDiagram", () => {
  it("allows owner, admin, and editor but rejects viewer and nullish", () => {
    expect(canRoleEditDiagram("owner")).toBe(true);
    expect(canRoleEditDiagram("admin")).toBe(true);
    expect(canRoleEditDiagram("editor")).toBe(true);
    expect(canRoleEditDiagram("viewer")).toBe(false);
    expect(canRoleEditDiagram(null)).toBe(false);
    expect(canRoleEditDiagram(undefined)).toBe(false);
  });
});

describe("resolveDiagramCapabilities — local diagrams", () => {
  it("grants anonymous / Free users full local canvas, code, and tabs with 5-diagram & 20-table caps", () => {
    const caps = resolveDiagramCapabilities({
      gateActive: true,
      planResolved: true,
      userIsPro: false,
      isCloudDiagram: false,
      isAuthenticated: false,
    });

    expect(caps).toEqual({
      isPro: false,
      planResolved: true,
      diagramRole: null,
      readOnlyReason: null,
      canEditCanvas: true,
      canEditCode: true,
      tableCap: FREE_MAX_TABLES_PER_DIAGRAM,
      diagramCap: FREE_MAX_DIAGRAMS,
      visibleTabs: ALL_TAB_IDS,
      // Signed out still opens the panel; it asks them to sign in.
      canUseAiChat: true,
      // DBML Docs is built in the browser, so it's free on local diagrams.
      canUseDocsMode: true,
    });
  });

  it("grants Pro users full unrestricted capabilities on local diagrams", () => {
    const caps = resolveDiagramCapabilities({
      gateActive: true,
      planResolved: true,
      userIsPro: true,
      isCloudDiagram: false,
    });

    expect(caps).toEqual({
      isPro: true,
      planResolved: true,
      diagramRole: null,
      readOnlyReason: null,
      canEditCanvas: true,
      canEditCode: true,
      tableCap: null,
      diagramCap: null,
      visibleTabs: ALL_TAB_IDS,
      canUseAiChat: true,
      canUseDocsMode: true,
    });
  });

  it("keeps local canvas editable with Free caps while plan query is still resolving", () => {
    const caps = resolveDiagramCapabilities({
      gateActive: true,
      planResolved: false,
      userIsPro: false,
      isCloudDiagram: false,
    });

    expect(caps.planResolved).toBe(false);
    expect(caps.canEditCanvas).toBe(true);
    expect(caps.canEditCode).toBe(true);
    expect(caps.readOnlyReason).toBeNull();
    expect(caps.tableCap).toBe(FREE_MAX_TABLES_PER_DIAGRAM);
    expect(caps.diagramCap).toBe(FREE_MAX_DIAGRAMS);
    // Luna with an own key needs no plan; the panel asks for one.
    expect(caps.canUseAiChat).toBe(true);
    expect(caps.canUseDocsMode).toBe(true);
  });
});

describe("resolveDiagramCapabilities — cloud diagrams", () => {
  it("returns sign-in-required when signed out on a cached cloud diagram", () => {
    const caps = resolveDiagramCapabilities({
      gateActive: true,
      planResolved: true,
      userIsPro: false,
      isCloudDiagram: true,
      isAuthenticated: false,
      isAuthLoading: false,
      cloudAccess: null,
    });

    expect(caps.planResolved).toBe(true);
    expect(caps.readOnlyReason).toBe("sign-in-required");
    expect(caps.canEditCanvas).toBe(false);
    expect(caps.canEditCode).toBe(false);
    expect(caps.visibleTabs).toEqual(FREE_TAB_IDS);
  });

  it("locks both canvas and code while cloud access is loading or null", () => {
    const loadingCaps = resolveDiagramCapabilities({
      gateActive: true,
      planResolved: true,
      userIsPro: true,
      isCloudDiagram: true,
      cloudAccess: undefined,
    });

    expect(loadingCaps.planResolved).toBe(false);
    expect(loadingCaps.canEditCanvas).toBe(false);
    expect(loadingCaps.canEditCode).toBe(false);
    expect(loadingCaps.readOnlyReason).toBe("loading");
    expect(loadingCaps.canUseAiChat).toBe(false);
    expect(loadingCaps.diagramCap).toBeNull();

    const revokedCaps = resolveDiagramCapabilities({
      gateActive: true,
      planResolved: true,
      userIsPro: false,
      isCloudDiagram: true,
      cloudAccess: null,
    });

    expect(revokedCaps.canEditCanvas).toBe(false);
    expect(revokedCaps.canEditCode).toBe(false);
    expect(revokedCaps.diagramCap).toBe(FREE_MAX_DIAGRAMS);
  });

  it("blocks canvas and code editing for a Pro user invited as viewer", () => {
    const caps = resolveDiagramCapabilities({
      gateActive: true,
      planResolved: true,
      userIsPro: true,
      isCloudDiagram: true,
      cloudAccess: { role: "viewer", ownerIsPro: true },
    });

    expect(caps.isPro).toBe(true);
    expect(caps.diagramRole).toBe("viewer");
    expect(caps.readOnlyReason).toBe("viewer-role");
    expect(caps.canEditCanvas).toBe(false);
    expect(caps.canEditCode).toBe(false);
    expect(caps.visibleTabs).toEqual(FREE_TAB_IDS);
    expect(caps.canUseAiChat).toBe(false);
    expect(caps.diagramCap).toBeNull();
    expect(caps.canUseDocsMode).toBe(true);
  });

  it("blocks canvas and code editing for a Free user invited as viewer with viewer-role reason", () => {
    const caps = resolveDiagramCapabilities({
      gateActive: true,
      planResolved: true,
      userIsPro: false,
      isCloudDiagram: true,
      cloudAccess: { role: "viewer", ownerIsPro: true },
    });

    expect(caps.isPro).toBe(false);
    expect(caps.diagramRole).toBe("viewer");
    expect(caps.readOnlyReason).toBe("viewer-role");
    expect(caps.canEditCanvas).toBe(false);
    expect(caps.canEditCode).toBe(false);
    expect(caps.diagramCap).toBe(FREE_MAX_DIAGRAMS);
    expect(caps.canUseDocsMode).toBe(true);
  });

  it("unlocks full canvas, code, and tabs for a Free editor or admin on a Pro owner's diagram", () => {
    for (const role of ["editor", "admin"] as const) {
      const caps = resolveDiagramCapabilities({
        gateActive: true,
        planResolved: true,
        userIsPro: false,
        isCloudDiagram: true,
        cloudAccess: { role, ownerIsPro: true },
      });

      expect(caps.isPro).toBe(false);
      expect(caps.diagramRole).toBe(role);
      expect(caps.readOnlyReason).toBeNull();
      expect(caps.canEditCanvas).toBe(true);
      expect(caps.canEditCode).toBe(true);
      expect(caps.tableCap).toBeNull();
      expect(caps.visibleTabs).toEqual(ALL_TAB_IDS);
      expect(caps.canUseDocsMode).toBe(true);
      expect(caps.diagramCap).toBe(FREE_MAX_DIAGRAMS);
      expect(caps.canUseAiChat).toBe(true);
    }
  });

  it("grants full capabilities including AI chat to Pro owner, admin, and editor on a Pro diagram", () => {
    for (const role of ["owner", "admin", "editor"] as const) {
      const caps = resolveDiagramCapabilities({
        gateActive: true,
        planResolved: true,
        userIsPro: true,
        isCloudDiagram: true,
        cloudAccess: { role, ownerIsPro: true },
      });

      expect(caps.canEditCanvas).toBe(true);
      expect(caps.canEditCode).toBe(true);
      expect(caps.canUseAiChat).toBe(true);
      expect(caps.canUseDocsMode).toBe(true);
      expect(caps.readOnlyReason).toBeNull();
      expect(caps.tableCap).toBeNull();
      expect(caps.diagramCap).toBeNull();
    }
  });

  it("locks both canvas and code when the diagram owner's Pro plan has lapsed", () => {
    const ownerLapsed = resolveDiagramCapabilities({
      gateActive: true,
      planResolved: true,
      userIsPro: false,
      isCloudDiagram: true,
      cloudAccess: { role: "owner", ownerIsPro: false },
    });
    expect(ownerLapsed.canEditCanvas).toBe(false);
    expect(ownerLapsed.canEditCode).toBe(false);
    expect(ownerLapsed.readOnlyReason).toBe("owner-plan-lapsed");

    const proEditorOnLapsedOwner = resolveDiagramCapabilities({
      gateActive: true,
      planResolved: true,
      userIsPro: true,
      isCloudDiagram: true,
      cloudAccess: { role: "editor", ownerIsPro: false },
    });
    expect(proEditorOnLapsedOwner.canEditCanvas).toBe(false);
    expect(proEditorOnLapsedOwner.canEditCode).toBe(false);
    expect(proEditorOnLapsedOwner.readOnlyReason).toBe("owner-plan-lapsed");
    expect(proEditorOnLapsedOwner.canUseAiChat).toBe(false);
  });

  it("still enforces viewer role restrictions when the billing gate is disabled", () => {
    const viewerCaps = resolveDiagramCapabilities({
      gateActive: false,
      planResolved: false,
      userIsPro: false,
      isCloudDiagram: true,
      cloudAccess: { role: "viewer", ownerIsPro: false },
    });

    expect(viewerCaps.canEditCanvas).toBe(false);
    expect(viewerCaps.canEditCode).toBe(false);
    expect(viewerCaps.readOnlyReason).toBe("viewer-role");

    const editorCaps = resolveDiagramCapabilities({
      gateActive: false,
      planResolved: false,
      userIsPro: false,
      isCloudDiagram: true,
      cloudAccess: { role: "editor", ownerIsPro: false },
    });

    expect(editorCaps.canEditCanvas).toBe(true);
    expect(editorCaps.canEditCode).toBe(true);
    expect(editorCaps.readOnlyReason).toBeNull();
  });
});
