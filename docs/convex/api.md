# Convex functions and guards

Every public function, the check it runs first, and what it does. As of 16 Nov 2026. "Internal" functions can only be called from other Convex functions, the CLI (`npx convex run`) or the dashboard.

## Guards (`convex/guards.ts`)

| Guard | Passes when |
|---|---|
| `requireSignedIn` | There's a Clerk identity with a `users` row. Throws `ERR_AUTH_REQUIRED` otherwise. |
| `requireSignedInPro` | Signed in and `isPro`. |
| `isPro` / `requirePro` | `hasActivePaidAccess` (`lib/subscription-rules.ts`): a paid plan slug (`pro`, `enterprise`), an active status, and a period end not more than 3 days past. |
| `requireDiagramRole(ctx, id, roles)` | The caller is the diagram's owner (`diagrams.ownerId`) or has a `diagramMembers` row with one of `roles`. |
| `requireDiagramViewer` / `Editor` / `OwnerOrAdmin` | `requireDiagramRole` with any role / owner, admin or editor / owner or admin. |
| `requireProDiagramViewer` | Viewer role, plus the **caller** is Pro (used by version history & cloud AI chat reads). |
| `requireProDiagramEditor` | Editor/admin/owner role, plus the **diagram owner** is Pro. |

## Diagrams (`convex/diagrams.ts`)

| Function | Type | Check | What |
|---|---|---|---|
| `create` | mutation | `requireSignedInPro` | Saves a local diagram to the cloud and records a `promotion` version. |
| `get` | query | Owner or member | The diagram, or `null` (not an error) when the caller has no access, so the page can show its own message. |
| `getAccess` | query | Owner or member | `{ role, ownerIsPro }` or `null`. Drives role- and owner-plan-aware client capabilities on `/d/[id]` and `MyDiagramsDialog`. |
| `getMyRole` | query | None (signed-in) | The caller's role or `null`. For wording in the UI only; gates nothing. |
| `list` | query | Signed in | Id, name and `updatedAt` of the caller's diagrams. |
| `update` | mutation | `requireProDiagramEditor` | Replaces the diagram's name, camera and compressed content. Refuses with `CONFLICT` if `expectedUpdatedAt` is stale, `TOO_LARGE` over 1 MB. May take an `auto` version. |
| `deleteDiagram` | mutation | Owner | Permanent: hides the diagram at once, then `diagramDeletion.eraseDeleted` (also a daily cron) erases it with its contents, versions and chat. |

## Collaboration

| Function | Type | Check | What |
|---|---|---|---|
| `diagramInvites.create` | mutation | Owner or admin, Pro | Invites an email as editor or viewer; 7-day token; at most 5 members. |
| `diagramInvites.revoke` | mutation | Owner or admin | Removes a pending invite. |
| `diagramInvites.listForDiagram` | query | Owner or admin | Pending invites (used ones drop out). |
| `diagramInvites.accept` | mutation | Signed in | Turns a valid token into a `diagramMembers` row. |
| `diagramPresence.heartbeat` | mutation | Viewer | Marks the caller as present. |
| `diagramPresence.listActive` | query | Viewer | Who's here, with name, email and `isSelf`. |
| `diagramPresence.cleanupStale` | internal | | Cron, every 10 minutes. |

## Versions (`convex/diagramVersions.ts`)

| Function | Type | Check | What |
|---|---|---|---|
| `list` | query | `requireProDiagramViewer` | The diagram's versions, newest first. |
| `restore` | mutation | `requireProDiagramEditor` | Writes a version back as the current state. Every existing version is kept. |

`insertVersion` and `maybeAutoSnapshot` are helpers called by `diagrams.create` and `update`. `convex/diagramContents.ts` holds the helpers that read and write content rows, and `convertLegacy` (internal, run by hand).

## Users and AI credits (`convex/users.ts`)

