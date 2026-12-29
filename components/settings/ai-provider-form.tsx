"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { AlertCircle, ArrowUpRight, Eye, EyeOff, KeyRound, Loader2 } from "lucide-react";
import {
  AI_PROVIDER_IDS,
  AI_PROVIDERS,
  apiKeyProblem,
  detectProviderForKey,
  isValidModelId,
  recommendedModel,
  type AiProviderId,
} from "@/lib/ai/providers";
import { verifyKey } from "@/lib/ai/verify-key";
import { useAiSettingsStore } from "@/store/useAiSettingsStore";
import styles from "./ai-provider-form.module.scss";

interface AiProviderFormProps {
  userId: string;
  initialProvider?: AiProviderId;
  /** Called after the key passed the check and was saved as the active one. */
  onSaved?: (saved: { provider: AiProviderId; model: string }) => void;
  submitLabel?: string;
}

// One form for adding a key, shared by the setup card in Luna's panel and the
// Settings dialog so the two can't drift apart
// (docs/plans/byok-and-free-tier-plan.md §4). A key is only saved after the
// provider has accepted it.
export function AiProviderForm({
  userId,
  initialProvider = "openai",
  onSaved,
  submitLabel = "Test & save",
}: AiProviderFormProps) {
  const ids = useId();
  const saveKey = useAiSettingsStore((s) => s.saveKey);

  const [provider, setProvider] = useState<AiProviderId>(initialProvider);
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState(() => recommendedModel(initialProvider).id);
  const [showKey, setShowKey] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Models the provider says this key can use, once checked.
  const [keyModels, setKeyModels] = useState<string[] | null>(null);

  const definition = AI_PROVIDERS[provider];
  const trimmedKey = apiKey.trim();
  const problem = trimmedKey ? apiKeyProblem(provider, trimmedKey) : null;
  const detected = problem === "wrong-provider" ? detectProviderForKey(trimmedKey) : null;
  const modelOk = isValidModelId(model.trim());

  const chooseProvider = (next: AiProviderId) => {
    if (next === provider) return;
    setProvider(next);
    setModel(recommendedModel(next).id);
    setKeyModels(null);
    setError(null);
  };

  const suggestions = [
    ...definition.models.map((m) => ({ id: m.id, label: m.label })),
    ...(keyModels ?? [])
      .filter((id) => !definition.models.some((m) => m.id === id))
      .map((id) => ({ id, label: "" })),
  ];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (checking || !trimmedKey || problem || !modelOk) return;

    setChecking(true);
    setError(null);
    const result = await verifyKey(provider, trimmedKey);
    setChecking(false);

    if (!result.ok) {
      setError(result.error);
      return;
    }

    const chosen = model.trim();
    setKeyModels(result.models);
    // The provider listed what this key can use. A model missing from that
    // list would fail on the first message, so say so now instead.
    if (result.models.length > 0 && !result.models.includes(chosen)) {
      setError(
        `Your key works, but ${definition.label} doesn't list "${chosen}" for it. ` +
          "Pick a model from the list."
      );
      return;
    }

    saveKey(userId, provider, trimmedKey, chosen);
    setApiKey("");
    onSaved?.({ provider, model: chosen });
  };

  return (
    <form className={styles.form} onSubmit={handleSubmit} noValidate>
      <div className={styles.field}>
        <span className={styles.label} id={`${ids}-provider`}>
          Provider
        </span>
        <div className={styles.providers} role="radiogroup" aria-labelledby={`${ids}-provider`}>
          {AI_PROVIDER_IDS.map((id) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={provider === id}
              className={styles.provider}
              onClick={() => chooseProvider(id)}
            >
              {AI_PROVIDERS[id].label}
            </button>
          ))}
        </div>
        {provider === "openrouter" && (
          <p className={styles.hint}>One key for hundreds of models: Claude, GPT, Gemini, DeepSeek, Qwen and more.</p>
        )}
      </div>

      <div className={styles.field}>
        <div className={styles.labelRow}>
          <label className={styles.label} htmlFor={`${ids}-key`}>
            {definition.label} API key
          </label>
          <a className={styles.link} href={definition.keyHelpUrl} target="_blank" rel="noopener noreferrer">
            Get a key
            <ArrowUpRight className="size-3" />
          </a>
        </div>
        <div className={styles.keyInput}>
          <KeyRound className="size-3.5" aria-hidden="true" />
          <input
            id={`${ids}-key`}
            type={showKey ? "text" : "password"}
            value={apiKey}
            onChange={(e) => {
              setApiKey(e.target.value);
              setError(null);
            }}
            placeholder={definition.keyHint}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            data-1p-ignore
            data-lpignore="true"
            aria-invalid={!!problem}
          />
          <button
            type="button"
            className={styles.reveal}
            onClick={() => setShowKey((v) => !v)}
            aria-label={showKey ? "Hide key" : "Show key"}
            title={showKey ? "Hide key" : "Show key"}
          >
            {showKey ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
          </button>
        </div>
        {detected ? (
          <p className={styles.warn}>
            This looks like {AI_PROVIDERS[detected].label === "Google Gemini" ? "a" : "an"}{" "}
            {AI_PROVIDERS[detected].label} key.{" "}
            <button type="button" className={styles.inlineBtn} onClick={() => chooseProvider(detected)}>
              Switch to {AI_PROVIDERS[detected].label}
            </button>
          </p>
        ) : problem ? (
          <p className={styles.warn}>That doesn&apos;t look like a {definition.label} key yet.</p>
        ) : null}
      </div>

      <div className={styles.field}>
        <label className={styles.label} htmlFor={`${ids}-model`}>
          Model
        </label>
        <input
          id={`${ids}-model`}
          className={styles.input}
          value={model}
          onChange={(e) => {
            setModel(e.target.value);
            setError(null);
          }}
          list={`${ids}-models`}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={!modelOk}
        />
        <datalist id={`${ids}-models`}>
          {suggestions.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </datalist>
        <p className={styles.hint}>
          {keyModels
            ? `${keyModels.length} models available on this key.`
            : `Recommended: ${recommendedModel(provider).label}. Luna needs a model that can use tools.`}
        </p>
      </div>

      {error && (
        <p className={styles.error} role="alert">
          <AlertCircle className="size-3.5" />
          <span>{error}</span>
        </p>
      )}

      <button
        type="submit"
        className={styles.submit}
        disabled={checking || !trimmedKey || !!problem || !modelOk}
      >
        {checking && <Loader2 className="size-3.5 animate-spin" />}
        {checking ? `Checking with ${definition.label}…` : submitLabel}
      </button>

      <p className={styles.privacy}>
        Your key stays in this browser. When you use Luna, your diagram&apos;s schema and your messages are sent through
        DBLuna to {definition.label}, under your account with them. We never store your key.{" "}
        <Link href="/privacy-policy" target="_blank" className={styles.link}>
          Privacy
        </Link>
      </p>
    </form>
  );
}
