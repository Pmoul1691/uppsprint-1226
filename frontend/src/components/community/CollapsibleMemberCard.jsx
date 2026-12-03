import React, { createContext, useContext, useId } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import useCardPreferences from './useCardPreferences';
import './collapsibleMemberCard.css';

const CardToggleContext = createContext(null);
export function MemberCardTitle({ children, className = '' }) {
  const props = useContext(CardToggleContext);
  return <button type="button" {...props} className={`rounded text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-action)] ${className}`}>{children}</button>;
}

// Content stays mounted, so polling, forms, room invitations and recap choices
// retain their existing behavior while the member hides the visual detail.
export default function CollapsibleMemberCard({
  cardKey, title, activeCount = 0, weeklySprints, children, className = '', header = false,
}) {
  const { states, loading, saving, error, save } = useCardPreferences();
  const collapsed = states[cardKey] === true;
  const id = useId();
  const label = `${collapsed ? 'Expand' : 'Collapse'} ${title}`;
  const toggle = () => save({ [cardKey]: !collapsed });
  const Icon = collapsed ? ChevronDown : ChevronUp;
  const titleProps = { onClick: toggle, disabled: loading || saving, 'aria-expanded': !collapsed, 'aria-controls': id };
  return <div className={`member-collapse relative min-h-14 min-w-0 rounded-[24px] bg-white ${className}`}
    data-card-key={cardKey} data-collapsed={collapsed}>
    {(collapsed || header) && <div className={`${header ? '' : 'absolute inset-x-0 top-0 z-[1] bg-white'} flex min-h-14 items-center gap-2 rounded-[24px] border border-[#E4E4EB] px-4 py-2 pr-14 sm:px-5 sm:pr-14`}>
      <button type="button" onClick={toggle} disabled={loading || saving}
        aria-expanded={!collapsed} aria-controls={id}
        className="min-w-0 flex-1 rounded-lg text-left text-sm font-semibold text-[var(--ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-action)]">
        <span className="block truncate">{title}</span>
        {collapsed && <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs font-normal text-[var(--text-secondary)]">
          {activeCount > 0 && <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />{activeCount} active now</span>}
          {weeklySprints != null && <span>{weeklySprints} Sprints this week</span>}
        </span>}
      </button>
    </div>}
      <button type="button" aria-label={label} aria-expanded={!collapsed} aria-controls={id}
        disabled={loading || saving} onClick={toggle}
        className="absolute right-2 top-2 z-10 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-[var(--ink)] hover:bg-[var(--surface)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-action)]">
        <Icon size={18} aria-hidden="true" />
      </button>
    <div className="member-collapse-grid" data-open={!collapsed} aria-hidden={collapsed} inert={collapsed}>
      <div className="member-collapse-clip"><div id={id}><CardToggleContext.Provider value={titleProps}>{children}</CardToggleContext.Provider></div></div>
    </div>
    {error && <p role="alert" className="px-4 pb-3 text-xs text-[var(--status-error)]">{error}</p>}
  </div>;
}
