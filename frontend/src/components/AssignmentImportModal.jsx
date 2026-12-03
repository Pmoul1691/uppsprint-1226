import React, { useMemo, useRef, useState } from 'react';
import { AlertCircle, Check, FileUp, Loader2, X } from 'lucide-react';
import AccessibleDialog from '@/components/a11y/AccessibleDialog';

const API = process.env.REACT_APP_BACKEND_URL;
const ACCEPTED = '.txt,.docx,.pdf';

const makeKey = () => {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return `oneday-${Date.now()}-${Math.random().toString(36).slice(2)}`;
};

const normalizeRow = (row, index) => ({
  ...row,
  row_number: row.row_number || index + 1,
  title: row.title || '',
  description: row.description || '',
  due_date: row.due_date || row.deadline || '',
  confidence: row.confidence == null ? null : row.confidence,
  duplicate_status: row.duplicate_status || ((row.is_duplicate || row.duplicate_warning) ? 'duplicate' : 'new'),
  selected: row.selected !== false && !row.is_duplicate && !row.duplicate_warning,
});

export const hasOneDayMembership = (profile) => {
  const memberships = [
    ...(profile?.cohorts || []),
    ...(profile?.cohort_memberships || []),
    ...(profile?.memberships || []),
  ];
  return Boolean(
    profile?.oneday_cohort_member === true ||
    profile?.oneday === true ||
    profile?.one_day === true ||
    profile?.cohort === 'ONEDAY' ||
    profile?.cohort_code === 'ONEDAY' ||
    memberships.some((m) => String(m?.code || m?.name || m).toUpperCase() === 'ONEDAY')
  );
};

