# Free app, paid cloud, bring-your-own-key AI

Plan written 27 Dec 2026. **Steps 1–8 (§9) are built** on branch `feat/byok-ai-providers`, with unit tests. Step 7 (the CSP) was checked in a production build: scripts carry the nonce, Clerk and Convex load, and injected inline script is blocked. Step 8 is a draft: the legal pages are updated, but the placeholders marked in them (company details, refund policy, the Gemini paid-tier statement, EU withdrawal wording) need real answers and a lawyer's review. **Step 9** has been prepared: `convex/` is deployed to the dev deployment, the signed-out checks pass, the signed-in run is [`testing/byok-manual-test-plan.md`](../testing/byok-manual-test-plan.md), and the production steps are in [`release-checklist.md`](../release-checklist.md). Neither has been run yet: both need real accounts and provider keys.

## The model

| | Signed out | Signed in, Free | Signed in, Pro |
|---|---|---|---|
| Local editor (canvas, code, panels, exports, share links) | Yes | Yes | Yes |
| Diagram and table caps | 5 diagrams, 20 tables | 5 diagrams, 20 tables | Unlimited |
| DBML Docs and Reporting Handoff | **Yes (new)** | **Yes (new)** | Yes |
| Local file import (CSV, SQL, JSON, DBML) | **Yes (new)** | **Yes (new)** | Yes |
| Server-side import (live PostgreSQL / SQL Server, BACPAC) | No | No | Yes |
| Anything that stores data in Convex (cloud sync, collaboration, versions, synced chat history) | No | No | Yes |
| Luna AI with DBLuna credits (our Gemini key, monthly allowance) | No | No | Yes |
| Luna AI with their own API key | Prompted to sign in | **Yes (new)** | **Yes (new)**, optional |

Decisions behind it:

1. **Bring your own key goes through the existing route** (`/api/ai-chat`). The browser sends the key with each request; the route uses it for that request only and never stores or logs it. Calling providers straight from the browser is out of scope for now.
2. **Providers in v1:** OpenAI, Anthropic, Google Gemini and OpenRouter. OpenRouter covers everything else (Mistral, DeepSeek, Llama, Qwen and others) with one key, so v1 doesn't need custom endpoints, and leaving them out removes a whole class of server-side request forgery (SSRF).
3. **Pro users get credits automatically.** Anyone else who presses an AI button is asked for a key (or to sign in first). Pro users can also switch to their own key, which then costs them no credits.
4. **Free tier:** DBML Docs and local file imports become free. Cloud features, server-side imports and credits stay Pro.
5. **Launch, legal and compliance** are part of this plan (§7), not a follow-up.

Assumptions to confirm (each is a one-line change if wrong):

- **The 5-diagram / 20-table caps stay.** With cloud features paid, they are the main reason to upgrade for someone working alone. Dropping them means setting `FREE_MAX_*` to `null`-like values and updating the copy.
- **Bring your own key requires sign-in.** `proxy.ts` already returns 401 on every `/api` route for signed-out visitors, and sign-in gives us a user to rate-limit. Signed-out visitors who press the AI button are asked to sign in first. The editor itself stays usable without an account.

---

## 1. Providers

New file `lib/ai/providers.ts`, the single source of truth for which providers and models exist. It is imported by both the route and the settings UI.

```ts
type AiProviderId = "openai" | "anthropic" | "google" | "openrouter";

interface AiProviderDefinition {
  id: AiProviderId;
  label: string;                       // "OpenAI"
  keyHint: string;                     // "sk-…", shown as placeholder
  keyPattern: RegExp;                  // loose format check, catches pasting the wrong thing
  keyHelpUrl: string;                  // where to create a key
  models: { id: string; label: string; recommended?: boolean }[];
  allowCustomModel: boolean;           // true for OpenRouter: any id from its catalogue
  create(apiKey: string): (modelId: string) => LanguageModel;
}
```

- New dependencies (all checked against `ai@7`):
  - `@ai-sdk/openai@^4`
  - `@ai-sdk/anthropic@^4`
  - `@openrouter/ai-sdk-provider@^3` (it declares `ai@^7` as a peer)
  - `@ai-sdk/google`, already installed. Also bump it to the latest 4.x.
