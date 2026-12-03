/**
 * CsvImportModal, two-step CSV import for People contacts.
 *
 * Step 1 (upload): user picks a file → client reads it, uploads bytes to the
 * preview endpoint to get column names + a 5-row sample.
 * Step 2 (map): dropdowns for name/email/phone/company → confirm sends all
 * data rows as JSON to the confirm endpoint.
 * Step 3 (result): created / matched / skipped stat block.
 *
 * The full CSV is parsed client-side so we can pass ALL data rows to /confirm
 * without re-uploading the file.
 */
import React, { useState, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import './people.css';
import AccessibleDialog from '@/components/a11y/AccessibleDialog';

const API_URL = process.env.REACT_APP_BACKEND_URL || '';

const KNOWN_FIELDS = ['name', 'email', 'phone', 'company'];
const FIELD_LABELS = { name: 'Name *', email: 'Email', phone: 'Phone', company: 'Company' };

/** Minimal CSV parser that handles quoted fields. */
function parseCSVText(text) {
  const lines = text.split(/\r?\n/);
  return lines
    .map((line) => {
      const cells = [];
      let cell = '';
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          if (inQuotes && line[i + 1] === '"') {
            cell += '"';
            i++;
          } else {
            inQuotes = !inQuotes;
          }
        } else if (ch === ',' && !inQuotes) {
          cells.push(cell);
          cell = '';
        } else {
          cell += ch;
        }
      }
      cells.push(cell);
      return cells;
    })
    .filter((row) => row.some((c) => c.trim()));
}

