import { DivideX } from "@/components/marketing-general/divideX";
import { Pricing } from "@/components/marketing-sections/pricing";
import { PricingCompareTable } from "@/components/marketing-sections/pricing-compare-table";
import { FAQs } from "@/components/marketing-sections/faq";
import { getProPlanId } from "@/lib/billing/pro-plan";

export const metadata = {
  title: "Pricing",
  description:
    "Simple, transparent pricing. Design locally for free with the full visual canvas and DBML editor, and upgrade to Pro for unlimited schemas, cloud sync, collaboration, database imports, and Luna AI.",
};

export default async function PricingPage() {
  // Resolved here rather than read from an env var, so the plan is identified
  // by the same "pro" slug the webhook and the Convex guards use.
  const proPlanId = await getProPlanId();

  return (
    <main>
      <DivideX />
      <Pricing proPlanId={proPlanId} />
      <DivideX />
      <PricingCompareTable />
      <DivideX />
      <div id="faq">
        <FAQs />
      </div>
      <DivideX />
    </main>
  );
}
