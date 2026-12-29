"use client";

import { useState } from "react";
import Link from "next/link";
import { useAuth } from "@clerk/nextjs";
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  Eye,
  Loader2,
  LogOut,
  Pencil,
  Shield,
  Sparkles,
  UserMinus,
  UserPlus,
  X,
} from "lucide-react";
import { useCapabilities } from "@/components/diagram-general/capabilities-context";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useCanvasStore } from "@/store/useCanvasStore";
import { useCloudSync } from "@/hooks/use-cloud-sync";
import { forgetCloudDiagram } from "@/lib/cloud-sync-engine";
import {
  canAssignRole,
  canLeaveDiagram,
  canManageMember,
  type AssignableRole,
  type MemberRole,
} from "@/lib/member-permissions";
import { cn } from "@/lib/utils";
import styles from "./small-dialog.module.scss";

interface InviteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  localId: string | null;
}

const ROLES: { id: AssignableRole; label: string; hint: string; icon: typeof Pencil }[] = [
  { id: "admin", label: "Admin", hint: "Edit & manage people", icon: Shield },
  { id: "editor", label: "Editor", hint: "Can make changes", icon: Pencil },
  { id: "viewer", label: "Viewer", hint: "Can only look", icon: Eye },
];

const ROLE_LABELS: Record<MemberRole, string> = {
  owner: "Owner",
  admin: "Admin",
  editor: "Editor",
  viewer: "Viewer",
};

function initials(firstName: string, lastName?: string, email?: string) {
  const fromName = `${firstName[0] ?? ""}${lastName?.[0] ?? ""}`.toUpperCase();
  return fromName || (email?.charAt(0).toUpperCase() ?? "?");
}

function displayName(firstName: string, lastName?: string, email?: string) {
  const full = `${firstName}${lastName ? ` ${lastName}` : ""}`.trim();
  return full || email || "Member";
}