const AssignmentImportModal = ({ isOpen, onClose, onApplied, isDarkMode = false }) => {
  const inputRef = useRef(null);
  const idempotencyKeyRef = useRef(null);
  const [step, setStep] = useState('upload');
  const [rows, setRows] = useState([]);
  const [draftId, setDraftId] = useState(null);
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [dragging, setDragging] = useState(false);
  const token = typeof window !== 'undefined' ? localStorage.getItem('ultradia-token') : null;
  const selectedCount = useMemo(() => rows.filter((r) => r.selected).length, [rows]);
  const surface = isDarkMode ? 'bg-[#292a2d] text-white' : 'bg-[var(--surface)] text-[var(--ink)]';
  const muted = isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]';
  const border = isDarkMode ? 'border-neutral-700' : 'border-[var(--border-light)]';

  const reset = () => { setStep('upload'); setRows([]); setDraftId(null); setFileName(''); setError(''); setResult(null); setBusy(false); idempotencyKeyRef.current = null; };
  const close = () => { reset(); onClose(); };

  const previewFile = async (file) => {
    if (!file) return;
    const extOk = ACCEPTED.split(',').some((ext) => file.name.toLowerCase().endsWith(ext));
    if (!extOk) { setError('Choose a TXT, DOCX, or PDF file.'); return; }
    setBusy(true); setError(''); setFileName(file.name);
    try {
      const body = new FormData(); body.append('file', file);
      const res = await fetch(`${API}/api/commitments/import/assignments/preview`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}` }, body,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'We could not read that file.');
      setDraftId(data.draft_id || data.draftId);
      idempotencyKeyRef.current = makeKey();
      setRows((data.rows || data.assignments || []).map(normalizeRow));
      setStep('review');
    } catch (e) { setError(e.message || 'We could not preview that file.'); }
    finally { setBusy(false); }
  };

  const updateRow = (index, key, value) => setRows((old) => old.map((row, i) => i === index ? { ...row, [key]: value } : row));
  const apply = async () => {
    setBusy(true); setError('');
    try {
      const res = await fetch(`${API}/api/commitments/import/assignments/apply`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          draft_id: draftId,
          idempotency_key: idempotencyKeyRef.current || (idempotencyKeyRef.current = makeKey()),
          rows: rows.filter((r) => r.selected).map((row) => ({
            row_id: row.row_id,
            title: row.title,
            description: row.description,
            due: row.due || 'This Week',
            deadline: row.due_date || null,
          })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'We could not add those assignments.');
      setResult(data); setStep('complete'); if (onApplied) onApplied(data);
    } catch (e) { setError(e.message || 'We could not apply those assignments.'); }
    finally { setBusy(false); }
  };

  return (
    <AccessibleDialog
      open={isOpen}
      onOpenChange={(next) => { if (!next) close(); }}
      title="Bring in your assignments"
      description="Review extracted assignment details before adding them as commitments."
      overlayClassName="fixed inset-0 z-[80] flex items-center justify-center bg-[#24323A]/45 p-4"
      className={`w-full max-w-4xl max-h-[min(90vh,760px)] overflow-hidden rounded-3xl border ${border} ${surface} shadow-[var(--shadow-lg)]`}
      dismissOnOutside={false}
    >
        <div className={`flex items-start justify-between border-b ${border} px-6 py-5`}>
          <div><p className="text-[10px] font-bold uppercase tracking-[.24em] text-app-action">ONEDAY</p><h2 className="mt-1 text-xl font-semibold">Bring in your assignments</h2><p className={`mt-1 text-sm ${muted}`}>{step === 'upload' ? 'We will turn source material into clear next actions.' : step === 'review' ? `${selectedCount} of ${rows.length} ready to add` : 'Your commitments are ready.'}</p></div>
          <button type="button" onClick={close} aria-label="Close import assignments" className={`rounded-full p-2 ${muted} hover:bg-[var(--section-tint)]`}><X size={20} /></button>
        </div>
        <div className="max-h-[calc(min(90vh,760px)-150px)] overflow-y-auto px-6 py-5">
          {error && <div role="alert" className="mb-4 flex items-start gap-2 rounded-xl border border-[var(--status-error)]/30 bg-[var(--g-red-tile)] px-4 py-3 text-sm text-[var(--status-error)]"><AlertCircle size={18} className="mt-0.5 shrink-0" />{error}</div>}
          {step === 'upload' && <div className="space-y-5">
            <div className={`rounded-2xl border ${border} bg-[var(--section-tint)]/50 px-5 py-4`}><p className="font-semibold">Private by design</p><p className={`mt-1 text-sm ${muted}`}>Your file is used to prepare this preview, then discarded. UpSprint does not retain the uploaded document.</p></div>
            <button type="button" disabled={busy} onClick={() => inputRef.current?.click()} onDragOver={(e) => { e.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={(e) => { e.preventDefault(); setDragging(false); previewFile(e.dataTransfer.files[0]); }} className={`flex min-h-56 w-full flex-col items-center justify-center rounded-2xl border-2 border-dashed ${dragging ? 'border-app-action bg-app-action/10' : border} px-6 text-center transition-colors`}>
              {busy ? <><Loader2 className="mb-3 animate-spin text-app-action" size={32} /><p className="font-semibold">Reading {fileName || 'your file'}…</p><p className={`mt-1 text-sm ${muted}`}>This can take a moment.</p></> : <><FileUp className="mb-3 text-app-action" size={32} /><p className="font-semibold">Drop a file here, or choose one</p><p className={`mt-1 text-sm ${muted}`}>TXT, DOCX, or PDF · no file retention</p></>}
            </button>
            <input ref={inputRef} className="sr-only" type="file" accept={ACCEPTED} onChange={(e) => previewFile(e.target.files?.[0])} />
          </div>}
          {step === 'review' && <div className="space-y-3">
            <div className="space-y-3">
              {rows.map((row, i) => (
                <div key={row.row_id || row.row_number || i} className={`rounded-2xl border ${border} p-4 ${!row.selected ? 'opacity-60' : ''}`}>
                  <div className="flex items-start gap-3">
                    <input aria-label={`Select assignment ${i + 1}`} type="checkbox" checked={row.selected} onChange={(e) => updateRow(i, 'selected', e.target.checked)} className="mt-3 accent-[var(--app-action)]" />
                    <div className="min-w-0 flex-1 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="min-w-[220px] flex-1">
                          <span className={`mb-1 block text-xs font-semibold ${muted}`}>Assignment</span>
                          <input aria-label={`Title for assignment ${i + 1}`} value={row.title} onChange={(e) => updateRow(i, 'title', e.target.value)} className={`w-full rounded-lg border ${border} bg-[var(--surface)] px-3 py-2`} />
                        </label>
                        <div className="flex items-center gap-2 pt-5">
                          {row.confidence != null && <span className={`text-xs ${muted}`}>{Math.round(Number(row.confidence) * 100)}% confidence</span>}
                          {row.duplicate_status === 'duplicate'
                            ? <span className="rounded-full bg-[var(--g-yellow-tile)] px-2 py-1 text-xs text-[var(--status-warning)]">Possible duplicate</span>
                            : <span className="rounded-full bg-[var(--g-green-tile)] px-2 py-1 text-xs text-[var(--status-success)]">New</span>}
                        </div>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-[1fr_180px]">
                        <label>
                          <span className={`mb-1 block text-xs font-semibold ${muted}`}>Details</span>
                          <textarea aria-label={`Description for assignment ${i + 1}`} value={row.description} onChange={(e) => updateRow(i, 'description', e.target.value)} rows={2} className={`w-full rounded-lg border ${border} bg-[var(--surface)] px-3 py-2`} />
                        </label>
                        <label>
                          <span className={`mb-1 block text-xs font-semibold ${muted}`}>Due date</span>
                          <input aria-label={`Due date for assignment ${i + 1}`} type="date" value={row.due_date || ''} onChange={(e) => updateRow(i, 'due_date', e.target.value)} className={`w-full rounded-lg border ${border} bg-[var(--surface)] px-3 py-2`} />
                        </label>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            {!rows.length && <p className={`py-10 text-center ${muted}`}>No assignments were found. Try a clearer source file.</p>}
          </div>}
          {step === 'complete' && <div className="py-12 text-center"><div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[var(--g-green-tile)] text-[var(--status-success)]"><Check size={28} /></div><h3 className="mt-4 text-xl font-semibold">A good next step, ready</h3><p className={`mt-2 ${muted}`}>{result?.imported_count ?? result?.created_count ?? result?.created ?? 0} added · {result?.skipped_count ?? result?.skipped ?? 0} skipped</p><p className={`mx-auto mt-3 max-w-md text-sm ${muted}`}>You can find the new commitments in your Commitments list. Skipped rows were already present or left unselected.</p></div>}
        </div>
        <div className={`flex items-center justify-between border-t ${border} px-6 py-4`}>
          <button type="button" onClick={step === 'upload' ? close : step === 'complete' ? close : reset} className={`rounded-full px-4 py-2 text-sm font-semibold ${muted} hover:bg-[var(--section-tint)]`}>{step === 'upload' ? 'Cancel' : step === 'complete' ? 'Done' : 'Start over'}</button>
          {step === 'review' && <button type="button" disabled={busy || !selectedCount || rows.some((r) => r.selected && !r.title.trim())} onClick={apply} className="inline-flex items-center gap-2 rounded-full bg-app-action px-5 py-2.5 text-sm font-semibold text-[var(--app-on-action)] disabled:cursor-not-allowed disabled:opacity-50">{busy && <Loader2 size={16} className="animate-spin" />}Add {selectedCount} commitment{selectedCount === 1 ? '' : 's'}</button>}
        </div>
    </AccessibleDialog>
  );
};

export default AssignmentImportModal;