- `create()` uses each package's `createOpenAI({ apiKey })`, `createAnthropic({ apiKey })`, `createGoogleGenerativeAI({ apiKey })` and `createOpenRouter({ apiKey })`. It must never fall back to an environment variable. That matters most for Google: the default `google` export reads `GOOGLE_GENERATIVE_AI_API_KEY`, and a bring-your-own-key request must never be able to spend our key. Base URLs are fixed by the packages, and the user can't change them.
- **Model lists only include models that can call tools**, because Luna edits the diagram only through its 9 tools. Choose the models at implementation time from each provider's documentation and mark one per provider as recommended (a fast, cheap one). Don't copy model names from old plans; they go stale.
- **OpenRouter models** are loaded from its public catalogue (`GET https://openrouter.ai/api/v1/models`), keeping only those whose `supported_parameters` include `tools`. Cache the list for an hour. Users can also type an id by hand.
- **Model id check:** `^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$` with no `..`. Any id that passes is accepted for every provider, and the model lists are only suggestions. Providers ship and retire models faster than we deploy, so a fixed allowlist would block new models. An unknown id comes back from the provider as `AI_MODEL_UNAVAILABLE`, and the "Test" button returns the models the key can actually use.

## 2. The route: two paths in `/api/ai-chat`

### Request
- The body gets an optional `ai` field: `{ mode: "credits" }` or `{ mode: "byok", provider, model }`. Without it, the request means `credits`, so today's behaviour is unchanged.
- The key travels in a request header, `X-DBLuna-AI-Key`, not in the JSON body. That keeps it out of anything that logs, size-checks or echoes the body. HTTPS only (Vercel enforces this).

### Flow
Move the decision into a pure function so it can be tested: `resolveAiRequest(input)` in `lib/ai/request-mode.ts`.

1. Sign-in check, as today.
2. Body size checks and token estimate, as today. These run before either path, so a malformed request costs nobody anything.
3. **`byok` path**
   - Validate the provider (must be in the provider list), the model id, and the key (8–512 characters, no whitespace, matches `keyPattern`). If anything fails, return 400 with a code; never echo the key.
   - Rate limit: call a new Convex mutation, `users.noteAiTurn`, which uses `requireSignedIn` (not Pro). It reuses the existing `aiTurnWindowStart` / `aiTurnsInWindow` fields and the 10-turns-a-minute window. This is the only Convex call on this path, and it stores nothing the user would see as cloud data. It protects our route's compute; the user's provider bills them for tokens.
   - Call `streamText` with `providers[provider].create(key)(model)` and the same system prompt, tools, `MAX_OUTPUT_TOKENS_PER_STEP` and `stepCountIs(MAX_STEPS_PER_TURN)`. Leave out the credit budget stop condition, `reserveAiCredit`, `settle` and the credit metadata.
   - Never read `isPro`, never touch `aiChatReservations`, `aiChatSpend` or the global ceiling. Spending on someone's own key must not count against our breaker.
4. **`credits` path**: today's code unchanged, except that a non-Pro user now gets `403 { code: "AI_KEY_REQUIRED" }` instead of "Upgrade to Pro". The panel uses that code to open key setup.
5. Keep `maxDuration` at 30 seconds. The `credits` path depends on that limit (the Clerk JWT has to outlive settlement). The `byok` path has no settlement, but splitting the limit would mean a second route, which we said we wouldn't add. Some larger Anthropic or OpenRouter models may need longer on big diagrams. If that happens, the fix is a separate route, not a higher limit on this one.

### Errors on the `byok` path
Map provider failures in `toUIMessageStreamResponse({ onError })` and in a `try` around the call:

| Provider says | User sees | Code |
|---|---|---|
| 401 / 403 | "Your OpenAI key was rejected. Check it in AI settings." | `AI_KEY_INVALID` |
| 402 / quota / insufficient credits | "Your OpenRouter account is out of credits." | `AI_PROVIDER_QUOTA` |
| 429 | "OpenAI is rate-limiting your key. Try again shortly." | `AI_PROVIDER_RATE_LIMITED` |
| 404 / unknown model | "This model isn't available on your account." | `AI_MODEL_UNAVAILABLE` |
| Rejects tools | "This model can't edit diagrams. Pick another." | `AI_MODEL_NO_TOOLS` |
| Anything else | "The AI provider returned an error." | `AI_PROVIDER_ERROR` |

