# Decisions

The decisions that shaped DBLuna, collected from the plans in [`archive/`](archive/README.md). Each one says what was decided, why, and where the detail is. Where a plan and this file disagree, this file wins; where this file and the code disagree, the code wins.

## 1. Local-first, cloud as an opt-in upgrade

Every diagram lives in the browser's IndexedDB, keyed by a client-made id in `/d/[id]`. The cloud is a per-diagram opt-in ("Save to cloud"), and the local copy is always kept, never replaced.

**Why:** the product had to work with no account and no server, like drawDB, and a Convex outage should never block editing. Cloud sync then becomes something people pay for, not something they depend on.

Detail: `archive/desktop-and-local-first/local_first_sharing_plan.md`, `archive/release-1-0/hardening-local-first-persistance.md`.

## 2. Share links carry the diagram in the URL fragment

`/d/view#<lz-string data>`. The fragment never reaches a server, so sharing needs no account, no storage and no cleanup. Above 32 KB compressed the Share dialog refuses rather than produce a link that breaks in some browsers or chat apps. The viewer loads the diagram into the real canvas under a throwaway id with every edit path blocked in the store, instead of a separate read-only renderer, because the canvas is too tied to its store to drive from props.

Detail: `archive/release-1-0/share-via-url-plan.md`.

## 3. Pay to build: Free edits in code only, Pro gets everything (superseded)

First decided on 21 Jul 2026 as "Free can only view". On 26 Aug it was relaxed: Free users can edit in the Code tab, up to 5 diagrams of 10 tables, with the canvas view-only. Pro gets the canvas, import, export, cloud sync, collaboration, versions and the AI assistant. Enterprise is copy only.

The limits live in `lib/plan-limits.ts` and are enforced in the browser. That is not a security boundary, and it was accepted as one: Free diagrams never reach the server, so there is nothing to protect there. Anything that does reach Convex checks Pro on the server.

Detail: `archive/release-1-0/paid-editing-access-plan.md`, `archive/plans/free-tier-code-only-editing-plan.md`.

**Superseded 27 Dec 2026 by decision 13**, which keeps the browser caps but makes everything local free, including DBML Docs and local imports.

## 4. Billing through Clerk Billing; one rule for "is Pro"

Clerk handles sign-in and subscriptions; its webhook (`convex/http.ts`, verified with `svix`) writes the plan and period onto the `users` row. "Has paid access" is one function, `hasActivePaidAccess` in `lib/subscription-rules.ts`, used by both the webhook and the guards. It was written after an audit of the live handler found two bugs: cancelling removed Pro at once instead of at period end, and an old Free item's late "ended" event downgraded someone who had just upgraded. Each rule has a test, since these cases can't be produced on demand against Clerk.

A 3-day grace past the recorded period end covers a renewal whose webhook is late; a failed payment still cuts access at once.

## 5. Every server check happens in Convex

Guards in `convex/guards.ts` run at the top of every function that touches a diagram. Membership is the owner on the `diagrams` row or a row in `diagramMembers`. `proxy.ts` only redirects signed-out visitors and is never the thing protecting data.

## 6. Collaboration: cloud diagrams only, Pro only, last write refused

Invites are by email with a 7-day token, at most 5 members, editor or viewer. A save carries the `updatedAt` it started from; if someone else saved since, Convex refuses it with `CONFLICT` and the editor shows a banner, rather than merging. Other people's saves show up live through a Convex subscription. Merging edits was deferred as polish until conflicts proved common.

Detail: `archive/release-1-0/collaboration-plan.md`, `archive/plans/member-management-plan.md` (the roster and role changes that were never built).

## 7. Version history: snapshots, not diffs

Each version is a full copy of the diagram (`diagramVersions`). Automatic snapshots come at most every 30 minutes and only the newest 20 are kept; manual versions are kept for good. Restoring writes the old version as a new state, so nothing is lost. No per-version diff in v1.

Detail: `archive/release-1-0/version-history-plan.md`.

## 8. AI assistant: the budget sets the allowance

A Pro subscriber must never cost more than $1.35 a month in model spend (about 14% of the $9.40 net from $10). The monthly allowance is worked out from that figure and the model's price, not picked first. The model id is pinned (`gemini-3.1-flash-lite`), never a `-latest` alias, after an alias silently moved to a tier with 6 times the output price.

Credits are reserved in Convex before a turn and settled after, against a reservation that can be used once. This exists because both mutations are public: before it, any account could send a made-up spend figure and trip the global breaker for everyone. The global monthly ceiling (`AI_CHAT_GLOBAL_MONTHLY_CREDIT_CEILING`) turns AI off for everyone if metering itself is broken.

