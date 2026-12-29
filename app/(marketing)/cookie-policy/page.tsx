import type { Metadata } from "next";
import {
  LegalPage,
  LegalSection,
  LegalPlaceholder,
} from "@/components/marketing-general/legal";

export const metadata: Metadata = {
  title: "Cookie Policy",
};

export default function CookiePolicyPage() {
  return (
    <LegalPage title="Cookie Policy" lastUpdated="December 27, 2026">
      <p>
        This page explains what cookies and similar technologies DBLuna actually
        uses. We&apos;ve kept this short on purpose: DBLuna uses far fewer cookies
        than most sites.
      </p>

      <LegalSection title="1. Strictly necessary authentication cookies">
        <p>
          dbluna.com uses our authentication provider (Clerk) to manage sign-in
          sessions. There&apos;s no analytics, advertising, or tracking script running
          here.
        </p>
      </LegalSection>

      <LegalSection title="2. How session cookies work">
        <p>
          When you sign in, Clerk sets strictly necessary session cookies so you
          stay logged in as you move around the app. These cookies are strictly
          necessary for the service to work and don&apos;t require consent under
          EU/UK cookie law, though we&apos;re disclosing them here for
          transparency. They&apos;re not used for advertising or tracking you across
          other sites.
        </p>
      </LegalSection>

      <LegalSection title="3. Local storage for your diagrams">
        <p>
          Your diagrams are stored in your browser&apos;s local storage (IndexedDB),
          not in a cookie. This is what lets DBLuna work offline and load your
          diagrams instantly. It stays on your device unless you opt in to cloud
          sync.
        </p>
        <p>
          If you add an AI provider API key for Luna AI, it&apos;s saved in a
          separate part of your browser&apos;s storage, so it&apos;s ready next
          time. It&apos;s only saved because you asked for it, it&apos;s
          strictly necessary for that feature, and it&apos;s sent only with your
          own Luna requests. You can turn off &ldquo;Remember keys on this
          device&rdquo; or remove your keys at any time in Settings.
        </p>
      </LegalSection>

      <LegalSection title="4. No analytics or marketing cookies, today">
        <p>
          We don&apos;t currently use Google Analytics, advertising pixels, or any
          third-party tracker. If that changes in the future, we&apos;ll update this
          page and add a cookie consent banner before any non-essential cookie
          is set.
        </p>
      </LegalSection>

      <LegalSection title="5. Managing cookies">
        <p>
          You can clear or block cookies through your browser settings. Since
          the only cookies we use are strictly necessary authentication cookies,
          blocking them will simply prevent you from signing in.
        </p>
      </LegalSection>

      <LegalSection title="6. Contact">
        <p>
          Questions about this policy? Reach us at{" "}
          <LegalPlaceholder>[privacy@dbluna.com]</LegalPlaceholder>.
        </p>
      </LegalSection>

      <p className="text-xs text-gray-400 dark:text-neutral-600">
        This page reflects the codebase as audited on the &ldquo;Last updated&rdquo; date
        above, not legal advice. Re-check it whenever you add a new script, SDK,
        or tracker, and fill in the{" "}
        <LegalPlaceholder>highlighted placeholder</LegalPlaceholder> with your
        real contact details.
      </p>
    </LegalPage>
  );
}
