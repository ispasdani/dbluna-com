"use client";

import { useEffect, useState, type PointerEvent as ReactPointerEvent } from "react";
import { WandSparkles } from "lucide-react";
import { useViewStore } from "@/store/useViewStore";
import { AiChatPanel } from "./ai-chat-panel";
import styles from "./ai-chat.module.scss";

const DEFAULT_SIDEBAR_WIDTH = 400;

// Floating "Luna AI" button, pinned to the canvas's bottom-right corner just
// above the minimap. Same glass surface as the floating toolbar.
export function AiChatLauncher() {
  const isOpen = useViewStore((s) => s.isAiChatOpen);
  const toggleAiChat = useViewStore((s) => s.toggleAiChat);

  return (
    <button
      type="button"
      onClick={toggleAiChat}
      title="Luna AI (Ctrl+I / ⌘I)"
      aria-label="Luna AI"
      aria-expanded={isOpen}
      className={styles.launcher}
    >
      <span className={styles.mark}>
        <WandSparkles className="size-4" />
      </span>
      Ask Luna
    </button>
  );
}

interface AiChatSidebarProps {
  readOnly?: boolean;
}

// Right-docked sidebar overlaying the canvas. Mounted on first open and then
// kept mounted while hidden, so closing it mid-reply doesn't abort the stream.
export function AiChatSidebar({ readOnly = false }: AiChatSidebarProps) {
  const isOpen = useViewStore((s) => s.isAiChatOpen);
  const setAiChatOpen = useViewStore((s) => s.setAiChatOpen);
  const aiChatWidth = useViewStore((s) => s.aiChatWidth);
  const setAiChatWidth = useViewStore((s) => s.setAiChatWidth);
  const [hasOpened, setHasOpened] = useState(isOpen);
  const [isResizing, setIsResizing] = useState(false);

  // Render-time state adjustment (not an effect) — flips once, on first open.
  if (isOpen && !hasOpened) setHasOpened(true);

  // Global shortcut (Cmd/Ctrl + I) to toggle Luna AI.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "i") {
        e.preventDefault();
        useViewStore.getState().toggleAiChat();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleResizeStart = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = aiChatWidth;
    setIsResizing(true);

    const onPointerMove = (moveEvent: PointerEvent) => {
      const delta = startX - moveEvent.clientX;
      setAiChatWidth(startWidth + delta);
    };

    const onPointerUp = () => {
      setIsResizing(false);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
  };

  if (!hasOpened) return null;

  return (
    <aside
      aria-label="Luna AI"
      inert={!isOpen}
      data-open={isOpen}
      data-resizing={isResizing}
      style={{ width: aiChatWidth }}
      className={styles.sidebar}
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize Luna AI sidebar"
        title="Drag to resize · Double-click to reset"
        className={styles.resizeHandle}
        onPointerDown={handleResizeStart}
        onDoubleClick={() => setAiChatWidth(DEFAULT_SIDEBAR_WIDTH)}
      />
      <AiChatPanel readOnly={readOnly} isOpen={isOpen} onClose={() => setAiChatOpen(false)} />
    </aside>
  );
}
