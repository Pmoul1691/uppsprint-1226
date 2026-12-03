import React from 'react';
import { KPICard, BusinessResponseCard } from './cards';
import { TOUCH_ORDER, TOUCH_LABEL } from './constants';
import BirthdayCard from '../BirthdayCard';
import LoadMoreButton from './LoadMoreButton';
import { SimpleContactRow, SixTouchContactRow } from './ContactRows';

/* Simple + Six-Touch dashboard views, extracted from RelationshipManagementPage (Phase 3). */
export const SimpleView = ({ today, stats, config, isWeekend, busyId, logTouch, handleClearConfig, loadMoreContacts, loadMoreBusy, isDarkMode }) => {
  const cardBg = isDarkMode ? "bg-[#202124] border-neutral-800" : "bg-[var(--surface)] border-[var(--border-light)]";
  const innerBg = isDarkMode ? "bg-[#292a2d] border-neutral-800" : "bg-[var(--section-tint)] border-[var(--border-light)]";
  const text = isDarkMode ? "text-white" : "text-[var(--ink)]";
  const subtext = isDarkMode ? "text-neutral-400" : "text-[var(--text-secondary)]";
  const action = "text-[var(--app-action)]";

  const todayCount = stats?.today ?? 0;
  const weekCount = stats?.this_week ?? 0;
  const uniquePeople = stats?.unique_people ?? 0;
  const dayOfCycle = today?.day_of_cycle ?? 1;
  const cycleDays = today?.business_days_in_cycle ?? 21;
  const progressPct = Math.min(100, Math.round((dayOfCycle / cycleDays) * 100));
  const smartResortOn = !!today?.smart_resort;

  return (
    <>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6" data-testid="rm-kpi-row">
        <KPICard label="Touched today" value={todayCount} highlight isDarkMode={isDarkMode} testid="rm-kpi-today" />
        <KPICard label="This week" value={weekCount} isDarkMode={isDarkMode} testid="rm-kpi-week" />
        <KPICard label="Unique people (30d)" value={uniquePeople} isDarkMode={isDarkMode} testid="rm-kpi-unique" />
        <KPICard
          label={`Day ${dayOfCycle} of ${cycleDays}`}
          value={`${progressPct}%`}
          subValue={`${config.cycle_days}-day cycle`}
          isDarkMode={isDarkMode}
          testid="rm-kpi-cycle"
        />
      </div>

      <div className={`mb-5 p-4 rounded-xl border flex flex-wrap items-center justify-between gap-3 ${innerBg}`}>
        <div className={`text-sm ${text}`}>
          <span className="font-semibold">Tag:</span> <code className={action}>{config.tag}</code>
          <span className={`ml-3 ${subtext}`}>
            {today?.roster_count || config.roster_count} contacts · {today?.slice_size || 0} per business day
          </span>
          {smartResortOn && (
            <span className="ml-3 inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full font-semibold bg-[var(--app-action-dim)] text-[var(--app-action)]" data-testid="rm-smart-resort-badge">
              Smart resort on
            </span>
          )}
        </div>
        <button
          onClick={handleClearConfig}
          className={`text-xs ${isDarkMode ? "text-red-400" : "text-red-600"} underline`}
          data-testid="rm-clear-config-btn"
        >
          Stop daily outreach
        </button>
      </div>

      {/* Top-level "load more" pill (mirrors the bottom button, same action) */}
      {!isWeekend && today?.contacts?.length > 0 && (
        <div className="mb-4 flex items-center justify-between gap-3" data-testid="rm-load-more-bar">
          <p className={`text-xs ${subtext}`}>
            Showing {today.contacts.length} contacts
            {today.loaded_batches > 1 && ` (${today.loaded_batches} batches loaded)`}
          </p>
          <LoadMoreButton
            loaded={today.loaded_batches || 1}
            batchSize={today.batch_size || today.slice_size || 0}
            hasMore={today.has_more}
            onClick={loadMoreContacts}
            busy={loadMoreBusy}
            isDarkMode={isDarkMode}
            position="top"
          />
        </div>
      )}

      {isWeekend ? (
        <div className={`rounded-2xl border p-10 text-center ${cardBg}`} data-testid="rm-weekend">
          <h2 className={`text-xl font-semibold mb-2 ${text}`}>It's the weekend.</h2>
          <p className={subtext}>Your next outreach sprint runs Monday morning. Rest. Recover.</p>
        </div>
      ) : today?.contacts?.length === 0 ? (
        <div className={`rounded-2xl border p-10 text-center ${cardBg}`} data-testid="rm-empty">
          <h2 className={`text-xl font-semibold mb-2 ${text}`}>No contacts in today's slice.</h2>
          <p className={subtext}>Either you have fewer contacts than business days in the cycle, or you've already cycled through.</p>
        </div>
      ) : (
        <div className="space-y-3" data-testid="rm-contact-list">
          {today.contacts.map((c) => (
            <SimpleContactRow
              key={c.id}
              contact={c}
              busyId={busyId}
              onAction={logTouch}
              isDarkMode={isDarkMode}
            />
          ))}
          <div className="pt-2">
            <LoadMoreButton
              loaded={today.loaded_batches || 1}
              batchSize={today.batch_size || today.slice_size || 0}
              hasMore={today.has_more}
              onClick={loadMoreContacts}
              busy={loadMoreBusy}
              isDarkMode={isDarkMode}
              position="bottom"
            />
          </div>
        </div>
      )}
    </>
  );
};

