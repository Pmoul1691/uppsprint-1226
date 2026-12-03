import React, { useRef, useState } from "react";
import { RoomControlPopover } from "./RoomControlPopover";
import { useMediaDeviceSelect } from "@livekit/components-react";
import { Settings, Sparkles, Loader2 } from "lucide-react";

const KIND_LABEL = { audioinput: "Microphone", videoinput: "Camera", audiooutput: "Speaker" };

/* One <select> bound to a device kind. useMediaDeviceSelect must run inside a
 * LiveKit room context, this component is only mounted when the popover is open
 * (so the hook runs unconditionally while mounted). requestPermissions:false so
 * opening settings never triggers an extra getUserMedia prompt; labels may be
 * blank until a track of that kind has been acquired, hence the fallbacks. */
const DeviceSelect = ({ kind }) => {
  const { devices, activeDeviceId, setActiveMediaDevice } = useMediaDeviceSelect({
    kind,
    requestPermissions: false,
  });
  return (
    <label className="block">
      <span className="mb-1 block font-sans text-xs font-medium text-[var(--ink-2)]">
        {KIND_LABEL[kind]}
      </span>
      <select
        value={activeDeviceId || ""}
        onChange={(e) => setActiveMediaDevice(e.target.value)}
        data-testid={`sprint-room-device-${kind}`}
        className="min-h-11 w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-2 font-sans text-sm text-[var(--ink)] outline-none focus:border-app-action"
      >
        {devices.length === 0 && <option value="">No devices found</option>}
        {devices.map((d, i) => (
          <option key={d.deviceId || i} value={d.deviceId}>
            {d.label || `${KIND_LABEL[kind]} ${i + 1}`}
          </option>
        ))}
      </select>
    </label>
  );
};

/* Control-bar button + popover for switching mic / camera / speaker. Switching
 * a device ONLY switches the device, it never toggles the track on/off, so the
 * focus/break mic model is untouched. Starting camera-off does not hide devices. */
/* Local-only background-blur toggle, driven by the useBackgroundBlur hook that
 * lives in RoomChrome (so the on/off state survives this popover unmounting on
 * close). Hidden entirely when the browser can't run the processor. */
const BlurToggle = ({ blur }) => {
  if (!blur || !blur.supported) return null;
  const { enabled, busy, toggle } = blur;
  return (
    <button
      type="button"
      onClick={toggle}
      disabled={busy}
      data-testid="sprint-room-blur-toggle"
      aria-pressed={enabled}
      className={`flex min-h-11 w-full items-center justify-between rounded-lg border px-3 py-2 font-sans text-sm transition-colors ${
        enabled
          ? "bg-app-action/10 border-app-action/50 text-app-action"
          : "bg-[var(--surface)] border-[var(--line)] text-[var(--ink)] hover:border-[var(--line-strong)]"
      } ${busy ? "opacity-60 cursor-wait" : ""}`}
    >
      <span className="flex items-center gap-2">
        {busy ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
        Blur my background
      </span>
      <span
        className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
          enabled ? "bg-app-action" : "bg-[var(--line-strong)]"
        }`}
      >
        <span
          className={`inline-block h-4 w-4 transform rounded-full bg-[var(--surface)] transition-transform ${
            enabled ? "translate-x-4" : "translate-x-0.5"
          }`}
        />
      </span>
    </button>
  );
};

export const DeviceSettingsPopover = ({ media, blur, buttonClass }) => {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef(null);
  return (
    <div className="relative">
      <button
        ref={anchorRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        data-testid="sprint-room-settings-btn"
        aria-haspopup="true"
        aria-expanded={open}
        title="Audio & video settings"
        className={buttonClass}
      >
        <Settings size={16} />
      </button>
      {open && (
          <RoomControlPopover
            anchorRef={anchorRef}
            onClose={() => setOpen(false)}
            label="Audio and video settings"
            className="space-y-3 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4 text-[var(--ink)] shadow-2xl"
            testId="sprint-room-settings-popover"
          >
            <p className="font-sans text-sm font-semibold text-[var(--ink)]">Devices</p>
            <DeviceSelect kind="audioinput" />
            <DeviceSelect kind="videoinput" />
            <DeviceSelect kind="audiooutput" />
            {blur && blur.supported && (
              <div className="space-y-2 border-t border-[var(--line)] pt-3">
                <p className="font-sans text-sm font-semibold text-[var(--ink)]">Video</p>
                <BlurToggle blur={blur} />
              </div>
            )}
            <p className="pt-1 font-sans text-xs leading-snug text-[var(--ink-3)]">
              Switching a device keeps your current on/off state. Speaker selection isn’t supported in every browser.
            </p>
          </RoomControlPopover>
      )}
    </div>
  );
};

export default DeviceSettingsPopover;
