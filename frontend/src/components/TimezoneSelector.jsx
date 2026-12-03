import React, { useState, useEffect } from 'react';
import PopupCloseButton from './PopupCloseButton';
import { motion, AnimatePresence } from 'framer-motion';

// Common timezones grouped by region
const TIMEZONE_OPTIONS = [
  { group: 'United States', timezones: [
    { value: 'America/New_York', label: 'Eastern Time (ET)' },
    { value: 'America/Chicago', label: 'Central Time (CT)' },
    { value: 'America/Denver', label: 'Mountain Time (MT)' },
    { value: 'America/Los_Angeles', label: 'Pacific Time (PT)' },
    { value: 'America/Anchorage', label: 'Alaska Time (AKT)' },
    { value: 'Pacific/Honolulu', label: 'Hawaii Time (HT)' },
  ]},
  { group: 'Canada', timezones: [
    { value: 'America/Toronto', label: 'Toronto (ET)' },
    { value: 'America/Vancouver', label: 'Vancouver (PT)' },
    { value: 'America/Edmonton', label: 'Edmonton (MT)' },
  ]},
  { group: 'Europe', timezones: [
    { value: 'Europe/London', label: 'London (GMT/BST)' },
    { value: 'Europe/Paris', label: 'Paris (CET)' },
    { value: 'Europe/Berlin', label: 'Berlin (CET)' },
    { value: 'Europe/Amsterdam', label: 'Amsterdam (CET)' },
    { value: 'Europe/Madrid', label: 'Madrid (CET)' },
    { value: 'Europe/Rome', label: 'Rome (CET)' },
  ]},
  { group: 'Asia Pacific', timezones: [
    { value: 'Asia/Tokyo', label: 'Tokyo (JST)' },
    { value: 'Asia/Shanghai', label: 'Shanghai (CST)' },
    { value: 'Asia/Hong_Kong', label: 'Hong Kong (HKT)' },
    { value: 'Asia/Singapore', label: 'Singapore (SGT)' },
    { value: 'Asia/Dubai', label: 'Dubai (GST)' },
    { value: 'Asia/Kolkata', label: 'India (IST)' },
    { value: 'Australia/Sydney', label: 'Sydney (AEST)' },
    { value: 'Australia/Melbourne', label: 'Melbourne (AEST)' },
    { value: 'Pacific/Auckland', label: 'Auckland (NZST)' },
  ]},
  { group: 'Other', timezones: [
    { value: 'America/Mexico_City', label: 'Mexico City (CST)' },
    { value: 'America/Sao_Paulo', label: 'São Paulo (BRT)' },
    { value: 'Africa/Johannesburg', label: 'Johannesburg (SAST)' },
  ]},
];

