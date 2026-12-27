import { CheckIcon } from "@/components/uiJsxAssets/check-icon";
import { CloseIcon } from "@/components/uiJsxAssets/close-icon";
import { FREE_MAX_TABLES_PER_DIAGRAM, FREE_MAX_DIAGRAMS } from "@/lib/plan-limits";

export enum TierName {
  TIER_1 = "Free",
  TIER_2 = "Pro",
  TIER_3 = "Enterprise",
}

export const tiers = [
  {
    title: TierName.TIER_1,
    subtitle: "Instant local editor — no sign-up required",
    monthly: 0,
    yearly: 0,
    note: `Start designing right away in your browser with up to ${FREE_MAX_DIAGRAMS} local diagrams and ${FREE_MAX_TABLES_PER_DIAGRAM} tables each. Sign in to use Luna AI with your own key, or upgrade for cloud sync, team collaboration, live database imports, and included AI credits.`,
    ctaText: "Open editor",
    ctaLink: "/d",
    features: [
      "No account required — saved locally in your browser",
      `Up to ${FREE_MAX_DIAGRAMS} diagrams, ${FREE_MAX_TABLES_PER_DIAGRAM} tables each`,
      "Full visual canvas & two-way DBML code editor",
      "Sticky notes, areas, schema linter & starter templates",
      "DBML Docs & Reporting Handoff",
      "Import SQL scripts, CSV & JSON; export SQL, DBML, JSON & SVG",
      "Read-only share links",
      "Luna AI with your own OpenAI, Anthropic, Google or OpenRouter key",
      "Community support",
    ],
  },
  {
    title: TierName.TIER_2,
    subtitle: "For production schemas & teams",
    monthly: 10,
    yearly: 100,
    ctaText: "Get started",
    ctaCheckout: true,
    ctaLink: "/contact",
    features: [
      "Everything in Free, with unlimited diagrams & tables",
      "Cloud sync & backup across devices",
      "Live collaboration for up to 5 members (Admin, Editor, Viewer)",
      "Automatic & named version history with restore",
      "Import from live PostgreSQL & SQL Server databases and BACPAC files",
      "Luna AI with included monthly credits (or your own key)",
      "Priority support",
    ],
    featured: true,
  },
  {
    title: TierName.TIER_3,
    subtitle: "For organizations at scale",
    monthly: null,
    yearly: null,
    note: "Custom pricing based on your team's size and contract terms.",
    ctaText: "Contact sales",
    ctaLink: "/contact",
    features: [
      "Everything in Pro",
      "Unlimited team members",
      "Custom features built to order",
      "Dedicated account manager",
      "SLA & premium support",
    ],
  },
];

