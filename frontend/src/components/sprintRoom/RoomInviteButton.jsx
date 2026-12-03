import React, { useCallback, useRef, useState } from "react";
import { toast } from '@/lib/toast';
import { UserPlus, Copy, Check, X, Share2, Mail, MessageCircle } from "lucide-react";
import { roomThemeProps, roomToastOptions } from "./roomTheme";
import AccessibleDialog from "@/components/a11y/AccessibleDialog";

/* ---------------------------- Room invite control ----------------------------
 * Copy-the-link / social-share affordance for a live room.
 *
 * Clicking the trigger copies the invite link to the clipboard immediately and
 * opens a small modal with the link, an explicit Copy button, and one-tap social
 * share options. Renders nothing when no inviteUrl is supplied (e.g. in-app
 * sprint/lounge rooms that don't expose a public /join link), so it's safe to
 * mount unconditionally.
 *
 * variant:
 *   "hero", large filled accent button (shown in the empty/waiting state)
 *   "compact", small dark pill (shown in the dark room header)
 *   "light", light pill for the white embedded Focus presence bar
 *
 * Every className is a STATIC string so Tailwind's content scan keeps it. */
export const RoomInviteButton = ({
  inviteUrl,
  roomTitle,
  variant = "compact",
  preview = false,
  requiresSignIn = false,
}) => {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const triggerRef = useRef(null);

  const shareText = preview ? `Join me in ${roomTitle || "my Sprint Room"}`
    : `Join me in ${roomTitle || "my Sprint Room"} on UpSprint.io`;
  const accessText = preview
    ? requiresSignIn
      ? `Sign in with an account that has access to ${roomTitle || "this Room"}.`
      : "Open the link to join. Private Rooms may require sign-in."
    : "Anyone with the link can join, no signup required";

  const doCopy = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      toast.success("Invite link copied. Share it with your team.", roomToastOptions());
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Couldn't copy. Select the link and copy it manually.", roomToastOptions());
    }
  };

  // Clicking the button copies the link AND opens the share modal.
  const openInvite = () => {
    doCopy();
    setOpen(true);
  };
  const closeInvite = useCallback(() => {
    setOpen(false);
  }, []);

  if (!inviteUrl) return null;

  const u = encodeURIComponent(inviteUrl);
  const t = encodeURIComponent(shareText);
  const socials = [
    { key: "x", label: "X", href: `https://twitter.com/intent/tweet?text=${t}&url=${u}` },
    { key: "whatsapp", label: "WhatsApp", href: `https://wa.me/?text=${t}%20${u}` },
    { key: "linkedin", label: "LinkedIn", href: `https://www.linkedin.com/sharing/share-offsite/?url=${u}` },
    { key: "email", label: "Email", href: `mailto:?subject=${t}&body=${encodeURIComponent(`${shareText}\n\n${inviteUrl}`)}` },
  ];

  const nativeShare = async () => {
    try {
      if (navigator.share) await navigator.share({ title: shareText, text: shareText, url: inviteUrl });
    } catch { /* user dismissed the native sheet */ }
  };

  const trigger =
    variant === "hero" ? (
      <div className="flex flex-col items-center gap-2">
        <button
          ref={triggerRef}
          onClick={openInvite}
          data-testid="room-invite-hero-btn"
          className="inline-flex min-h-11 items-center gap-2 rounded-full px-6 bg-[var(--app-action)] text-[var(--app-on-action)] font-sans text-base font-semibold tracking-wide hover:bg-[var(--app-action-hover)] transition-colors"
        >
          <UserPlus size={18} />
          Invite people into your room
        </button>
        <p className="font-sans text-xs text-[var(--ink-3)]">{accessText}</p>
      </div>
    ) : variant === "light" ? (
      <button
        ref={triggerRef}
        onClick={openInvite}
        data-testid="room-invite-light-btn"
        title="Invite people into your room"
        className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-[var(--surface)] ring-1 ring-[var(--line)] hover:bg-[var(--accent-wash)] px-3 font-sans text-base font-medium text-[var(--app-action)] transition-colors"
      >
        <UserPlus size={15} />
        Invite
      </button>
    ) : (
      <button
        ref={triggerRef}
        onClick={openInvite}
        data-testid="room-invite-compact-btn"
        aria-label="Invite people into your room"
        title={preview ? `Invite people into your room. ${accessText}` : "Invite people into your room. Anyone with the link can join, no signup required."}
        className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-full border border-[var(--border-light)] bg-[var(--surface)] px-3.5 font-sans text-sm font-medium text-[var(--ink)] hover:border-[var(--line-strong)] transition-colors"
      >
        <UserPlus size={15} />
        <span className="hidden sm:inline">Invite</span>
      </button>
    );

  return (
    <>
      {trigger}
      <AccessibleDialog
        open={open}
        onOpenChange={(next) => { if (!next) closeInvite(); }}
        title="Invite people into your room"
        description={accessText}
        overlayClassName={`${preview ? "sprint-room-theme " : ""}fixed inset-0 z-[130] bg-black/60 flex items-center justify-center p-4`}
        overlayStyle={preview ? roomThemeProps().style : undefined}
        className="w-full max-w-md rounded-2xl bg-[var(--surface)] text-[var(--ink)] border border-[var(--line)] p-7 shadow-2xl"
        overlayTestId="room-invite-modal"
      >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[var(--accent-wash)] text-[var(--app-action)] shrink-0">
                  <UserPlus size={18} />
                </span>
                <div>
                <h3 className="font-sans text-base font-semibold text-[var(--ink)] leading-tight">Invite people into your room</h3>
                  <p className="font-sans text-xs text-[var(--ink-3)] mt-0.5">
                    {preview ? accessText : "Anyone with this link can join."}
                  </p>
                </div>
              </div>
              <button
                onClick={closeInvite}
                className="inline-flex h-11 w-11 items-center justify-center rounded-full text-[var(--ink-3)] hover:text-[var(--ink)] hover:bg-[var(--paper)] transition-colors shrink-0"
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>

            <div className="mt-5 flex items-center gap-2">
              {preview && <label className="sr-only" htmlFor="room-invite-link">Room invite link</label>}
              <input
                id={preview ? "room-invite-link" : undefined}
                readOnly
                value={inviteUrl}
                onFocus={(e) => e.target.select()}
                data-testid="room-invite-link"
                className="flex-1 min-w-0 px-3.5 h-11 rounded-xl bg-[var(--paper)] border border-[var(--line)] text-sm text-[var(--ink)] font-sans outline-none focus:border-[var(--app-action)] truncate"
              />
              <button
                onClick={doCopy}
                data-testid="room-invite-copy-btn"
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[var(--app-action)] text-[var(--app-on-action)] px-4 font-sans text-base font-semibold hover:bg-[var(--app-action-hover)] transition-colors shrink-0"
              >
                {copied ? <Check size={16} /> : <Copy size={16} />}
                {copied ? "Copied" : "Copy"}
              </button>
            </div>

            <p className="mt-6 mb-2.5 font-sans text-[10px] font-bold tracking-[0.22em] uppercase text-[var(--ink-3)]">Share via</p>
            <div className="flex flex-wrap gap-2">
              {socials.map((s) => (
                <a
                  key={s.key}
                  href={s.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid={`room-invite-share-${s.key}`}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-[var(--paper)] px-4 font-sans text-sm font-medium text-[var(--ink)] hover:bg-[var(--accent-wash)] border border-[var(--line)] transition-colors"
                >
                  {s.key === "email" ? <Mail size={15} /> : s.key === "whatsapp" ? <MessageCircle size={15} /> : <Share2 size={15} />}
                  {s.label}
                </a>
              ))}
              {typeof navigator !== "undefined" && navigator.share && (
                <button
                  onClick={nativeShare}
                  data-testid="room-invite-native-share"
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-[var(--paper)] px-4 font-sans text-sm font-medium text-[var(--ink)] hover:bg-[var(--accent-wash)] border border-[var(--line)] transition-colors"
                >
                  <Share2 size={15} />
                  More…
                </button>
              )}
            </div>
      </AccessibleDialog>
    </>
  );
};

export default RoomInviteButton;
