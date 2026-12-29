import type { Metadata } from "next";
import { Container } from "@/components/marketing-general/container";
import { SectionHeading } from "@/components/marketing-general/section-heading";
import { SubHeading } from "@/components/marketing-general/subHeading";
import { CompanyEmail } from "@/components/marketing-general/legal";

export const metadata: Metadata = {
  title: "Contact",
};

export default function ContactPage() {
  return (
    <Container className="border-divide border-x px-4 py-16 md:px-8">
      <div className="mx-auto flex max-w-2xl flex-col items-center text-center">
        <SectionHeading className="lg:text-5xl">Get in touch</SectionHeading>
        <SubHeading as="p" className="mt-6 max-w-lg">
          Questions about DBLuna, a Pro or Enterprise plan, or something else?
          We&apos;d like to hear from you.
        </SubHeading>

        <p className="mt-12 text-sm">
          <CompanyEmail />
        </p>
      </div>
    </Container>
  );
}
