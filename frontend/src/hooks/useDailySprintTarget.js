import { useEffect, useState } from 'react';
import { getSprintsPerDay, SPRINTS_PER_DAY_CHANGED_EVENT } from '../components/focus/sprintConstants';
import { FOCUS_MINUTES } from '../utils/constants';

export default function useDailySprintTarget() {
  const [count, setCount] = useState(getSprintsPerDay);
  useEffect(() => {
    const sync = () => setCount(getSprintsPerDay());
    window.addEventListener(SPRINTS_PER_DAY_CHANGED_EVENT, sync);
    return () => window.removeEventListener(SPRINTS_PER_DAY_CHANGED_EVENT, sync);
  }, []);
  return { count, focusMinutes: count * FOCUS_MINUTES };
}
