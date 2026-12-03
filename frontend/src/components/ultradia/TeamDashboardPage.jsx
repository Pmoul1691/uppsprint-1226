import React, { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import UltradiaNav from "./UltradiaNav";
import UltradiaFooter from "./UltradiaFooter";
import PageSkeleton from "../skeletons/PageSkeleton";
import WeeklyProgressReport from "../business/WeeklyProgressReport";
import CoachingWeekEntry from '../coaching/CoachingWeekEntry';
import { deferWithUndo } from '@/lib/undoableAction';
import { DayStrip, LeaderTable } from '@/components/shared/Stage1Components';
import AccessibleDialog from '@/components/a11y/AccessibleDialog';

const API_URL = process.env.REACT_APP_BACKEND_URL;

// Team admin dashboard. Visible at /team. Gated to users where
// `is_team_admin === true`. Pulls /api/teams/me/members which returns
// seat usage + per-member activity rollup + invite roster. Lets the
// admin: invite more emails, resend pending, cancel pending, grow seats.
const TeamDashboardPage = ({ user, onSignIn }) => {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [expandOpen, setExpandOpen] = useState(false);

  const auth = useCallback(() => {
    const token = localStorage.getItem("ultradia-token");
    const headers = { "Content-Type": "application/json" };
    if (token) headers["Authorization"] = `Bearer ${token}`;
    return headers;
  }, []);

  const load = useCallback(async () => {
    setError("");
    try {
      const r = await fetch(`${API_URL}/api/teams/me/members`, {
        headers: auth(),
        credentials: "include",
      });
      if (r.status === 403 || r.status === 404) {
        setError("You are not a team admin yet.");
        setData(null);
        return;
      }
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        throw new Error(d.detail || `HTTP ${r.status}`);
      }
      setData(await r.json());
    } catch (e) {
      setError(e.message || "Could not load team");
    } finally {
      setLoading(false);
    }
  }, [auth]);

  useEffect(() => {
    if (!user) {
      navigate("/auth?mode=login");
      return;
    }
    load();
  }, [user, load, navigate]);

  const flash = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(""), 3200);
  };

  return (
    <div className="min-h-screen bg-[var(--canvas)] font-body text-[var(--ink)]">
      <UltradiaNav user={user} onSignIn={onSignIn} />

      <section className="mx-auto max-w-[1120px] px-4 pb-24 pt-6 sm:px-8" data-testid="team-dashboard-page">
        {loading && <PageSkeleton variant="team" />}

        {!loading && error && (
          <div data-testid="team-dashboard-error">
            <h1 className="text-3xl font-semibold text-[var(--ink)]">No team here yet.</h1>
            <p className="mt-4 text-[var(--ink)]/80 leading-[1.7]">{error}</p>
            <p className="mt-3 text-[var(--ink)]/70 text-sm">
              Want to start one?{" "}
              <button onClick={() => navigate("/pricing")} className="min-h-11 text-[var(--app-action)] underline"
                data-testid="team-dashboard-empty-cta">
                See team pricing
              </button>
            </p>
          </div>
        )}

        {!loading && data && (
          <div className="grid gap-5 lg:grid-cols-[168px_minmax(0,640px)] lg:justify-center lg:gap-8">
            <TeamSectionNav navigate={navigate} />
            <div className="min-w-0">
            <TeamHeader team={data} onExpandSeats={() => setExpandOpen(true)} />

            <div className="mb-8 mt-8 grid gap-4">
              <StatCard label="Seats filled" value={`${data.filled_seats} of ${data.seat_count}`}
                sub={`${data.open_seats} open`} testid="team-stat-seats" />
              <StatCard label="Sprints today" value={data.members.reduce((s, m) => s + (m.todays_sprints_completed || 0), 0)}
                sub="across the room" testid="team-stat-sprints" />
              <StatCard label="Active streaks"
                value={data.members.filter((m) => (m.current_streak || 0) > 0).length}
                sub={`of ${data.members.length} members`} testid="team-stat-streaks" />
            </div>

        <WeeklyProgressReport key={`${user?.team_id || ""}:${user?.user_id || ""}`} />
        <CoachingWeekEntry />

            <MemberRoster members={data.members} />

            <ReportingHierarchyPanel
              members={data.members}
              auth={auth}
              onMessage={flash}
            />

            <InvitePanel
              invites={data.invites}
              openSeats={data.open_seats}
              auth={auth}
              onChanged={() => { load(); }}
              onMessage={flash}
            />
            </div>
          </div>
        )}

        {toast && (
          <div className="fixed bottom-6 right-6 bg-[var(--ink)] text-[var(--surface)] px-5 py-3 rounded-xl shadow-2xl z-50"
            data-testid="team-toast">
            {toast}
          </div>
        )}

        {expandOpen && (
          <ExpandSeatsModal
            team={data}
            onClose={() => setExpandOpen(false)}
            onSuccess={(n) => { setExpandOpen(false); flash(`Added ${n} seat${n === 1 ? "" : "s"}.`); load(); }}
            auth={auth}
          />
        )}
      </section>

      <UltradiaFooter />
    </div>
  );
};