export const pricingTable = [
  {
    title: "Account required",
    tiers: [
      { title: TierName.TIER_1, value: "No (yes for Luna AI)" },
      { title: TierName.TIER_2, value: "Yes" },
      { title: TierName.TIER_3, value: "Yes" },
    ],
  },
  {
    title: "Diagrams",
    tiers: [
      { title: TierName.TIER_1, value: `Up to ${FREE_MAX_DIAGRAMS}` },
      { title: TierName.TIER_2, value: "Unlimited" },
      { title: TierName.TIER_3, value: "Unlimited" },
    ],
  },
  {
    title: "Tables per diagram",
    tiers: [
      { title: TierName.TIER_1, value: String(FREE_MAX_TABLES_PER_DIAGRAM) },
      { title: TierName.TIER_2, value: "Unlimited" },
      { title: TierName.TIER_3, value: "Unlimited" },
    ],
  },
  {
    title: "Visual canvas & two-way DBML editor",
    tiers: [
      {
        title: TierName.TIER_1,
        value: <CheckIcon className="mx-auto size-5 text-gray-600" />,
      },
      {
        title: TierName.TIER_2,
        value: <CheckIcon className="mx-auto size-5 text-gray-600" />,
      },
      {
        title: TierName.TIER_3,
        value: <CheckIcon className="mx-auto size-5 text-gray-600" />,
      },
    ],
  },
  {
    title: "Areas, sticky notes, linter & templates",
    tiers: [
      {
        title: TierName.TIER_1,
        value: <CheckIcon className="mx-auto size-5 text-gray-600" />,
      },
      {
        title: TierName.TIER_2,
        value: <CheckIcon className="mx-auto size-5 text-gray-600" />,
      },
      {
        title: TierName.TIER_3,
        value: <CheckIcon className="mx-auto size-5 text-gray-600" />,
      },
    ],
  },
  {
    title: "SQL, DBML, JSON & SVG export",
    tiers: [
      {
        title: TierName.TIER_1,
        value: <CheckIcon className="mx-auto size-5 text-gray-600" />,
      },
      {
        title: TierName.TIER_2,
        value: <CheckIcon className="mx-auto size-5 text-gray-600" />,
      },
      {
        title: TierName.TIER_3,
        value: <CheckIcon className="mx-auto size-5 text-gray-600" />,
      },
    ],
  },
  {
    title: "Read-only share links",
    tiers: [
      {
        title: TierName.TIER_1,
        value: <CheckIcon className="mx-auto size-5 text-gray-600" />,
      },
      {
        title: TierName.TIER_2,
        value: <CheckIcon className="mx-auto size-5 text-gray-600" />,
      },
      {
        title: TierName.TIER_3,
        value: <CheckIcon className="mx-auto size-5 text-gray-600" />,
      },
    ],
  },
  {
    title: "Cloud sync & cross-device backup",
    tiers: [
      {
        title: TierName.TIER_1,
        value: <CloseIcon className="mx-auto size-5 text-gray-600" />,
      },
      {
        title: TierName.TIER_2,
        value: <CheckIcon className="mx-auto size-5 text-gray-600" />,
      },
      {
        title: TierName.TIER_3,
        value: <CheckIcon className="mx-auto size-5 text-gray-600" />,
      },
    ],
  },
  {
    title: "Team collaboration & roles",
    tiers: [
      { title: TierName.TIER_1, value: "—" },
      { title: TierName.TIER_2, value: "Up to 5 members" },
      { title: TierName.TIER_3, value: "Unlimited" },
    ],
  },
  {
    title: "Version history & restore",
    tiers: [
      {
        title: TierName.TIER_1,
        value: <CloseIcon className="mx-auto size-5 text-gray-600" />,
      },
      {
        title: TierName.TIER_2,
        value: <CheckIcon className="mx-auto size-5 text-gray-600" />,
      },
      {
        title: TierName.TIER_3,
        value: <CheckIcon className="mx-auto size-5 text-gray-600" />,
      },
    ],
  },
  {
    title: "SQL script, CSV & JSON import",
    tiers: [
      { title: TierName.TIER_1, value: <CheckIcon className="mx-auto size-5 text-gray-600" /> },
      { title: TierName.TIER_2, value: <CheckIcon className="mx-auto size-5 text-gray-600" /> },
      { title: TierName.TIER_3, value: <CheckIcon className="mx-auto size-5 text-gray-600" /> },
    ],
  },
  {
    title: "Live PostgreSQL & SQL Server, and BACPAC import",
    tiers: [
      { title: TierName.TIER_1, value: <CloseIcon className="mx-auto size-5 text-gray-600" /> },
      { title: TierName.TIER_2, value: <CheckIcon className="mx-auto size-5 text-gray-600" /> },
      { title: TierName.TIER_3, value: <CheckIcon className="mx-auto size-5 text-gray-600" /> },
    ],
  },
  {
    title: "Auto-generated DBML Docs & Reporting Handoff",
    tiers: [
      { title: TierName.TIER_1, value: <CheckIcon className="mx-auto size-5 text-gray-600" /> },
      { title: TierName.TIER_2, value: <CheckIcon className="mx-auto size-5 text-gray-600" /> },
      { title: TierName.TIER_3, value: <CheckIcon className="mx-auto size-5 text-gray-600" /> },
    ],
  },
  {
    title: "Luna AI with your own key",
    tiers: [
      { title: TierName.TIER_1, value: <CheckIcon className="mx-auto size-5 text-gray-600" /> },
      { title: TierName.TIER_2, value: <CheckIcon className="mx-auto size-5 text-gray-600" /> },
      { title: TierName.TIER_3, value: <CheckIcon className="mx-auto size-5 text-gray-600" /> },
    ],
  },
  {
    title: "Included Luna AI credits",
    tiers: [
      { title: TierName.TIER_1, value: <CloseIcon className="mx-auto size-5 text-gray-600" /> },
      { title: TierName.TIER_2, value: "Monthly allowance" },
      { title: TierName.TIER_3, value: "Custom allowance" },
    ],
  },
  {
    title: "SSO, API access & audit logs",
    tiers: [
      {
        title: TierName.TIER_1,
        value: <CloseIcon className="mx-auto size-5 text-gray-600" />,
      },
      {
        title: TierName.TIER_2,
        value: <CloseIcon className="mx-auto size-5 text-gray-600" />,
      },
      {
        title: TierName.TIER_3,
        value: <CheckIcon className="mx-auto size-5 text-gray-600" />,
      },
    ],
  },
  {
    title: "Support",
    tiers: [
      { title: TierName.TIER_1, value: "Community" },
      { title: TierName.TIER_2, value: "Priority" },
      { title: TierName.TIER_3, value: "Dedicated + SLA" },
    ],
  },
];
