import { create } from "zustand";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";
import { createStore, del, get, set, type UseStore } from "idb-keyval";
import type { AiProviderId } from "@/lib/ai/providers";

// Users' own AI provider keys and which one Luna uses
// (docs/plans/byok-and-free-tier-plan.md §3).
//
// Three rules this file exists to keep:
//
//   1. Keys stay in this browser. Nothing here is ever sent to Convex; the
//      only place a key leaves is the chat transport's request header.
//   2. A separate IndexedDB database from the diagrams ("dbluna-secrets", not
//      "dbluna-db"), so nothing built from diagram data — JSON export, share
//      links, My Diagrams duplication, cloud saves, synced chat — can pick a
//      key up. lib/__tests__/ai-settings-isolation.test.ts holds the line.
//   3. Scoped by Clerk user id, so a second person signing in on the same
//      browser never inherits the first person's key.

export type AiSource = "credits" | "byok";

export interface AiUserSettings {
  keys: Partial<Record<AiProviderId, string>>;
  /** When each key last passed the "Test" check, epoch ms. */
  checkedAt: Partial<Record<AiProviderId, number>>;
  /** The provider and model Luna uses when `source` is "byok". */
  provider: AiProviderId | null;
  model: string | null;
  /** Pro users choose; for everyone else only "byok" means anything. */
  source: AiSource;
  /** False keeps keys in memory only, gone when the tab closes. */
  remember: boolean;
}

export const DEFAULT_AI_USER_SETTINGS: AiUserSettings = {
  keys: {},
  checkedAt: {},
  provider: null,
  model: null,
  source: "credits",
  remember: true,
};

type AiSettingsState = {
  hasHydrated: boolean;
  byUser: Record<string, AiUserSettings>;
  /** Saves a checked key and makes it the one Luna uses. */
  saveKey: (userId: string, provider: AiProviderId, apiKey: string, model: string) => void;
  removeKey: (userId: string, provider: AiProviderId) => void;
  setActiveModel: (userId: string, provider: AiProviderId, model: string) => void;
  setSource: (userId: string, source: AiSource) => void;
  setRemember: (userId: string, remember: boolean) => void;
  /** "Remove all keys from this browser": every user, every provider. */
  clearAll: () => void;
};

export function settingsFor(
  byUser: Record<string, AiUserSettings>,
  userId: string | null | undefined
): AiUserSettings {
  return (userId && byUser[userId]) || DEFAULT_AI_USER_SETTINGS;
}

/**
 * The key Luna should use for this user right now, or null. A provider whose
 * key was removed doesn't count, even if it's still marked active.
 */
export function activeOwnKey(
  settings: AiUserSettings
): { provider: AiProviderId; model: string; apiKey: string } | null {
  const { provider, model } = settings;
  if (!provider || !model) return null;
  const apiKey = settings.keys[provider];
  return apiKey ? { provider, model, apiKey } : null;
}

let secretsStore: UseStore | null = null;
const getSecretsStore = () => (secretsStore ??= createStore("dbluna-secrets", "ai"));

// IndexedDB can be missing (server render) or throw (private windows, blocked
// site data). Either way the app keeps working; keys just don't survive a
// reload.
const secretsStorage: StateStorage = {
  getItem: async (name) => {
    if (typeof indexedDB === "undefined") return null;
    try {
      return (await get<string>(name, getSecretsStore())) ?? null;
    } catch {
      return null;
    }
  },
  setItem: async (name, value) => {
    if (typeof indexedDB === "undefined") return;
    try {
      await set(name, value, getSecretsStore());
    } catch {
      // Nothing to do: the key still works for this session.
    }
  },
  removeItem: async (name) => {
    if (typeof indexedDB === "undefined") return;
    try {
      await del(name, getSecretsStore());
    } catch {
      // As above.
    }
  },
};

function update(
  state: AiSettingsState,
  userId: string,
  patch: (current: AiUserSettings) => Partial<AiUserSettings>
): Pick<AiSettingsState, "byUser"> {
  const current = settingsFor(state.byUser, userId);
  return { byUser: { ...state.byUser, [userId]: { ...current, ...patch(current) } } };
}

export const useAiSettingsStore = create<AiSettingsState>()(
  persist(
    (setState) => ({
      hasHydrated: false,
      byUser: {},
      saveKey: (userId, provider, apiKey, model) =>
        setState((s) =>
          update(s, userId, (c) => ({
            keys: { ...c.keys, [provider]: apiKey },
            checkedAt: { ...c.checkedAt, [provider]: Date.now() },
            provider,
            model,
            source: "byok",
          }))
        ),
      removeKey: (userId, provider) =>
        setState((s) =>
          update(s, userId, (c) => {
            const keys = { ...c.keys };
            const checkedAt = { ...c.checkedAt };
            delete keys[provider];
            delete checkedAt[provider];
            const wasActive = c.provider === provider;
            return {
              keys,
              checkedAt,
              provider: wasActive ? null : c.provider,
              model: wasActive ? null : c.model,
            };
          })
        ),
      setActiveModel: (userId, provider, model) =>
        setState((s) => update(s, userId, () => ({ provider, model }))),
      setSource: (userId, source) => setState((s) => update(s, userId, () => ({ source }))),
      setRemember: (userId, remember) => setState((s) => update(s, userId, () => ({ remember }))),
      clearAll: () => setState({ byUser: {} }),
    }),
    {
      name: "ai-settings",
      storage: createJSONStorage(() => secretsStorage),
      // Users who turned "Remember" off are written without their keys; the
      // keys stay in memory for this tab only.
      partialize: (state) => ({
        byUser: Object.fromEntries(
          Object.entries(state.byUser).map(([userId, settings]) => [
            userId,
            settings.remember ? settings : { ...settings, keys: {}, checkedAt: {} },
          ])
        ),
      }),
      onRehydrateStorage: () => () => {
        useAiSettingsStore.setState({ hasHydrated: true });
      },
    }
  )
);
