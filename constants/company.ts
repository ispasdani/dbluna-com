/**
 * The operator's details, used by the legal pages, the contact page and the
 * footer. A null shows as a red placeholder on those pages, so it can't be
 * missed before launch. Never put a guess here: these are legal statements.
 */
export interface CompanyDetails {
  /** Registered company name, or your own full name if you operate as a person. */
  legalName: string | null;
  address: string | null;
  /** The country whose law governs the Terms, e.g. "Spain". */
  governingLaw: string | null;
  /** An inbox someone reads. Legal and privacy requests arrive here too. */
  email: string | null;
  /** Shown in the footer. Leave empty to show none. */
  socialLinks: { label: string; href: string }[];
}

export const COMPANY: CompanyDetails = {
  legalName: null,
  address: null,
  governingLaw: null,
  email: null,
  socialLinks: [],
};
