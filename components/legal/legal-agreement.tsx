"use client";

import { Component, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { useClerk } from "@clerk/nextjs";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { LEGAL_VERSION, isReadableBeforeAgreeing } from "@/lib/legal";

const linkClass = "text-foreground underline underline-offset-3";

/** This sits in the root layout, so a failure here must not take the site down. */
class HideOnError extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    console.warn("[legal] couldn't check the agreement");
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export function LegalAgreement() {
  return (
    <HideOnError>
      <AgreementDialog />
    </HideOnError>
  );
}

/**
 * Asks a signed-in user to agree to the Terms before going on: once after
 * signing up, and again when LEGAL_VERSION changes. It can't be dismissed; the
 * way out is signing out, and local diagrams keep working without an account.
 */
function AgreementDialog() {
  const pathname = usePathname();
  const { isAuthenticated } = useConvexAuth();
  const needsAgreement = useQuery(api.legal.needsAgreement, isAuthenticated ? {} : "skip");
  const agree = useMutation(api.legal.agree);
  const { signOut } = useClerk();

  const [checked, setChecked] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  if (!isAuthenticated || !needsAgreement || isReadableBeforeAgreeing(pathname)) return null;

  const handleAgree = async () => {
    setIsSaving(true);
    setFailed(false);
    try {
      await agree({ version: LEGAL_VERSION }); // the query then closes this
    } catch {
      setFailed(true);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog open>
      <DialogContent
        showCloseButton={false}
        className="rounded-xl p-6 sm:max-w-md"
        onEscapeKeyDown={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle className="text-base">Before you continue</DialogTitle>
          <DialogDescription className="text-sm">
            To use your DBLuna account, please read and agree to our terms.
          </DialogDescription>
        </DialogHeader>

        <label className="flex cursor-pointer items-start gap-3 text-sm">
          <input
            type="checkbox"
            className="accent-foreground mt-0.5 size-4 shrink-0"
            checked={checked}
            onChange={(e) => setChecked(e.target.checked)}
          />
          <span>
            I agree to the{" "}
            <a href="/terms-of-service" target="_blank" className={linkClass}>
              Terms of Service
            </a>{" "}
            and have read the{" "}
            <a href="/privacy-policy" target="_blank" className={linkClass}>
              Privacy Policy
            </a>
            . I&apos;m at least 16 years old.
          </span>
        </label>

        {failed && (
          <p role="alert" className="text-destructive text-sm">
            That didn&apos;t save. Reload the page and try again.
          </p>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => void signOut()} disabled={isSaving}>
            Sign out
          </Button>
          <Button onClick={() => void handleAgree()} disabled={!checked || isSaving}>
            {isSaving ? "Saving…" : "Agree and continue"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