// ============================================================
// Header
// ============================================================
const TeamHeader = ({ team, onExpandSeats }) => {
  const filledPct = team.seat_count > 0 ? Math.round((team.filled_seats / team.seat_count) * 100) : 0;
  const trial = team.trial_expires_at ? new Date(team.trial_expires_at) : null;
  const trialActive = team.stripe_subscription_status === "trialing";
  return (
    <div className="rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-6 sm:p-8" data-testid="team-header">
      <div className="flex flex-wrap items-start justify-between gap-6">
        <div>
          <div className="text-xs tracking-[0.2em] uppercase text-[var(--app-action)] font-semibold mb-3">
            Team room
          </div>
          <h1 className="text-3xl sm:text-4xl font-semibold text-[var(--ink)]" data-testid="team-name">
            {team.team_name}
          </h1>
          <p className="mt-3 text-[var(--ink-2)] text-sm">
            {team.billing_period === "monthly" ? "Monthly" : "Annual"} billing
            {team.per_seat_cents ? `  ·  $${(team.per_seat_cents / 100).toFixed(0)} per seat` : ""}
            {trialActive && trial && (
              <>
                {"  ·  "}
                <span className="text-[var(--error)] font-semibold">
                  Trial through {trial.toLocaleDateString()}
                </span>
              </>
            )}
          </p>
        </div>
        <button onClick={onExpandSeats}
          className="min-h-11 px-6 rounded-full bg-[var(--app-action)] hover:bg-[var(--app-action-hover)] text-[var(--app-on-action)] font-medium text-base transition"
          data-testid="team-header-add-seats-btn">
          Add seats
        </button>
      </div>
      <div className="mt-8">
        <div className="flex justify-between text-xs text-[var(--ink-2)] mb-2">
          <span>{team.filled_seats} of {team.seat_count} seats filled</span>
          <span>{filledPct}%</span>
        </div>
        <div className="h-2 rounded-full bg-[var(--section-tint)] overflow-hidden">
          <div className="h-full bg-[var(--app-action)] transition-all" style={{ width: `${filledPct}%` }} />
        </div>
      </div>
    </div>
  );
};

