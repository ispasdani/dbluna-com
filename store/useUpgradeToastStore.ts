import { create } from "zustand";

export type UpgradePromptReason =
  | "general"
  | "table-cap"
  | "diagram-cap"
  | "cloud-sync"
  | "collaboration"
  | "history"
  | "docs"
  | "import"
  | "ai-chat";

interface UpgradeToastState {
  visible: boolean;
  reason: UpgradePromptReason;
  // Bumped on every trigger so the toast can restart its auto-dismiss timer
  // even when re-triggered while already visible (rapid repeated clicks).
  nonce: number;
  trigger: (reason?: UpgradePromptReason) => void;
  dismiss: () => void;
}

export const useUpgradeToastStore = create<UpgradeToastState>((set) => ({
  visible: false,
  reason: "general",
  nonce: 0,
  trigger: (reason = "general") =>
    set((s) => ({ visible: true, reason, nonce: s.nonce + 1 })),
  dismiss: () => set({ visible: false }),
}));
