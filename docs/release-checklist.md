# DBLuna Release Readiness Checklist

Audit date: 2026-11-29  
Last updated against `main` (`30cca46`)

---

## 1. Release Blockers (Must Fix Before Launch)

- [x] **Critical billing bug — Clerk `user.updated` webhook downgrades Pro users to Free and wipes AI credits** *(Completed in `e197882`, merged in `acc9d66`)*
  - Previously, `convex/http.ts` handled `user.updated` with the same path as `user.created`, calling `internal.users.createUser` with `credits: 0` and `planId: freePlan?._id`, silently downgrading Pro users and wiping credits on any Clerk profile edit.
  - Previously, `deleteUser` threw `ConvexError("User not found")` on retried `user.deleted` webhooks and left orphaned rows across `diagrams`, `diagramMembers`, `diagramInvites`, `diagramVersions`, and `aiChatMessages`.
  - **Fix shipped:** `user.updated` no longer passes default `credits`/`planId`; `lib/user-sync.ts` (`buildExistingUserProfilePatch`) protects existing users' billing/credit fields even on replayed `user.created`; `deleteUser` is now idempotent and cleans up owned/related records via indexes. Covered by `lib/__tests__/user-sync.test.ts`.

- [x] **Critical security vulnerability — Unauthenticated SSRF & cleartext DB connections on `/api/import-schema`** *(Completed in `3c738c0`, `15f9314`, `265f9ee`, merged in `acc9d66`)*
  - Previously, `proxy.ts` marked `/api/(.*)` as public, `app/api/import-schema/route.ts` had no auth/Pro/SSRF checks, SQL Server hardcoded `encrypt: false` and `trustServerCertificate: true`, PostgreSQL hardcoded `"public"` via a dead ternary, and `/api/import-bacpac` lacked a Pro gate and body size cap.
  - **Fix shipped:** Added `lib/network-guard.ts` (+ 13 unit tests in `lib/__tests__/network-guard.test.ts`), enforced Clerk auth, Pro plan gate, port validation, production SSRF IP pinning with TLS + SNI, timeouts, and multi-schema PostgreSQL queries on `/api/import-schema`; added Pro gate + 50 MB streaming size cap on `/api/import-bacpac`; removed `/api/(.*)` from `isPublicRoute` in `proxy.ts` with a `401` JSON middleware boundary.

- [x] **Crash-on-load bugs for collaborators and lapsed-Pro users (plus no Error Boundaries)** *(Completed in `f8bfcd7`, `a15fd41`, merged in `30cca46`)*
  - Previously, `TopNavbar` unconditionally mounted `InviteDialog` and `HistoryDialog` while closed, and `diagramInvites.listForDiagram`, `diagramVersions.list`, `diagramPresence.listActive`, and `aiChatMessages.list` threw `ConvexError` during render for collaborators or lapsed-Pro users, with no App Router error boundaries to catch them.
  - **Fix shipped:** Added non-throwing query guards in `convex/guards.ts`, made all 4 reactive Convex queries return structured/empty results instead of throwing, gated `InviteDialog`/`HistoryDialog` queries on `open && cloudId` with inline access/upgrade notices, swallowed best-effort `usePresence` heartbeat rejections, and added `app/error.tsx`, `app/(diagram)/d/error.tsx`, `app/global-error.tsx`, and `app/not-found.tsx`.

- [ ] **Unfinished legal, contact, footer, and FAQ placeholders exposed to visitors**
  - Global Footer (`components/marketing-general/footer.tsx`): renders `<LegalPlaceholder>[Add real social links]</LegalPlaceholder>` on every marketing page.
  - Contact page (`app/(marketing)/contact/page.tsx`): displays placeholder emails and a visible disclaimer: *"These addresses are placeholders. Replace them with real inboxes before this page goes live."*
  - Legal pages (`privacy-policy`, `terms-of-service`, `cookie-policy`): contain unfilled `[Company Legal Name]`, `[Registered Business Address]`, `[describe your refund policy]`, `[Governing Law / Country]`, `[Hosting provider, e.g. Vercel]`, `[privacy@dbluna.com]`, `[legal@dbluna.com]`, plus visible draft disclaimers.
  - Privacy Policy sub-processor omission: `app/(marketing)/privacy-policy/page.tsx` does not disclose **Google (Gemini API)** as a sub-processor, even though `POST` in `app/api/ai-chat/route.ts` sends users' full DBML schemas and chat history to Google.
  - FAQ CTAs (`components/marketing-sections/faq.tsx`): `"Read Docs"` has no `href` or `onClick` (dead button), and `"Contact Us"` points to `mailto:support@example.com`.

- [ ] **Production environment & billing not yet provisioned or E2E-verified**
  - `.env.local` is configured entirely for dev/test Clerk and dev Convex (`lovable-cormorant-818.convex.cloud`).
  - As tracked in `docs/archive/status-notes/things left to do.md` and `docs/final-state.md`, production Clerk Billing/Stripe, production `plans:seed`, cloud sync, and version history have not yet been manually verified end-to-end.
  - `components/marketing-sections/pricing.tsx` imports `CheckoutButton` from `@clerk/nextjs/experimental`, and `getProPlanId` (`lib/billing/pro-plan.ts`) requires `CLERK_SECRET_KEY` at build time (otherwise the Pro CTA silently degrades to a `/contact` link).

---

## 2. High-Priority Functional & UX Issues

