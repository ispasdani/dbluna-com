"use client";

import { useState } from "react";
import { SignInButton, useAuth } from "@clerk/nextjs";
import { useConvexAuth, useQuery } from "convex/react";
import { CreditCard, KeyRound, Plus, Settings, Trash2, WandSparkles } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/convex/_generated/api";
import { creditsRemainingPercent, nextRefillDate } from "@/lib/ai-credits";
import {
  AI_PROVIDER_IDS,
  AI_PROVIDERS,
  isValidModelId,
  maskApiKey,
  recommendedModel,
  type AiProviderId,
} from "@/lib/ai/providers";
import { settingsFor, useAiSettingsStore } from "@/store/useAiSettingsStore";
import { useSettingsDialogStore } from "@/store/useSettingsDialogStore";
import { cn } from "@/lib/utils";
import { AiProviderForm } from "./ai-provider-form";
import dialog from "@/components/diagram-sections/top-navbar/small-dialog.module.scss";
import styles from "./settings-dialog.module.scss";

// App settings. One section for now — Luna AI: included credits vs the user's
// own key, the saved keys, and removing them
// (docs/plans/byok-and-free-tier-plan.md §4). Opened from the user menu and
// from the gear in Luna's panel.
export function SettingsDialog() {
  const isOpen = useSettingsDialogStore((s) => s.isOpen);
  const setOpen = useSettingsDialogStore((s) => s.setOpen);

  return (
    <Dialog open={isOpen} onOpenChange={setOpen}>
      <DialogContent className={cn(dialog.content, dialog.wide)}>
        <DialogHeader className={dialog.header}>
          <span className={dialog.badge}>
            <Settings className="size-4" />
          </span>
          <div className="min-w-0">
            <DialogTitle className={dialog.title}>Settings</DialogTitle>
            <DialogDescription className={dialog.subtitle}>Luna AI and your provider keys</DialogDescription>
          </div>
        </DialogHeader>
        {isOpen && <SettingsBody onDone={() => setOpen(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function SettingsBody({ onDone }: { onDone: () => void }) {
  const { isLoaded, isSignedIn, userId } = useAuth();

  if (!isLoaded) return <div className={dialog.body} />;

  if (!isSignedIn || !userId) {
    return (
      <div className={dialog.body}>
        <div className={dialog.gate}>
          <span className={dialog.gateIcon}>
            <WandSparkles className="size-5" />
          </span>
          <span className={dialog.gateTitle}>Sign in to set up Luna AI</span>
          <p>Use Luna for free with your own OpenAI, Anthropic, Google or OpenRouter key, or get included credits with Pro.</p>
          <SignInButton mode="modal">
            <button type="button" className={dialog.primary}>
              Sign in
            </button>
          </SignInButton>
        </div>
      </div>
    );
  }

  return <AiSettings userId={userId} onDone={onDone} />;
}

function AiSettings({ userId, onDone }: { userId: string; onDone: () => void }) {
  const { isAuthenticated } = useConvexAuth();
  const plan = useQuery(api.users.getCurrentUserPlan, isAuthenticated ? {} : "skip");
  const settings = useAiSettingsStore((s) => settingsFor(s.byUser, userId));
  const { setSource, setActiveModel, removeKey, setRemember, clearAll } = useAiSettingsStore.getState();

  const savedProviders = AI_PROVIDER_IDS.filter((id) => settings.keys[id]);
  const [adding, setAdding] = useState(savedProviders.length === 0);
  const [confirmRemove, setConfirmRemove] = useState<AiProviderId | "all" | null>(null);

  const isPro = plan?.isPro ?? false;
  const percent = creditsRemainingPercent(Math.max(plan?.credits ?? 0, 0));
  const refillsOn = nextRefillDate().toLocaleDateString(undefined, {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });
  const activeLabel =
    settings.provider && settings.keys[settings.provider]
      ? `${AI_PROVIDERS[settings.provider].label} · ${settings.model}`
      : "Add a key below";

  return (
    <>
      <div className={dialog.body}>
        {isPro && (
          <section className={styles.section}>
            <span className={dialog.label}>Luna uses</span>
            <div className={dialog.roles} role="radiogroup" aria-label="How Luna is paid for">
              <button
                type="button"
                role="radio"
                aria-checked={settings.source === "credits"}
                className={dialog.role}
                onClick={() => setSource(userId, "credits")}
              >
                <span className={dialog.roleHead}>
                  <CreditCard className="size-3.5" />
                  DBLuna credits
                </span>
                <small>
                  {percent}% left · resets {refillsOn}
                </small>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={settings.source === "byok"}
                className={dialog.role}
                onClick={() => setSource(userId, "byok")}
              >
                <span className={dialog.roleHead}>
                  <KeyRound className="size-3.5" />
                  My own key
                </span>
                <small>{activeLabel}</small>
              </button>
            </div>
          </section>
        )}

        <section className={styles.section}>
          <div className={styles.sectionHead}>
            <span className={dialog.label}>Your keys</span>
            {!adding && (
              <button type="button" className={dialog.secondary} onClick={() => setAdding(true)}>
                <Plus className="size-3.5" />
                Add key
              </button>
            )}
          </div>

          {savedProviders.length === 0 ? (
            <p className={cn(dialog.note, dialog.noteInfo)}>
              {isPro
                ? "No keys yet. Your Pro credits are used until you add one."
                : "No keys yet. Add one to use Luna for free — your provider bills you directly."}
            </p>
          ) : (
            <ul className={styles.keys}>
              {savedProviders.map((id) => {
                const isActive = settings.provider === id;
                const checkedAt = settings.checkedAt[id];
                return (
                  <li key={id} className={styles.key} data-active={isActive}>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={isActive}
                      aria-label={`Use ${AI_PROVIDERS[id].label}`}
                      className={styles.radio}
                      onClick={() => {
                        if (!isActive) setActiveModel(userId, id, recommendedModel(id).id);
                      }}
                    />
                    <span className={styles.keyText}>
                      <b>{AI_PROVIDERS[id].label}</b>
                      <small>
                        <code>{maskApiKey(settings.keys[id] ?? "")}</code>
                        {checkedAt ? ` · checked ${new Date(checkedAt).toLocaleDateString()}` : ""}
                      </small>
                    </span>
                    {isActive && (
                      <ModelField
                        key={`${id}:${settings.model}`}
                        provider={id}
                        model={settings.model ?? recommendedModel(id).id}
                        onCommit={(model) => setActiveModel(userId, id, model)}
                      />
                    )}
                    {confirmRemove === id ? (
                      <span className={styles.confirm}>
                        <button type="button" className={dialog.secondary} onClick={() => setConfirmRemove(null)}>
                          Keep
                        </button>
                        <button
                          type="button"
                          className={cn(dialog.secondary, dialog.danger)}
                          onClick={() => {
                            removeKey(userId, id);
                            setConfirmRemove(null);
                          }}
                        >
                          Remove
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        className={cn(dialog.iconBtn, dialog.iconDanger)}
                        onClick={() => setConfirmRemove(id)}
                        aria-label={`Remove ${AI_PROVIDERS[id].label} key`}
                        title="Remove key"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {adding && (
            <div className={styles.addBox}>
              <AiProviderForm
                userId={userId}
                initialProvider={AI_PROVIDER_IDS.find((id) => !settings.keys[id]) ?? "openai"}
                onSaved={() => setAdding(false)}
              />
              {savedProviders.length > 0 && (
                <button type="button" className={styles.cancelAdd} onClick={() => setAdding(false)}>
                  Cancel
                </button>
              )}
            </div>
          )}
        </section>

        <section className={styles.section}>
          <label className={styles.toggle}>
            <input
              type="checkbox"
              checked={settings.remember}
              onChange={(e) => setRemember(userId, e.target.checked)}
            />
            <span>
              Remember keys on this device
              <small>Off: keys are forgotten when you close this tab.</small>
            </span>
          </label>

          {confirmRemove === "all" ? (
            <div className={cn(dialog.note, dialog.noteError, styles.removeAll)}>
              <span>Remove every saved AI key from this browser, for every account? This can&apos;t be undone.</span>
              <span className={styles.confirm}>
                <button type="button" className={dialog.secondary} onClick={() => setConfirmRemove(null)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className={cn(dialog.secondary, dialog.danger)}
                  onClick={() => {
                    clearAll();
                    setConfirmRemove(null);
                    setAdding(true);
                  }}
                >
                  Remove all
                </button>
              </span>
            </div>
          ) : (
            <button type="button" className={styles.dangerLink} onClick={() => setConfirmRemove("all")}>
              Remove all keys from this browser
            </button>
          )}
        </section>
      </div>

      <div className={dialog.foot}>
        <span className={dialog.footInfo}>Keys stay in this browser. We never store them.</span>
        <span className={dialog.spacer} />
        <button type="button" className={dialog.primary} onClick={onDone}>
          Done
        </button>
      </div>
    </>
  );
}

/** The active key's model, saved when the field loses focus or Enter is pressed. */
function ModelField({
  provider,
  model,
  onCommit,
}: {
  provider: AiProviderId;
  model: string;
  onCommit: (model: string) => void;
}) {
  const [value, setValue] = useState(model);
  const listId = `settings-models-${provider}`;
  const commit = () => {
    const next = value.trim();
    if (next !== model && isValidModelId(next)) onCommit(next);
    else setValue(model);
  };

  return (
    <>
      <input
        className={styles.model}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          }
        }}
        list={listId}
        aria-label={`${AI_PROVIDERS[provider].label} model`}
        spellCheck={false}
      />
      <datalist id={listId}>
        {AI_PROVIDERS[provider].models.map((m) => (
          <option key={m.id} value={m.id}>
            {m.label}
          </option>
        ))}
      </datalist>
    </>
  );
}
