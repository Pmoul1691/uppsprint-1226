import React, { useState, useEffect } from 'react';
import { SPRINT_SCHEDULE, SPRINT_DURATION_OPTIONS, BREAK_DURATION_OPTIONS, LUNCH_BREAK, getDayStartTime, setDayStartTime, buildSprintSchedule, hhmmToMinutes, DEFAULT_DAY_START } from '../utils/constants';
import WhyTooltip, { WHY_CONTENT } from './WhyTooltip';
import { EnhancedButton } from './ui/enhanced-button';
import ProFeatureGate from './ProFeatureGate';
import AccessibleDialog from '@/components/a11y/AccessibleDialog';

/**
 * DayTimeline, a proportional-width strip of the whole day: each sprint's
 * focus block, its 15-min recovery, and the 30-min lunch between sprints 3 and
 * 4. Widths re-derive live from the selected durations so the picture stays
 * honest as the user edits. Lunch is inserted after Sprint 3.
 */
const DayTimeline = ({ schedule, durations, breakDuration, isDarkMode, textSecondary }) => {
  // Build the ordered list of segments.
  const segments = [];
  schedule.forEach((sprint) => {
    const focus = durations[sprint.id] ?? sprint.defaultDuration ?? sprint.focus;
    segments.push({ key: `s${sprint.id}-focus`, minutes: focus, kind: 'focus', label: `S${sprint.id}` });
    segments.push({ key: `s${sprint.id}-rec`, minutes: breakDuration, kind: 'recovery', label: '' });
    if (sprint.id === 3) {
      segments.push({ key: 'lunch', minutes: LUNCH_BREAK.minutes, kind: 'lunch', label: 'Lunch' });
    }
  });
  const total = segments.reduce((acc, s) => acc + s.minutes, 0) || 1;

  const colorFor = (kind) => {
    if (kind === 'focus') return 'var(--app-action)';
    if (kind === 'lunch') return '#0F9D58';
    return isDarkMode ? '#3c4043' : 'var(--border-light)'; // recovery
  };

  return (
    <div className="mb-6" data-testid="day-timeline">
      <div className={`flex w-full h-7 rounded-lg overflow-hidden border ${isDarkMode ? 'border-[#3c4043]' : 'border-[var(--border-light)]'}`}>
        {segments.map((seg) => (
          <div
            key={seg.key}
            title={`${seg.label || (seg.kind === 'recovery' ? 'Recovery' : '')} · ${seg.minutes} min`}
            style={{ width: `${(seg.minutes / total) * 100}%`, backgroundColor: colorFor(seg.kind) }}
            className="flex items-center justify-center overflow-hidden"
          >
            {seg.kind !== 'recovery' && (seg.minutes / total) > 0.06 && (
              <span className="text-[9px] font-bold text-white whitespace-nowrap px-1">{seg.label}</span>
            )}
          </div>
        ))}
      </div>
      <div className={`flex items-center gap-4 mt-2 text-[10px] ${textSecondary}`}>
        <span className="flex items-center gap-1"><span className="inline-block w-2.5 h-2.5 rounded-sm bg-app-action" /> Focus</span>
        <span className="flex items-center gap-1"><span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: isDarkMode ? '#3c4043' : 'var(--border-light)' }} /> 15-min recovery</span>
        <span className="flex items-center gap-1"><span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: '#0F9D58' }} /> Lunch (30 min)</span>
      </div>
    </div>
  );
};

/**
 * SprintSettings - Customize sprint durations per sprint
 * Allows users to set different durations for each of the 6 daily sprints
 */