const TimezoneSelector = ({ 
  isDarkMode, 
  currentTimezone, 
  onTimezoneChange,
  isModal = false,
  onClose = null
}) => {
  const [selectedTimezone, setSelectedTimezone] = useState(currentTimezone || '');
  const [searchQuery, setSearchQuery] = useState('');
  const [saving, setSaving] = useState(false);
  
  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const token = localStorage.getItem('ultradia-token');
  
  // Theme colors
  const bgColor = isDarkMode ? 'bg-[#202124]' : 'bg-[var(--bg-primary)]';
  const cardBg = isDarkMode ? 'bg-[#202124]' : 'bg-[var(--surface)]';
  const textPrimary = isDarkMode ? 'text-white' : 'text-[var(--ink)]';
  const textSecondary = isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]';
  const borderColor = isDarkMode ? 'border-neutral-800' : 'border-[var(--border-light)]';
  
  // Get current time in selected timezone
  const getCurrentTimeInTimezone = (tz) => {
    try {
      return new Date().toLocaleTimeString('en-US', { 
        timeZone: tz, 
        hour: '2-digit', 
        minute: '2-digit',
        hour12: true 
      });
    } catch {
      return '';
    }
  };
  
  // Filter timezones based on search
  const filteredGroups = TIMEZONE_OPTIONS.map(group => ({
    ...group,
    timezones: group.timezones.filter(tz => 
      tz.label.toLowerCase().includes(searchQuery.toLowerCase()) ||
      tz.value.toLowerCase().includes(searchQuery.toLowerCase())
    )
  })).filter(group => group.timezones.length > 0);
  
  const saveTimezone = async () => {
    if (!selectedTimezone) return;
    
    setSaving(true);
    
    try {
      const response = await fetch(`${API_URL}/api/users/timezone`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ timezone: selectedTimezone })
      });
      
      if (response.ok) {
        if (onTimezoneChange) {
          onTimezoneChange(selectedTimezone);
        }
        if (onClose) {
          onClose();
        }
      }
    } catch (err) {
      console.error('Error saving timezone:', err);
    }
    
    setSaving(false);
  };
  
  const content = (
    <div className={`${isModal ? '' : 'p-4 rounded-xl border ' + borderColor} ${cardBg}`}>
      {/* Header */}
      <div className={isModal ? 'mb-4 pr-12' : 'mb-4'}>
        <h3 className={`text-lg font-semibold ${textPrimary}`}>
          Select Your Timezone
        </h3>
        <p className={`text-sm ${textSecondary} mt-1`}>
          This ensures your calendar events display on the correct day
        </p>
      </div>
      
      {/* Search */}
      <div className="mb-4">
        <input
          type="text"
          placeholder="Search timezones..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className={`w-full px-4 py-2 rounded-lg border ${borderColor} ${cardBg} ${textPrimary} placeholder:${textSecondary} focus:outline-none focus:ring-2 focus:ring-app-action/50`}
          data-testid="timezone-search"
        />
      </div>
      
      {/* Timezone List */}
      <div className={`max-h-64 overflow-y-auto rounded-lg border ${borderColor}`}>
        {filteredGroups.map((group) => (
          <div key={group.group}>
            <div className={`px-3 py-2 ${isDarkMode ? 'bg-neutral-900' : 'bg-[var(--section-tint)]'} sticky top-0`}>
              <span className={`text-xs font-semibold uppercase ${textSecondary}`}>
                {group.group}
              </span>
            </div>
            {group.timezones.map((tz) => (
              <button
                key={tz.value}
                onClick={() => setSelectedTimezone(tz.value)}
                className={`w-full px-4 py-3 flex items-center justify-between transition-colors ${
                  selectedTimezone === tz.value 
                    ? 'bg-app-action/10 border-l-4 border-app-action'
                    : `hover:${isDarkMode ? 'bg-neutral-800' : 'bg-[var(--section-tint)]'} border-l-4 border-transparent`
                }`}
                data-testid={`timezone-option-${tz.value}`}
              >
                <div className="text-left">
                  <p className={`text-sm font-medium ${textPrimary}`}>{tz.label}</p>
                  <p className={`text-xs ${textSecondary}`}>{tz.value}</p>
                </div>
                <div className="text-right">
                  <p className={`text-sm ${selectedTimezone === tz.value ? 'text-app-action' : textSecondary}`}>
                    {getCurrentTimeInTimezone(tz.value)}
                  </p>
                  {selectedTimezone === tz.value && (
                    <svg className="w-5 h-5 text-app-action inline" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                  )}
                </div>
              </button>
            ))}
          </div>
        ))}
      </div>
      
      {/* Current Selection */}
      {selectedTimezone && (
        <div className={`mt-4 p-3 rounded-lg ${isDarkMode ? 'bg-neutral-800' : 'bg-[var(--section-tint)]'}`}>
          <p className={`text-sm ${textSecondary}`}>Selected timezone:</p>
          <p className={`text-lg font-semibold ${textPrimary}`}>
            {TIMEZONE_OPTIONS.flatMap(g => g.timezones).find(t => t.value === selectedTimezone)?.label || selectedTimezone}
          </p>
          <p className="text-sm text-app-action">
            Current time: {getCurrentTimeInTimezone(selectedTimezone)}
          </p>
        </div>
      )}
      
      {/* Save Button */}
      <div className="mt-4 flex gap-2">
        {onClose && (
          <button
            onClick={onClose}
            className={`flex-1 py-3 rounded-lg border ${borderColor} ${textSecondary} font-medium hover:bg-[var(--section-tint)] dark:hover:bg-neutral-800 transition-colors`}
          >
            Cancel
          </button>
        )}
        <button
          onClick={saveTimezone}
          disabled={!selectedTimezone || saving}
          className="flex-1 py-3 rounded-lg bg-app-action text-[var(--app-on-action)] font-semibold hover:bg-app-action-hover transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          data-testid="save-timezone-btn"
        >
          {saving ? 'Saving...' : 'Save Timezone'}
        </button>
      </div>
    </div>
  );
  
  // Modal wrapper
  if (isModal) {
    return (
      <AnimatePresence>
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.95, opacity: 0 }}
            className={`relative w-full max-w-md ${cardBg} rounded-2xl shadow-xl overflow-hidden`}
            onClick={(e) => e.stopPropagation()}
          >
            {onClose && <PopupCloseButton onClose={onClose} label="Close timezone selection" />}
            <div className="p-6">
              {content}
            </div>
          </motion.div>
        </motion.div>
      </AnimatePresence>
    );
  }
  
  return content;
};

export default TimezoneSelector;
