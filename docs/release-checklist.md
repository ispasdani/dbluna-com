# DBLuna Release Readiness Checklist

Audit date: 2026-12-01  
Last updated against `main` (`b067eeb` + pre-release fixes)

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
  - Legal pages (`privacy-policy`, `terms-of-service`, `cookie-policy`): contain unfilled `[Company Legal Name]`, `[Registered Business Address]`, `[describe your refund policy]`, `[Governing Law / Country]`, `[Hosting provider, e.g. Vercel]`, `[privacy@dbluna.com]`, `[legal@dbluna.com]`, plus visible draft disclaimers. *(Note: Google Gemini API sub-processor disclosure and Clerk session cookie wording have now been updated.)*
  - FAQ CTAs (`components/marketing-sections/faq.tsx`): `"Read Docs"` has no `href` or `onClick` (dead button), and `"Contact Us"` points to `mailto:support@example.com`.

- [ ] **Production environment & billing not yet provisioned or E2E-verified**
  - `.env.local` is configured entirely for dev/test Clerk and dev Convex (`lovable-cormorant-818.convex.cloud`).
  - As tracked in `docs/archive/status-notes/things left to do.md` and `docs/final-state.md`, production Clerk Billing/Stripe, production `plans:seed`, cloud sync, and version history have not yet been manually verified end-to-end.
  - `components/marketing-sections/pricing.tsx` imports `CheckoutButton` from `@clerk/nextjs/experimental`, and `getProPlanId` (`lib/billing/pro-plan.ts`) requires `CLERK_SECRET_KEY` at build time (otherwise the Pro CTA silently degrades to a `/contact` link).

---

