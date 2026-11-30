"use client";

import { useConvexAuth, useQuery } from "convex/react";
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "@/components/ui/hover-card";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { MemberRole } from "@/lib/member-permissions";
import { cn } from "@/lib/utils";

interface PresenceAvatarsProps {
  cloudId: string | null | undefined;
  onManageMembers?: () => void;
}

const MAX_VISIBLE = 5;

const ROLE_LABELS: Record<MemberRole, string> = {
  owner: "Owner",
  admin: "Admin",
  editor: "Editor",
  viewer: "Viewer",
};

function initials(firstName: string, lastName?: string) {
  return `${firstName[0] ?? ""}${lastName?.[0] ?? ""}`.toUpperCase();
}

function fullName(firstName: string, lastName?: string) {
  return `${firstName}${lastName ? ` ${lastName}` : ""}`;
}

// Collaborator roster with live presence decoration: online members render in
// full colour with a green dot, offline members render dimmed. Clicking any
// avatar opens the Collaborators dialog to manage roles, remove members, or
// leave the diagram.
export function PresenceAvatars({ cloudId, onManageMembers }: PresenceAvatarsProps) {
  const { isAuthenticated } = useConvexAuth();
  const membersQuery = useQuery(
    api.diagramMembers.listMembers,
    isAuthenticated && cloudId ? { diagramId: cloudId as Id<"diagrams"> } : "skip"
  );
  const active = useQuery(
    api.diagramPresence.listActive,
    isAuthenticated && cloudId ? { diagramId: cloudId as Id<"diagrams"> } : "skip"
  );

  const onlineIds = new Set((active ?? []).map((m) => m.userId));
  const others = (membersQuery?.allowed ? membersQuery.members : [])
    .filter((member) => !member.isSelf)
    .sort((a, b) => Number(onlineIds.has(b.userId)) - Number(onlineIds.has(a.userId)));

  if (!cloudId || others.length === 0) return null;

  const visible = others.slice(0, MAX_VISIBLE);
  const overflow = others.slice(MAX_VISIBLE);

  return (
    <div className="flex items-center -space-x-2">
      {visible.map((member) => {
        const isOnline = onlineIds.has(member.userId);
        return (
          <HoverCard key={member.userId} openDelay={200} closeDelay={100}>
            <HoverCardTrigger asChild>
              <button
                type="button"
                onClick={onManageMembers}
                aria-label={`${fullName(member.firstName, member.lastName)} (${ROLE_LABELS[member.role]}, ${isOnline ? "online" : "offline"})`}
                className={cn(
                  "relative flex h-7 w-7 items-center justify-center rounded-full border-2 border-card bg-primary text-[10px] font-semibold text-primary-foreground transition-opacity focus:outline-none focus:ring-2 focus:ring-primary/50",
                  onManageMembers && "cursor-pointer",
                  !isOnline && "opacity-55 hover:opacity-90"
                )}
              >
                <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-full">
                  {member.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element -- small, dynamic Clerk avatar; not worth next/image's remote-pattern config for this
                    <img src={member.imageUrl} alt="" className="h-full w-full object-cover" />
                  ) : (
                    initials(member.firstName, member.lastName)
                  )}
                </span>
                {isOnline && (
                  <span
                    className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-card bg-emerald-500"
                    aria-hidden
                  />
                )}
              </button>
            </HoverCardTrigger>
            <HoverCardContent align="end" className="w-auto max-w-64 p-2.5">
              <div className="flex items-center gap-2">
                <p className="text-sm font-medium leading-tight">
                  {fullName(member.firstName, member.lastName)}
                </p>
                <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                  {ROLE_LABELS[member.role]}
                </span>
              </div>
              <p className="mt-0.5 truncate text-xs text-muted-foreground">
                {member.email}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                {isOnline ? "Online now" : "Offline"}
                {onManageMembers ? " · Click to manage" : ""}
              </p>
            </HoverCardContent>
          </HoverCard>
        );
      })}
      {overflow.length > 0 && (
        <HoverCard openDelay={200} closeDelay={100}>
          <HoverCardTrigger asChild>
            <button
              type="button"
              onClick={onManageMembers}
              aria-label={`${overflow.length} more collaborators`}
              className={cn(
                "flex h-7 w-7 items-center justify-center rounded-full border-2 border-card bg-muted text-[10px] font-semibold text-muted-foreground",
                onManageMembers && "cursor-pointer"
              )}
            >
              +{overflow.length}
            </button>
          </HoverCardTrigger>
          <HoverCardContent align="end" className="w-auto max-w-64 p-2.5">
            <ul className="space-y-1.5">
              {overflow.map((member) => (
                <li key={member.userId}>
                  <p className="text-sm font-medium leading-tight">
                    {fullName(member.firstName, member.lastName)}{" "}
                    <span className="text-xs font-normal text-muted-foreground">
                      ({ROLE_LABELS[member.role]})
                    </span>
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {member.email}
                  </p>
                </li>
              ))}
            </ul>
          </HoverCardContent>
        </HoverCard>
      )}
    </div>
  );
}