const SprintSettings = ({ isDarkMode, isOpen, onClose, onSave, isPro = false, user }) => {
  const [sprintDurations, setSprintDurations] = useState({});
  const [breakDuration, setBreakDuration] = useState(15);
  const [dayStartTime, setDayStartValue] = useState(DEFAULT_DAY_START);
  const [saving, setSaving] = useState(false);
  const [icsSlots, setIcsSlots] = useState([1, 2, 3, 4, 5, 6]);
  const [icsSending, setIcsSending] = useState(false);
  const [icsMessage, setIcsMessage] = useState(null);

  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const token = localStorage.getItem('ultradia-token');

  // Load current settings
  useEffect(() => {
    const loadSettings = async () => {
      // First try localStorage
      const saved = localStorage.getItem('ultradia-sprint-durations');
      const savedBreak = localStorage.getItem('ultradia-break-duration');
      
      if (saved) {
        setSprintDurations(JSON.parse(saved));
      }
      if (savedBreak) {
        setBreakDuration(parseInt(savedBreak));
      }
      setDayStartValue(getDayStartTime());

      // Then try API
      if (token) {
        try {
          const res = await fetch(`${API_URL}/api/user/preferences`, {
            headers: { 'Authorization': `Bearer ${token}` }
          });
          if (res.ok) {
            const data = await res.json();
            if (data.sprint_durations) {
              setSprintDurations(data.sprint_durations);
            }
            if (data.break_duration) {
              setBreakDuration(data.break_duration);
            }
            if (data.day_start_time) {
              setDayStartValue(data.day_start_time);
            }
          }
        } catch (e) {
          console.error('Error loading sprint settings:', e);
        }
      }

      // Default to each sprint's canonical duration if not loaded
      if (!saved) {
        const defaults = {};
        SPRINT_SCHEDULE.forEach(sprint => {
          defaults[sprint.id] = sprint.defaultDuration ?? sprint.focus;
        });
        setSprintDurations(defaults);
      }
    };

    if (isOpen) {
      loadSettings();
    }
  }, [isOpen, API_URL, token]);

  const handleDurationChange = (sprintId, duration) => {
    setSprintDurations(prev => ({
      ...prev,
      [sprintId]: duration
    }));
  };

  const handleSave = async () => {
    setSaving(true);

    // Save to localStorage (setDayStartTime also notifies the app so the
    // schedule/timer re-derive live without a reload).
    localStorage.setItem('ultradia-sprint-durations', JSON.stringify(sprintDurations));
    localStorage.setItem('ultradia-break-duration', breakDuration.toString());
    setDayStartTime(dayStartTime);

    // Save to backend
    if (token) {
      try {
        await fetch(`${API_URL}/api/user/preferences`, {
          method: 'PUT',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ 
            sprint_durations: sprintDurations,
            break_duration: breakDuration,
            day_start_time: dayStartTime
          })
        });
      } catch (e) {
        console.error('Error saving sprint settings:', e);
      }
    }

    setSaving(false);
    if (onSave) onSave({ sprintDurations, breakDuration, dayStartTime });
    onClose();
  };

  const toggleIcsSlot = (id) => {
    setIcsMessage(null);
    setIcsSlots((prev) =>
      prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id].sort((a, b) => a - b)
    );
  };

  const handleEmailCalendar = async () => {
    if (!icsSlots.length || icsSending) return;
    setIcsSending(true);
    setIcsMessage(null);
    try {
      const res = await fetch(`${API_URL}/api/sprints/calendar-email`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ slots: icsSlots }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setIcsMessage({ type: 'success', text: `Sent to ${data.email || 'your email'} - open the attachment to add the events.` });
      } else {
        setIcsMessage({ type: 'error', text: data.detail || 'Could not send the email. Try again shortly.' });
      }
    } catch (e) {
      setIcsMessage({ type: 'error', text: 'Could not send the email. Try again shortly.' });
    }
    setIcsSending(false);
  };

  const handleResetAll = () => {
    const defaults = {};
    SPRINT_SCHEDULE.forEach(sprint => {
      defaults[sprint.id] = sprint.defaultDuration ?? sprint.focus;
    });
    setSprintDurations(defaults);
    setBreakDuration(15);
    setDayStartValue(DEFAULT_DAY_START);
  };

  // Styling
  const cardBg = isDarkMode ? 'bg-[#202124]' : 'bg-[var(--surface)]';
  const textPrimary = isDarkMode ? 'text-white' : 'text-[var(--ink)]';
  const textSecondary = isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]';
  const borderColor = isDarkMode ? 'border-neutral-800' : 'border-[var(--border-light)]';

  const cognitiveColors = {
    peak: 'bg-app-action/20 border-app-action',
    high: 'bg-app-action/20 border-app-action',
    moderate: 'bg-[#9aa0a6]/20 border-[#9aa0a6]',
    low: 'bg-[#0F9D58]/20 border-[#0F9D58]'
  };

  const previewSchedule = buildSprintSchedule(hhmmToMinutes(dayStartTime));

  return (
    <AccessibleDialog
      open={isOpen}
      onOpenChange={(next) => { if (!next) onClose(); }}
      title="Sprint Duration Settings"
      description="Adjust focus and recovery duration settings for your schedule."
      overlayClassName="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4"
      className={`w-full max-w-2xl rounded-2xl ${cardBg} border ${borderColor} max-h-[90vh] overflow-hidden`}
      overlayTestId="sprint-settings-modal"
    >
          {/* Header */}
          <div className={`px-6 py-4 border-b ${borderColor} flex items-center justify-between`}>
            <div className="flex items-center gap-2">
              <h2 className={`text-lg font-semibold ${textPrimary}`}>Sprint Duration Settings</h2>
              <WhyTooltip 
                content={WHY_CONTENT.ninetyMinutes}
                isDarkMode={isDarkMode}
                position="bottom"
              />
            </div>
            <button
              onClick={onClose}
              aria-label="Close Sprint Duration Settings"
              className={`p-2 rounded-lg transition-colors ${
                isDarkMode ? 'hover:bg-[#292a2d] text-neutral-400' : 'hover:bg-[var(--section-tint)] text-[var(--text-secondary)]'
              }`}
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          {/* Content */}
          <div className="p-6 overflow-y-auto max-h-[calc(90vh-180px)]">
            <p className={`text-sm mb-6 ${textSecondary}`}>
              Defaults follow the ultradian rhythm and cognitive-load curve. Sprints 1, 2, and 4 run 75 min focus.
              Sprints 3, 5, and 6 run 45 min. Sprint 4 is the exception. It sits after lunch because
              administrative work survives depleted attention while generative work doesn't.
            </p>

            {/* Mini day-timeline, whole day from day-start to day-end, with
                sprints (proportional widths), 15-min recovery blocks and the
                30-min lunch as colored blocks. Re-derives live as durations
                and the day-start change. */}
            <DayTimeline
              schedule={previewSchedule}
              durations={sprintDurations}
              breakDuration={breakDuration}
              isDarkMode={isDarkMode}
              textSecondary={textSecondary}
            />

            {/* Day Start Setting */}
            <div className={`p-4 rounded-xl border ${borderColor} mb-6`}>
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h4 className={`font-medium ${textPrimary}`}>When do you start your day?</h4>
                  <p className={`text-xs ${textSecondary}`}>Your six sprints shift to begin at this time. Rooms keep their shared schedule.</p>
                </div>
                <input
                  type="time"
                  value={dayStartTime}
                  onChange={(e) => { if (e.target.value) setDayStartValue(e.target.value); }}
                  className={`px-3 py-2 rounded-lg border text-sm font-medium ${
                    isDarkMode
                      ? 'bg-[#292a2d] border-[#3c4043] text-white'
                      : 'bg-[var(--surface)] border-[var(--border-light)] text-[var(--ink)]'
                  } focus:outline-none focus:ring-2 focus:ring-app-action`}
                  data-testid="day-start-time"
                />
              </div>
            </div>

            {/* Break Duration Setting */}
            <div className={`p-4 rounded-xl border ${borderColor} mb-6`}>
              <div className="flex items-center justify-between">
                <div>
                  <h4 className={`font-medium ${textPrimary}`}>Break Duration</h4>
                  <p className={`text-xs ${textSecondary}`}>Recovery time between sprints</p>
                </div>
                <div className="flex gap-2">
                  {BREAK_DURATION_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      onClick={() => setBreakDuration(opt.value)}
                      className={`px-3 py-2 rounded-lg text-sm font-medium transition-all ${
                        breakDuration === opt.value
                          ? 'bg-app-action text-[var(--app-on-action)]'
                          : isDarkMode
                            ? 'bg-[#292a2d] text-neutral-300 hover:bg-[#3c4043]'
                            : 'bg-[var(--section-tint)] text-[var(--text-secondary)] hover:bg-[var(--border-light)]'
                      }`}
                      data-testid={`break-${opt.value}-btn`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Sprint Durations */}
            <h4 className={`font-medium mb-3 ${textPrimary}`}>Sprint Durations</h4>
            <div className="space-y-4">
              {previewSchedule.map((sprint) => (
                <div 
                  key={sprint.id}
                  className={`p-4 rounded-xl border ${cognitiveColors[sprint.cognitiveLevel]}`}
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        <span className={`text-xs font-bold px-2 py-0.5 rounded ${
                          'bg-app-action/20 text-app-action'
                        }`}>
                          Sprint {sprint.id}
                        </span>
                        <span className={`text-xs font-medium ${
                          sprint.type === 'NON-NEGOTIABLE' 
                            ? 'text-app-action'
                            : textSecondary
                        }`}>
                          {sprint.type}
                        </span>
                        {sprint.type === 'NON-NEGOTIABLE' && (
                          <WhyTooltip 
                            content={WHY_CONTENT.nonNegotiable}
                            isDarkMode={isDarkMode}
                            size="sm"
                          />
                        )}
                      </div>
                      <h4 className={`font-medium ${textPrimary}`}>{sprint.name}</h4>
                      <p className={`text-xs font-medium ${textPrimary}`}>{sprint.start}&ndash;{sprint.end}</p>
                      {(() => {
                        const focus = sprintDurations[sprint.id] ?? sprint.defaultDuration ?? sprint.focus;
                        return (
                          <p className={`text-xs font-medium tabular-nums ${textSecondary}`} data-testid={`sprint-${sprint.id}-total`}>
                            Sprint {sprint.id}: {focus} focus + {breakDuration} break = {focus + breakDuration} total
                          </p>
                        );
                      })()}
                      <p className={`text-xs ${textSecondary}`}>{sprint.description}</p>
                      {sprint.type === 'NON-NEGOTIABLE' && (
                        <p className={`text-xs mt-1 ${textSecondary}`}>
                          Non-negotiable in that this sprint must happen; duration is calibrated to your chronotype.
                        </p>
                      )}
                      {sprint.id === 4 && (
                        <p className={`text-xs mt-1 font-medium ${isDarkMode ? 'text-[#9AA0A6]' : 'text-[var(--text-secondary)]'}`} data-testid="sprint-4-callout">
                          Longer than adjacent sprints. Transactional work survives fatigue.
                        </p>
                      )}
                    </div>

                    {/* Duration Selector */}
                    <div className="flex flex-col items-end gap-2">
                      <select
                        value={sprintDurations[sprint.id] ?? sprint.defaultDuration ?? sprint.focus}
                        onChange={(e) => handleDurationChange(sprint.id, parseInt(e.target.value))}
                        className={`px-3 py-2 rounded-lg border text-sm font-medium ${
                          isDarkMode
                            ? 'bg-[#292a2d] border-[#3c4043] text-white'
                            : 'bg-[var(--surface)] border-[var(--border-light)] text-[var(--ink)]'
                        } focus:outline-none focus:ring-2 focus:ring-app-action`}
                        data-testid={`sprint-${sprint.id}-duration`}
                      >
                        {SPRINT_DURATION_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                      <span className={`text-xs ${textSecondary}`}>
                        {SPRINT_DURATION_OPTIONS.find(o => o.value === (sprintDurations[sprint.id] ?? sprint.defaultDuration ?? sprint.focus))?.description}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Calendar integration is a Pro feature; personal solo timing remains editable on Free. */}
            {isPro ? <div className={`p-4 rounded-xl border ${borderColor} mt-6`} data-testid="sprint-ics-section">
              <h4 className={`font-medium ${textPrimary}`}>Put your sprints on your calendar</h4>
              <p className={`text-xs mt-1 mb-3 ${textSecondary}`}>
                We'll email you a calendar file that adds the selected sprints as repeating weekday
                blocks at your times above. Works with Google, Apple and Outlook.
              </p>
              <div className="flex flex-wrap gap-2 mb-4">
                {previewSchedule.map((sprint) => {
                  const selected = icsSlots.includes(sprint.id);
                  return (
                    <button
                      key={sprint.id}
                      onClick={() => toggleIcsSlot(sprint.id)}
                      className={`px-3 py-1.5 rounded-full border text-xs font-medium transition-all ${
                        selected
                          ? 'bg-app-action border-app-action text-[var(--app-on-action)]'
                          : isDarkMode
                            ? 'bg-[#292a2d] border-[#3c4043] text-neutral-300 hover:bg-[#3c4043]'
                            : 'bg-[var(--surface)] border-[var(--border-light)] text-[var(--text-secondary)] hover:bg-[var(--section-tint)]'
                      }`}
                      data-testid={`ics-slot-${sprint.id}`}
                    >
                      Sprint {sprint.id} &middot; {sprint.start}
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center gap-3 flex-wrap">
                <EnhancedButton
                  onClick={handleEmailCalendar}
                  loading={icsSending}
                  disabled={!icsSlots.length}
                  variant="secondary"
                  size="sm"
                  isDarkMode={isDarkMode}
                  data-testid="email-calendar-btn"
                >
                  Email me the calendar invite
                </EnhancedButton>
                {icsMessage && (
                  <span
                    className={`text-xs ${
                      icsMessage.type === 'success'
                        ? 'text-[#0F9D58]'
                        : 'text-[#EA4335]'
                    }`}
                    data-testid="ics-message"
                  >
                    {icsMessage.text}
                  </span>
                )}
              </div>
            </div> : <div className="mt-6"><ProFeatureGate user={user} feature="calendar integrations" compact /></div>}
          </div>

          {/* Footer */}
          <div className={`px-6 py-4 border-t ${borderColor} flex items-center justify-between`}>
            <button
              onClick={handleResetAll}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                isDarkMode ? 'text-neutral-400 hover:bg-[#292a2d]' : 'text-[var(--text-secondary)] hover:bg-[var(--section-tint)]'
              }`}
            >
              Reset to defaults
            </button>
            <div className="flex gap-3">
              <EnhancedButton
                onClick={onClose}
                variant="secondary"
                size="md"
                isDarkMode={isDarkMode}
              >
                Cancel
              </EnhancedButton>
              <EnhancedButton
                onClick={handleSave}
                loading={saving}
                variant="primary"
                size="md"
                isDarkMode={isDarkMode}
                data-testid="save-sprint-settings"
              >
                Save Settings
              </EnhancedButton>
            </div>
          </div>
    </AccessibleDialog>
  );
};

export default SprintSettings;
