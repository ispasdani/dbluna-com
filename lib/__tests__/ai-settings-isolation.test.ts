import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import {
  activeOwnKey,
  DEFAULT_AI_USER_SETTINGS,
  settingsFor,
  useAiSettingsStore,
} from "@/store/useAiSettingsStore";

// Users' own AI keys must stay in their browser (docs/plans/byok-and-free-tier-plan.md §3).
// The store is the only place they live, so the guarantee is about who may
// import it: Luna's panel and the settings UI, nothing that serialises a
// diagram, talks to Convex, or exports.

const ROOT = join(__dirname, "..", "..");
const ALLOWED_IMPORTERS = new Set([
  "components/diagram-general/ai-chat-panel.tsx",
  "components/settings/settings-dialog.tsx",
  "components/settings/ai-provider-form.tsx",
  "lib/__tests__/ai-settings-isolation.test.ts",
]);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (name === "node_modules" || name.startsWith(".")) return [];
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

const OPENAI_KEY = "sk-proj-" + "a".repeat(40);

describe("AI key isolation", () => {
  it("is imported only by Luna's panel and the settings UI", () => {
    const importers = ["app", "components", "convex", "hooks", "lib", "store"]
      .flatMap((dir) => sourceFiles(join(ROOT, dir)))
      .filter((file) => /useAiSettingsStore/.test(readFileSync(file, "utf8")))
      .map((file) => relative(ROOT, file))
      .filter((file) => file !== "store/useAiSettingsStore.ts");

    expect(importers.filter((file) => !ALLOWED_IMPORTERS.has(file))).toEqual([]);
  });

  it("persists to its own IndexedDB database, not the diagrams'", () => {
    const source = readFileSync(join(ROOT, "store/useAiSettingsStore.ts"), "utf8");
    expect(source).toContain('createStore("dbluna-secrets"');
    expect(source).not.toContain("debounced-storage");
    expect(source).not.toMatch(/from "convex|@\/convex/);
  });
});

describe("useAiSettingsStore", () => {
  beforeEach(() => useAiSettingsStore.setState({ byUser: {} }));

  it("keeps each account's keys apart", () => {
    useAiSettingsStore.getState().saveKey("user_a", "openai", OPENAI_KEY, "gpt-5.6-luna");

    const { byUser } = useAiSettingsStore.getState();
    expect(activeOwnKey(settingsFor(byUser, "user_a"))).toEqual({
      provider: "openai",
      model: "gpt-5.6-luna",
      apiKey: OPENAI_KEY,
    });
    expect(settingsFor(byUser, "user_b")).toBe(DEFAULT_AI_USER_SETTINGS);
    expect(settingsFor(byUser, null)).toBe(DEFAULT_AI_USER_SETTINGS);
  });

  it("makes a saved key the active one and switches the user to it", () => {
    useAiSettingsStore.getState().saveKey("user_a", "openai", OPENAI_KEY, "gpt-5.6-luna");
    expect(settingsFor(useAiSettingsStore.getState().byUser, "user_a").source).toBe("byok");
  });

  it("stops using a key as soon as it's removed", () => {
    const store = useAiSettingsStore.getState();
    store.saveKey("user_a", "openai", OPENAI_KEY, "gpt-5.6-luna");
    store.removeKey("user_a", "openai");

    const settings = settingsFor(useAiSettingsStore.getState().byUser, "user_a");
    expect(settings.keys.openai).toBeUndefined();
    expect(activeOwnKey(settings)).toBeNull();
  });

  it("writes no keys to storage for a user who turned Remember off", () => {
    const store = useAiSettingsStore.getState();
    store.saveKey("user_a", "openai", OPENAI_KEY, "gpt-5.6-luna");
    store.setRemember("user_a", false);

    const persisted = useAiSettingsStore.persist.getOptions().partialize!(useAiSettingsStore.getState());
    expect(JSON.stringify(persisted)).not.toContain(OPENAI_KEY);
    // Still usable for this tab.
    expect(activeOwnKey(settingsFor(useAiSettingsStore.getState().byUser, "user_a"))).not.toBeNull();
  });

  it("removes every key for every account at once", () => {
    const store = useAiSettingsStore.getState();
    store.saveKey("user_a", "openai", OPENAI_KEY, "gpt-5.6-luna");
    store.saveKey("user_b", "openai", OPENAI_KEY, "gpt-5.6-luna");
    store.clearAll();
    expect(useAiSettingsStore.getState().byUser).toEqual({});
  });
});
