import React, { createContext, useContext, useState, useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { authFetch } from '../lib/queryClient';

const SprintProgramContext = createContext(null);

export const useSprintProgram = () => {
  const context = useContext(SprintProgramContext);
  if (!context) {
    throw new Error('useSprintProgram must be used within a SprintProgramProvider');
  }
  return context;
};

const STATUS_KEY = ['sprint-program', 'status'];

export const SprintProgramProvider = ({ children }) => {
  const [suggestion, setSuggestion] = useState(null);
  const [showEnrollModal, setShowEnrollModal] = useState(false);
  const [showSuggestionToast, setShowSuggestionToast] = useState(false);

  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const queryClient = useQueryClient();

  // Check if user is logged in by looking for token
  const isLoggedIn = () => !!localStorage.getItem('ultradia-token');

  // PERF (Phase 2): status is a react-query so repeated mounts/refetches dedupe
  // and share a single cache entry instead of each consumer re-fetching.
  const statusQuery = useQuery({
    queryKey: STATUS_KEY,
    queryFn: () => authFetch('/api/sprint-program/status'),
    enabled: isLoggedIn(),
    staleTime: 60 * 1000,
  });

  const programStatus = statusQuery.data ?? null;
  const loading = isLoggedIn() ? statusQuery.isLoading : false;

  const refetchStatus = useCallback(async () => {
    const { data } = await statusQuery.refetch();
    return data;
  }, [statusQuery]);

  // Enroll in program
  const enrollInProgram = async (preferences) => {
    try {
      const token = localStorage.getItem('ultradia-token');
      const response = await fetch(`${API_URL}/api/sprint-program/enroll`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(preferences),
      });

      if (response.ok) {
        const data = await response.json();
        await refetchStatus();
        setShowEnrollModal(false);
        return { success: true, data };
      } else {
        const error = await response.json();
        return { success: false, error: error.message || 'Enrollment failed' };
      }
    } catch (error) {
      console.error('Error enrolling in sprint program:', error);
      return { success: false, error: 'Network error' };
    }
  };

  // Update preferences
  const updatePreferences = async (preferences) => {
    try {
      const token = localStorage.getItem('ultradia-token');
      const response = await fetch(`${API_URL}/api/sprint-program/preferences`, {
        method: 'PUT',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(preferences),
      });

      if (response.ok) {
        await refetchStatus();
        return { success: true };
      }
    } catch (error) {
      console.error('Error updating preferences:', error);
    }
    return { success: false };
  };

  // Record sprint completion and get suggestion
  const recordSprintCompletion = async () => {
    try {
      const token = localStorage.getItem('ultradia-token');
      const response = await fetch(`${API_URL}/api/sprint-program/record-sprint`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
        },
      });

      if (response.ok) {
        const data = await response.json();
        await refetchStatus();

        if (data.suggestion) {
          setSuggestion(data.suggestion);
          setShowSuggestionToast(false);
        }

        // If not enrolled, show enrollment prompt
        if (!data.enrolled) {
          setShowEnrollModal(true);
        }

        return data;
      }
    } catch (error) {
      console.error('Error recording sprint:', error);
    }
    return null;
  };

  // Reset program
  const resetProgram = async () => {
    try {
      const token = localStorage.getItem('ultradia-token');
      const response = await fetch(`${API_URL}/api/sprint-program/reset`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${token}`,
        },
      });

      if (response.ok) {
        queryClient.setQueryData(STATUS_KEY, null);
        await refetchStatus();
        return { success: true };
      }
    } catch (error) {
      console.error('Error resetting program:', error);
    }
    return { success: false };
  };

  // Sync sprints to Google Calendar
  const syncToCalendar = async () => {
    try {
      const token = localStorage.getItem('ultradia-token');
      const response = await fetch(`${API_URL}/api/sprint-program/sync-calendar`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
        },
      });

      if (response.ok) {
        const data = await response.json();
        return { success: true, data };
      } else {
        const error = await response.json();
        return { success: false, error: error.detail || 'Sync failed' };
      }
    } catch (error) {
      console.error('Error syncing to calendar:', error);
      return { success: false, error: 'Network error' };
    }
  };

  // Dismiss suggestion toast
  const dismissSuggestion = () => {
    setShowSuggestionToast(false);
    setSuggestion(null);
  };

  const value = {
    programStatus,
    loading,
    suggestion,
    showEnrollModal,
    showSuggestionToast,
    setShowEnrollModal,
    enrollInProgram,
    updatePreferences,
    recordSprintCompletion,
    resetProgram,
    syncToCalendar,
    dismissSuggestion,
    refetchStatus,
    // Convenience getters
    isEnrolled: programStatus?.enrolled || false,
    currentWeek: programStatus?.current_week || 1,
    sprintsTargetToday: programStatus?.sprints_target_today || 1,
    sprintsCompletedToday: programStatus?.sprints_completed_today || 0,
    preferredDuration: programStatus?.preferred_sprint_duration || 75,
    preferredBreak: programStatus?.preferred_break_duration || 15,
  };

  return (
    <SprintProgramContext.Provider value={value}>
      {children}
    </SprintProgramContext.Provider>
  );
};

export default SprintProgramContext;
