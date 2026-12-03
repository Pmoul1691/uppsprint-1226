import React, { useEffect, useMemo, useState } from "react";
import { Check, Image, Loader2, Palette, ShieldCheck, Upload, X } from "lucide-react";
import { BrandText } from "../Logo";
import AccessibleDialog from "@/components/a11y/AccessibleDialog";

const TREATMENTS = [
  { value: "warm", label: "Warm", hint: "Amber and deep ink" },
  { value: "forest", label: "Forest", hint: "Evergreen and soft sage" },
  { value: "slate", label: "Slate", hint: "Blue-grey and charcoal" },
];

const PALETTES = {
  warm: { accent: "#B86F35", header: "#2B211B", tint: "#FBF4E8" },
  forest: { accent: "#3F6B59", header: "#20372F", tint: "#EFF5F2" },
  slate: { accent: "#52667A", header: "#263746", tint: "#F0F4F7" },
};

const standardProfile = {
  enabled: false,
  display_name: "UpSprint.io",
  logo_url: "",
  visual_treatment: "warm",
};

const targetKey = (target) => `${target.scope}:${target.group_id || ""}`;

const BrandLogo = ({ url, name }) => {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [url]);
  if (!url || failed) return null;
  return (
    <img
      src={url}
      alt={`${name} logo`}
      className="max-h-10 max-w-[8rem] object-contain"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  );
};