**Logging rule:** log only `{ provider, model, status, code }`. Never pass the error object to `console.*`. AI SDK `APICallError` objects carry request details, and a stringified one is the most likely way a key would end up in Vercel logs. Write a helper, `logProviderError(provider, model, err)`, so there is exactly one place this happens.

### Checking a key
New route `app/api/ai-chat/verify/route.ts`, used by the "Test key" button. It requires sign-in and is rate-limited the same way. It calls each provider's free metadata endpoint, which costs the user nothing:
- OpenAI: `GET /v1/models`
- Anthropic: `GET /v1/models`
- Google: `GET /v1beta/models`
- OpenRouter: `GET /api/v1/key`, which also returns their remaining credit, so we can show it

It returns `{ ok, code, models? }` and goes through the same logging rule.

## 3. Storing keys in the browser

New store, `store/useAiSettingsStore.ts`:

```ts
{
  // keyed by Clerk userId, so a second person signing in on the same browser
  // never inherits the first person's key
  byUser: Record<string, {
    keys: Partial<Record<AiProviderId, string>>;
    provider: AiProviderId | null;
    model: string | null;
    source: "credits" | "byok";     // Pro only; Free is always "byok"
    remember: boolean;              // false = memory only, gone when the tab closes
  }>;
}
```

- Persist to IndexedDB in a separate `idb-keyval` store (`createStore("dbluna-secrets", "ai")`), not the diagram store. A key then can't leak into anything built from diagram data: JSON export, share links, My Diagrams duplication, the Convex save payload or synced chat history.
- "Remember on this device" is on by default. When it's off, the key lives only in memory.
- On sign-out, keep the stored keys (they are scoped by userId) but drop the in-memory copy. Add "Remove all keys from this browser" in settings.
- The key is read in exactly one place: the transport's `headers()` function in `ai-chat-panel.tsx`. Add a test that `generateDbmlFromCanvas`, the share-link encoder and the cloud save payload never include anything from this store.
- **XSS is now worth more to an attacker.** Before launch, add a Content Security Policy in `next.config.ts` with at least `script-src 'self'` plus what Clerk and Convex need, using a nonce if inline scripts are required, `object-src 'none'` and `frame-ancestors 'self'`. Clerk documents the directives it needs. Today the app sends no CSP at all.

## 4. Where it shows up: AI buttons ask, plus a settings window

There is no settings window today; the user menu only has "Manage plan" and "Upgrade to Pro". The plan uses both: **the AI panel asks for what's missing in place, and a new settings window is where you change it later.**

### The AI panel decides what to show
Replace the single `readOnly` prop (which today means both "viewer role" and "not Pro") with an explicit state:

```ts
type AiAccess =
  | { kind: "read-only"; reason: "viewer-role" | "owner-plan-lapsed" | "sign-in-required" }
  | { kind: "needs-sign-in" }
  | { kind: "needs-key" }                    // signed in, not Pro, no key saved
  | { kind: "credits"; outOfCredits: boolean }
  | { kind: "byok"; provider: AiProviderId; model: string };
```

What the panel shows when the floating Luna button (or any other AI entry point) is pressed:

| State | Panel shows |
|---|---|
| `needs-sign-in` | "Sign in to use Luna AI", with a Clerk sign-in button. After sign-in, the user lands back on the same diagram with the panel still open. |
| `needs-key` | **An inline setup card** in place of the chat: choose a provider, paste a key ("Where do I get one?" links to the provider), choose a model, then **Test & save**. Below it: "Or upgrade to Pro for included AI credits". Once saved, the chat appears and the user can send their first message right away. |
| `credits` | Today's chat and credits gauge. |
| `credits` with `outOfCredits` | Today's message, plus a **"Use your own key until {refill date}"** button that opens the same setup card. |
| `byok` | The chat with a small badge in the header ("Claude Sonnet · your key") and a gear button that opens settings. No credits gauge. |
| `read-only` | Today's behaviour. |

