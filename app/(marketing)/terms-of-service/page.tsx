import type { Metadata } from "next";
import {
  LegalPage,
  LegalSection,
  LegalList,
  LegalPlaceholder,
} from "@/components/marketing-general/legal";

export const metadata: Metadata = {
  title: "Terms of Service",
};

export default function TermsOfServicePage() {
  return (
    <LegalPage title="Terms of Service" lastUpdated="December 27, 2026">
      <p>
        These Terms of Service (&quot;Terms&quot;) govern your use of DBLuna,
        operated by <LegalPlaceholder>[Company Legal Name]</LegalPlaceholder>.
        By creating an account or using DBLuna, you agree to these Terms.
      </p>

      <LegalSection title="1. The service">
        <p>
          DBLuna is a visual database schema design and documentation tool: an
          infinite canvas for designing tables and relationships, a DBML code
          editor kept in two-way sync with the canvas, automatically generated
          documentation, schema import from files and live databases,
          read-only share links, and Luna, an AI assistant that edits your
          diagram from plain-language requests.
        </p>
      </LegalSection>

      <LegalSection title="2. Accounts">
        <p>
          You can use DBLuna&apos;s local browser editor without creating an
          account. You need an account to use Luna AI, subscribe to a paid
          plan, sync diagrams to the cloud, collaborate with invited members,
          or use other cloud-connected features. You&apos;re responsible for keeping your
          account credentials secure and for all activity under your account.
          You must be at least 16 years old to create an account.
        </p>
      </LegalSection>

      <LegalSection title="3. Plans and billing">
        <LegalList
          items={[
            <>
              <strong>Free</strong> lets you create, edit, document, import,
              export, and share diagrams locally in your browser (up to the
              published diagram and table limits) without an account or
              subscription. With a free account you can also use Luna AI with
              your own AI provider API key.
            </>,
            <>
              <strong>Pro</strong> is billed monthly or yearly through Clerk
              Billing. Prices are shown on our{" "}
              <a href="/pricing" className="text-brand underline">
                Pricing page
              </a>
              .
            </>,
            <>
              <strong>Enterprise</strong> is billed under a custom agreement,
              negotiated separately after you contact our sales team.
            </>,
          ]}
        />
        <p>
          <strong>AI credits.</strong> An active Pro subscription includes a
          monthly allowance of Luna AI credits. Credits reset at the start of
          each calendar month (UTC) and unused credits don&apos;t carry over.
          They have no cash value and can&apos;t be transferred, sold, or
          refunded on their own. We may change the allowance with reasonable
          notice, and we may pause AI features for everyone temporarily if
          needed to protect the service.
        </p>
        <p>
          Subscriptions renew automatically until cancelled. If you cancel, you
          keep Pro until the end of the period you&apos;ve paid for. Refunds are
          handled on a case-by-case basis:{" "}
          <LegalPlaceholder>[describe your refund policy]</LegalPlaceholder>.
        </p>
        <p>
          If you&apos;re a consumer in the EU or UK, you can withdraw from a new
          subscription within 14 days of buying it by contacting us. If you
          started using Pro during that time, we may keep an amount
          proportionate to the period you used it.{" "}
          <LegalPlaceholder>
            [Confirm with your lawyer, and check whether Clerk Billing&apos;s
            checkout can collect consent to start immediately.]
          </LegalPlaceholder>
        </p>
      </LegalSection>

      <LegalSection title="4. Your content">
        <p>
          You own the diagrams, schemas, and content you create in DBLuna. By
          default, that content stays local to your browser. If you enable cloud
          sync, you grant us a limited license to store and transmit that
          content solely to provide the sync feature to you. We don&apos;t use
          your diagram content to train any model or share it with third
          parties, except as needed to run the service or when you send it to
          an AI provider through Luna (see our{" "}
          <a href="/privacy-policy" className="text-brand underline">
            Privacy Policy
          </a>
          ).
        </p>
      </LegalSection>

      <LegalSection title="5. Luna AI and your own API keys">
        <p>
          Luna AI can use DBLuna&apos;s included credits (Pro) or an API key you
          add from OpenAI, Anthropic, Google, or OpenRouter. When you use your
          own key:
        </p>
        <LegalList
          items={[
            "You're responsible for the key, for any charges your provider bills you, and for following your provider's terms.",
            "Only use keys you're authorized to use.",
            "We send your requests to the provider on your behalf. We don't control the provider and aren't responsible for its availability, its charges, or how it handles your data.",
            "The key is stored in your browser. We aren't liable for misuse of a key taken from your device or browser.",
            "Don't send content to your provider that you aren't allowed to share with it.",
          ]}
        />
        <p>
          AI output can be wrong or incomplete. Review the changes Luna makes
          before relying on them, especially before using a schema in
          production.
        </p>
      </LegalSection>

      <LegalSection title="6. Database import">
        <p>
          When you import a schema from a live database connection, you confirm
          you&apos;re authorized to access that database. We use the credentials
          you provide only to open a temporary connection and read schema
          metadata; we don&apos;t store them or access your data beyond
          what&apos;s needed to build the diagram.
        </p>
      </LegalSection>

      <LegalSection title="7. Acceptable use">
        <p>You agree not to:</p>
        <LegalList
          items={[
            "Use DBLuna to access databases or systems you're not authorized to access",
            "Attempt to disrupt, overload, or reverse-engineer the service",
            "Use the service to store or transmit unlawful content",
            "Circumvent plan limits, AI credit metering, or paid feature gates",
            "Use Luna AI as a general-purpose AI proxy, or send it automated or high-volume requests",
          ]}
        />
      </LegalSection>

      <LegalSection title="8. Intellectual property">
        <p>
          DBLuna&apos;s software, design, and branding are owned by{" "}
          <LegalPlaceholder>[Company Legal Name]</LegalPlaceholder>. These Terms
          don&apos;t grant you any rights to our trademarks or source code
          beyond what&apos;s needed to use the service as intended.
        </p>
      </LegalSection>

      <LegalSection title="9. Disclaimers">
        <p>
          DBLuna is provided &quot;as is,&quot; without warranties of any kind.
          We don&apos;t guarantee the service will be uninterrupted, error-free,
          or fit for a particular purpose, or that AI-generated suggestions are
          accurate. Nothing in this section limits any
          statutory rights you have as a consumer that can&apos;t be waived
          under applicable law.
        </p>
      </LegalSection>

      <LegalSection title="10. Limitation of liability">
        <p>
          To the extent permitted by law, DBLuna and its operators aren&apos;t
          liable for indirect, incidental, or consequential damages arising from
          your use of the service. This doesn&apos;t limit liability for things
          that can&apos;t legally be limited, such as death, personal injury, or
          fraud.
        </p>
      </LegalSection>

      <LegalSection title="11. Termination">
        <p>
          You can stop using DBLuna and delete your account at any time. We may
          suspend or terminate accounts that violate these Terms.
        </p>
      </LegalSection>

      <LegalSection title="12. Governing law">
        <p>
          These Terms are governed by the laws of{" "}
          <LegalPlaceholder>[Governing Law / Country]</LegalPlaceholder>,
          without regard to conflict-of-law principles. If you&apos;re a
          consumer based in the EU or UK, mandatory consumer-protection laws of
          your country of residence may still apply and take precedence over
          this clause.
        </p>
      </LegalSection>

      <LegalSection title="13. Changes to these Terms">
        <p>
          We may update these Terms from time to time. We&apos;ll update the
          &quot;Last updated&quot; date above and, for material changes, do our
          best to give you reasonable notice.
        </p>
      </LegalSection>

      <LegalSection title="14. Contact">
        <p>
          Questions about these Terms? Reach us at{" "}
          <LegalPlaceholder>[legal@dbluna.com]</LegalPlaceholder> or see our{" "}
          <a href="/contact" className="text-brand underline">
            Contact page
          </a>
          .
        </p>
      </LegalSection>

      <p className="text-xs text-gray-400 dark:text-neutral-600">
        This page is a starting point grounded in how DBLuna&apos;s product
        actually works, not legal advice. Have it reviewed by a qualified
        lawyer, and fill in the{" "}
        <LegalPlaceholder>highlighted placeholders</LegalPlaceholder> with your
        real business details, before relying on it.
      </p>
    </LegalPage>
  );
}
