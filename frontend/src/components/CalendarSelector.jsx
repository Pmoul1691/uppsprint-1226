import React, { useState, useEffect } from 'react';
import PopupCloseButton from './PopupCloseButton';
import { motion, AnimatePresence } from 'framer-motion';
import { EnhancedButton } from './ui/enhanced-button';

const CalendarSelector = ({ isDarkMode, onCalendarsChange }) => {
  const [calendars, setCalendars] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isOpen, setIsOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  
  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const token = localStorage.getItem('ultradia-token');
  
  // Theme colors
  const cardBg = isDarkMode ? 'bg-[#202124]' : 'bg-[var(--surface)]';
  const textPrimary = isDarkMode ? 'text-white' : 'text-[var(--ink)]';
  const textSecondary = isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]';
  const borderColor = isDarkMode ? 'border-neutral-800' : 'border-[var(--border-light)]';
  
  // Fetch calendars on mount
  useEffect(() => {
    fetchCalendars();
  }, []);
  
  const fetchCalendars = async () => {
    if (!token) {
      setLoading(false);
      return;
    }
    
    try {
      const response = await fetch(`${API_URL}/api/calendar/list`, {
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });
      
      if (response.ok) {
        const data = await response.json();
        setCalendars(data.calendars || []);
      } else {
        setError('Failed to load calendars');
      }
    } catch (err) {
      console.error('Error fetching calendars:', err);
      setError('Failed to load calendars');
    }
    
    setLoading(false);
  };
  
  const toggleCalendar = (calendarId) => {
    setCalendars(prev => prev.map(cal => 
      cal.id === calendarId ? { ...cal, enabled: !cal.enabled } : cal
    ));
  };
  
  const savePreferences = async () => {
    setSaving(true);
    
    const enabledIds = calendars.filter(c => c.enabled).map(c => c.id);
    
    try {
      const response = await fetch(`${API_URL}/api/calendar/preferences`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ enabled_calendars: enabledIds })
      });
      
      if (response.ok) {
        // Notify parent to refresh calendar data
        if (onCalendarsChange) {
          onCalendarsChange(enabledIds);
        }
        setIsOpen(false);
      }
    } catch (err) {
      console.error('Error saving preferences:', err);
    }
    
    setSaving(false);
  };
  
  const enabledCount = calendars.filter(c => c.enabled).length;
  
  if (loading) {
    return (
      <div className={`px-3 py-2 rounded-lg ${cardBg} border ${borderColor} ${textSecondary} text-sm`}>
        Loading calendars...
      </div>
    );
  }
  
  if (error || calendars.length === 0) {
    return null;
  }
  
  return (
    <div className="relative">
      {/* Trigger Button */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        className={`flex items-center gap-2 px-3 py-2 rounded-lg ${cardBg} border ${borderColor} ${textSecondary} hover:text-app-action transition-colors text-sm`}
        data-testid="calendar-selector-btn"
      >
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
        </svg>
        <span>{enabledCount} of {calendars.length} calendars</span>
        <svg className={`w-4 h-4 transition-transform ${isOpen ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>
      
      {/* Dropdown Panel */}
      <AnimatePresence>
        {isOpen && (
          <>
            {/* Backdrop */}
            <div 
              className="fixed inset-0 z-40" 
              onClick={() => setIsOpen(false)}
            />
            
            {/* Panel */}
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className={`absolute right-0 top-full mt-2 w-80 ${cardBg} rounded-xl border ${borderColor} shadow-xl z-50 overflow-hidden`}
              data-testid="calendar-selector-panel"
            >
              <div className={`relative p-3 pr-16 border-b ${borderColor}`}>
                <PopupCloseButton onClose={() => setIsOpen(false)} label="Close calendar selection" />
                <h3 className={`font-semibold ${textPrimary}`}>Select Calendars</h3>
                <p className={`text-xs ${textSecondary} mt-1`}>
                  Choose which calendars to display
                </p>
              </div>
              
              <div className="max-h-64 overflow-y-auto p-2">
                {calendars.map((calendar) => (
                  <button
                    key={calendar.id}
                    onClick={() => toggleCalendar(calendar.id)}
                    className={`w-full flex items-center gap-3 p-2 rounded-lg transition-colors ${
                      calendar.enabled 
                        ? isDarkMode ? 'bg-neutral-800' : 'bg-[var(--section-tint)]'
                        : 'hover:bg-[var(--section-tint)] dark:hover:bg-neutral-800'
                    }`}
                    data-testid={`calendar-toggle-${calendar.id}`}
                  >
                    {/* Color indicator */}
                    <div 
                      className="w-4 h-4 rounded-full flex-shrink-0"
                      style={{ backgroundColor: calendar.color }}
                    />
                    
                    {/* Calendar info */}
                    <div className="flex-1 text-left">
                      <p className={`text-sm font-medium ${textPrimary} truncate`}>
                        {calendar.name}
                        {calendar.primary && (
                          <span className="ml-2 text-xs text-app-action">(Primary)</span>
                        )}
                      </p>
                      {calendar.description && (
                        <p className={`text-xs ${textSecondary} truncate`}>
                          {calendar.description}
                        </p>
                      )}
                    </div>
                    
                    {/* Toggle indicator */}
                    <div className={`w-5 h-5 rounded-md flex items-center justify-center flex-shrink-0 ${
                      calendar.enabled 
                        ? 'bg-app-action text-[var(--app-on-action)]'
                        : `border ${borderColor}`
                    }`}>
                      {calendar.enabled && (
                        <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                        </svg>
                      )}
                    </div>
                  </button>
                ))}
              </div>
              
              <div className={`p-3 border-t ${borderColor} flex gap-2`}>
                <EnhancedButton
                  onClick={() => setIsOpen(false)}
                  variant="secondary"
                  size="sm"
                  fullWidth
                  isDarkMode={isDarkMode}
                  className="flex-1"
                >
                  Cancel
                </EnhancedButton>
                <EnhancedButton
                  onClick={savePreferences}
                  disabled={enabledCount === 0}
                  loading={saving}
                  variant="primary"
                  size="sm"
                  fullWidth
                  isDarkMode={isDarkMode}
                  className="flex-1"
                  data-testid="save-calendar-prefs-btn"
                >
                  Apply
                </EnhancedButton>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
};

export default CalendarSelector;