### Settings window
New `components/settings/settings-dialog.tsx`, with one tab for now ("AI") and room for more later (Account, Appearance, Keyboard).
- **Open it from:** the user menu ("Settings", for signed-in users), the gear in the AI panel, and a "More options" link on the inline setup card.
- **The AI tab has:**
  - For Pro users, a choice between **DBLuna credits** (shows % left and the refill date) and **My own key**.
  - One row per provider: a masked key (`sk-…a1b2`), Test / Replace / Remove buttons, and when the key was last checked.
  - The default provider and model.
  - "Remember keys on this device".
  - A plain-language notice: *"Your key stays in this browser. When you use Luna, your diagram's schema and your messages are sent through DBLuna to the provider you chose, under your account with them. We never store your key."* It links to the privacy policy section in §7.
  - "Remove all keys from this browser".
- Save the inline card and the settings tab as one shared component, `components/settings/ai-provider-form.tsx`, so they can't drift apart.

## 5. Plan rules in code

### `lib/diagram-capabilities.ts`
- Add inputs: `hasAiKey: boolean` and `aiSource: "credits" | "byok"`.
- Replace `canUseAiChat: boolean` with `aiAccess: AiAccess` (above). The rules:
  - A viewer role, a lapsed owner or a signed-out cloud diagram → `read-only`, as today.
  - Signed out → `needs-sign-in`.
  - Pro with `aiSource === "credits"` → `credits`.
  - Has a key (Pro with `aiSource === "byok"`, or Free) → `byok`.
  - Otherwise → `needs-key`.
- One change in behaviour for cloud diagrams: today AI needs the *user's own* Pro plan as well as edit access. Now an editor who isn't Pro, on a Pro owner's cloud diagram, can use their own key. Edit access is still required, because the AI's tools edit the diagram.
- `canUseDocsMode: true` for local diagrams regardless of plan. For cloud diagrams it stays as it is.
- Update `lib/__tests__/diagram-capabilities.test.ts`, covering every row of the table in §4.

### Free tier gates to remove or keep
- `top-navbar.tsx`:
  - The Docs button: drop the Pro check and the Pro badge for local diagrams.
  - `handleImportClick` (local file import): drop the Pro check.
  - `handleImportSchemaClick` (live database, BACPAC): keep it. The Import menu's Pro badge moves from the menu button to those items.
- `app/api/import-bacpac/route.ts` and `app/api/import-schema/route.ts`: unchanged, still Pro.
- `convex/plans.ts` seed metadata, `constants/pricing.tsx`, `onboarding-modal.tsx`, `upgrade-toast.tsx`: new copy (§6).
- `app/api/ai-chat/route.ts`: the non-Pro rejection becomes `AI_KEY_REQUIRED` (§2).
- `lib/ai/chat-error.ts`: parse `code` as well as `error`, so the panel can react to `AI_KEY_REQUIRED` and `AI_KEY_INVALID` by opening setup or settings instead of only showing text.

## 6. Copy

- **Pricing page (`constants/pricing.tsx`):**
  - Free: "Full local editor, DBML Docs, local imports, Luna AI with your own OpenAI, Anthropic, Google or OpenRouter key."
  - Pro: "Cloud sync, collaboration, version history, database imports, Luna AI with included monthly credits (or your own key)."
  - Pricing table: add rows for "Luna AI with your own key" (Free ✓, Pro ✓) and "Included AI credits" (Pro ✓).
- **Onboarding modal and upgrade toasts:** stop saying AI is Pro-only. The AI toast becomes "Add your own key or upgrade".
- **README, `docs/decisions.md`** (new decision 13: "Free uses your own key; Pro includes credits"), and `docs/final-state.md` once shipped.
- **Blog or changelog post:** optional, but it's a real selling point.

## 7. Launch, legal and compliance

Everything here should be done before real users or real money. **This is not legal advice. Have a lawyer review the final privacy policy and terms**, especially for EU and UK users.

