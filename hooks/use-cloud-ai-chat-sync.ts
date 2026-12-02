"use client";

import { useCallback, useEffect, useRef } from "react";
import { useMutation, useQuery } from "convex/react";
import type { UIMessage } from "ai";
import { useCanvasStore } from "@/store/useCanvasStore";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

type StoredRole = "user" | "assistant" | "system";

function toUIMessage(row: { messageId: string; role: StoredRole; parts: unknown }): UIMessage {
  return { id: row.messageId, role: row.role, parts: row.parts as UIMessage["parts"] };
}

/**
 * Convex sync for AI chat history (docs/archive/plans/ai-chat-credits-and-sync-plan.md, Phase 2).
 * No-op unless the diagram is already cloud-synced (same opt-in
 * `storage === "cloud"` condition hooks/use-cloud-autosave.ts checks) — a
 * diagram that hasn't opted into cloud sync makes zero Convex calls here,
 * exactly as Phase 3 (local IndexedDB only) left it.
 *
 * Returns `{ pushMessages, clearCloudMessages }` so the caller can push after
 * a turn completes or clear both local and cloud history; the pull side
 * (subscribing + merging remote history into `setMessages`) runs inside this hook.
 */
export function useCloudAiChatSync(
  diagramId: string,
  setMessages: (updater: (prev: UIMessage[]) => UIMessage[]) => void,
  enabled = true
) {
  const diagram = useCanvasStore((s) => s.diagrams[diagramId]);
  const cloudId = enabled && diagram?.storage === "cloud" ? diagram.cloudId : undefined;

  const remote = useQuery(
    api.aiChatMessages.list,
    cloudId ? { diagramId: cloudId as Id<"diagrams"> } : "skip"
  );
  const appendMessage = useMutation(api.aiChatMessages.append);
  const clearRemote = useMutation(api.aiChatMessages.clear);

  // Shared with pushMessages below: a row pulled FROM Convex is already
  // synced, so marking it here means the push side never redundantly sends
  // it straight back.
  const pushedIdsRef = useRef(new Set<string>());
  // Tracks IDs cleared locally while the remote clear mutation is in flight,
  // so a stale snapshot from `remote` cannot immediately re-populate them.
  const clearedIdsRef = useRef(new Set<string>());
  // Tracks whether we've observed non-empty remote history, so a remote clear
  // from another tab wipes local state without wiping unsynced local messages
  // on a freshly promoted diagram.
  const hadRemoteRef = useRef(false);

  // Pull: additive merge only (plus remote-clear propagation). The
  // functional-updater form means this can never clobber a message this tab
  // just sent locally — it always merges against whatever `messages` currently
  // is, not a stale snapshot.
  useEffect(() => {
    if (!cloudId || remote === undefined) return;
    if (remote.length === 0) {
      if (hadRemoteRef.current) {
        hadRemoteRef.current = false;
        pushedIdsRef.current.clear();
        clearedIdsRef.current.clear();
        setMessages((prev) => (prev.length === 0 ? prev : []));
      }
      return;
    }

    hadRemoteRef.current = true;
    const activeRemote = remote.filter((row) => !clearedIdsRef.current.has(row.messageId));
    for (const row of activeRemote) pushedIdsRef.current.add(row.messageId);
    setMessages((prev) => {
      const known = new Set(prev.map((m) => m.id));
      const missing = activeRemote.filter((row) => !known.has(row.messageId));
      return missing.length === 0 ? prev : [...prev, ...missing.map(toUIMessage)];
    });
  }, [cloudId, remote, setMessages]);

  const pushMessages = useCallback(
    (messages: UIMessage[]) => {
      if (!cloudId) return;
      for (const message of messages) {
        if (message.role === "system") continue;
        if (pushedIdsRef.current.has(message.id)) continue;
        pushedIdsRef.current.add(message.id);
        void appendMessage({
          diagramId: cloudId as Id<"diagrams">,
          messageId: message.id,
          role: message.role,
          parts: message.parts,
        }).catch(() => {
          // Best-effort — let a later call retry it instead of giving up for good.
          pushedIdsRef.current.delete(message.id);
        });
      }
    },
    [cloudId, appendMessage]
  );

  const clearCloudMessages = useCallback(
    (currentMessages: UIMessage[]) => {
      for (const id of pushedIdsRef.current) clearedIdsRef.current.add(id);
      for (const message of currentMessages) clearedIdsRef.current.add(message.id);
      pushedIdsRef.current.clear();
      if (!cloudId) return;
      void clearRemote({ diagramId: cloudId as Id<"diagrams"> }).catch((err) => {
        console.error("[ai-chat] failed to clear cloud chat history", err);
      });
    },
    [cloudId, clearRemote]
  );

  return { pushMessages, clearCloudMessages };
}
