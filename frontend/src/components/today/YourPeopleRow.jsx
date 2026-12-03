import React, { useCallback, useEffect, useRef, useState } from "react";
import { CircleAlert, Heart, MessageCircle, UserPlus, Video, X } from "lucide-react";

const personKey = (person) => String(person?.user_id ?? "");
const displayName = (person) => String(person?.name || "Teammate");
const initialsFor = (name) =>
  name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "?";

export const YourPeopleRow = ({
  people = [],
  loading = false,
  error = "",
  busyId = null,
  status = "",
  onSprint,
  onMessage,
  onInvite,
}) => {
  const [activeId, setActiveId] = useState(null);
  const triggerRefs = useRef(new Map());
  const menuRef = useRef(null);
  const activePerson = people.find((person) => personKey(person) === activeId);
  const closeMenu = useCallback(() => {
    const trigger = triggerRefs.current.get(activeId);
    setActiveId(null);
    trigger?.focus();
  }, [activeId]);

  useEffect(() => {
    if (!activeId) return undefined;
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeMenu();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    menuRef.current?.querySelector("button")?.focus();
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeId, closeMenu]);

  const visiblePeople = people.slice(0, 8);

  if (loading) {
    return (
      <section className="min-w-0" aria-label="Your people" aria-busy="true" data-testid="your-people-row-loading">
        <div className="flex gap-3 overflow-hidden py-1">
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className="flex w-16 shrink-0 flex-col items-center gap-2" aria-hidden="true">
              <span className="h-11 w-11 rounded-full bg-[var(--section-tint)]" />
              <span className="h-3 w-12 rounded bg-[var(--section-tint)]" />
            </div>
          ))}
        </div>
      </section>
    );
  }

  if (error) {
    return (
      <section className="flex min-w-0 items-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--ink-2)]" role="alert" data-testid="your-people-row-error">
        <CircleAlert size={17} className="shrink-0 text-[var(--error)]" aria-hidden="true" />
        <span>{error}</span>
      </section>
    );
  }

  if (visiblePeople.length === 0) {
    return (
      <section className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-4 py-3" aria-label="Your people" data-testid="your-people-row-empty">
          <p className="min-w-0 text-sm text-[var(--ink-2)]">People you sprint with show up here</p>
          <button
            type="button"
            onClick={onInvite}
            className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full border border-[var(--line-strong)] px-4 text-sm font-medium text-[var(--ink)] hover:bg-[var(--section-tint)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-action)]"
            data-testid="your-people-invite"
          >
            <UserPlus size={16} aria-hidden="true" />
            Invite
          </button>
          {status && <p className="w-full text-sm text-[var(--ink-2)]" role="status" data-testid="your-people-status">{status}</p>}
        </section>
    );
  }

  return (
    <section className="min-w-0" aria-label="Your people" data-testid="your-people-row" aria-busy={busyId != null}>
      <div className="flex min-w-0 gap-2 overflow-x-auto overscroll-x-contain py-1" data-testid="your-people-list">
        {visiblePeople.map((person, index) => {
          const id = personKey(person);
          const name = displayName(person);
          const isActive = activeId === id;
          const personBusy = busyId != null && String(busyId) === id;
          const initials = initialsFor(name);
          return (
            <div key={`${id || name}-${index}`} className="flex w-[72px] shrink-0 flex-col items-center text-center">
              <button
                type="button"
                ref={(node) => {
                  if (node && id) triggerRefs.current.set(id, node);
                  else if (!node && id) triggerRefs.current.delete(id);
                }}
                onClick={() => setActiveId((current) => current === id ? null : id)}
                className="relative inline-flex h-12 w-12 min-h-11 min-w-11 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--section-tint)] text-sm font-semibold text-[var(--ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-action)]"
                aria-haspopup="menu"
                aria-expanded={isActive}
                aria-label={`${name}${person.is_favorite ? ". Favorite" : ""}${person.is_sprinting ? ". Sprinting now" : ""}. Open actions`}
                data-testid={`your-person-${id || "unknown"}`}
              >
                <span className="absolute inset-0 flex items-center justify-center overflow-hidden rounded-full" aria-hidden="true">
                  {person.picture ? (
                    <>
                      <span className="absolute inset-0 flex items-center justify-center">{initials}</span>
                      <img
                        src={person.picture}
                        alt=""
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="relative h-full w-full rounded-full object-cover"
                        onError={(event) => { event.currentTarget.style.display = "none"; }}
                      />
                    </>
                  ) : initials}
                </span>
                {person.is_favorite && (
                  <span className="absolute -right-1 -top-1 inline-flex h-5 w-5 items-center justify-center rounded-full border border-[var(--surface)] bg-[var(--surface)] text-[var(--app-action)]" aria-hidden="true">
                    <Heart size={12} fill="currentColor" />
                  </span>
                )}
                {person.is_sprinting && (
                  <>
                    <span className="absolute bottom-0 right-0 h-3.5 w-3.5 rounded-full border-2 border-[var(--surface)] bg-[var(--recovery)]" aria-hidden="true" />
                    <span className="sr-only">{name} is sprinting now</span>
                  </>
                )}
              </button>
              <span className="mt-1 w-full truncate text-xs text-[var(--ink-2)]" title={name}>{name}</span>
              {person.is_sprinting && <span className="w-full truncate text-[10px] text-[var(--recovery-text)]">Sprinting now</span>}
            </div>
          );
        })}
      </div>

      {activePerson && (
        <div
          ref={menuRef}
          role="menu"
          onKeyDown={(event) => {
            if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
            const items = Array.from(menuRef.current?.querySelectorAll('[role="menuitem"]:not(:disabled)') || []);
            if (items.length === 0) return;
            event.preventDefault();
            const currentIndex = items.indexOf(document.activeElement);
            const nextIndex = event.key === "Home" ? 0
              : event.key === "End" ? items.length - 1
                : (currentIndex + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
            items[nextIndex]?.focus();
          }}
          aria-label={`Actions for ${displayName(activePerson)}`}
          className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-2"
          data-testid="your-person-menu"
        >
          <span className="mr-auto min-w-0 truncate px-2 text-sm font-medium text-[var(--ink)]">{displayName(activePerson)}</span>
          <button
            type="button"
            role="menuitem"
            onClick={() => { closeMenu(); onSprint?.(activePerson); }}
            disabled={busyId != null && String(busyId) === personKey(activePerson)}
            className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[var(--app-action)] px-4 text-sm font-semibold text-[var(--app-on-action)] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-action)]"
            data-testid="your-person-sprint"
          >
            <Video size={16} aria-hidden="true" />
            Sprint with them
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => { closeMenu(); onMessage?.(activePerson); }}
            disabled={busyId != null && String(busyId) === personKey(activePerson)}
            className="inline-flex min-h-11 items-center gap-2 rounded-full border border-[var(--line-strong)] px-4 text-sm font-medium text-[var(--ink)] hover:bg-[var(--section-tint)] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-action)]"
            data-testid="your-person-message"
          >
            <MessageCircle size={16} aria-hidden="true" />
            Message
          </button>
          <button
            type="button"
            onClick={() => closeMenu()}
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-[var(--ink-2)] hover:bg-[var(--section-tint)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-action)]"
            aria-label="Close people actions"
            data-testid="your-person-menu-close"
          >
            <X size={17} aria-hidden="true" />
          </button>
        </div>
      )}

      {status && <p className="mt-2 text-sm text-[var(--ink-2)]" role="status" data-testid="your-people-status">{status}</p>}
    </section>
  );
};

export default YourPeopleRow;