const ReportBrandingModal = ({ targets, request, onClose }) => {
  const [selectedKey, setSelectedKey] = useState(targetKey(targets[0]));
  const [form, setForm] = useState(standardProfile);
  const [meta, setMeta] = useState(null);
  const [state, setState] = useState("loading");
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);

  const selectedTarget = useMemo(
    () => targets.find((target) => targetKey(target) === selectedKey) || targets[0],
    [selectedKey, targets],
  );

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ scope: selectedTarget.scope });
    if (selectedTarget.group_id) params.set("group_id", selectedTarget.group_id);
    setState("loading");
    setError("");
    request(`/api/meeting-reports/brand-profile?${params}`)
      .then((data) => {
        if (!active) return;
        const exact = data?.profile || {};
        const effective = data?.effective_profile || {};
        const inheritsCustom = !exact.configured && effective.source !== "standard";
        setForm({
          enabled: exact.configured ? !!exact.enabled : inheritsCustom,
          display_name: exact.display_name || effective.display_name || selectedTarget.label,
          logo_url: exact.logo_url || effective.logo_url || "",
          visual_treatment: exact.visual_treatment || effective.visual_treatment || "warm",
        });
        setMeta({
          configured: !!exact.configured,
          inherited: inheritsCustom,
          source: effective.source || "standard",
        });
        setState("ready");
      })
      .catch((requestError) => {
        if (!active) return;
        setError(requestError.message);
        setState("error");
      });
    return () => { active = false; };
  }, [request, selectedTarget]);

  const preview = form.enabled ? form : standardProfile;
  const palette = PALETTES[preview.visual_treatment] || PALETTES.warm;

  const save = async () => {
    const params = new URLSearchParams({ scope: selectedTarget.scope });
    if (selectedTarget.group_id) params.set("group_id", selectedTarget.group_id);
    setState("saving");
    setError("");
    try {
      const data = await request(`/api/meeting-reports/brand-profile?${params}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled: form.enabled,
          display_name: form.display_name,
          logo_url: form.logo_url || null,
          visual_treatment: form.visual_treatment,
        }),
      });
      const profile = data?.profile || form;
      setForm((current) => ({
        ...current,
        ...profile,
        logo_url: profile.logo_url || "",
      }));
      setMeta({ configured: true, inherited: false, source: data?.effective_profile?.source || "standard" });
      setState("saved");
    } catch (requestError) {
      setError(requestError.message);
      setState("error");
    }
  };

  const uploadLogo = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setError("Choose a PNG, JPG, or WEBP image.");
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      setError("Logo images must be 3 MB or smaller.");
      return;
    }
    const params = new URLSearchParams({ scope: selectedTarget.scope });
    if (selectedTarget.group_id) params.set("group_id", selectedTarget.group_id);
    setUploading(true);
    setError("");
    try {
      const body = new FormData();
      body.append("file", file);
      const data = await request(`/api/meeting-reports/brand-logos?${params}`, {
        method: "POST",
        body,
      });
      if (!data?.logo_url) throw new Error("The uploaded logo did not return a usable image.");
      setForm((current) => ({ ...current, logo_url: data.logo_url }));
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setUploading(false);
    }
  };

  return (
    <AccessibleDialog
      open
      onOpenChange={(next) => { if (!next) onClose(); }}
      title="Report branding"
      overlayClassName="fixed inset-0 z-[122] overflow-y-auto bg-black/70 p-4 backdrop-blur-sm"
      className="mx-auto flex min-h-full max-w-4xl items-center py-4"
    >
        <div className="grid w-full overflow-hidden rounded-2xl border border-[var(--report-border-strong)] bg-[var(--report-bg)] shadow-2xl lg:grid-cols-[minmax(0,1fr)_minmax(300px,.8fr)]">
          <div className="p-6 sm:p-8">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[var(--report-action)]">Report presentation</p>
                <h2 className="mt-1 text-xl font-semibold text-[var(--report-ink)]">Brand your reports</h2>
                <p className="mt-2 max-w-lg text-sm leading-6 text-[var(--report-muted)]"><BrandText>Choose a controlled name, logo, and visual treatment. Email sender, account access, and privacy information always remain UpSprint.io.</BrandText></p>
              </div>
              <button type="button" onClick={onClose} className="rounded-full p-2 text-[var(--report-muted)] hover:bg-[var(--report-surface)] hover:text-[var(--report-ink)]" title="Close branding"><X size={18} /></button>
            </div>

            {targets.length > 1 && (
              <label className="mt-6 block text-xs font-bold uppercase tracking-[0.12em] text-[var(--report-muted)]">
                Reports for
                <select data-testid="report-brand-target" value={selectedKey} disabled={uploading || state === "saving"} onChange={(event) => setSelectedKey(event.target.value)} className="mt-2 w-full rounded-xl border border-[var(--report-border)] bg-[var(--report-surface)] px-3 py-2.5 text-sm font-semibold normal-case tracking-normal text-[var(--report-ink)] disabled:opacity-60">
                  {targets.map((target) => <option key={targetKey(target)} value={targetKey(target)}>{target.scope === "organization" ? `${target.label} · Organization` : target.label}</option>)}
                </select>
              </label>
            )}

            {state === "loading" ? (
              <div className="mt-7 h-72 animate-pulse rounded-2xl bg-[var(--report-surface)]" />
            ) : (
              <fieldset disabled={state === "saving" || uploading} className="mt-7 space-y-5 disabled:opacity-60">
                <label className="flex items-center justify-between gap-5 rounded-xl border border-[var(--report-border)] bg-[var(--report-surface)] p-4">
                  <span>
                    <span className="block text-sm font-semibold text-[var(--report-ink)]">Use custom branding</span>
                    <span className="mt-1 block text-xs text-[var(--report-muted)]"><BrandText>Turn off to use UpSprint.io’s standard report presentation.</BrandText></span>
                  </span>
                  <input data-testid="report-brand-enabled" type="checkbox" checked={form.enabled} onChange={(event) => setForm((current) => ({ ...current, enabled: event.target.checked }))} className="h-5 w-5 accent-[var(--report-action)]" />
                </label>

                {meta?.inherited && <p className="text-xs text-[var(--report-muted)]">This group currently inherits the organization brand. Saving creates a group-specific profile.</p>}

                <label className="block text-sm font-semibold text-[var(--report-ink)]">
                  Display name
                  <input data-testid="report-brand-name" value={form.display_name} disabled={!form.enabled} maxLength={80} onChange={(event) => setForm((current) => ({ ...current, display_name: event.target.value }))} className="mt-2 w-full rounded-xl border border-[var(--report-border)] bg-[var(--report-surface)] px-3 py-2.5 text-sm text-[var(--report-ink)]" />
                </label>

                <div className="block text-sm font-semibold text-[var(--report-ink)]">
                  <span className="flex items-center gap-2"><Image size={15} /> Logo <span className="font-normal text-[var(--report-muted)]">(optional)</span></span>
                  <div className="mt-2 flex flex-wrap items-center gap-3">
                    <label className={`inline-flex cursor-pointer items-center gap-2 rounded-full border border-[var(--report-action)] px-3.5 py-2 text-xs font-bold text-[var(--report-action)] transition-colors hover:bg-[var(--report-action-dim)] ${!form.enabled ? "pointer-events-none opacity-50" : ""}`}>
                      {uploading ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
                      {uploading ? "Uploading logo…" : "Upload logo"}
                      <input data-testid="report-brand-logo-upload" type="file" accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp" disabled={!form.enabled || uploading} onChange={uploadLogo} className="sr-only" />
                    </label>
                    {form.logo_url && <button type="button" disabled={!form.enabled} onClick={() => setForm((current) => ({ ...current, logo_url: "" }))} className="text-xs font-semibold text-[var(--report-muted)] underline underline-offset-4 hover:text-[var(--report-ink)]">Remove logo</button>}
                  </div>
                  <span className="mt-2 block text-xs font-normal text-[var(--report-muted)]">Upload a PNG, JPG, or WEBP image up to 3 MB. We safely process it for progress reports. You can also use a direct HTTPS image link.</span>
                  <input data-testid="report-brand-logo" type="url" value={form.logo_url} disabled={!form.enabled || uploading} placeholder="https://example.com/logo.png" onChange={(event) => setForm((current) => ({ ...current, logo_url: event.target.value }))} className="mt-2 w-full rounded-xl border border-[var(--report-border)] bg-[var(--report-surface)] px-3 py-2.5 text-sm text-[var(--report-ink)]" />
                </div>

                <div>
                  <p className="flex items-center gap-2 text-sm font-semibold text-[var(--report-ink)]"><Palette size={15} /> Visual treatment</p>
                  <div className="mt-2 grid gap-2 sm:grid-cols-3">
                    {TREATMENTS.map((treatment) => (
                      <label key={treatment.value} className={`cursor-pointer rounded-xl border p-3 ${form.visual_treatment === treatment.value ? "border-[var(--report-action)] bg-[var(--report-action-dim)]" : "border-[var(--report-border)] bg-[var(--report-surface)]"}`}>
                        <input type="radio" name="report-treatment" value={treatment.value} checked={form.visual_treatment === treatment.value} disabled={!form.enabled} onChange={(event) => setForm((current) => ({ ...current, visual_treatment: event.target.value }))} className="sr-only" />
                        <span className="block text-sm font-semibold text-[var(--report-ink)]">{treatment.label}</span>
                        <span className="mt-1 block text-[11px] text-[var(--report-muted)]">{treatment.hint}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </fieldset>
            )}

            {error && <p className="mt-4 text-sm text-[var(--report-error)]">{error}</p>}
            <div className="mt-7 flex items-center justify-end gap-3 border-t border-[var(--report-border)] pt-5">
              {state === "saved" && <span className="mr-auto inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--report-action)]"><Check size={15} /> Saved for future reports</span>}
              <button type="button" onClick={onClose} className="px-3 py-2 text-xs font-semibold text-[var(--report-muted)] hover:text-[var(--report-ink)]">Close</button>
               <button data-testid="report-brand-save" type="button" disabled={state === "loading" || state === "saving" || uploading} onClick={save} className="inline-flex items-center gap-2 rounded-full bg-[var(--report-action)] px-4 py-2 text-xs font-bold text-[var(--report-on-action)] disabled:cursor-wait disabled:opacity-60">{(state === "saving" || uploading) && <Loader2 size={14} className="animate-spin" />}Save branding</button>
            </div>
          </div>

          <aside className="border-t border-[var(--report-border)] bg-[var(--report-surface)] p-6 lg:border-l lg:border-t-0 sm:p-8">
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[var(--report-muted)]">Email and archive preview</p>
            <div className="mt-5 overflow-hidden rounded-2xl border border-[var(--report-border)] bg-white shadow-lg">
              <div className="p-6 text-white" style={{ backgroundColor: palette.header }}>
                <BrandLogo url={preview.logo_url} name={preview.display_name} />
                <p className="mt-4 text-[10px] font-bold uppercase tracking-[0.16em]" style={{ color: palette.accent }}>{preview.display_name}</p>
                <h3 className="mt-2 text-xl font-semibold">Weekly program review</h3>
                <p className="mt-2 text-xs text-white/65">August 21 · Leadership group</p>
              </div>
              <div className="p-6 text-[#2B211B]">
                <p className="text-xs font-bold uppercase tracking-[0.14em]" style={{ color: palette.accent }}>Overview</p>
                <p className="mt-3 text-sm leading-6">The group aligned on priorities, clarified ownership, and agreed on the next actions.</p>
                <div className="mt-5 rounded-xl p-4" style={{ backgroundColor: palette.tint }}>
                  <p className="text-xs font-semibold">Next action</p>
                  <p className="mt-1 text-xs leading-5 text-[#5F574F]">Confirm the launch brief before the next session.</p>
                </div>
              </div>
              <div className="border-t border-[#E5DED7] p-4 text-[10px] leading-4 text-[#6E675F]">
                <BrandText>Private report delivered through UpSprint.io. Access remains controlled by your UpSprint.io account.</BrandText>
              </div>
            </div>
            <div className="mt-5 flex gap-2 text-xs leading-5 text-[var(--report-muted)]"><ShieldCheck size={15} className="mt-0.5 shrink-0 text-[var(--report-action)]" /> <BrandText>This preview never changes report visibility, recipients, the UpSprint.io sender, or privacy controls.</BrandText></div>
          </aside>
        </div>
    </AccessibleDialog>
  );
};

export default ReportBrandingModal;