Detail: `lib/ai-credits.ts` (the comments are the reference), `archive/plans/ai-chat-implementation-plan.md`, `archive/plans/ai-chat-credits-and-sync-plan.md`.

## 9. One DBML pipeline

Canvas, code editor and docs all go through the same parser (`lib/parser/dsl-parser.ts`) and generator (`lib/generator/dbml-generator.ts`). The docs used to have their own Monaco editor and parser; that second copy was removed. Enums, TableGroups and notes became part of the canvas model so nothing is lost in a round trip.

Detail: `archive/release-1-0/dbml-docs-integration-plan.md`.

## 10. BACPAC docs without an LLM or the data

BACPAC import reads only `model.xml` (the schema), never the table data in the archive. Extraction, search, diagrams and the docs export are deterministic code. SQL Server specifics (indexes, views, procedures, functions, defaults, computed columns, descriptions) are kept on the diagram so docs and the canvas come from the same saved diagram.

Since 29 Dec 2026 the file is read in a browser worker instead of being posted to `/api/import-bacpac`, which is gone. Vercel caps request bodies at about 4.5 MB, so large schemas would have failed. The trade-off: the Pro lock on this import is now browser-only and a technical user can get around it. That costs us nothing to serve, and cloud sync and Luna credits are still checked on the server.

Detail: `archive/release-1-0/bacpac-schema-documentation-plan.md`.

## 11. Large schemas: hide by group, show stubs

Driven by a real 428-table SQL Server schema. Visibility is per group, where a group is a schema, a DBML TableGroup or a foreign-key cluster. A link to a hidden table shows as a dashed stub with a label, not a ghost card at the edge of the view, because stubs are cheap to draw.

Detail: `archive/release-1-0/schemas-tab-and-visibility-plan.md`.

## 12. The desktop app was set aside

An Electron app for importing and browsing SQL Server databases (SSMS-like) was planned in five phases in March 2026. Only an experiment was built, and the web app went ahead without it.

Detail: `archive/desktop-and-local-first/`.

## 13. Free runs locally; Pro pays for our servers and our AI

Decided 27 Dec 2026. Anything that runs in the browser is free: the canvas, code editor, DBML Docs, Reporting Handoff, SQL/CSV/JSON import, exports and share links, still capped at 5 diagrams of 20 tables. Anything that runs on our infrastructure is Pro: cloud sync, collaboration, version history, live PostgreSQL and SQL Server import, and Luna on included credits. BACPAC import is the exception: it runs in the browser but is sold with Pro (§10).

Luna is open to every signed-in user on their own key (OpenAI, Anthropic, Google or OpenRouter). The key stays in the browser, in its own IndexedDB database and scoped by Clerk user id. It travels in a request header through `/api/ai-chat`, which uses it for that request only and never stores or logs it. Own-key turns skip credits, the Pro check and the global spend breaker, and share the 10-a-minute rate limit. Pro users get credits by default and can switch to their own key.

**Why:** the editor costs us nothing to run, so charging for it limited growth without protecting margin. Cloud storage, server-side imports and model spend do cost us, so they're what Pro pays for. Routing own-key turns through our route, rather than calling providers from the browser, reused the prompt, tools and size checks. The cost is that keys pass through our server, which the logging rule in `lib/ai/provider-errors.ts` and its tests guard. No custom provider endpoints: OpenRouter covers other models, and arbitrary URLs would be server-side request forgery.

Detail: [`plans/byok-and-free-tier-plan.md`](plans/byok-and-free-tier-plan.md).

## 14. Cloud diagrams are stored compressed

Decided 31 Dec 2026. A cloud diagram's contents are gzipped JSON in one bytes field (`lib/diagram-content.ts`), in their own `diagramContents` row. Versions work the same way.

**Why:** Convex caps a document at 1 MiB and a transaction at 16 MiB read. A real 363-table SQL Server schema took 881 KB as plain fields, and autosave failed for good at its 15th version, because pruning loaded every version in full. Compressed it takes about 170 KB, and pruning, lists and permission checks no longer load contents at all.

**Trade-offs:** contents can't be read in the Convex dashboard or validated by Convex, so the browser checks the shape when saving and opening. A diagram over 1 MB compressed (roughly 2,000 tables like the one above) can't sync, and the app says so. Splitting contents over several rows would lift that; it waits until someone needs it.

Diagrams saved in the old format still open, and convert when next saved. `npx convex run diagramContents:convertLegacy` converts the rest. When no deployment has any left, delete the legacy section of `convex/diagramContents.ts` and the legacy fields in `convex/schema.ts`.
