# Free tier and own-key AI manual test plan

Covers [`plans/byok-and-free-tier-plan.md`](../plans/byok-and-free-tier-plan.md): Luna AI with credits or the user's own key, the Settings dialog, the free and Pro split, and the Content-Security-Policy.

## Setup

- Run against the **dev** deployment. `npx convex dev` must be running, or have been run since `users.noteAiTurn` was added; without it, own-key messages and the **Test** button answer "Could not start" / "Could not check the key right now".
- Accounts, all on the dev Clerk instance:
  - **Free A** and **Free B**: two plain accounts.
  - **Pro**: set with `npx convex run devBilling:setSubscription '{"email":"<pro email>","preset":"active"}'`.
  - **Viewer**: invited as a viewer to a cloud diagram owned by **Pro**.
- Keys: a real key for each provider you want to cover (OpenAI, Anthropic, Google, OpenRouter), on an account with a little credit. Use keys you can revoke afterwards. Type them yourself; never paste them into an issue, a screenshot or a chat.
- Use a disposable diagram. Luna edits the canvas.

## Test cases

| ID | Steps | Expected result |
| --- | --- | --- |
| K01 Signed out | Signed out, open a diagram and press **Ask Luna**. Press **Sign in to use Luna**. | The panel shows the sign-in notice instead of the chat. Clerk's sign-in opens; after signing in you're on the same diagram with the panel still open. |
| K02 Free, no key | As **Free A**, open Luna. | A setup card replaces the chat: provider buttons, key field, model field, **Test & start chatting**, and a link to Pro. No credits gauge. |
| K03 Wrong format | In the setup card choose **OpenAI** and paste an Anthropic-shaped key (`sk-ant-…`). | "This looks like an Anthropic key" with a **Switch to Anthropic** button. The submit button stays disabled. |
| K04 Rejected key | Enter a correctly shaped but revoked or made-up key and press **Test & start chatting**. | "OpenAI rejected this API key." Nothing is saved; reopening the panel still shows the setup card. |
| K05 Each provider | For each provider: add a real key with the recommended model, then send "Add a users table with id, email and created_at". | The test passes and the chat opens. The header shows the model badge, not a credits gauge. Luna adds the table to the canvas. |
| K06 OpenRouter model | With an OpenRouter key, in **Settings** change the model to another id from the list, then send a message. Then type a made-up model id. | The listed model answers. The made-up one shows "This model isn't available on your OpenRouter account" with an **AI settings** button. |
| K07 Settings | Open **Settings** from the user menu and from the gear in Luna's header. Add a second provider, switch the active key with its radio, remove one with **Remove**. | Both entries open the same dialog. Keys show masked (`sk-…a1b2`). The active key and model change take effect on the next message. A removed active key sends you back to the setup card. |
| K08 Remember off | Turn off **Remember keys on this device**, reload the page. Turn it back on, add a key, reload. | Off: after reload the key is gone and the setup card returns. On: the key survives the reload. |
| K09 Account separation | With a key saved as **Free A**, sign out and sign in as **Free B** in the same browser. | **Free B** sees the setup card, not **Free A**'s key. Signing back in as **Free A** shows their key again. |
| K10 Remove all | **Settings → Remove all keys from this browser → Remove all**. | Every saved key, for every account, is gone. |
| K11 Pro credits | As **Pro**, open Luna and send a message. | No setup card. The credits gauge shows and goes down after the turn (`npx convex run devBilling:showUser '{"email":"<pro email>"}'`). |
| K12 Pro own key | As **Pro**, add a key in **Settings** (this switches to **My own key**). Send a message. Switch back to **DBLuna credits**. | With the own key: the model badge, and credits don't change after the turn (check `showUser`). Back on credits: the gauge returns. |
| K13 Pro out of credits | `npx convex run devBilling:setCredits '{"email":"<pro email>","credits":0}'`, then open Luna and press **Use your own key**. | "AI allowance used up" with **Use your own key**. With a saved key it switches straight to it; without one it opens the setup card, which **Cancel — keep using credits** closes. |
| K14 Lapsed Pro | `npx convex run devBilling:setSubscription '{"email":"<pro email>","preset":"lapsed"}'` with no key saved, then send a message from an already-open panel. | The route answers `AI_KEY_REQUIRED` and the panel switches to the setup card instead of showing a dead-end error. |
| K15 Viewer | As **Viewer**, open the shared cloud diagram and open Luna. | "View only". No setup card, no composer. |
| K16 Free editor on Pro's diagram | Invite **Free A** as an editor on a **Pro** cloud diagram. As **Free A**, use Luna with their own key and press **New chat**. | Luna edits the diagram. No error popup on **New chat**; chat history isn't synced to the cloud for a non-Pro user. |
| K17 Free tier | As **Free A**: open **DBML Docs**; import a CSV and a SQL script; open **Import → PostgreSQL** and **Import → BACPAC**. | Docs and the local imports work with no Pro prompt. PostgreSQL and BACPAC show the Pro tag in the menu, an upgrade toast, and the "…import is on Pro" panel inside the dialog. |
| K18 Key never logged | After K04 and K06, read the dev server output (and Vercel logs on a deployed preview). | Failed own-key requests log one line: `provider=… model=… status=… code=…`. No key, no headers, no message content. |
| K19 CSP | On a production build (`npm run build`, then the `dbluna-prod` launch config, or a Vercel preview), load `/`, `/pricing`, `/d`, sign in, open the pricing checkout, and use Luna. Watch the console. | No "Refused to…" or "violates the following Content Security Policy" messages. Clerk sign-in, its bot check and Stripe checkout load. |

## Record the run

Record the commit or deployment, browser, accounts used (not their emails in shared notes), and Pass, Fail or Blocked for each ID. For failures, write down the observed result and the smallest reproduction. Revoke the provider keys used for testing afterwards.

Already checked automatically or in the browser, signed out: routing between credits and own key, key format checks, error classification and logging (unit tests); keys never leave the settings store (isolation test); both AI routes return 401 when signed out; the CSP is sent on every page, scripts carry the nonce, and an injected `onerror` handler is blocked in a production build; the free-tier Import menu, import dialog gate, DBML Docs and pricing page render as described in K17.
