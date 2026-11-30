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
    note: `Start designing right away in your browser with up to ${FREE_MAX_DIAGRAMS} local diagrams and ${FREE_MAX_TABLES_PER_DIAGRAM} tables each. Create an account and upgrade for cloud sync, team collaboration, database imports, DBML Docs, and Luna AI.`,
    ctaText: "Open editor",
    ctaLink: "/d",
    features: [
      "No account required — saved locally in your browser",
      `Up to ${FREE_MAX_DIAGRAMS} diagrams, ${FREE_MAX_TABLES_PER_DIAGRAM} tables each`,
      "Full visual canvas & two-way DBML code editor",
      "Sticky notes, areas, schema linter & starter templates",
      "SQL, DBML, JSON & SVG export",
      "Read-only share links",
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
      "Auto-generated DBML Docs site & Reporting Handoff",
      "Import from PostgreSQL, SQL Server, BACPAC, CSV & SQL",
      "Luna AI schema assistant (monthly credit allowance)",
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
      { title: TierName.TIER_1, value: "No (local browser)" },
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
    title: "PostgreSQL, SQL Server, BACPAC & SQL import",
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
    title: "Auto-generated DBML Docs & Reporting Handoff",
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
    title: "Luna AI schema assistant",
    tiers: [
      {
        title: TierName.TIER_1,
        value: <CloseIcon className="mx-auto size-5 text-gray-600" />,
      },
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
