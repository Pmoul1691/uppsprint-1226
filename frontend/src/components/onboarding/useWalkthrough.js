import { useCallback, useEffect, useRef, useState } from 'react';

const API_URL = process.env.REACT_APP_BACKEND_URL || '';

export default function useWalkthrough(userId) {
  const [record, setRecord] = useState(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const userIdRef = useRef(userId);
  userIdRef.current = userId;

  const refresh = useCallback(async () => {
    if (!userId) return null;
    const requestedFor = userId;
    setLoading(true);
    setLoadError(false);
    try {
      const token = localStorage.getItem('ultradia-token');
      const response = await fetch(`${API_URL}/api/walkthrough`, {
        headers: {
          Accept: 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        credentials: 'include',
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const result = await response.json();
      if (requestedFor !== userIdRef.current) return null;
      if (!['member', 'coach', 'leader'].includes(result?.role)
        || !['new', 'completed', 'skipped'].includes(result?.status)) {
        throw new Error('Invalid walkthrough response');
      }
      setRecord({
        role: result.role,
        status: result.status,
        eligible: result.status === 'new' && result.eligible === true,
        version: result.version,
      });
      setLoadError(false);
      return result;
    } catch (error) {
      if (requestedFor !== userIdRef.current) return null;
      console.warn('Could not load first-login walkthrough:', error);
      setLoadError(true);
      return null;
    } finally {
      if (requestedFor === userIdRef.current) setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    setRecord(null);
    setLoadError(false);
    setLoading(false);
    setSaveError(null);
    if (userId) refresh();
  }, [userId, refresh]);

  const saveStatus = useCallback(async (status) => {
    if (!['completed', 'skipped'].includes(status)) return false;
    const requestedFor = userIdRef.current;
    if (!requestedFor) return false;
    try {
      const token = localStorage.getItem('ultradia-token');
      const response = await fetch(`${API_URL}/api/walkthrough`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        credentials: 'include',
        body: JSON.stringify({ status }),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const result = await response.json();
      if (requestedFor !== userIdRef.current) return false;
      const serverStatusIsValid = result?.status === status
        || (status === 'skipped' && result?.status === 'completed');
      if (!serverStatusIsValid) throw new Error('Invalid walkthrough update');
      setRecord((current) => current
        ? { ...current, status: result.status, eligible: false, version: result.version }
        : current);
      setSaveError(null);
      return true;
    } catch (error) {
      if (requestedFor !== userIdRef.current) return false;
      console.warn('Could not save walkthrough status:', error);
      setSaveError(status);
      return false;
    }
  }, []);

  return { record, loading, loadError, saveError, refresh, saveStatus };
}
