import React from "react";
import { useNavigate } from "react-router-dom";
import { Plus } from "lucide-react";
import { requestSprintGuide } from "@/utils/requestSprintGuide";
// Launcher visibility must be correct before the lazy Sprint guide ever opens.
import "./onboarding/sprintSetup.css";

/**
 * Shared "Start a Sprint" trigger. AppShell handles the launch event and opens
 * the same chooser used by onboarding. Public authenticated surfaces persist
 * the request before navigating into AppShell.
 *
 * Variants control how the trigger looks:
 *   - "primary"  (default), full pill, large. Use on dashboards.
 *   - "inline", smaller pill matching the existing
 *                            ScheduledRoomsSection "Schedule a room" button.
 *   - "fab", floating circular bottom-right action button.
 *   - "public", used on /rooms. If unauthed, routes to /auth.
 *
 * @param {string} variant - One of primary | inline | fab | public.
 * @param {string} className - Optional extra Tailwind classes.
 * @param {boolean} authed - Whether the user is signed in. Public visitors
 *   on /rooms see the button but get bounced to /auth on click.
 */
const CreateRoomNowButton = ({ variant = "primary", className = "", authed = true, themeWarm = false }) => {
  const navigate = useNavigate();

  const handleClickTrigger = () => {
    if (!authed) {
      navigate("/auth?mode=signup&intent=create-room");
      return;
    }
    requestSprintGuide(navigate);
  };

  // ----- TRIGGER -----
  const triggerByVariant = {
    primary: (
      <button
        onClick={handleClickTrigger}
        className={`inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold bg-[var(--app-action)] text-[var(--app-on-action)] hover:bg-[var(--app-action-hover)] transition-colors shadow-sm ${className}`}
        data-testid="create-room-now-btn"
      >
        <Plus className="h-4 w-4" />
        Start a Sprint
      </button>
    ),
    inline: (
      <button
        onClick={handleClickTrigger}
        className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold bg-white border-2 border-[var(--app-action)] text-[var(--app-action)] hover:bg-[var(--app-action-hover)] hover:text-[var(--app-on-action)] transition-colors ${className}`}
        data-testid="create-room-now-btn-inline"
      >
        <Plus className="h-4 w-4" />
        Start a Sprint
      </button>
    ),
    fab: (
      <button
        onClick={handleClickTrigger}
        aria-label="Start a Sprint"
        className={`global-sprint-launcher fixed bottom-24 md:bottom-6 right-4 md:right-6 z-40 inline-flex items-center gap-2 rounded-full px-5 py-3.5 text-sm font-semibold bg-[var(--app-action)] text-[var(--app-on-action)] hover:bg-[var(--app-action-hover)] transition-colors shadow-[0_8px_30px_-4px_rgb(var(--app-action-rgb)_/_0.45)] ${className}`}
        data-testid="create-room-now-fab"
      >
        <Plus className="h-4 w-4" />
        Start a Sprint
      </button>
    ),
    public: (
      <button
        onClick={handleClickTrigger}
        className={`inline-flex items-center gap-2 rounded-full px-6 py-3 text-base font-semibold bg-[var(--app-action)] text-[var(--app-on-action)] hover:bg-[var(--app-action-hover)] transition-colors shadow-md ${className}`}
        data-testid="create-room-now-btn-public"
      >
        <Plus className="h-4 w-4" />
        Start a Sprint
      </button>
    ),
  };

  return (
    <div className="relative inline-block">
      {triggerByVariant[variant] || triggerByVariant.primary}
    </div>
  );
};

export default CreateRoomNowButton;