export default function CsvImportModal({ open, onClose, uid }) {
  const qc = useQueryClient();
  const token = localStorage.getItem('ultradia-token');

  const [step, setStep] = useState('upload'); // 'upload' | 'map' | 'result'
  const [preview, setPreview] = useState(null); // { columns, sample, detected_map }
  const [allDataRows, setAllDataRows] = useState([]); // all non-header rows (string[][])
  const [mapping, setMapping] = useState({});
  const [result, setResult] = useState(null); // { created, matched, skipped }
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const fileInputRef = useRef();

  const resetState = () => {
    setStep('upload');
    setPreview(null);
    setAllDataRows([]);
    setMapping({});
    setResult(null);
    setError('');
    setLoading(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleClose = () => {
    resetState();
    onClose();
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!/\.csv$/i.test(file.name) && !file.type.includes('csv')) {
      setError('Please select a .csv file.');
      return;
    }
    setError('');
    setLoading(true);

    // Read the file text client-side to keep all rows for /confirm later.
    let text;
    try {
      text = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('File read failed'));
        reader.readAsText(file, 'UTF-8');
      });
    } catch (err) {
      setError(err.message || 'File read failed.');
      setLoading(false);
      return;
    }

    const parsed = parseCSVText(text);
    // Rows 1..N are data rows (row 0 is the header, handled by the backend).
    const dataRows = parsed.slice(1);
    setAllDataRows(dataRows);

    // Upload to backend for column detection and sample preview.
    const form = new FormData();
    form.append('file', file);
    try {
      const res = await fetch(`${API_URL}/api/people/contacts/import/csv`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.detail || 'Upload failed. Check the file and try again.');
        setLoading(false);
        return;
      }
      setPreview(data);
      setMapping(data.detected_map || {});
      setStep('map');
    } catch (_e) {
      setError('Upload failed. Please try again.');
    }
    setLoading(false);
  };

  const handleConfirm = async () => {
    if (!mapping.name) {
      setError('Please map the Name column first.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/api/people/contacts/import/csv/confirm`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          mapping,
          rows: allDataRows,
          columns: preview.columns,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.detail || 'Import failed. Please try again.');
        setLoading(false);
        return;
      }
      setResult(data);
      setStep('result');
      // Invalidate the contacts list so PeoplePage refreshes.
      qc.invalidateQueries({ queryKey: ['people-contacts', uid] });
    } catch (_e) {
      setError('Import failed. Please try again.');
    }
    setLoading(false);
  };

  return (
    <AccessibleDialog
      open={open}
      onOpenChange={(next) => { if (!next) handleClose(); }}
      title={step === 'upload' ? 'Import contacts from CSV' : step === 'map' ? 'Map CSV columns' : 'CSV import complete'}
      overlayClassName="modal-overlay"
      className="modal-box"
      style={{ maxWidth: '30rem' }}
      testId="csv-import-modal"
    >
      <div
        onClick={(e) => e.stopPropagation()}
      >
        <button className="modal-close-btn" onClick={handleClose} aria-label="Close">
          ×
        </button>

        {/* ── Step 1: File upload ── */}
        {step === 'upload' && (
          <>
            <h2 className="people-import-modal-title">Import from CSV</h2>
            <p className="people-import-modal-desc">
              Upload a .csv file. The first row must be a header row.
              Maximum 1 MB / ~2 000 data rows.
            </p>
            {error && <p className="people-import-modal-error">{error}</p>}
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv"
              onChange={handleFileChange}
              disabled={loading}
              style={{
                display: 'block',
                width: '100%',
                border: '1px solid var(--border-light, #e5e0d8)',
                borderRadius: '0.5rem',
                padding: '0.5rem',
                fontSize: '0.875rem',
                marginBottom: '0.5rem',
              }}
            />
            {loading && <p className="people-import-modal-loading">Reading file…</p>}
          </>
        )}

        {/* ── Step 2: Column mapping ── */}
        {step === 'map' && preview && (
          <>
            <h2 className="people-import-modal-title">Map columns</h2>
            <p className="people-import-modal-desc">
              {allDataRows.length} data row
              {allDataRows.length !== 1 ? 's' : ''} found.
              Map each field to the matching column in your file.
            </p>
            {error && <p className="people-import-modal-error">{error}</p>}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem', marginBottom: '1rem' }}>
              {KNOWN_FIELDS.map((field) => (
                <label key={field} className="people-field">
                  <span>{FIELD_LABELS[field]}</span>
                  <select
                    value={mapping[field] || ''}
                    onChange={(e) =>
                      setMapping((m) => {
                        const next = { ...m };
                        if (e.target.value) next[field] = e.target.value;
                        else delete next[field];
                        return next;
                      })
                    }
                    style={{
                      border: '1px solid var(--border-light, #e5e0d8)',
                      borderRadius: '0.5rem',
                      padding: '0.45rem 0.65rem',
                      fontSize: '0.9rem',
                      fontFamily: 'inherit',
                    }}
                  >
                    <option value="">Skip this column</option>
                    {preview.columns.map((col) => (
                      <option key={col} value={col}>
                        {col}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>

            {/* 3-row sample preview */}
            {preview.sample?.length > 0 && (
              <div style={{ overflowX: 'auto', marginBottom: '1rem' }}>
                <table
                  style={{
                    width: '100%',
                    fontSize: '0.76rem',
                    borderCollapse: 'collapse',
                    tableLayout: 'fixed',
                  }}
                >
                  <thead>
                    <tr>
                      {preview.columns.map((col) => (
                        <th
                          key={col}
                          style={{
                            textAlign: 'left',
                            padding: '0.25rem 0.4rem',
                            borderBottom: '1px solid var(--border-light, #e5e0d8)',
                            color: 'var(--text-secondary)',
                            fontWeight: 600,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {preview.sample.slice(0, 3).map((row, i) => (
                      <tr key={i}>
                        {row.map((cell, j) => (
                          <td
                            key={j}
                            style={{
                              padding: '0.2rem 0.4rem',
                              borderBottom: '1px solid var(--border-light, #e5e0d8)',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="people-import-modal-actions">
              <button className="btn-secondary" onClick={resetState} disabled={loading}>
                Back
              </button>
              <button
                className="btn-primary"
                onClick={handleConfirm}
                disabled={loading || !mapping.name}
              >
                {loading
                  ? 'Importing…'
                  : `Import ${allDataRows.length} row${allDataRows.length !== 1 ? 's' : ''}`}
              </button>
            </div>
          </>
        )}

        {/* ── Step 3: Result ── */}
        {step === 'result' && result && (
          <>
            <h2 className="people-import-modal-title">Import complete</h2>
            <div className="people-import-modal-result">
              <div className="people-import-stat">
                <span className="people-import-stat-value">{result.created}</span>
                <span className="people-import-stat-label">Added</span>
              </div>
              <div className="people-import-stat">
                <span className="people-import-stat-value">{result.matched}</span>
                <span className="people-import-stat-label">Matched</span>
              </div>
              <div className="people-import-stat">
                <span className="people-import-stat-value">{result.skipped}</span>
                <span className="people-import-stat-label">Skipped</span>
              </div>
            </div>
            <p className="people-import-modal-footer">
              Matched contacts updated name and company. Rows without a name were skipped.
            </p>
            <div className="people-import-modal-actions">
              <button className="btn-primary" onClick={handleClose}>
                Done
              </button>
            </div>
          </>
        )}
      </div>
    </AccessibleDialog>
  );
}
