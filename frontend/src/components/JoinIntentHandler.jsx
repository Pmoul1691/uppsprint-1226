import { useEffect, useRef } from 'react';
import { toast } from '@/lib/toast';
import { getJoinIntent, clearJoinIntent } from '../utils/joinIntent';

const API_URL = process.env.REACT_APP_BACKEND_URL;

/**
 * JoinIntentHandler
 *
 * Hook-only component. When the user becomes available (post-signup), checks
 * sessionStorage for an `ultradia-join-intent` and auto-submits a join request
 * to the matching circle, then shows a sonner toast with the outcome.
 *
 * Mount once inside the authenticated app shell. Renders nothing.
 */
const JoinIntentHandler = ({ user }) => {
  const firedRef = useRef(false);

  useEffect(() => {
    if (!user || firedRef.current) return;

    const intent = getJoinIntent();
    if (!intent) return;

    firedRef.current = true; // Guard against re-firing within same session
    const { circle_id, circle_name } = intent;

    // Clear intent SYNCHRONOUSLY so any concurrent effect re-runs (StrictMode
    // double-invoke, parent re-mount) read null and bail before re-firing.
    clearJoinIntent();

    const submit = async () => {
      const token = localStorage.getItem('ultradia-token');
      if (!token) return; // Should never happen, user is set means token is set

      try {
        const res = await fetch(`${API_URL}/api/circles/${circle_id}/request`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            message: `Hi! I just signed up via the public Circles directory. Would love to join ${circle_name}.`,
          }),
        });

        // Branch on status only, body content is unreliable in dev preview
        // because Emergent's dev-tools fetch wrapper consumes response.text()
        // on non-OK responses. Status codes are always intact.
        if (res.ok) {
          toast.success(
            `Your request to join ${circle_name} is in.`,
            {
              description: 'Pete personally reviews every Circle request. You\'ll hear back within 24 hours.',
              duration: 7000,
            }
          );
        } else if (res.status === 409) {
          // Already a member OR already a pending request, same friendly tone
          toast.info(`You're already on track for ${circle_name}.`, {
            description: 'Either you\'re a member or your request is pending review. Check the Circles tab.',
            duration: 6000,
          });
        } else if (res.status === 423) {
          // Circle is at capacity
          toast.message(`${circle_name} just hit cap. We'll match you to a similar Circle within 48 hours.`, { duration: 7000 });
        } else if (res.status === 403) {
          // Free tier, Circles are Pro-gated
          toast.message(`Circles become available when your trial activates. We saved your interest in ${circle_name}.`, { duration: 7000 });
        } else {
          toast.error(`Couldn't queue your request to ${circle_name}.`, {
            description: 'You can try again from the Circles tab.',
            duration: 6000,
          });
        }
      } catch (e) {
        toast.error('Network hiccup queueing your join request.', {
          description: 'Try again from the Circles tab in a moment.',
          duration: 6000,
        });
      }
    };

    // Fire immediately, no timer, no cleanup race.
    submit();
  }, [user?.user_id]);

  return null;
};

export default JoinIntentHandler;
