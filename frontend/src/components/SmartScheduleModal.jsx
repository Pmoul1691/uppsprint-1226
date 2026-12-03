import { useState } from 'react';

const SmartScheduleModal = ({ isDarkMode, isOpen, onClose, onConfirm }) => {
  const [loading, setLoading] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [schedule, setSchedule] = useState(null);
  const [selectedDate, setSelectedDate] = useState(() => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    return tomorrow.toISOString().split('T')[0];
  });
  const [numSprints, setNumSprints] = useState(6);
  const [workStartHour, setWorkStartHour] = useState(7);
  const [workEndHour, setWorkEndHour] = useState(19);
  
  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const token = localStorage.getItem('ultradia-token');

  const analyzeCalendar = async () => {
    setAnalyzing(true);
    setSchedule(null);
    
    try {
      const res = await fetch(`${API_URL}/api/calendar/smart-schedule`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          date: selectedDate,
          sprint_duration_minutes: 75,
          break_duration_minutes: 15,
          work_start_hour: workStartHour,
          work_end_hour: workEndHour,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          num_sprints: numSprints
        })
      });
      
      if (res.ok) {
        const data = await res.json();
        setSchedule(data);
      } else {
        const error = await res.json();
        alert(error.detail || 'Failed to analyze calendar');
      }
    } catch (error) {
      alert('Failed to connect to calendar service');
    } finally {
      setAnalyzing(false);
    }
  };

  const syncSelectedSlots = async () => {
    if (!schedule) return;
    
    const freeSlots = schedule.suggested_slots.filter(s => s.is_free);
    if (freeSlots.length === 0) {
      alert('No free slots to sync');
      return;
    }
    
    setLoading(true);
    
    try {
      const res = await fetch(`${API_URL}/api/calendar/smart-sync`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          slots: freeSlots.map(s => ({
            sprint_number: s.sprint_number,
            start_datetime: s.start_datetime,
            end_datetime: s.end_datetime
          })),
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone
        })
      });
      
      if (res.ok) {
        const data = await res.json();
        onConfirm(data.events_created);
        onClose();
      } else {
        const error = await res.json();
        alert(error.detail || 'Failed to sync to calendar');
      }
    } catch (error) {
      alert('Failed to sync to calendar');
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  const formatTime = (timeStr) => {
    if (!timeStr) return '--:--';
    const [hours, minutes] = timeStr.split(':');
    const hour = parseInt(hours);
    const ampm = hour >= 12 ? 'PM' : 'AM';
    const displayHour = hour % 12 || 12;
    return `${displayHour}:${minutes} ${ampm}`;
  };

  const formatDate = (dateStr) => {
    const date = new Date(dateStr + 'T00:00:00');
    return date.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-theme-ink/50 p-4">
      <div className={`w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl shadow-2xl ${isDarkMode ? 'bg-[#292a2d]' : 'bg-[var(--surface)]'}`}>
        {/* Header */}
        <div className={`sticky top-0 p-5 border-b ${isDarkMode ? 'bg-[#292a2d] border-[#3c4043]' : 'bg-[var(--surface)] border-[var(--border-light)]'}`}>
          <div className="flex items-center justify-between">
            <div>
              <h2 className={`text-xl font-semibold ${isDarkMode ? 'text-white' : 'text-[var(--ink)]'}`}>
                Smart Schedule
              </h2>
              <p className={`text-sm ${isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]'}`}>
                Find free time slots in your calendar for sprints
              </p>
            </div>
            <button onClick={onClose} className={`p-2 rounded-lg ${isDarkMode ? 'hover:bg-[#3c4043]' : 'hover:bg-[var(--section-tint)]'}`}>
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>

        <div className="p-5 space-y-5">
          {/* Settings */}
          <div className="p-4 rounded-xl bg-[var(--paper)]">
            <h3 className="text-sm font-medium mb-3 text-app-action">
              SCHEDULE SETTINGS
            </h3>
            
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className={`block text-sm mb-1 ${isDarkMode ? 'text-[#9AA0A6]' : 'text-[var(--text-secondary)]'}`}>Date</label>
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className={`w-full px-3 py-2 rounded-lg border ${isDarkMode ? 'bg-[#292a2d] border-[#3c4043] text-white' : 'bg-[var(--surface)] border-[var(--border-light)] text-[var(--ink)]'}`}
                />
              </div>
              
              <div>
                <label className={`block text-sm mb-1 ${isDarkMode ? 'text-[#9AA0A6]' : 'text-[var(--text-secondary)]'}`}>Number of Sprints</label>
                <select
                  value={numSprints}
                  onChange={(e) => setNumSprints(parseInt(e.target.value))}
                  className={`w-full px-3 py-2 rounded-lg border ${isDarkMode ? 'bg-[#292a2d] border-[#3c4043] text-white' : 'bg-[var(--surface)] border-[var(--border-light)] text-[var(--ink)]'}`}
                >
                  {[1,2,3,4,5,6].map(n => <option key={n} value={n}>{n} Sprint{n > 1 ? 's' : ''}</option>)}
                </select>
              </div>
              
              <div>
                <label className={`block text-sm mb-1 ${isDarkMode ? 'text-[#9AA0A6]' : 'text-[var(--text-secondary)]'}`}>Work Day Start</label>
                <select
                  value={workStartHour}
                  onChange={(e) => setWorkStartHour(parseInt(e.target.value))}
                  className={`w-full px-3 py-2 rounded-lg border ${isDarkMode ? 'bg-[#292a2d] border-[#3c4043] text-white' : 'bg-[var(--surface)] border-[var(--border-light)] text-[var(--ink)]'}`}
                >
                  {[5,6,7,8,9,10].map(h => <option key={h} value={h}>{h}:00 AM</option>)}
                </select>
              </div>
              
              <div>
                <label className={`block text-sm mb-1 ${isDarkMode ? 'text-[#9AA0A6]' : 'text-[var(--text-secondary)]'}`}>Work Day End</label>
                <select
                  value={workEndHour}
                  onChange={(e) => setWorkEndHour(parseInt(e.target.value))}
                  className={`w-full px-3 py-2 rounded-lg border ${isDarkMode ? 'bg-[#292a2d] border-[#3c4043] text-white' : 'bg-[var(--surface)] border-[var(--border-light)] text-[var(--ink)]'}`}
                >
                  {[17,18,19,20,21,22].map(h => <option key={h} value={h}>{h > 12 ? h - 12 : h}:00 PM</option>)}
                </select>
              </div>
            </div>
            
            <button
              onClick={analyzeCalendar}
              disabled={analyzing}
              className={`mt-4 w-full py-3 rounded-lg font-medium flex items-center justify-center gap-2 ${
                analyzing 
                  ? 'bg-[var(--section-tint)] text-[var(--text-secondary)] cursor-not-allowed'
                  : 'bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover'
              }`}
            >
              {analyzing ? (
                <>
                  <div className="animate-spin w-5 h-5 border-2 border-white border-t-transparent rounded-full" />
                  Analyzing Calendar...
                </>
              ) : (
                <>
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                  </svg>
                  Find Free Time Slots
                </>
              )}
            </button>
          </div>

          {/* Results */}
          {schedule && (
            <>
              {/* Existing Events Summary */}
          <div className="p-4 rounded-xl bg-[var(--paper)]">
                <h3 className={`text-sm font-medium mb-2 ${isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]'}`}>
                  YOUR CALENDAR ON {formatDate(schedule.date).toUpperCase()}
                </h3>
                
                {schedule.existing_events.length === 0 ? (
                  <p className={`text-sm ${isDarkMode ? 'text-green-400' : 'text-green-600'}`}>
                    ✓ No existing events - your day is completely free!
                  </p>
                ) : (
                  <div className="space-y-2">
                    <p className={`text-sm ${isDarkMode ? 'text-[#9AA0A6]' : 'text-[var(--text-secondary)]'}`}>
                      {schedule.existing_events.length} existing event{schedule.existing_events.length !== 1 ? 's' : ''} found:
                    </p>
                    <div className="space-y-1 max-h-32 overflow-y-auto">
                      {schedule.existing_events.map((event, i) => (
                        <div key={i} className={`text-sm flex items-center gap-2 p-2 rounded ${isDarkMode ? 'bg-[#292a2d]' : 'bg-[var(--surface)]'}`}>
                          <div className={`w-2 h-2 rounded-full ${isDarkMode ? 'bg-red-400' : 'bg-red-500'}`} />
                          <span className={isDarkMode ? 'text-white' : 'text-[var(--ink)]'}>{event.summary}</span>
                          <span className={`text-xs ${isDarkMode ? 'text-[#5f6368]' : 'text-[var(--text-secondary)]'}`}>
                            {event.start?.split('T')[1]?.substring(0,5)} - {event.end?.split('T')[1]?.substring(0,5)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Suggested Slots */}
              <div className={`p-4 rounded-xl border-2 ${
                schedule.sprints_that_fit === schedule.total_sprints_requested
                  ? (isDarkMode ? 'border-green-500/50 bg-green-500/10' : 'border-green-500/50 bg-green-50')
                  : schedule.sprints_that_fit > 0
                    ? (isDarkMode ? 'border-status-warning/50 bg-status-warning/10' : 'border-status-warning/50 bg-status-warning/10')
                    : (isDarkMode ? 'border-red-500/50 bg-red-500/10' : 'border-red-500/50 bg-red-50')
              }`}>
                <div className="flex items-center justify-between mb-3">
                  <h3 className={`text-sm font-medium ${isDarkMode ? 'text-white' : 'text-[var(--ink)]'}`}>
                    SUGGESTED SCHEDULE
                  </h3>
                  <span className={`text-sm px-2 py-1 rounded-full ${
                    schedule.sprints_that_fit === schedule.total_sprints_requested
                      ? 'bg-green-500 text-white'
                      : schedule.sprints_that_fit > 0
                        ? 'bg-[var(--status-warning)] text-white'
                        : 'bg-red-500 text-white'
                  }`}>
                    {schedule.sprints_that_fit} of {schedule.total_sprints_requested} sprints fit
                  </span>
                </div>
                
                <div className="space-y-2">
                  {schedule.suggested_slots.map((slot, i) => (
                    <div 
                      key={i} 
                      className={`p-3 rounded-lg flex items-center justify-between ${
                        slot.is_free 
                          ? (isDarkMode ? 'bg-[#292a2d] border border-green-500/30' : 'bg-[var(--surface)] border border-green-500/30')
                          : (isDarkMode ? 'bg-[#292a2d] border border-red-500/30 opacity-60' : 'bg-[var(--surface)] border border-red-500/30 opacity-60')
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className={`w-10 h-10 rounded-lg flex items-center justify-center font-bold ${
                          slot.is_free
                            ? 'bg-app-action text-[var(--app-on-action)]'
                            : 'bg-[var(--section-tint)] text-[var(--text-secondary)]'
                        }`}>
                          {slot.sprint_number}
                        </div>
                        <div>
                          <p className={`font-medium ${isDarkMode ? 'text-white' : 'text-[var(--ink)]'}`}>
                            Sprint {slot.sprint_number}
                          </p>
                          <p className={`text-sm ${isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]'}`}>
                            {slot.is_free 
                              ? `${formatTime(slot.start_time)} - ${formatTime(slot.end_time)}`
                              : 'No free slot available'
                            }
                          </p>
                        </div>
                      </div>
                      
                      {slot.is_free ? (
                        <svg className="w-6 h-6 text-green-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                        </svg>
                      ) : (
                        <svg className="w-6 h-6 text-red-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                        </svg>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        {schedule && schedule.sprints_that_fit > 0 && (
          <div className={`sticky bottom-0 p-5 border-t ${isDarkMode ? 'bg-[#292a2d] border-[#3c4043]' : 'bg-[var(--surface)] border-[var(--border-light)]'}`}>
            <button
              onClick={syncSelectedSlots}
              disabled={loading}
              className={`w-full py-4 rounded-xl font-semibold text-lg flex items-center justify-center gap-3 ${
                loading
                  ? 'bg-[var(--section-tint)] text-[var(--text-secondary)] cursor-not-allowed'
                  : 'bg-green-500 text-white hover:bg-green-600 shadow-lg shadow-green-500/25'
              }`}
            >
              {loading ? (
                <>
                  <div className="animate-spin w-5 h-5 border-2 border-white border-t-transparent rounded-full" />
                  Adding to Calendar...
                </>
              ) : (
                <>
                  <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                  </svg>
                  Add {schedule.sprints_that_fit} Sprint{schedule.sprints_that_fit !== 1 ? 's' : ''} to Calendar
                </>
              )}
            </button>
            <p className={`text-center text-xs mt-2 ${isDarkMode ? 'text-[#5f6368]' : 'text-[var(--text-secondary)]'}`}>
              Only free time slots will be used - your existing events won't be affected
            </p>
          </div>
        )}
      </div>
    </div>
  );
};

export default SmartScheduleModal;