### Privacy policy (`app/(marketing)/privacy-policy/page.tsx`)
- **§2 What we collect.** Rewrite "AI assistant prompts" to cover both modes:
  - **Included credits:** schema and messages go to Google's Gemini API through us.
  - **Your own key:** schema and messages pass through our servers to the provider you choose. The key is sent over an encrypted connection, used only for that request, and never stored or logged by us. It stays in your browser until you remove it.
- **§4 Who we share data with.** Keep Google (Gemini API) for included credits. Add a separate item: "AI providers you choose (OpenAI, Anthropic, Google, OpenRouter). We send your request to them on your instruction; they process it under your own account and their terms and privacy policies. OpenRouter may pass requests on to the model's developer."
- **§5 Retention.**
  - API keys are not retained.
  - Chat history on local diagrams stays in your browser.
  - Chat history on Pro cloud diagrams is kept in Convex until the diagram or chat is deleted. State the actual behaviour after checking `convex/aiChatMessages.ts`.
- **§7 Cookies:** see the cookie policy item below.
- **Fill the placeholders:**
  - `[Company Legal Name]` (3 places)
  - `[Registered Business Address]`
  - `[privacy@dbluna.com]` (4 places)
  - `[Hosting provider, e.g. Vercel]`
- Update `lastUpdated`.
- **Training on data.** Confirm, and say, that **Google does not use our requests to train its models**. That is true only on the paid Gemini API tier (a Cloud billing account on the key), not the free tier. Check the production key is on the paid tier.