// Collaborators & invites dialog (separate from ShareDialog's anonymous
// read-only URL links): manages accepted diagramMembers (role changes, removal,
// leaving) and pending diagramInvites.
export function InviteDialog({ open, onOpenChange, localId }: InviteDialogProps) {
  const diagram = useCanvasStore((s) => (localId ? s.diagrams[localId] : undefined));
  const { storage, isBusy: isSyncing, saveToCloud } = useCloudSync(localId ?? "");
  const { isPro } = useCapabilities();
  const { isSignedIn } = useAuth();

  const [invitedEmail, setInvitedEmail] = useState("");
  const [role, setRole] = useState<AssignableRole>("editor");
  const [copiedToken, setCopiedToken] = useState<string | null>(null);
  const [createdLink, setCreatedLink] = useState<string | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);

  const cloudId = diagram?.cloudId as Id<"diagrams"> | null | undefined;
  const createInvite = useMutation(api.diagramInvites.create);
  const revokeInvite = useMutation(api.diagramInvites.revoke);
  const updateMemberRole = useMutation(api.diagramMembers.updateMemberRole);
  const removeMember = useMutation(api.diagramMembers.removeMember);
  const leaveDiagram = useMutation(api.diagramMembers.leaveDiagram);

  // Only subscribe while the dialog is open — avoids firing Convex queries on
  // every cloud diagram load when the dialog is closed.
  const membersQuery = useQuery(
    api.diagramMembers.listMembers,
    open && cloudId ? { diagramId: cloudId } : "skip"
  );
  const invitesQuery = useQuery(
    api.diagramInvites.listForDiagram,
    open && cloudId ? { diagramId: cloudId } : "skip"
  );

  const myRole = membersQuery?.allowed ? membersQuery.myRole : null;
  const members = membersQuery?.allowed ? membersQuery.members : [];
  const canManageInvites = invitesQuery === undefined ? true : invitesQuery.allowed;
  const pendingInvites = invitesQuery?.allowed ? invitesQuery.invites : undefined;
  const assignableRoles = ROLES.filter((r) => !myRole || canAssignRole(myRole, r.id));

  const reset = () => {
    setInvitedEmail("");
    setRole("editor");
    setCreatedLink(null);
    setLinkCopied(false);
    setErrorMessage(null);
    setCopiedToken(null);
    setConfirmRemoveId(null);
    setConfirmLeave(false);
  };

  const handleSyncToCloud = async () => {
    await saveToCloud();
  };

  const handleCreateInvite = async () => {
    if (!cloudId || !invitedEmail.trim()) return;
    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      const result = await createInvite({
        diagramId: cloudId,
        invitedEmail: invitedEmail.trim(),
        role,
      });
      const link = `${window.location.origin}/d/join?token=${result.token}`;
      setCreatedLink(link);
      await navigator.clipboard.writeText(link);
      setLinkCopied(true);
      setInvitedEmail("");
    } catch (err) {
      setErrorMessage(
        err instanceof ConvexError && typeof err.data === "string"
          ? err.data
          : "Couldn't create the invite. Try again."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopyLink = async (token: string) => {
    const link = `${window.location.origin}/d/join?token=${token}`;
    await navigator.clipboard.writeText(link);
    setCopiedToken(token);
    setTimeout(() => setCopiedToken(null), 2000);
  };

  const handleCopyCreated = async () => {
    if (!createdLink) return;
    await navigator.clipboard.writeText(createdLink);
    setLinkCopied(true);
    setTimeout(() => setLinkCopied(false), 2000);
  };

  const handleRevoke = async (inviteId: Id<"diagramInvites">) => {
    setErrorMessage(null);
    try {
      await revokeInvite({ inviteId });
    } catch (err) {
      setErrorMessage(
        err instanceof ConvexError && typeof err.data === "string"
          ? err.data
          : "Couldn't revoke this invite. Try again."
      );
    }
  };

  const handleRoleChange = async (memberId: Id<"diagramMembers">, nextRole: AssignableRole) => {
    setBusyMemberId(memberId);
    setErrorMessage(null);
    try {
      await updateMemberRole({ memberId, role: nextRole });
    } catch (err) {
      setErrorMessage(
        err instanceof ConvexError && typeof err.data === "string"
          ? err.data
          : "Couldn't update that member's role. Try again."
      );
    } finally {
      setBusyMemberId(null);
    }
  };

  const handleRemoveMember = async (memberId: Id<"diagramMembers">) => {
    setBusyMemberId(memberId);
    setConfirmRemoveId(null);
    setErrorMessage(null);
    try {
      await removeMember({ memberId });
    } catch (err) {
      setErrorMessage(
        err instanceof ConvexError && typeof err.data === "string"
          ? err.data
          : "Couldn't remove this member. Try again."
      );
    } finally {
      setBusyMemberId(null);
    }
  };

  const handleLeaveDiagram = async () => {
    if (!cloudId || !localId) return;
    setIsLeaving(true);
    setErrorMessage(null);
    try {
      await leaveDiagram({ diagramId: cloudId });
      useCanvasStore.getState().clearDiagramCloudLink(localId);
      forgetCloudDiagram(localId);
      setConfirmLeave(false);
      onOpenChange(false);
    } catch (err) {
      setErrorMessage(
        err instanceof ConvexError && typeof err.data === "string"
          ? err.data
          : "Couldn't leave this diagram. Try again."
      );
    } finally {
      setIsLeaving(false);
    }
  };

  const isCloud = !!diagram && storage === "cloud";

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) reset();
      }}
    >
      <DialogContent className={cn(styles.content, styles.medium)}>
        <DialogHeader className={styles.header}>
          <span className={styles.badge}>
            <UserPlus className="size-4" />
          </span>
          <div className="min-w-0">
            <DialogTitle className={styles.title}>Collaborators</DialogTitle>
            <DialogDescription className={styles.subtitle}>
              {diagram ? <b>{diagram.name}</b> : "Work on this diagram together"}
            </DialogDescription>
          </div>
        </DialogHeader>

        {!diagram ? null : storage === "local" ? (
          <>
            <div className={styles.body}>
              <div className={styles.gate}>
                <span className={styles.gateIcon}>
                  {isPro ? <Cloud className="size-5" /> : <Sparkles className="size-5" />}
                </span>
                <span className={styles.gateTitle}>
                  {isPro ? "Sync to the cloud first" : "Team collaboration is on Pro"}
                </span>
                <p>
                  {isPro ? (
                    <>
                      Inviting someone syncs <b>{diagram.name}</b> to the cloud so they can open it. If you invite no
                      one, you can keep it on this device only.
                    </>
                  ) : (
                    <>
                      Sync <b>{diagram.name}</b> to the cloud and invite up to 5 teammates as admins, editors, or
                      viewers with live presence and real-time updates.
                    </>
                  )}
                </p>
              </div>
            </div>
            <div className={styles.foot}>
              <span className={styles.spacer} />
              {isPro ? (
                <button type="button" className={styles.primary} onClick={handleSyncToCloud} disabled={isSyncing}>
                  {isSyncing ? <Loader2 className="size-4 animate-spin" /> : <Cloud className="size-4" />}
                  Sync to cloud and continue
                </button>
              ) : (
                <Link href="/pricing" className={styles.primary} onClick={() => onOpenChange(false)}>
                  <Sparkles className="size-4" />
                  {isSignedIn ? "Upgrade to Pro" : "Sign in & upgrade to Pro"}
                </Link>
              )}
            </div>
          </>
        ) : (
          <div className={styles.body}>
            {canManageInvites ? (
              createdLink ? (
                <>
                  <div className={cn(styles.note, styles.noteOk)}>
                    <CheckCircle2 className="size-4" />
                    <span>Invite created and the link is copied. Send it to the person you invited.</span>
                  </div>
                  <div className={styles.linkBox}>
                    <code title={createdLink}>{createdLink}</code>
                    <button type="button" className={cn(styles.secondary, styles.small)} onClick={handleCopyCreated}>
                      {linkCopied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                      {linkCopied ? "Copied" : "Copy"}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <label className={styles.field}>
                    <span className={styles.label}>Invite by email</span>
                    <Input
                      type="email"
                      value={invitedEmail}
                      onChange={(e) => setInvitedEmail(e.target.value)}
                      placeholder="teammate@example.com"
                      className={styles.input}
                      onKeyDown={(e) => e.key === "Enter" && handleCreateInvite()}
                      autoFocus
                    />
                  </label>

                  <div className={styles.field}>
                    <span className={styles.label}>Role</span>
                    <div
                      className={cn(styles.roles, assignableRoles.length === 3 && styles.rolesThree)}
                      role="radiogroup"
                      aria-label="Role"
                    >
                      {assignableRoles.map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          role="radio"
                          aria-checked={role === r.id}
                          className={styles.role}
                          onClick={() => setRole(r.id)}
                        >
                          <span className={styles.roleHead}>
                            <r.icon className="size-3.5" />
                            {r.label}
                          </span>
                          <small>{r.hint}</small>
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )
            ) : (
              <div className={cn(styles.note, styles.noteInfo)} role="status">
                <AlertCircle className="size-4" />
                <span>Only the diagram owner or an admin can invite collaborators or manage roles.</span>
              </div>
            )}

            {errorMessage && (
              <div className={cn(styles.note, styles.noteError)} role="alert">
                <AlertCircle className="size-4" />
                <span>{errorMessage}</span>
              </div>
            )}

            {members.length > 0 && (
              <div className={styles.field}>
                <span className={styles.label}>Members · {members.length}</span>
                <ul className={styles.people}>
                  {members.map((member) => {
                    const manageable = !member.isSelf && canManageMember(myRole, member.role);
                    const isBusy = busyMemberId === member._id;
                    const isConfirmingRemove = confirmRemoveId === member._id;
                    const name = displayName(member.firstName, member.lastName, member.email);

                    return (
                      <li key={member._id} className={styles.person}>
                        <span className={styles.avatar} aria-hidden>
                          {member.imageUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element -- small dynamic Clerk avatar
                            <img src={member.imageUrl} alt="" className={styles.avatarImg} />
                          ) : (
                            initials(member.firstName, member.lastName, member.email)
                          )}
                        </span>
                        <span className={styles.personText}>
                          <span title={name}>
                            {name}
                            {member.isSelf ? " (you)" : ""}
                          </span>
                          <small>
                            <span title={member.email}>{member.email}</span>
                            {!manageable && (
                              <span
                                className={cn(
                                  styles.tag,
                                  (member.role === "owner" || member.role === "admin") && styles.tagAccent
                                )}
                              >
                                {ROLE_LABELS[member.role]}
                              </span>
                            )}
                          </small>
                        </span>

                        {manageable && !isConfirmingRemove && (
                          <>
                            <select
                              aria-label={`Role for ${name}`}
                              className={styles.roleSelect}
                              value={member.role}
                              disabled={isBusy}
                              onChange={(e) => handleRoleChange(member._id, e.target.value as AssignableRole)}
                            >
                              {canAssignRole(myRole, "admin") && <option value="admin">Admin</option>}
                              <option value="editor">Editor</option>
                              <option value="viewer">Viewer</option>
                            </select>
                            <button
                              type="button"
                              className={cn(styles.iconBtn, styles.iconDanger)}
                              disabled={isBusy}
                              onClick={() => setConfirmRemoveId(member._id)}
                              title={`Remove ${name}`}
                              aria-label={`Remove ${name}`}
                            >
                              {isBusy ? <Loader2 className="size-3.5 animate-spin" /> : <UserMinus className="size-3.5" />}
                            </button>
                          </>
                        )}

                        {manageable && isConfirmingRemove && (
                          <>
                            <button
                              type="button"
                              className={cn(styles.secondary, styles.small)}
                              onClick={() => setConfirmRemoveId(null)}
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              className={cn(styles.secondary, styles.small, styles.danger)}
                              disabled={isBusy}
                              onClick={() => handleRemoveMember(member._id)}
                            >
                              Remove
                            </button>
                          </>
                        )}

                        {member.isSelf && canLeaveDiagram(myRole) && (
                          confirmLeave ? (
                            <>
                              <button
                                type="button"
                                className={cn(styles.secondary, styles.small)}
                                onClick={() => setConfirmLeave(false)}
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                className={cn(styles.secondary, styles.small, styles.danger)}
                                disabled={isLeaving}
                                onClick={handleLeaveDiagram}
                              >
                                {isLeaving ? <Loader2 className="size-3.5 animate-spin" /> : "Leave"}
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              className={cn(styles.secondary, styles.small, styles.danger)}
                              onClick={() => setConfirmLeave(true)}
                              title="Leave this shared diagram (keeps your local copy)"
                            >
                              <LogOut className="size-3.5" />
                              Leave
                            </button>
                          )
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {pendingInvites && pendingInvites.length > 0 && (
              <div className={styles.field}>
                <span className={styles.label}>Pending invites · {pendingInvites.length}</span>
                <ul className={styles.people}>
                  {pendingInvites.map((invite) => (
                    <li key={invite._id} className={styles.person}>
                      <span className={styles.avatar} aria-hidden>
                        {invite.invitedEmail.charAt(0)}
                      </span>
                      <span className={styles.personText}>
                        <span title={invite.invitedEmail}>{invite.invitedEmail}</span>
                        <small>
                          <span className={cn(styles.tag, invite.role !== "viewer" && styles.tagAccent)}>
                            {ROLE_LABELS[invite.role]}
                          </span>
                          {invite.isExpired && <span className={cn(styles.tag, styles.tagWarn)}>Expired</span>}
                        </small>
                      </span>
                      <button
                        type="button"
                        className={styles.iconBtn}
                        onClick={() => handleCopyLink(invite.token)}
                        title="Copy invite link"
                        aria-label={`Copy invite link for ${invite.invitedEmail}`}
                      >
                        {copiedToken === invite.token ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                      </button>
                      <button
                        type="button"
                        className={cn(styles.iconBtn, styles.iconDanger)}
                        onClick={() => handleRevoke(invite._id)}
                        title="Revoke invite"
                        aria-label={`Revoke invite for ${invite.invitedEmail}`}
                      >
                        <X className="size-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {isCloud && canManageInvites && (
          <div className={styles.foot}>
            {createdLink ? (
              <>
                <span className={styles.spacer} />
                <button
                  type="button"
                  className={styles.secondary}
                  onClick={() => {
                    setCreatedLink(null);
                    setLinkCopied(false);
                  }}
                >
                  <UserPlus className="size-4" />
                  Invite someone else
                </button>
              </>
            ) : (
              <>
                <span className={styles.footInfo}>They&apos;ll get access once they sign in with this email.</span>
                <span className={styles.spacer} />
                <button
                  type="button"
                  className={styles.primary}
                  onClick={handleCreateInvite}
                  disabled={!invitedEmail.trim() || isSubmitting}
                >
                  {isSubmitting ? <Loader2 className="size-4 animate-spin" /> : <UserPlus className="size-4" />}
                  Create invite link
                </button>
              </>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
