"use client";

import { createContext, useContext } from "react";
import {
  ALL_TAB_IDS,
  type CloudDiagramRole,
  type DiagramCapabilities,
  type ReadOnlyReason,
} from "@/lib/diagram-capabilities";

export type { CloudDiagramRole, DiagramCapabilities, ReadOnlyReason };

// Default = fully capable / no restrictions. The provider on /d/[id] always
// supplies real values; this default only matters if a consumer is ever
// rendered outside the provider (such as /d/view), where `readOnlyReason: null`
// avoids showing plan-upgrade or collaborator-role prompts on anonymous views.
const DEFAULT_CAPABILITIES: DiagramCapabilities = {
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
};

const CapabilitiesContext = createContext<DiagramCapabilities>(DEFAULT_CAPABILITIES);

export function CapabilitiesProvider({
  value,
  children,
}: {
  value: DiagramCapabilities;
  children: React.ReactNode;
}) {
  return (
    <CapabilitiesContext.Provider value={value}>
      {children}
    </CapabilitiesContext.Provider>
  );
}

export function useCapabilities(): DiagramCapabilities {
  return useContext(CapabilitiesContext);
}
