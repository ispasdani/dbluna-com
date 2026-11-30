"use client";

import { useEffect } from "react";
import Link from "next/link";
import { SignInButton, useAuth } from "@clerk/nextjs";
import { Eye, Lock, LogIn, Sparkles, X } from "lucide-react";
import {
  useUpgradeToastStore,
  type UpgradePromptReason,
} from "@/store/useUpgradeToastStore";
import { useCapabilities } from "@/components/diagram-general/capabilities-context";
import {
  FREE_MAX_DIAGRAMS,
  FREE_MAX_TABLES_PER_DIAGRAM,
} from "@/lib/plan-limits";

const AUTO_DISMISS_MS = 5000;

function upgradeSubtitleFor(reason: UpgradePromptReason, ownerLapsed: boolean): string {
  if (ownerLapsed) {
    return "Your Pro subscription has ended — renew Pro to keep editing cloud diagrams.";
  }
  switch (reason) {
    case "table-cap":
      return `Free includes up to ${FREE_MAX_TABLES_PER_DIAGRAM} tables per diagram. Go Pro for unlimited tables and diagrams.`;
    case "diagram-cap":
      return `Free includes up to ${FREE_MAX_DIAGRAMS} local diagrams. Go Pro for unlimited diagrams and cloud sync.`;
    case "cloud-sync":
      return "Back up diagrams to the cloud, open them on any device, and keep them safe if browser data is cleared.";
    case "collaboration":
      return "Sync diagrams to the cloud and invite up to 5 teammates with Admin, Editor, or Viewer roles.";
    case "history":
      return "Save named checkpoints and automatic snapshots with one-click non-destructive restore.";
    case "docs":
      return "Generate a searchable documentation site from your schema and export Markdown or Reporting Handoff HTML.";
    case "import":
      return "Import schemas from live PostgreSQL or SQL Server databases, BACPAC archives, SQL scripts, CSV, or JSON.";
    case "ai-chat":
      return "Ask Luna AI to design, refactor, and connect tables directly on your canvas.";
    default:
      return "Unlock unlimited tables & diagrams, cloud sync, collaboration, version history, DBML Docs, imports, and Luna AI.";
  }
}

export function UpgradeToast() {
  const visible = useUpgradeToastStore((s) => s.visible);
  const reason = useUpgradeToastStore((s) => s.reason);
  const nonce = useUpgradeToastStore((s) => s.nonce);
  const dismiss = useUpgradeToastStore((s) => s.dismiss);
  const { isSignedIn } = useAuth();
  const { readOnlyReason, diagramRole } = useCapabilities();

  // Restarts on every `nonce` bump, so repeated blocked attempts keep the
  // toast alive instead of letting an in-flight timer cut it short.
  useEffect(() => {
    if (!visible) return;
    const t = setTimeout(dismiss, AUTO_DISMISS_MS);
    return () => clearTimeout(t);
  }, [visible, nonce, dismiss]);

  if (!visible) return null;

  const isSignInForCloud = readOnlyReason === "sign-in-required";
  const isViewerBlocked = readOnlyReason === "viewer-role";
  const isCollaboratorOnLapsedOwner =
    readOnlyReason === "owner-plan-lapsed" && diagramRole !== "owner";
  const showUpgradeCta =
    !isSignInForCloud && !isViewerBlocked && !isCollaboratorOnLapsedOwner;

  const title = isSignInForCloud
    ? "Sign in to edit this cloud diagram"
    : isViewerBlocked
      ? "View-only access"
      : isCollaboratorOnLapsedOwner
        ? "Editing unavailable"
        : isSignedIn
          ? "Upgrade to Pro to unlock this"
          : "Create an account & upgrade to Pro";

  const subtitle = isSignInForCloud
    ? "This diagram is linked to the cloud. Sign in with your account to sync live changes or edit."
    : isViewerBlocked
      ? "You were invited as a viewer on this diagram. Ask the owner or an admin for editor access."
      : isCollaboratorOnLapsedOwner
        ? "Editing is paused because the diagram owner's Pro subscription is inactive."
        : upgradeSubtitleFor(reason, readOnlyReason === "owner-plan-lapsed");

  const Icon = isSignInForCloud
    ? LogIn
    : isViewerBlocked
      ? Eye
      : isCollaboratorOnLapsedOwner
        ? Lock
        : Sparkles;

  return (
    <div
      role="status"
      className="fixed bottom-6 left-1/2 z-[200] -translate-x-1/2 animate-in fade-in slide-in-from-bottom-4 duration-300"
    >
      <div className="relative overflow-hidden rounded-xl border border-white/10 bg-neutral-950/95 px-5 py-4 shadow-[0_0_50px_-10px_rgba(168,85,247,0.7)] backdrop-blur">
        <div className="pointer-events-none absolute inset-0 rounded-xl bg-[conic-gradient(from_0deg,rgba(168,85,247,0.55),rgba(56,189,248,0.55),rgba(236,72,153,0.55),rgba(168,85,247,0.55))] opacity-40 blur-md animate-spin [animation-duration:6s]" />

        <div className="relative flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-fuchsia-500 via-purple-500 to-sky-400 shadow-lg shadow-purple-500/40">
            <Icon className="h-4 w-4 text-white" />
          </div>

          <div className="pr-1 max-w-md">
            <p className="text-sm font-medium text-white">{title}</p>
            <p className="text-xs text-white/60">{subtitle}</p>
          </div>

          {isSignInForCloud && (
            <SignInButton mode="modal">
              <button
                type="button"
                onClick={dismiss}
                className="ml-2 shrink-0 cursor-pointer rounded-lg bg-gradient-to-r from-fuchsia-500 to-sky-400 px-3 py-1.5 text-xs font-semibold text-white transition-transform hover:scale-105"
              >
                Sign in
              </button>
            </SignInButton>
          )}

          {showUpgradeCta && (
            <Link
              href="/pricing"
              className="ml-2 shrink-0 rounded-lg bg-gradient-to-r from-fuchsia-500 to-sky-400 px-3 py-1.5 text-xs font-semibold text-white transition-transform hover:scale-105"
            >
              {isSignedIn ? "Upgrade" : "See Pro"}
            </Link>
          )}

          <button
            onClick={dismiss}
            className="ml-1 shrink-0 rounded-md p-1 text-white/40 transition-colors hover:bg-white/10 hover:text-white"
            aria-label="Dismiss"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