const TeamSectionNav = ({ navigate }) => {
  const items = [
    { label: "Today", path: "/home" },
    { label: "Team", path: "/team" },
    { label: "Results", path: "/home?panel=progress" },
  ];
  return (
    <nav aria-label="Team workspace" className="lg:sticky lg:top-6 lg:self-start">
      <div className="flex gap-2 overflow-x-auto rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-2 lg:flex-col lg:gap-1 lg:p-2">
        {items.map((item) => {
          const active = item.label === "Team";
          return (
            <button
              key={item.label}
              type="button"
              onClick={() => navigate(item.path)}
              aria-current={active ? "page" : undefined}
              className={`min-h-11 shrink-0 rounded-xl px-4 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-action)] lg:w-full lg:text-left ${
                active
                  ? "bg-[var(--accent-wash)] text-[var(--app-action)]"
                  : "text-[var(--ink-2)] hover:bg-[var(--section-tint)] hover:text-[var(--ink)]"
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>
    </nav>
  );
};

const StatCard = ({ label, value, sub, testid }) => (
  <div className="rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-5 sm:p-6" data-testid={testid}>
    <div className="text-xs tracking-[0.16em] uppercase text-[var(--app-action)] font-semibold mb-3">{label}</div>
    <div className="text-4xl font-semibold text-[var(--ink)] tabular-nums">{value}</div>
    {sub && <div className="text-sm text-[var(--ink-2)] mt-2">{sub}</div>}
  </div>
);

// ============================================================
// Member roster
// ============================================================
const MemberRoster = ({ members }) => (
  <section className="mt-2 mb-12" data-testid="team-roster">
    <header className="mb-4">
      <h2 className="text-xl font-semibold text-[var(--ink)]">Members</h2>
      <p className="mt-1 text-sm text-[var(--ink-2)]">Today's Commitments and Sprints</p>
    </header>
    <LeaderTable
      rows={members}
      getKey={(member) => member.user_id}
      rowTestId={(member) => `member-row-${member.user_id}`}
      columns={[
        { key: 'member', label: 'Member', render: (member) => <div className="flex min-w-40 items-center gap-3"><Avatar name={member.name || member.email} picture={member.picture} /><span className="font-medium">{member.name || member.email.split('@')[0]}{member.is_admin && <span className="ml-2 rounded-full bg-[var(--section-tint)] px-2 py-1 text-xs text-[var(--ink-2)]">Admin</span>}<span className="block text-xs font-normal text-[var(--ink-2)]">{member.email}</span></span></div> },
        { key: 'sprints', label: 'Sprints today', render: (member) => <div data-testid={`member-sprints-${member.user_id}`}><DayStrip count={6} completed={Math.min(6, Number(member.todays_sprints_completed) || 0)} active={0} compact className="min-w-[150px]" /></div> },
        { key: 'commitments', label: 'Commitments done', render: (member) => <span data-testid={`member-commit-${member.user_id}`}>{member.todays_commitments_completed}/{member.todays_commitments_total}</span> },
        { key: 'streak', label: 'Streak', render: (member) => <span data-testid={`member-streak-${member.user_id}`}>{member.current_streak || 0}d</span> },
        { key: 'last_active', label: 'Last active', render: (member) => member.last_active_at ? new Date(member.last_active_at).toLocaleDateString() : 'Not available' },
      ]}
    />
  </section>
);

const Avatar = ({ name, picture }) => {
  const initial = (name || "?").trim().charAt(0).toUpperCase();
  if (picture) {
  return <img src={picture} alt="" className="h-10 w-10 rounded-full bg-[var(--section-tint)] object-cover" />;
  }
  return (
    <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--section-tint)] font-semibold text-[var(--ink-2)]">
      {initial}
    </div>
  );
};

// ============================================================
// Private meeting reporting hierarchy
// ============================================================
const ReportingHierarchyPanel = ({ members, auth, onMessage }) => {
  const [hierarchy, setHierarchy] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const loadHierarchy = async () => {
      setLoading(true);
      setError("");
      try {
        const response = await fetch(`${API_URL}/api/teams/me/reporting-hierarchy`, {
          headers: auth(),
          credentials: "include",
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.detail || `HTTP ${response.status}`);
        if (active) setHierarchy(body.reporting_hierarchy || null);
      } catch (err) {
        if (active) setError(err.message || "Could not load reporting roles");
      } finally {
        if (active) setLoading(false);
      }
    };
    loadHierarchy();
    return () => { active = false; };
  }, [auth]);

  const updateGroup = (index, patch) => {
    setHierarchy((current) => ({
      ...current,
      groups: current.groups.map((group, groupIndex) => (
        groupIndex === index ? { ...group, ...patch } : group
      )),
    }));
  };

  const toggleRole = (groupIndex, field, userId, checked) => {
    setHierarchy((current) => {
      const groups = current.groups.map((group, index) => {
        if (index !== groupIndex) return group;
        const facilitators = new Set(group.facilitator_user_ids || []);
        const groupMembers = new Set(group.member_user_ids || []);
        if (field === "facilitator_user_ids") {
          if (checked) {
            facilitators.add(userId);
            groupMembers.add(userId);
          } else {
            facilitators.delete(userId);
          }
        } else if (checked) {
          groupMembers.add(userId);
        } else {
          groupMembers.delete(userId);
          facilitators.delete(userId);
        }
        return {
          ...group,
          facilitator_user_ids: Array.from(facilitators),
          member_user_ids: Array.from(groupMembers),
        };
      });
      return { ...current, groups };
    });
  };

  const toggleLeader = (userId, checked) => {
    setHierarchy((current) => {
      const leaders = new Set(current.organization_leader_user_ids || []);
      if (checked) leaders.add(userId);
      else leaders.delete(userId);
      return { ...current, organization_leader_user_ids: Array.from(leaders) };
    });
  };

  const addGroup = () => {
    const lead = members.find((member) => member.is_admin) || members[0];
    const groupNumber = (hierarchy?.groups?.length || 0) + 1;
    setHierarchy((current) => ({
      ...current,
      groups: [
        ...(current.groups || []),
        {
          group_id: `group_${Date.now().toString(36)}`,
          name: `Group ${groupNumber}`,
          facilitator_user_ids: lead ? [lead.user_id] : [],
          member_user_ids: lead ? [lead.user_id] : [],
        },
      ],
    }));
  };

  const removeGroup = (index) => {
    setHierarchy((current) => ({
      ...current,
      groups: current.groups.filter((_, groupIndex) => groupIndex !== index),
    }));
  };

  const save = async () => {
    if (!hierarchy?.groups?.length) {
      setError("Add at least one reporting group.");
      return;
    }
    if (hierarchy.groups.some((group) => (
      !group.name?.trim() || !(group.facilitator_user_ids || []).length
    ))) {
      setError("Every reporting group needs a name and at least one facilitator.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const response = await fetch(`${API_URL}/api/teams/me/reporting-hierarchy`, {
        method: "PUT",
        headers: auth(),
        credentials: "include",
        body: JSON.stringify({
          enabled: hierarchy.enabled !== false,
          organization_leader_user_ids: hierarchy.organization_leader_user_ids || [],
          groups: hierarchy.groups.map((group) => ({
            group_id: group.group_id,
            name: group.name.trim(),
            facilitator_user_ids: group.facilitator_user_ids || [],
            member_user_ids: group.member_user_ids || [],
          })),
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.detail || `HTTP ${response.status}`);
      setHierarchy(body.reporting_hierarchy);
      onMessage("Private Progress reporting roles saved.");
    } catch (err) {
      setError(err.message || "Could not save reporting roles");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mb-12 rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] overflow-hidden" data-testid="reporting-hierarchy-panel">
      <div className="px-5 py-5 border-b border-[var(--border-light)] flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="text-xs tracking-[0.16em] uppercase text-[var(--app-action)] font-semibold">Private Progress reports</div>
          <h2 className="mt-1 text-xl font-semibold text-[var(--ink)]">Reporting roles and groups</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--ink-2)]">
            Facilitators can start reportable recordings for their groups. Signed-in
            group members receive the shared report, and organization leaders receive
            the complete package. Authorized recipients can read transcripts for 90 days.
          </p>
        </div>
        {hierarchy && (
          <label className="inline-flex min-h-11 items-center gap-2 text-base text-[var(--ink)]">
            <input
              type="checkbox"
              checked={hierarchy.enabled !== false}
              onChange={(event) => setHierarchy({ ...hierarchy, enabled: event.target.checked })}
              className="h-5 w-5 accent-[var(--app-action)]"
              data-testid="reporting-hierarchy-enabled"
            />
            Reporting enabled
          </label>
        )}
      </div>

      {loading && <div className="px-6 py-10 text-sm text-[var(--ink-2)]">Loading reporting roles…</div>}
      {!loading && error && !hierarchy && <div className="px-6 py-8 text-sm text-[var(--error)]">{error}</div>}
      {!loading && hierarchy && (
        <div className="p-6 space-y-7">
          <div>
            <h3 className="text-base font-semibold text-[var(--ink)]">Organization leaders</h3>
            <p className="mt-1 text-sm text-[var(--ink-2)]">Leaders can view every group and individual report.</p>
            <div className="mt-3 grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {members.map((member) => (
                <label key={member.user_id} className="flex min-h-11 items-center gap-3 rounded-lg border border-[var(--border-light)] px-3 py-2 text-base text-[var(--ink)]">
                  <input
                    type="checkbox"
                    checked={(hierarchy.organization_leader_user_ids || []).includes(member.user_id)}
                    disabled={member.is_admin}
                    onChange={(event) => toggleLeader(member.user_id, event.target.checked)}
                    className="h-5 w-5 accent-[var(--app-action)]"
                    data-testid={`reporting-leader-${member.user_id}`}
                  />
                  <span className="truncate">{member.name || member.email}</span>
                  {member.is_admin && <span className="ml-auto text-xs uppercase text-[var(--ink-3)]">Owner</span>}
                </label>
              ))}
            </div>
          </div>

          <div className="space-y-4">
            {(hierarchy.groups || []).map((group, groupIndex) => (
              <div key={group.group_id || groupIndex} className="rounded-xl border border-[var(--border-light)] p-4" data-testid={`reporting-group-${groupIndex}`}>
                <div className="flex items-center gap-3">
                  <input
                    value={group.name || ""}
                    onChange={(event) => updateGroup(groupIndex, { name: event.target.value })}
                    className="min-h-11 min-w-0 flex-1 rounded-lg border border-[var(--border-light)] bg-[var(--surface)] px-3 text-base font-semibold text-[var(--ink)] focus:outline-none focus:border-[var(--app-action)]"
                    aria-label={`Reporting group ${groupIndex + 1} name`}
                  />
                  {(hierarchy.groups || []).length > 1 && (
                    <button type="button" onClick={() => removeGroup(groupIndex)} className="min-h-11 px-3 text-sm font-medium text-[var(--error)] hover:underline">
                      Remove
                    </button>
                  )}
                </div>
                <div className="mt-4 min-w-[420px] text-sm">
                  <div className="grid grid-cols-[minmax(180px,1fr)_90px_100px] text-xs uppercase tracking-[0.12em] text-[var(--ink-3)]">
                    <span className="pb-2 font-semibold">Member</span>
                    <span className="pb-2 text-center font-semibold">In group</span>
                    <span className="pb-2 text-center font-semibold">Facilitator</span>
                  </div>
                  <div className="divide-y divide-[var(--border-light)]">
                    {members.map((member) => (
                      <div key={member.user_id} className="grid grid-cols-[minmax(180px,1fr)_90px_100px] items-center">
                        <span className="py-3 text-[var(--ink)]">{member.name || member.email}</span>
                        <span className="py-2 text-center">
                          <input
                            type="checkbox"
                            checked={(group.member_user_ids || []).includes(member.user_id)}
                            onChange={(event) => toggleRole(groupIndex, "member_user_ids", member.user_id, event.target.checked)}
                            className="h-5 w-5 accent-[var(--app-action)]"
                            aria-label={`${member.name || member.email} belongs to ${group.name}`}
                            data-testid={`reporting-group-${groupIndex}-member-${member.user_id}`}
                          />
                        </span>
                        <span className="py-2 text-center">
                          <input
                            type="checkbox"
                            checked={(group.facilitator_user_ids || []).includes(member.user_id)}
                            onChange={(event) => toggleRole(groupIndex, "facilitator_user_ids", member.user_id, event.target.checked)}
                            className="h-5 w-5 accent-[var(--app-action)]"
                            aria-label={`${member.name || member.email} facilitates ${group.name}`}
                            data-testid={`reporting-group-${groupIndex}-facilitator-${member.user_id}`}
                          />
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between gap-3 flex-wrap">
            <button type="button" onClick={addGroup} className="min-h-11 px-3 text-base font-semibold text-[var(--app-action)] hover:underline" data-testid="reporting-add-group">
              + Add reporting group
            </button>
            <button type="button" onClick={save} disabled={saving} className="min-h-11 rounded-full bg-[var(--app-action)] px-5 text-base font-medium text-[var(--app-on-action)] hover:bg-[var(--app-action-hover)] disabled:opacity-50" data-testid="reporting-save">
              {saving ? "Saving…" : "Save reporting roles"}
            </button>
          </div>
          {error && <p className="text-sm text-[var(--error)]" data-testid="reporting-error">{error}</p>}
        </div>
      )}
    </div>
  );
};

// ============================================================
// Invite panel
// ============================================================
const InvitePanel = ({ invites, openSeats, auth, onChanged, onMessage }) => {
  const [emailsRaw, setEmailsRaw] = useState("");
  const [busy, setBusy] = useState(false);
  const cleaned = emailsRaw
    .split(/[\n,;]/)
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length > 3 && s.includes("@"));

  const sendInvites = async () => {
    if (cleaned.length === 0) return;
    setBusy(true);
    try {
      const r = await fetch(`${API_URL}/api/teams/me/invite`, {
        method: "POST",
        headers: auth(),
        credentials: "include",
        body: JSON.stringify({ emails: cleaned }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.detail || `HTTP ${r.status}`);
      onMessage(`Invited ${d.invited.length} new seat${d.invited.length === 1 ? "" : "s"}.`);
      setEmailsRaw("");
      onChanged();
    } catch (e) {
      onMessage(e.message);
    } finally {
      setBusy(false);
    }
  };

  const resend = async (token) => {
    try {
      const r = await fetch(`${API_URL}/api/teams/me/invite/${token}/resend`, {
        method: "POST", headers: auth(), credentials: "include",
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.detail || `HTTP ${r.status}`);
      onMessage("Invite resent.");
      onChanged();
    } catch (e) { onMessage(e.message); }
  };

  const cancel = async (token) => {
    if (!(await deferWithUndo('Invite cancelled. The link will stop working.'))) return;
    try {
      const r = await fetch(`${API_URL}/api/teams/me/invite/${token}`, {
        method: "DELETE", headers: auth(), credentials: "include",
      });
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        throw new Error(d.detail || `HTTP ${r.status}`);
      }
      onMessage("Invite cancelled.");
      onChanged();
    } catch (e) { onMessage(e.message); }
  };

  const pending = invites.filter((i) => i.status === "pending");
  const accepted = invites.filter((i) => i.status === "accepted");
  const cancelled = invites.filter((i) => i.status === "cancelled");

  return (
    <div className="rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] overflow-hidden" data-testid="team-invites-panel">
      <div className="px-5 py-4 border-b border-[var(--border-light)] flex items-baseline justify-between flex-wrap gap-2">
        <h2 className="text-xl font-semibold text-[var(--ink)]">Invites</h2>
        <span className="text-sm text-[var(--ink-2)]">{openSeats} open seat{openSeats === 1 ? "" : "s"} available</span>
      </div>

      <div className="px-5 py-5 border-b border-[var(--border-light)] bg-[var(--section-tint)]">
        <label className="block text-base font-semibold text-[var(--ink)] mb-2">Invite more people</label>
        <textarea
          rows={3}
          value={emailsRaw}
          onChange={(e) => setEmailsRaw(e.target.value)}
          placeholder={"alice@team.com\nbob@team.com"}
          className="min-h-11 w-full rounded-lg border border-[var(--border-light)] bg-[var(--surface)] px-4 py-2.5 text-base text-[var(--ink)] focus:outline-none focus:border-[var(--app-action)] font-mono"
          data-testid="team-invite-emails-input"
        />
        <div className="mt-3 flex items-center justify-between gap-3 flex-wrap">
          <span className="text-sm text-[var(--ink-2)]">
            {cleaned.length} email{cleaned.length === 1 ? "" : "s"} parsed
          </span>
          <button
            onClick={sendInvites}
            disabled={busy || cleaned.length === 0 || cleaned.length > openSeats}
            className="min-h-11 rounded-full bg-[var(--app-action)] px-5 hover:bg-[var(--app-action-hover)] disabled:opacity-50 text-[var(--app-on-action)] font-medium text-base transition"
            data-testid="team-send-invites-btn"
          >
            {busy ? "Sending…" : cleaned.length > openSeats ? "Not enough seats" : `Send ${cleaned.length || ""} invite${cleaned.length === 1 ? "" : "s"}`}
          </button>
        </div>
      </div>

      <InviteTable title="Pending" items={pending} renderActions={(i) => (
        <div className="flex gap-2">
          <button onClick={() => resend(i.invite_id)} className="min-h-11 px-2 text-sm text-[var(--app-action)] hover:underline"
            data-testid={`invite-resend-${i.email.replace(/[^a-z0-9]/g,'')}`}>Resend</button>
          <span className="text-[var(--line-strong)]">·</span>
          <button onClick={() => cancel(i.invite_id)} className="min-h-11 px-2 text-sm text-[var(--error)] hover:underline"
            data-testid={`invite-cancel-${i.email.replace(/[^a-z0-9]/g,'')}`}>Cancel</button>
        </div>
      )} />
      {accepted.length > 0 && (
        <InviteTable title="Accepted" items={accepted} muted />
      )}
      {cancelled.length > 0 && (
        <InviteTable title="Cancelled" items={cancelled} muted />
      )}
    </div>
  );
};

const InviteTable = ({ title, items, renderActions, muted }) => (
  <div data-testid={`invite-section-${title.toLowerCase()}`}>
    <div className="px-5 pt-5 pb-2 text-xs tracking-[0.16em] uppercase text-[var(--app-action)] font-semibold">
      {title} · {items.length}
    </div>
    <ul className={`px-6 pb-4 ${muted ? "opacity-70" : ""}`}>
      {items.map((i) => (
        <li key={i.invite_id || i.email} className="py-2 flex items-center justify-between gap-3 flex-wrap text-sm">
          <div>
            <span className="text-[var(--ink)]">{i.email}</span>
            {i.expired && (
              <span className="ml-2 text-xs tracking-[0.12em] uppercase text-[var(--error)] font-semibold">
                Expired
              </span>
            )}
          </div>
          {renderActions ? renderActions(i) : null}
        </li>
      ))}
    </ul>
  </div>
);

// ============================================================
// Expand seats modal
// ============================================================
const ExpandSeatsModal = ({ team, onClose, onSuccess, auth }) => {
  const [add, setAdd] = useState(1);
  // Raw text while the seats field is being edited (null = mirror add).
  const [addInput, setAddInput] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState("");

  const newCount = team.seat_count + add;
  const monthly = team.billing_period === "monthly";
  const tier =
    newCount >= 50 ? { label: "50+ member tier", per: monthly ? 10 : 120 } :
    newCount >= 26 ? { label: "Organization tier", per: monthly ? 15 : 145 } :
    newCount >= 10 ? { label: "Volume tier 2", per: monthly ? 20 : 175 } :
    { label: "Tier 1", per: monthly ? 25 : 200 };

  const go = async () => {
    setSubmitting(true);
    setErr("");
    try {
      const r = await fetch(`${API_URL}/api/teams/me/seats/expand`, {
        method: "POST",
        headers: auth(),
        credentials: "include",
        body: JSON.stringify({ additional_seats: add }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.detail || `HTTP ${r.status}`);
      onSuccess(d.added);
    } catch (e) {
      setErr(e.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AccessibleDialog
      open
      onOpenChange={(next) => { if (!next) onClose(); }}
      title="Add seats"
      description="Stripe will prorate the cost for the rest of the current period. New volume tier price applies if you cross a threshold."
      overlayClassName="fixed inset-0 z-[100] flex items-start sm:items-center justify-center bg-black/40 backdrop-blur-sm p-4 overflow-y-auto"
      className="relative w-full max-w-md bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] shadow-2xl my-8 p-6 sm:p-8"
      overlayTestId="expand-seats-modal"
    >
        <button onClick={onClose} className="absolute right-3 top-3 inline-flex h-11 w-11 items-center justify-center rounded-full text-[var(--ink-2)] hover:bg-[var(--section-tint)] hover:text-[var(--ink)] text-2xl"
          aria-label="Close seats dialog" data-testid="expand-seats-close">×</button>
        <h2 className="text-2xl font-semibold text-[var(--ink)]">Add seats</h2>
        <p className="mt-2 text-base text-[var(--ink-2)] leading-[1.6]">
          Stripe will prorate the cost for the rest of the current period. New volume tier price applies if you cross a threshold.
        </p>

        <div className="mt-6">
          <label className="text-base font-semibold text-[var(--ink)]">How many seats to add?</label>
          <div className="mt-2 flex items-center gap-3">
            <button onClick={() => setAdd(Math.max(1, add - 1))}
              className="h-11 w-11 rounded-full border border-[var(--app-action)] text-[var(--app-action)] text-lg"
              data-testid="expand-decrement">−</button>
            <input type="number" min={1} max={500} value={addInput ?? add}
              onChange={(e) => {
                const raw = e.target.value;
                setAddInput(raw);
                const n = parseInt(raw, 10);
                if (Number.isFinite(n) && n >= 1) setAdd(Math.min(n, 500));
              }}
              onBlur={() => {
                const n = parseInt(addInput ?? "", 10);
                if (Number.isFinite(n)) setAdd(Math.min(Math.max(n, 1), 500));
                setAddInput(null);
              }}
              className="min-h-11 w-24 rounded-lg border border-[var(--border-light)] bg-[var(--surface)] px-3 py-2 text-center text-base text-[var(--ink)]"
              data-testid="expand-input" />
            <button onClick={() => setAdd(add + 1)}
              className="h-11 w-11 rounded-full border border-[var(--app-action)] text-[var(--app-action)] text-lg"
              data-testid="expand-increment">+</button>
          </div>
        </div>

        <div className="mt-6 rounded-xl border border-[var(--border-light)] bg-[var(--surface)] p-4 text-base space-y-1">
          <div className="flex justify-between">
            <span className="text-[var(--ink-2)]">New seat count</span>
            <span className="font-semibold text-[var(--ink)]">{newCount}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[var(--ink-2)]">Per seat after expansion</span>
            <span className="font-semibold text-[var(--ink)]">${tier.per} / {team.billing_period === "monthly" ? "mo" : "yr"}</span>
          </div>
          <div className="text-sm text-[var(--app-action)] pt-1">{tier.label}</div>
        </div>

        {err && (
          <div className="mt-4 text-sm text-[var(--error)] bg-[var(--error-wash)] border border-[var(--error-wash)] rounded-lg px-3 py-2"
            data-testid="expand-error">{err}</div>
        )}

        <button onClick={go} disabled={submitting}
          className="mt-6 min-h-11 w-full rounded-full bg-[var(--app-action)] py-2.5 hover:bg-[var(--app-action-hover)] disabled:opacity-50 text-[var(--app-on-action)] text-base font-medium transition"
          data-testid="expand-submit">
          {submitting ? "Updating Stripe…" : `Add ${add} seat${add === 1 ? "" : "s"}`}
        </button>
    </AccessibleDialog>
  );
};

export default TeamDashboardPage;
