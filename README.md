# DBLuna

A web tool for designing and documenting databases. You draw a schema on a canvas or write it in DBML (the two stay in sync), import it from PostgreSQL, SQL Server, CSV or a BACPAC file, and DBLuna turns it into a searchable documentation site. Diagrams live in the browser first, and the editor, DBML Docs and local imports are free. Signed-in users can run Luna, an AI assistant that edits the diagram, on their own OpenAI, Anthropic, Google or OpenRouter key. Pro adds cloud sync, collaborators, version history, live database and BACPAC imports, and included AI credits.

**Status:** development finished on 16 Nov 2026. It has only ever run against the dev Clerk instance and dev Convex deployment. What shipped, what was never checked by hand and what was never built: [`docs/final-state.md`](docs/final-state.md). All docs: [`docs/README.md`](docs/README.md).

Stack: Next.js 16 (App Router) · React 19 · Clerk (auth and Billing) · Convex · Zustand + IndexedDB · Tailwind v4 + shadcn/ui · CodeMirror · `@dbml/core` · Vercel AI SDK (Gemini for included credits; OpenAI, Anthropic, Google and OpenRouter for users' own keys) · Vitest.

## Run locally

```bash
npm install
npx convex dev   # in one terminal: syncs convex/ to your dev deployment
npm run dev      # in another: http://localhost:3000
```

Copy `.env.example` to `.env.local` and fill it in. It also lists the variables that go in the Convex dashboard. Point a Clerk webhook at `<CONVEX_SITE_URL>/clerk` with the `user.*`, `subscription.*` and `subscriptionItem.*` events.

Paid features need a seeded `plans` table and Clerk Billing plans with the slugs `free` and `pro`:

```bash
npx convex run plans:seed
```

To try Pro locally without paying, set a subscription on your own dev user (see `convex/devBilling.ts` for the presets):

```bash
npx convex run devBilling:setSubscription '{"email":"you@example.com","preset":"active"}'
```

Checks (CI runs all but the build on pull requests and `main`):

```bash
npx tsc --noEmit
npm run lint
npm test         # Vitest: parsers, generators, share links, credits, billing rules
npm run build
```

## Layout

| Path | What |
|---|---|
| `app/(marketing)` | Home, pricing, blog, about, contact, legal pages. Public. |
| `app/(diagram)/d` | The editor. `/d/[id]` a diagram, `/d/view#…` a share link (public), `/d/cloud/[cloudId]` opens a cloud diagram on a new device, `/d/join` accepts an invite. |
| `app/(desktop)` | An unfinished page for the Electron experiment. Not part of the web app. |
| `app/api` | `ai-chat` (the assistant), `import-schema` (live PostgreSQL and SQL Server). |
| `components/diagram-sections` | Canvas, toolbar, top navbar and its dialogs. |
| `components/diagram-general` | Dock panels (Tables, Relationships, Code, Issues, Templates, Schemas…), AI chat panel, capabilities context. |
| `components/documentation` | The DBML Docs site and the Reporting Handoff export. |
| `store/` | Zustand stores. `useCanvasStore` holds the diagram and persists it to IndexedDB. |
| `lib/parser`, `lib/generator` | DBML, SQL and BACPAC parsing; DBML, SQL, Markdown and HTML generation. |
| `lib/ai`, `lib/ai-credits.ts` | Assistant tools and prompt; own-key providers, request routing and error handling; credit and cost limits. |
| `components/settings`, `store/useAiSettingsStore.ts` | Settings dialog and the add-a-key form; users' own AI keys, kept in the browser only. |
| `lib/subscription-rules.ts`, `lib/plan-limits.ts`, `lib/feature-flags.ts` | Who counts as Pro, Free-plan caps, the editing gate. |
| `convex/` | Schema, functions, Clerk webhook, guards. See [`docs/convex/`](docs/convex/). |
| `hooks/` | Cloud sync, autosave, presence, chat sync. |

## The access rule

Everything that reaches Convex is checked in Convex. `proxy.ts` sends signed-out visitors of `/d/join` and `/d/cloud` to sign-in, answers signed-out `/api` calls with 401, refuses `/api` POSTs from other sites (`lib/request-origin.ts`) and sets the Content-Security-Policy (`lib/csp.ts`). It protects no data on its own, so each route checks auth itself.

- Every Convex function that touches a diagram starts with a guard from `convex/guards.ts`: `requireSignedIn`, `requireSignedInPro`, `requireDiagramViewer` / `Editor` / `OwnerOrAdmin`, or the `requirePro…` versions.
- "Is this user Pro?" has one answer: `hasActivePaidAccess` in `lib/subscription-rules.ts`, used by both the guards and the billing webhook.
- Only the Clerk webhook (`convex/http.ts`) and the `devBilling` CLI functions write subscription fields.
- Local diagrams never reach the server, so the Free-plan limits on them are enforced in the browser only. That is a deliberate trade-off, described in [`docs/decisions.md`](docs/decisions.md).
