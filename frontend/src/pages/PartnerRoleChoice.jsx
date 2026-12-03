import { Check, CircleHelp, Compass, ShieldCheck } from "lucide-react";
import { brokerageRoles, isBrokerageProgram, partnerRoles, rememberPartnerRole } from "./partnerProgramUtils";

const icons = { member: Compass, mentor: CircleHelp, admin: ShieldCheck };

export default function PartnerRoleChoice({ value, onChange, org }) {
  const roles = isBrokerageProgram(org)
    ? brokerageRoles.map((role) => ({ ...role, title: org?.labels?.[role.value] || role.title }))
    : partnerRoles;
  return (
    <fieldset className="mt-6">
      <legend className="text-sm font-semibold">Which best describes you?</legend>
      <p className="mt-1 text-sm leading-6 text-[var(--text-secondary)]">
        This helps us show the right starting point. Your organization code confirms what you can access.
      </p>
      <div className="mt-3 grid gap-2">
        {roles.map((role) => {
          const Icon = icons[role.value];
          const selected = value === role.value;
          return (
            <label key={role.value} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors ${selected ? "border-[var(--accent)] bg-[var(--accent-dim)]" : "border-[var(--border-light)] bg-[var(--bg-primary)] hover:border-[var(--accent)]"}`}>
              <input className="sr-only" type="radio" name="partner-role" value={role.value} checked={selected} onChange={() => { rememberPartnerRole(role.value); onChange(role.value); }} />
              <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${selected ? "bg-[var(--accent)] text-[var(--surface)]" : "bg-[var(--section-tint)] text-[var(--accent)]"}`}>
                {selected ? <Check size={16} /> : <Icon size={16} />}
              </span>
              <span className="min-w-0"><span className="block text-sm font-semibold">{role.title}</span><span className="mt-0.5 block text-xs leading-5 text-[var(--text-secondary)]">{role.description}</span></span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}