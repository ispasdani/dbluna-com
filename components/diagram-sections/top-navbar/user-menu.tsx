"use client";

import { SignInButton, SignedIn, SignedOut, UserButton } from "@clerk/nextjs";
import { useConvexAuth, useQuery } from "convex/react";
import { CreditCard, Settings, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import { SettingsDialog } from "@/components/settings/settings-dialog";
import { useSettingsDialogStore } from "@/store/useSettingsDialogStore";

// Clerk renders its popover in a portal on <body>, which is exactly where
// themeProviders/platformPaletteProvider sets data-palette — so pointing
// Clerk's variables at our tokens keeps the menu in step with whichever
// palette is active, including the dark ones (dracula, tokio-night).
// Deliberately only the plain-colour variables: colorPrimary/colorNeutral are
// scale-generating, and Clerk can't derive a shade ramp from a var().
const appearance = {
  variables: {
    colorBackground: "var(--popover)",
    colorForeground: "var(--popover-foreground)",
    colorMutedForeground: "var(--muted-foreground)",
    colorInput: "var(--input)",
    colorInputForeground: "var(--foreground)",
    borderRadius: "var(--radius)",
  },
  elements: {
    // Matches the 7x7 avatars in presence-avatars.tsx sitting beside it.
    avatarBox: "h-7 w-7",
  },
};

export function UserMenu() {
  const { isAuthenticated } = useConvexAuth();
  // Skip Convex completely for anonymous local visitors so 0 queries run while signed out.
  const plan = useQuery(api.users.getCurrentUserPlan, isAuthenticated ? {} : "skip");
  const isPro = plan?.isPro ?? false;

  return (
    <>
      <SignedIn>
        <UserButton appearance={appearance} userProfileProps={{ appearance }}>
          <UserButton.MenuItems>
            <UserButton.Action
              label="Settings"
              labelIcon={<Settings className="w-4 h-4" />}
              onClick={() => useSettingsDialogStore.getState().open()}
            />
            {isPro ? (
              <UserButton.Action
                label="Manage plan"
                labelIcon={<CreditCard className="w-4 h-4" />}
                open="billing"
              />
            ) : (
              <UserButton.Link
                label="Upgrade to Pro"
                href="/pricing"
                labelIcon={<Sparkles className="w-4 h-4" />}
              />
            )}
          </UserButton.MenuItems>
        </UserButton>
      </SignedIn>
      <SignedOut>
        {/* Shown on /d/[id] for anonymous Free-tier visitors so they can sign in
            or create an account without leaving their local diagram. Modal
            rather than a link to /sign-in, since no standalone sign-in page exists. */}
        <SignInButton mode="modal">
          <Button size="sm" variant="outline" className="cursor-pointer">
            Sign in
          </Button>
        </SignInButton>
      </SignedOut>
      {/* Opened from the menu above and from the gear in Luna's panel. */}
      <SettingsDialog />
    </>
  );
}