- [ ] **Free tier and own-key AI (branch `feat/byok-ai-providers`, 27 Dec 2026) not yet verified signed in**
  - Built and unit-tested: own-key Luna for OpenAI, Anthropic, Google and OpenRouter, the Settings dialog, free DBML Docs and local imports, the nonce Content-Security-Policy, and the updated legal pages. Plan: [`plans/byok-and-free-tier-plan.md`](plans/byok-and-free-tier-plan.md).
  - Run [`testing/byok-manual-test-plan.md`](testing/byok-manual-test-plan.md) (K01–K19) with real provider keys and Free, Pro and Viewer accounts.
  - Legal: the new placeholders on the legal pages (refund policy, EU/UK withdrawal and Clerk checkout consent, the Gemini paid-tier statement) need real answers and a lawyer's review, on top of the company details listed above.
  - Before the first production deploy:
    1. Confirm the production `GOOGLE_GENERATIVE_AI_API_KEY` is on Google's paid tier, then replace that placeholder in the privacy policy.
    2. Deploy `convex/` to production so `users.noteAiTurn` exists.
    3. Deploy once with `CSP_REPORT_ONLY=true`, use the site signed in (sign-in, checkout, Luna, cloud sync), check the browser console for CSP reports, then remove the variable. Keep `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `NEXT_PUBLIC_CONVEX_URL` set at build time: the policy allows only those hosts.
    4. Find out whether Clerk Billing collects VAT/sales tax for us; if not, decide on Stripe Tax or a merchant of record before taking EU payments.
    5. Read each provider's current terms on using customer keys in a third-party tool (OpenAI, Anthropic, Google, OpenRouter) and note the date.
    6. In the production Clerk instance, turn on bot protection for sign-up and require a verified email. Free accounts can use Luna on their own key and test keys (30 an hour per account), so mass-created accounts are the way around those limits; invites also rely on the signed-in email being verified.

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

- [x] **Out-of-order Clerk billing webhooks & soft-deleted diagram guards**
  - `convex/http.ts` (`applyPlanUpdate`) now returns `503` when `applySubscriptionEvent` reports `"no-user"`, allowing Clerk/Svix to retry if `subscription.*` / `subscriptionItem.*` arrives before `user.created` commits.
  - Enforced `diagram.isDeleted` in `requireDiagramRole` (`convex/guards.ts`), `diagrams.getMyRole` (`convex/diagrams.ts`), and `diagramInvites.accept` (`convex/diagramInvites.ts`) so soft-deleted diagrams cannot be mutated or joined.

- [x] **Navigation, account billing portal, marketing copy & pricing fixes**
  - Updated `constants/pricing.tsx`, `constants/faq.ts`, and `app/(marketing)/terms-of-service/page.tsx` for the no-login local Free tier (`5` diagrams, `20` tables, full local visual canvas + exports + share links) and removed unimplemented `Export to PDF`, `AI credits purchase`, and `Workspaces` claims.
  - Updated `components/marketing-sections/pricing.tsx` to show accurate `"Save 17%"` (`$100`/yr vs `$10`/mo) and render `/month` vs `/year` instead of `/seat`.
  - Updated `components/marketing-general/footer.tsx` so `"Sign In"` opens Clerk's sign-in modal when signed out (and shows `"Open Editor"` when signed in) instead of navigating anonymously to `/d`.
  - Updated `components/diagram-sections/top-navbar/user-menu.tsx` so Pro users' `"Manage plan"` opens Clerk's `UserProfile` billing view (`<UserButton.Action open="billing" />`) instead of linking to `/pricing`.
  - Removed stale `"simulate queries"` copy in `components/marketing-sections/hero.tsx`, updated `app/(marketing)/pricing/page.tsx` meta description, and removed duplicated `| DBLuna` suffixes across `pricing`, `blog`, `contact`, `privacy-policy`, `terms-of-service`, and `cookie-policy` `<title>` metadata.

- [x] **React Rules-of-Hooks violation & ESLint failures**
  - Fixed `components/marketing-sections/how-it-works/skeletons.tsx` by extracting `ScrollingDeployCard` so `useTransform` is no longer called inside `.map(...)`.
  - Resolved all 98 repo-wide ESLint errors & warnings (`0 errors, 0 warnings` on `npm run lint`), including `react-hooks/set-state-in-effect` in `CodeEditor`, `PlatformPaletteProvider`, and `RelationshipDiagram`, strict AST typing in `dsl-parser.ts` / `docs-markdown.ts` / docs views, and JSX entity escaping across marketing & legal pages.

---

## 3. Medium-Priority Security, Operational & Hygiene Items

- [x] **Non-cryptographic tokens**: Replaced `Math.random()` in `generateToken` (`convex/diagramInvites.ts`) and `generatePublicId` (`convex/diagrams.ts`) with `crypto.randomUUID()`.

- [x] **Missing HTTP security headers**: Added `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Permissions-Policy: camera=(), microphone=(), geolocation=()` in `next.config.ts`.

- [x] **Prototype & temporary debug code removed**
  - Removed unused `app/(desktop)/desktop/page.tsx` prototype route.
  - Deleted `lib/debug-selection.ts` and `lib/debug-profiler.tsx` and disconnected all `?debug=1` profiler/logging hooks across `DiagramPage`, `CanvasStage`, `TableNode`, `TablesPanel`, `TopNavbar`, `TabLauncherBar`, `useCloudReconciliation`, and `useCanvasStore`.
  - Verified `convex/devBilling.ts` exposes only `internalMutation`/`internalQuery` functions (unreachable from any client).

- [x] **Metadata, assets, CI & repo hygiene**
  - [x] `README.md` rewritten and old planning docs archived under `docs/archive/` *(Completed in `594e107`)*
  - [x] `to-be-deleted/` and `graphify-out/` removed from git *(Completed in `72590a4`)*
  - [x] `package.json` bumped to version `1.0.0` and added `npm run typecheck` (`next typegen && tsc --noEmit`).
  - [x] Removed unused starter SVGs (`next.svg`, `vercel.svg`, `globe.svg`, `file.svg`, `window.svg`) from `public/` and added branded 1200×630 OpenGraph & Twitter preview image routes (`app/opengraph-image.tsx` & `app/twitter-image.tsx`) plus `app/layout.tsx` social metadata.
  - [x] Added GitHub Actions CI workflow (`.github/workflows/ci.yml`) running `npm run typecheck`, `npm run lint`, and `npm test` on pushes and PRs to `main`.
  - [x] Reviewed `docs/business/` (`financial-model.xlsx`, `investor-pitch.pptx`) — intentionally kept tracked in private repository for now.

- [x] **Fixes from the 31 Dec 2026 review**
  - Deleting a cloud diagram, or making it local-only, now erases its contents, versions and chat (`convex/diagramDeletion.ts`) instead of only hiding it. "Make local-only" refuses if this device doesn't hold the newest cloud version.
  - Live imports read the real primary key on SQL Server (it was the clustered index), keep multi-column foreign keys whole, and find PostgreSQL keys with a read-only login.
  - Unknown addresses show the 404 page instead of redirecting to sign-in. `ws` is overridden to a patched version until Convex updates its own.

- [ ] **Run one live import from a real PostgreSQL and a real SQL Server.** The new queries have only been type-checked, not run. Include a multi-column foreign key and, on SQL Server, a table clustered on something other than its primary key.
- [ ] **Choose an error-monitoring service.** Nothing reports browser or server errors today. It needs an account, a CSP entry (`lib/csp.ts`) and a line in the privacy policy.

---

## 4. What's Already Solid

- **Tests & TypeScript**: **29 test files / 342 unit tests** pass across parsers, round-tripping, schema search, reporting handoff, subscription rules, user profile sync, SSRF network guard, diagram capabilities, member permissions, and AI credit economics; `npx tsc --noEmit` passes with 0 errors.
- **AI Chat cost controls**: `lib/ai-credits.ts`, `convex/aiSpend.ts`, and `app/api/ai-chat/route.ts` implement atomic reservation/settlement, per-user rate limiting, body/token ceilings, and a global spend circuit breaker.
- **Transactional billing & sync**: `applySubscriptionEvent` handles out-of-order Clerk billing webhooks transactionally (with `503` retry before user creation), and `diagrams.update` enforces optimistic locking (`CONFLICT`).
