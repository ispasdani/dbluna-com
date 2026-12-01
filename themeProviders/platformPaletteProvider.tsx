"use client";

import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";

export type PlatformPalette = "default" | "dark";

const VALID_PALETTES: PlatformPalette[] = ["default", "dark"];

const subscribeNoop = () => () => {};
const getClientMounted = () => true;
const getServerMounted = () => false;

function readInitialPalette(): PlatformPalette {
  if (typeof window === "undefined") return "default";
  try {
    const stored = window.localStorage.getItem("diagram-palette") as PlatformPalette | null;
    return stored && VALID_PALETTES.includes(stored) ? stored : "default";
  } catch {
    return "default";
  }
}

type Ctx = {
  palette: PlatformPalette;
  setPalette: (p: PlatformPalette) => void;
  mounted: boolean;
};

const PaletteContext = createContext<Ctx | null>(null);

export function PlatformPaletteProvider({ children }: { children: React.ReactNode }) {
  const [palette, setPalette] = useState<PlatformPalette>(readInitialPalette);
  const mounted = useSyncExternalStore(subscribeNoop, getClientMounted, getServerMounted);

  useEffect(() => {
    document.documentElement.dataset.palette = palette;
    document.documentElement.classList.toggle("dark", palette === "dark");
    try {
      window.localStorage.setItem("diagram-palette", palette);
    } catch {
      // Ignore storage write errors in restricted browsing modes.
    }
  }, [palette]);

  const value = useMemo(
    () => ({ palette, setPalette, mounted }),
    [palette, mounted]
  );

  return (
    <PaletteContext.Provider value={value}>{children}</PaletteContext.Provider>
  );
}

export function usePlatformPalette() {
  const ctx = useContext(PaletteContext);
  if (!ctx) throw new Error("usePlatformPalette must be used within PlatformPaletteProvider");
  return ctx;
}