export const SixTouchView = ({ today, stats, templates, config, isWeekend, busyId, logTouch, loadConversation, handleClearConfig, loadMoreContacts, loadMoreBusy, isDarkMode }) => {
  const cardBg = isDarkMode ? "bg-[#202124] border-neutral-800" : "bg-[var(--surface)] border-[var(--border-light)]";
  const innerBg = isDarkMode ? "bg-[#292a2d] border-neutral-800" : "bg-[var(--section-tint)] border-[var(--border-light)]";
  const text = isDarkMode ? "text-white" : "text-[var(--ink)]";
  const subtext = isDarkMode ? "text-neutral-400" : "text-[var(--text-secondary)]";
  const action = "text-[var(--app-action)]";

  const todayCount = today?.touched_today_count ?? 0;
  const weekCount = stats?.this_week ?? 0;
  const dueCount = today?.due_count ?? 0;
  const breakdown = today?.touch_type_breakdown || {};
  const businessResponse = templates?.business_response || "";

  return (
    <>
      {/* Birthday card (Google Contacts) */}
      <BirthdayCard isDarkMode={isDarkMode} windowDays={14} />

      {/* Pinned business-conversation reminder */}
      {businessResponse && (
        <BusinessResponseCard text={businessResponse} isDarkMode={isDarkMode} />
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6" data-testid="rm-kpi-row">
        <KPICard label="Touched today" value={todayCount} highlight isDarkMode={isDarkMode} testid="rm-kpi-today" />
        <KPICard label="This week" value={weekCount} isDarkMode={isDarkMode} testid="rm-kpi-week" />
        <KPICard label="Due today" value={dueCount} isDarkMode={isDarkMode} testid="rm-kpi-due" />
        <KPICard
          label="Cycle"
          value={`${config.cycle_months}mo`}
          subValue={config.use_tiers ? "tier-aware" : "uniform"}
          isDarkMode={isDarkMode}
          testid="rm-kpi-cycle"
        />
      </div>

      {/* Channel breakdown */}
      <div className={`mb-6 p-5 rounded-2xl border ${cardBg}`} data-testid="rm-channel-breakdown">
        <div className="flex items-center justify-between mb-3">
          <h3 className={`text-sm font-semibold uppercase tracking-wide ${action}`}>Touch coverage this cycle</h3>
          <span className={`text-xs ${subtext}`}>cycle started {today?.cycle_start || config.anchor_date}</span>
        </div>
        <div className="grid grid-cols-3 md:grid-cols-6 gap-3">
          {TOUCH_ORDER.map((t) => (
            <div key={t} className={`p-3 rounded-xl border ${innerBg}`} data-testid={`rm-breakdown-${t}`}>
              <div className={`text-xs uppercase ${subtext}`}>{TOUCH_LABEL[t]}</div>
              <div className={`text-2xl font-bold mt-1 ${text}`}>{breakdown[t] || 0}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Roster meta */}
      <div className={`mb-5 p-4 rounded-xl border flex flex-wrap items-center justify-between gap-3 ${innerBg}`}>
        <div className={`text-sm ${text}`}>
          <span className="font-semibold">Tag:</span> <code className={action}>{config.tag}</code>
          <span className={`ml-3 ${subtext}`}>
            {today?.roster_count || config.roster_count} contacts · {today?.daily_target || 0} due per day
          </span>
          {config.use_tiers && (
            <span className="ml-3 inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full font-semibold bg-[var(--app-action-dim)] text-[var(--app-action)]" data-testid="rm-tiers-badge">
              Tier cadence on
            </span>
          )}
        </div>
        <button
          onClick={handleClearConfig}
          className={`text-xs ${isDarkMode ? "text-red-400" : "text-red-600"} underline`}
          data-testid="rm-clear-config-btn"
        >
          Stop daily outreach
        </button>
      </div>

      {/* Top-level "load more" pill */}
      {!isWeekend && today?.contacts?.length > 0 && (
        <div className="mb-4 flex items-center justify-between gap-3" data-testid="rm-load-more-bar">
          <p className={`text-xs ${subtext}`}>
            Showing {today.contacts.length} of {today.due_count || today.contacts.length} due
            {today.loaded_batches > 1 && ` (${today.loaded_batches} batches loaded)`}
          </p>
          <LoadMoreButton
            loaded={today.loaded_batches || 1}
            batchSize={today.batch_size || today.daily_target || 0}
            hasMore={today.has_more}
            onClick={loadMoreContacts}
            busy={loadMoreBusy}
            isDarkMode={isDarkMode}
            position="top"
          />
        </div>
      )}

      {/* Roster */}
      {isWeekend ? (
        <div className={`rounded-2xl border p-10 text-center ${cardBg}`} data-testid="rm-weekend">
          <h2 className={`text-xl font-semibold mb-2 ${text}`}>It's the weekend.</h2>
          <p className={subtext}>Your next outreach sprint runs Monday morning. Rest. Recover.</p>
        </div>
      ) : today?.contacts?.length === 0 ? (
        <div className={`rounded-2xl border p-10 text-center ${cardBg}`} data-testid="rm-empty">
          <h2 className={`text-xl font-semibold mb-2 ${text}`}>Nothing due today.</h2>
          <p className={subtext}>You're caught up. New contacts will surface as their next touch comes due.</p>
        </div>
      ) : (
        <div className="space-y-3" data-testid="rm-contact-list">
          {today.contacts.map((c) => (
            <SixTouchContactRow
              key={c.id}
              contact={c}
              templates={templates?.touches || []}
              busyId={busyId}
              onAction={logTouch}
              loadConversation={loadConversation}
              isDarkMode={isDarkMode}
            />
          ))}
          <div className="pt-2">
            <LoadMoreButton
              loaded={today.loaded_batches || 1}
              batchSize={today.batch_size || today.daily_target || 0}
              hasMore={today.has_more}
              onClick={loadMoreContacts}
              busy={loadMoreBusy}
              isDarkMode={isDarkMode}
              position="bottom"
            />
          </div>
        </div>
      )}
    </>
  );
};

// ---------- Components ----------


