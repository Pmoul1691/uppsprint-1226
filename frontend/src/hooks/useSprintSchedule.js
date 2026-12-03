import { useState, useEffect } from 'react';
import {
  getSprintSchedule,
  getDayStartTime,
  DAY_START_CHANGED_EVENT,
  DAY_START_STORAGE_KEY,
} from '@/utils/constants';
import {
  getSprintsPerDay,
  SPRINTS_PER_DAY_CHANGED_EVENT,
  SPRINTS_PER_DAY_KEY,
} from '@/components/focus/sprintConstants';

// Reactive personal sprint schedule. Re-derives whenever the user's day-start
// changes, either in this tab (custom event dispatched by setDayStartTime) or
// in another tab (native `storage` event). Consumers that render clock times
// for the user's PERSONAL plan should use this instead of the static
// SPRINT_SCHEDULE so the times update live after a settings change.
export const useSprintSchedule = () => {
  const [schedule, setSchedule] = useState(getSprintSchedule);

  useEffect(() => {
    const refresh = () => setSchedule(getSprintSchedule());
    const onStorage = (e) => {
      if (!e || e.key === DAY_START_STORAGE_KEY) refresh();
    };
    window.addEventListener(DAY_START_CHANGED_EVENT, refresh);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(DAY_START_CHANGED_EVENT, refresh);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  return schedule;
};

export const useDayStartTime = () => {
  const [dayStart, setDayStart] = useState(getDayStartTime);

  useEffect(() => {
    const refresh = () => setDayStart(getDayStartTime());
    window.addEventListener(DAY_START_CHANGED_EVENT, refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener(DAY_START_CHANGED_EVENT, refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);

  return dayStart;
};

// Reactive count of how many sprints the user planned for today (their chosen
// "day shape", 1–6). Re-derives when the picker changes in this tab (custom
// event) or another tab (native `storage` event) so denominators like the
// daily-progress badge ("0/2") stay in sync with the selection.
export const useSprintsPerDay = () => {
  const [count, setCount] = useState(getSprintsPerDay);

  useEffect(() => {
    const refresh = () => setCount(getSprintsPerDay());
    const onStorage = (e) => {
      if (!e || e.key === SPRINTS_PER_DAY_KEY) refresh();
    };
    window.addEventListener(SPRINTS_PER_DAY_CHANGED_EVENT, refresh);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(SPRINTS_PER_DAY_CHANGED_EVENT, refresh);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  return count;
};
