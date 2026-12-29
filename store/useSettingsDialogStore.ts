import { create } from "zustand";

// Open state for the Settings dialog, so the user menu and Luna's panel can
// both open it without passing props through the navbar.
type SettingsDialogState = {
  isOpen: boolean;
  open: () => void;
  setOpen: (open: boolean) => void;
};

export const useSettingsDialogStore = create<SettingsDialogState>()((set) => ({
  isOpen: false,
  open: () => set({ isOpen: true }),
  setOpen: (isOpen) => set({ isOpen }),
}));