- [x] **Collaboration dead-end (cannot remove members or delete shared diagrams)** *(Completed in `865ffef`, `74cb152`, `fd69616`)*
  - Added `lib/member-permissions.ts` (+ unit tests) and `convex/diagramMembers.ts` (`listMembers`, `removeMember`, `updateMemberRole`, `leaveDiagram`).
  - Split `convex/diagrams.ts` into cascading `deleteDiagram` (removes members/invites/presence) and guarded `disconnectFromCloud` (used by `makeLocalOnly`), and updated `hooks/use-cloud-reconciliation.ts` to clear dangling cloud links when access is revoked so removed collaborators keep their local copy.
  - Added full Collaborators management UI in `InviteDialog` (Admin/Editor/Viewer roles, inline role switcher, remove, leave), clickable online/offline roster in `PresenceAvatars`, and collaborator-count delete confirmation + leave-on-delete in `MyDiagramsDialog`.

- [x] **Auth race condition on `/d/join` and `/d/cloud/[cloudId]`**
  - `JoinInvitePage` and `CloudDiagramBootstrapPage` now wait for `useConvexAuth()` before calling `diagramInvites.accept` / `pullCloudDiagram`, retry transient post-signup webhook lag on `/d/join`, avoid React StrictMode cancellation hangs, and provide Try again / Back to diagrams recovery actions.

- [x] **Client vs. server role/plan gating inconsistencies**
  - Added `convex/diagrams.ts` `getAccess` (`{ role, ownerIsPro }`) and `lib/diagram-capabilities.ts` (`resolveDiagramCapabilities`, covered by `lib/__tests__/diagram-capabilities.test.ts`), and aligned `convex/diagramInvites.ts` `create` with owner-scoped Pro entitlement.
  - Updated `DiagramPage` and `useCloudAutoSave` so `viewer` collaborators and lapsed-owner cloud diagrams lock both canvas and Code-tab editing (and never fire doomed autosave pushes on camera pan/zoom), while Free `editor`/`admin` collaborators on an active-Pro owner's cloud diagram get full canvas, Code-tab, and side-panel editing matching `requireProDiagramEditor`.
  - Updated `TopNavbar`, `CanvasFloatingToolbar`, `UpgradeToast`, `MyDiagramsDialog`, and `HistoryDialog` with role-aware view-only messaging and per-diagram controls instead of prompting viewers to buy Pro.

- [ ] **Marketing copy & pricing contradictions**
  - `constants/pricing.tsx` advertises **Export to PDF** (not implemented), **AI credits purchase** (only monthly allowance exists, no top-up purchase flow), and **Workspaces: Unlimited** on Pro.
  - `components/marketing-sections/pricing.tsx` advertises `"Save 20%"` for `$100` yearly vs `$10` monthly (actually `16.7%` off `$120`) and renders `$100 /seat` without `/year`.
  - `constants/faq.ts` and `app/(marketing)/terms-of-service/page.tsx` still claim Free is *"view-only"*, contradicting the pricing table on the same page (`5` diagrams, `10` tables, DBML code editor).

- [ ] **React Rules-of-Hooks violation & ESLint failures**
  - `components/marketing-sections/how-it-works/skeletons.tsx` calls `useTransform` inside `extendedCards.map(...)` (3 `react-hooks/rules-of-hooks` errors).
  - Overall `npm run lint` reports 117 errors across `app/`, `components/`, `convex/`, `lib/`, and `themeProviders/`.

---

## 3. Medium-Priority Security, Operational & Hygiene Items

- [ ] **Non-cryptographic tokens**: `generateToken` (`convex/diagramInvites.ts`) and `generatePublicId` (`convex/diagrams.ts`) use `Math.random()` instead of `crypto.randomUUID()` / `crypto.getRandomValues()`.

- [ ] **Missing HTTP security headers**: `next.config.ts` defines no `headers()` (no CSP, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, or HSTS).

- [ ] **Prototype & temporary debug code still shipped**
  - `app/(desktop)/desktop/page.tsx` is an unused Electron prototype referencing a non-existent `/desktop/explorer` route.
  - Temporary profiler/debug utilities (`lib/debug-selection.ts`, `lib/debug-profiler.tsx`) remain wired into `DiagramPage` and can be activated by any user via `?debug=1`.
  - `convex/devBilling.ts` (`internalMutation`s, so not client-reachable, but worth removing or restricting before production deploys).

- [ ] **Metadata, assets, CI & repo hygiene**
  - [x] `README.md` rewritten and old planning docs archived under `docs/archive/` *(Completed in `594e107`)*
  - [x] `to-be-deleted/` and `graphify-out/` removed from git *(Completed in `72590a4`)*
  - [ ] `package.json` is still version `0.1.0`.
  - [ ] `public/` still contains starter `next.svg`/`vercel.svg`/`globe.svg`/`file.svg`/`window.svg` and has no OpenGraph / Twitter preview image for `app/layout.tsx`.
  - [ ] No CI pipeline exists (no `.github/` workflows to run tests, typecheck, lint, or builds).
  - [ ] Review whether investor/financial documents in `docs/business/` (`financial-model.xlsx`, `investor-pitch.pptx`) should remain tracked in this repository.

---

## 4. What's Already Solid

- **Tests & TypeScript**: **28 test files / 326 unit tests** pass across parsers, round-tripping, schema search, reporting handoff, subscription rules, user profile sync, SSRF network guard, member permissions, and AI credit economics; `npx tsc --noEmit` passes with 0 errors.
- **AI Chat cost controls**: `lib/ai-credits.ts`, `convex/aiSpend.ts`, and `app/api/ai-chat/route.ts` implement atomic reservation/settlement, per-user rate limiting, body/token ceilings, and a global spend circuit breaker.
- **Transactional billing & sync**: `applySubscriptionEvent` handles out-of-order Clerk billing webhooks transactionally, and `diagrams.update` enforces optimistic locking (`CONFLICT`).