### Terms of service (`app/(marketing)/terms-of-service/page.tsx`)
- **§3 Plans and billing:**
  - Add an "AI credits" paragraph: credits come with an active Pro subscription; they reset monthly and don't roll over; they have no cash value and can't be transferred or refunded on their own; the allowance may change with notice; and AI can be paused for everyone if capacity is reached (that's the global ceiling).
  - Fill `[describe your refund policy]`.
  - **EU/UK withdrawal right:** consumers get 14 days to withdraw from digital services, unless they explicitly agree to start immediately and acknowledge they lose that right. Check whether Clerk Billing's checkout can collect that consent. If it can't, either honour 14-day refunds or add the consent step before checkout.
- **New section, "AI features and your own API keys":**
  - You're responsible for your keys, your provider's terms, and any charges they bill you.
  - Use only keys you're authorised to use.
  - We aren't liable for provider charges, outages, or misuse of a key taken from your device.
  - AI output can be wrong; review changes before relying on them.
  - Don't send data you aren't allowed to share with your chosen provider.
- **§6 Acceptable use:** no using DBLuna's AI route as a general model proxy, no automated or high-volume use, and no attempts to get around credit metering.
- **§8 Disclaimers:** make sure they cover AI output.
- **Fill the placeholders:**
  - `[Company Legal Name]`
  - `[Governing Law / Country]`
  - `[legal@dbluna.com]`

### Cookie policy
Add one line: when the user chooses to save an AI key, it is stored in the browser's local storage (IndexedDB). This is strictly necessary for a feature they asked for, so it needs no consent banner, and it's never sent anywhere except with their own AI requests.

### Provider terms
Confirm that each provider's terms allow customers to use their own key in a third-party tool: OpenAI, Anthropic, Google and OpenRouter. All four are widely used this way, but someone should read the current terms and note the date. Link each provider's terms from the settings notice.

### Tax and payments
- Find out whether Clerk Billing collects VAT and sales tax for us, or whether we're the seller and have to register and file. If it doesn't, decide before the first EU payment: Stripe Tax on the underlying account, or a merchant of record.
- Production Clerk Billing plans (`free`, `pro`) with real Stripe.

### Production setup
These come from `docs/final-state.md`, plus the new items:
1. Clerk Billing plans on the production instance.
2. `npx convex run plans:seed` on the production deployment.
3. Convex env: `CLERK_JWT_ISSUER_DOMAIN`, `CLERK_WEBHOOK_SECRET` and `AI_CHAT_GLOBAL_MONTHLY_CREDIT_CEILING`, plus a Clerk webhook pointed at `<CONVEX_SITE_URL>/clerk`.
4. Vercel env: `GOOGLE_GENERATIVE_AI_API_KEY` on a **paid-tier** project. No other provider keys are needed: on the `byok` path, users supply their own.
5. CSP header live (§3).
6. A manual pass through §8.

## 8. Testing

### Unit tests (Vitest)
- `providers.test.ts`:
  - every provider has at least one recommended model
  - key format checks accept real-looking keys and reject obvious mistakes (an OpenAI key pasted into Anthropic)
  - the model id check
  - `create()` never reads an environment variable: run with `GOOGLE_GENERATIVE_AI_API_KEY` set and assert the key we pass is the one used
- `request-mode.test.ts`: every combination of signed in, Pro, `ai.mode`, header present and valid. In particular, a request with a key must never reach the credits path.
- `diagram-capabilities.test.ts`: the `aiAccess` table.
- `chat-error.test.ts`: reading codes.
- A test that a key never appears in export, share or save payloads (§3).
- A test that `logProviderError` output can't contain a key: feed it an `APICallError` built with a key in its headers.

### Manual test matrix (signed in on a dev Clerk user)

| As | Do | Expect |
|---|---|---|
| Signed out | Press Luna | Sign-in prompt; after sign-in, back on the same diagram with the panel open |
| Free, no key | Press Luna | Setup card |
| Free | Save a wrong key | `AI_KEY_INVALID` message, nothing saved |
| Free | Save each of the 4 providers' real keys | Test passes; a chat turn edits the diagram (add table, add relationship) |
| Free | OpenRouter, pick a model without tools by typing its id | `AI_MODEL_NO_TOOLS` |
| Free | Sign out, sign in as someone else | Their own empty setup, not the first user's key |
| Pro | Press Luna | Credits chat, gauge works, credits go down |
| Pro | Switch to own key | No gauge; credits don't change after a turn (check in the Convex dashboard) |
| Pro, out of credits | Press Luna | "Use your own key until …" |
| Editor, not Pro, on a Pro owner's cloud diagram | Own key | Works |
| Viewer on a cloud diagram | Press Luna | Read-only, as today |
| Any | Check Vercel logs after a failed own-key request | Provider, model and status only; no key, no headers |

Then `npx tsc --noEmit`, `npm run lint`, `npm test` and `npm run build`. CI already runs these (`.github/workflows/ci.yml`).

## 9. Order of work

| Step | What | Size |
|---|---|---|
| 1 | Providers file, new dependencies, unit tests | 0.5 day |
| 2 | Route split, request-mode function, `noteAiTurn`, error mapping and logging, verify route | 1–1.5 days |
| 3 | Settings store (scoped, separate IndexedDB store), leak tests | 0.5 day |
| 4 | Shared provider form, inline setup card, settings dialog, panel `aiAccess` states | 1.5 days |
| 5 | Capabilities change and tests; Docs and local import made free | 0.5 day |
| 6 | Copy: pricing, onboarding, toasts, README, decisions | 0.5 day |
| 7 | CSP header | 0.5 day |
| 8 | Legal text and placeholders (draft), provider terms check, tax question | 0.5 day of drafting; lawyer review separate |
| 9 | Manual matrix, then production setup | 1 day |

About 7 working days of engineering, plus the legal review and the tax answer, which aren't ours to speed up.

Each of steps 1–5 can be its own pull request that leaves `main` working:
- Steps 1 and 2 ship invisibly (nothing in the UI sends `byok` yet).
- Step 3 adds nothing visible.
- Step 4 turns the feature on.

## Risks

- **A key leaking through our logs.** It's the one new liability option A brings. The single logging helper, the header-only transport and the test in §8 are the defence. Review any new `console.*` in `app/api/ai-chat/` with this in mind.
- **Tool calling differs between providers.** Some OpenAI models enforce a strict JSON schema that dislikes optional fields, and some OpenRouter models claim tool support but call tools poorly. Test every recommended model against the 9 tools. If a schema in `lib/ai/tools.ts` needs adjusting, adjust it for all providers, not just one.
- **The 30-second limit on slow models.** See §2. Watch for timeouts after launch.
- **Mobile Safari and IndexedDB.** Safari can clear site storage after 7 days without a visit, so keys may disappear. The setup card handles it; it's just friction.
- **Free users who lose a key.** Their chat history on local diagrams stays; they just paste the key again.