| Function | Type | Check | What |
|---|---|---|---|
| `getMe` | query | Signed in | The caller's `users` row. |
| `getCurrentUserPlan` | query | Signed in | The caller's plan and whether they're Pro. |
| `reserveAiCredit` | mutation | `requireSignedInPro` | Before a turn: rate limit, global ceiling, refills the month if needed, takes credits up front and creates a reservation. Errors: `OUT_OF_CREDITS`, `REQUEST_TOO_LARGE_FOR_BALANCE`, `RATE_LIMITED`, `CAPACITY_REACHED`. |
| `noteAiTurn` | mutation | `requireSignedIn` | Own-key turns: the per-user rate limit only (shared window with `reserveAiCredit`). No credits, no reservation, no global ceiling. Error: `RATE_LIMITED`. |
| `noteDatabaseImport` | mutation | `requireSignedIn` | Counts a live database import against its hourly limit (`DB_IMPORTS_PER_HOUR`, `lib/rate-limits.ts`) before `/api/import-schema` connects anywhere. Error: `RATE_LIMITED`. |
| `noteKeyCheck` | mutation | `requireSignedIn` | Counts an own-key check against its hourly limit (`KEY_CHECKS_PER_HOUR`, `lib/rate-limits.ts`). Error: `RATE_LIMITED`. |
| `settleAiCredits` | mutation | Signed in (deliberately not Pro, so a turn that started before a lapse still settles) | Consumes the reservation and charges the real cost, capped at one turn. |
| `getByClerkIdInternal` | internal | | |
| `createUser`, `updateUser`, `applySubscriptionEvent`, `deleteUser` | internal | | Called by the Clerk webhook. `deleteUser` works in batches and reschedules itself until everything is gone. |

## AI chat history (`convex/aiChatMessages.ts`)

| Function | Type | Check | What |
|---|---|---|---|
| `list` | query | `requireProDiagramViewer` | Messages for a cloud diagram. |
| `append` | mutation | `requireProDiagramEditor` | Adds messages; duplicates by `messageId` are ignored. |

`convex/aiSpend.ts` holds helpers (`assertGlobalCapacity`, `recordSpend`), not functions.

## Plans, setup and test tools

| Function | Type | What |
|---|---|---|
| `plans.seed` | internal | Creates the `free` and `pro` rows. Run once per deployment. |
| `plans.getBySlug`, `plans.getByIdInternal` | internal | |
| `migrations.grandfatherExistingUsersToPro` | internal | Moves every existing user to Pro; was used when the editing gate went live. |
| `devBilling.setSubscription` | internal | Sets a subscription preset on a user by email: for testing Pro, lapsed, grace and failed payment states without Clerk. Dev deployments only. |
| `devBilling.setCredits`, `showUser`, `showSpend` | internal | Set a user's credits; show a user or the month's spend. |

## HTTP (`convex/http.ts`)

`POST /clerk`: the Clerk webhook, verified with `svix` and `CLERK_WEBHOOK_SECRET`. Handles `user.created`, `user.updated`, `user.deleted` and the Billing `subscription.*` / `subscriptionItem.*` events. The decisions about which event wins are in `lib/subscription-rules.ts`.

## Next.js API routes (outside Convex)

| Route | Check | What |
|---|---|---|
| `POST /api/ai-chat` | Clerk `auth()`; credits: Pro via `getCurrentUserPlan`, then `reserveAiCredit`; own key (`ai.mode: "byok"` + `x-dbluna-ai-key` header): `noteAiTurn` | Credits: streams the Gemini reply with the diagram tools, then settles. Own key: streams from the user's provider (OpenAI, Anthropic, Google, OpenRouter) with the same tools; nothing metered. A non-Pro credits request gets `403 AI_KEY_REQUIRED`. |
| `POST /api/ai-chat/verify` | Clerk `auth()`, then `noteKeyCheck` (30 an hour) | Checks an own key against the provider's free metadata endpoint and returns the models it can use. |
| `POST /api/import-schema` | Clerk `auth()`, then Pro via `getCurrentUserPlan` (while `EDITING_GATE_ENABLED`), then `noteDatabaseImport` (20 an hour); in production, `resolvePublicHost` | Connects to a PostgreSQL or SQL Server host and reads its schema. In production only public addresses, pinned to the checked IP. |
