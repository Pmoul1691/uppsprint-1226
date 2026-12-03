function DefaultRoleOptions() {
  return <><option value="member">Member</option><option value="mentor">Mentor</option><option value="admin">Administrator</option></>;
}

export default function AccessMembersTable({
  members,
  seats,
  busyId,
  error,
  onRetry,
  onChange,
  title = "Member access",
  seatOverLimitMessage = "Access stays open while the seat limit is reviewed.",
  verifiedMemberCopy = "Verified accounts are listed here. Leadership manages roles and access.",
  testId = "access-members",
  RoleOptions = DefaultRoleOptions,
}) {
  return <section className="mt-5 rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-5 sm:p-7" data-testid={testId}>
    <h2 className="font-display text-xl font-semibold">{title}</h2>
    {seats ? <p className="mt-2 text-sm" role="status">{seats.label}{seats.over_limit ? ` ${seatOverLimitMessage}` : ""}</p> : <div className="mt-2 h-5 w-40 rounded bg-[var(--paper)]" aria-label="Loading seat usage" />}
    {error && <p role="alert" className="mt-2 text-sm text-[var(--error)]">{error}</p>}
    {error && <button onClick={onRetry} className="mt-2 min-h-11 rounded-full px-2 text-sm underline">Try again</button>}
    {members && <div className="mt-4">
      <p className="mb-4 text-sm text-[var(--ink-2)]">{verifiedMemberCopy}</p>
      <ul className="divide-y divide-[var(--border-light)]">
        {members.map((person) => <li key={person.user_id} className="flex flex-wrap items-center justify-between gap-3 py-4">
          <div className="min-w-0"><p className="break-words text-sm font-semibold">{person.name}</p><p className="break-all text-xs text-[var(--ink-2)]">{person.email}</p>{person.status === "removed" && <p className="text-xs">Access removed</p>}</div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="text-xs">Role
              <select aria-label={`Role for ${person.name}`} value={person.role} disabled={person.owner || busyId !== null}
                onChange={(event) => onChange(person, { role: event.target.value })}
                className="ml-2 min-h-11 rounded-[10px] border border-[var(--border-light)] bg-[var(--surface)] px-2 text-sm">
                <RoleOptions />
              </select>
            </label>
            {!person.owner && <button disabled={busyId !== null} onClick={() => onChange(person, { status: person.status === "removed" ? "active" : "removed" })} className="min-h-11 rounded-full px-2 text-sm underline">
              {person.status === "removed" ? "Restore access" : "Remove"}
            </button>}
          </div>
        </li>)}
      </ul>
    </div>}
  </section>;
}
