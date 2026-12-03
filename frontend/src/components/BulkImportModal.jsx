import React, { useState, useCallback, useRef } from 'react';
import { X, Upload, Download, FileSpreadsheet, Check, AlertCircle, Loader2 } from 'lucide-react';
import AccessibleDialog from '@/components/a11y/AccessibleDialog';
import analytics from '../utils/analytics';
import { stableIdempotencyKey } from '../lib/idempotency';

const getFileIdentity = (selectedFile) => ({
  name: selectedFile?.name || '',
  size: selectedFile?.size || 0,
  type: selectedFile?.type || '',
  lastModified: selectedFile?.lastModified || 0,
});

const BulkImportModal = ({ isOpen, onClose, onImportComplete, isDarkMode }) => {
  const [step, setStep] = useState('upload'); // upload, preview, importing, complete
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [importResult, setImportResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [dragOver, setDragOver] = useState(false);
  const importOperationRef = useRef(null);
  const reviewedFileIdentityRef = useRef(null);

  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const token = localStorage.getItem('ultradia-token');

  const cardBg = isDarkMode ? 'bg-[#202124]' : 'bg-[var(--surface)]';
  const textPrimary = isDarkMode ? 'text-white' : 'text-[var(--ink)]';
  const textSecondary = isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]';
  const borderColor = isDarkMode ? 'border-neutral-700' : 'border-[var(--border-light)]';

  const handleDownloadTemplate = async () => {
    try {
      const response = await fetch(`${API_URL}/api/commitments/import/template`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      
      if (response.ok) {
        const blob = await response.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'ultradia_import_template.csv';
        document.body.appendChild(a);
        a.click();
        window.URL.revokeObjectURL(url);
        document.body.removeChild(a);
        analytics.templateDownloaded();
      }
    } catch (err) {
      console.error('Failed to download template:', err);
      setError('Failed to download template');
    }
  };

  const handleFileSelect = useCallback(async (selectedFile) => {
    if (!selectedFile) return;
    
    const validTypes = [
      'text/csv',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    ];
    const validExtensions = ['.csv', '.xlsx', '.xls'];
    
    const hasValidExtension = validExtensions.some(ext => 
      selectedFile.name.toLowerCase().endsWith(ext)
    );
    
    if (!hasValidExtension && !validTypes.includes(selectedFile.type)) {
      setError('Please upload a CSV or Excel file (.csv, .xlsx)');
      return;
    }

    const fileIdentity = getFileIdentity(selectedFile);
    const fileIdentityFingerprint = JSON.stringify(fileIdentity);
    if (reviewedFileIdentityRef.current !== fileIdentityFingerprint) {
      importOperationRef.current = null;
      reviewedFileIdentityRef.current = fileIdentityFingerprint;
    }
    
    setFile(selectedFile);
    setError(null);
    setLoading(true);
    
    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      
      const response = await fetch(`${API_URL}/api/commitments/import/preview`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` },
        body: formData
      });
      
      if (response.ok) {
        const data = await response.json();
        setPreview(data);
        setStep('preview');
      } else {
        const errorData = await response.json();
        setError(errorData.detail || 'Failed to parse file');
      }
    } catch (err) {
      console.error('Preview error:', err);
      setError('Failed to preview file. Please check the format.');
    } finally {
      setLoading(false);
    }
  }, [API_URL, token]);

  const handleDrop = useCallback((e) => {
    e.preventDefault();
    setDragOver(false);
    const droppedFile = e.dataTransfer.files[0];
    handleFileSelect(droppedFile);
  }, [handleFileSelect]);

  const handleDragOver = (e) => {
    e.preventDefault();
    setDragOver(true);
  };

  const handleDragLeave = () => {
    setDragOver(false);
  };

  const handleExecuteImport = async () => {
    if (!file) return;
    
    setLoading(true);
    setStep('importing');
    setError(null);
    analytics.bulkImportStarted();
    
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append(
        'idempotency_key',
        stableIdempotencyKey(importOperationRef, {
          file: getFileIdentity(file),
          reviewedPayload: preview,
        })
      );
      
      const response = await fetch(`${API_URL}/api/commitments/import/execute`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` },
        body: formData
      });
      
      if (response.ok) {
        const result = await response.json();
        importOperationRef.current = null;
        reviewedFileIdentityRef.current = null;
        setImportResult(result);
        setStep('complete');
        analytics.bulkImportCompleted(result.imported_count);
        if (onImportComplete) {
          onImportComplete(result.imported_count);
        }
      } else {
        const errorData = await response.json();
        setError(errorData.detail || 'Import failed');
        setStep('preview');
        analytics.bulkImportFailed(errorData.detail || 'Unknown error');
      }
    } catch (err) {
      console.error('Import error:', err);
      setError('Import failed. Please try again.');
      setStep('preview');
    } finally {
      setLoading(false);
    }
  };

  const handleClose = () => {
    setStep('upload');
    setFile(null);
    setPreview(null);
    setImportResult(null);
    setError(null);
    onClose();
  };

  const handleBackToUpload = () => {
    setStep('upload');
    setFile(null);
    setPreview(null);
  };

  return (
    <AccessibleDialog
      open={isOpen}
      onOpenChange={(next) => { if (!next) handleClose(); }}
      title="Import Tasks"
      description="Upload and review a task file before importing."
      overlayClassName="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4"
      className={`${cardBg} rounded-2xl w-full max-w-3xl max-h-[85vh] overflow-hidden flex flex-col`}
      testId="bulk-import-modal"
    >
          {/* Header */}
          <div className={`flex items-center justify-between p-6 border-b ${borderColor}`}>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-app-action to-app-action-hover flex items-center justify-center">
                <FileSpreadsheet className="w-5 h-5 text-white" />
              </div>
              <div>
                <h2 className={`text-xl font-bold ${textPrimary}`}>Import Tasks</h2>
                <p className={`text-sm ${textSecondary}`}>
                  {step === 'upload' && 'Upload a CSV or Excel file'}
                  {step === 'preview' && `Preview: ${preview?.valid_rows} valid, ${preview?.invalid_rows} invalid`}
                  {step === 'importing' && 'Importing tasks...'}
                  {step === 'complete' && 'Import complete!'}
                </p>
              </div>
            </div>
            <button
              onClick={handleClose}
              className={`p-2 rounded-lg hover:bg-[var(--section-tint)] ${isDarkMode ? 'hover:bg-neutral-800' : ''}`}
            >
              <X className={`w-5 h-5 ${textSecondary}`} />
            </button>
          </div>

          {/* Content */}
          <div className="flex-1 overflow-y-auto p-6">
            {error && (
              <div className="mb-4 p-3 rounded-lg bg-red-500/10 border border-red-500/20 flex items-center gap-2">
                <AlertCircle className="w-5 h-5 text-red-500" />
                <span className="text-red-500 text-sm">{error}</span>
              </div>
            )}

            {/* Step: Upload */}
            {step === 'upload' && (
              <div>
                {/* Download Template */}
                <div className={`mb-6 p-4 rounded-xl border ${borderColor} ${isDarkMode ? 'bg-[#292a2d]' : 'bg-[var(--section-tint)]'}`}>
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className={`font-medium ${textPrimary}`}>Start with our template</h3>
                      <p className={`text-sm ${textSecondary}`}>Download a CSV template with all supported fields</p>
                    </div>
                    <button
                      onClick={handleDownloadTemplate}
                      className="flex items-center gap-2 px-4 py-2 rounded-lg bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover transition-colors"
                    >
                      <Download className="w-4 h-4" />
                      Template
                    </button>
                  </div>
                </div>

                {/* Supported Fields */}
                <div className={`mb-6 p-4 rounded-xl border ${borderColor}`}>
                  <h3 className={`font-medium mb-3 ${textPrimary}`}>Supported Fields</h3>
                  <div className="grid grid-cols-2 gap-2 text-sm">
                    <div className={textSecondary}>
                      <span className="font-medium text-app-action">title</span> (required)
                    </div>
                    <div className={textSecondary}>
                      <span className="font-medium">description</span>
                    </div>
                    <div className={textSecondary}>
                      <span className="font-medium">priority</span> (High/Med/Low)
                    </div>
                    <div className={textSecondary}>
                      <span className="font-medium">sprint_slot</span> (1-6)
                    </div>
                    <div className={textSecondary}>
                      <span className="font-medium">estimated_minutes</span>
                    </div>
                    <div className={textSecondary}>
                      <span className="font-medium">deadline</span> (YYYY-MM-DD)
                    </div>
                    <div className={textSecondary}>
                      <span className="font-medium">recurrence</span> (daily/weekly/monthly)
                    </div>
                    <div className={textSecondary}>
                      <span className="font-medium">assignee</span>
                    </div>
                    <div className={textSecondary}>
                      <span className="font-medium">custom_field</span>
                    </div>
                  </div>
                </div>

                {/* Drop Zone */}
                <div
                  onDrop={handleDrop}
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  className={`border-2 border-dashed rounded-xl p-12 text-center transition-colors ${
                    dragOver 
                      ? 'border-app-action bg-app-action/10'
                      : `${borderColor} ${isDarkMode ? 'hover:border-neutral-600' : 'hover:border-app-action'}`
                  }`}
                >
                  {loading ? (
                    <div className="flex flex-col items-center gap-3">
                      <Loader2 className="w-10 h-10 text-app-action animate-spin" />
                      <p className={textSecondary}>Parsing file...</p>
                    </div>
                  ) : (
                    <>
                      <Upload className={`w-10 h-10 mx-auto mb-4 ${textSecondary}`} />
                      <p className={`font-medium ${textPrimary}`}>
                        Drag & drop your file here
                      </p>
                      <p className={`text-sm ${textSecondary} mt-1`}>
                        or click to browse
                      </p>
                      <input
                        type="file"
                        accept=".csv,.xlsx,.xls"
                        onChange={(e) => handleFileSelect(e.target.files[0])}
                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                        style={{ position: 'relative' }}
                      />
                      <label className="mt-4 inline-block">
                        <input
                          type="file"
                          accept=".csv,.xlsx,.xls"
                          onChange={(e) => handleFileSelect(e.target.files[0])}
                          className="hidden"
                        />
                        <span className="px-4 py-2 rounded-lg border border-app-action text-app-action hover:bg-app-action/10 cursor-pointer transition-colors">
                          Choose File
                        </span>
                      </label>
                    </>
                  )}
                </div>
              </div>
            )}

            {/* Step: Preview */}
            {step === 'preview' && preview && (
              <div>
                {/* Summary */}
                <div className="grid grid-cols-3 gap-4 mb-6">
                  <div className={`p-4 rounded-xl border ${borderColor} text-center`}>
                    <div className={`text-2xl font-bold ${textPrimary}`}>{preview.total_rows}</div>
                    <div className={`text-sm ${textSecondary}`}>Total Rows</div>
                  </div>
                  <div className={`p-4 rounded-xl border border-green-500/30 bg-green-500/10 text-center`}>
                    <div className="text-2xl font-bold text-green-500">{preview.valid_rows}</div>
                    <div className="text-sm text-green-600">Valid</div>
                  </div>
                  <div className={`p-4 rounded-xl border ${preview.invalid_rows > 0 ? 'border-red-500/30 bg-red-500/10' : borderColor} text-center`}>
                    <div className={`text-2xl font-bold ${preview.invalid_rows > 0 ? 'text-red-500' : textPrimary}`}>
                      {preview.invalid_rows}
                    </div>
                    <div className={`text-sm ${preview.invalid_rows > 0 ? 'text-red-600' : textSecondary}`}>
                      Will Skip
                    </div>
                  </div>
                </div>

                {/* Preview Table */}
                <div className={`border ${borderColor} rounded-xl overflow-hidden`}>
                  <div className="overflow-x-auto max-h-[400px]">
                    <table className="w-full text-sm">
                      <thead className={`${isDarkMode ? 'bg-[#292a2d]' : 'bg-[var(--section-tint)]'} sticky top-0`}>
                        <tr>
                          <th className={`px-3 py-2 text-left ${textSecondary} font-medium`}>#</th>
                          <th className={`px-3 py-2 text-left ${textSecondary} font-medium`}>Status</th>
                          <th className={`px-3 py-2 text-left ${textSecondary} font-medium`}>Title</th>
                          <th className={`px-3 py-2 text-left ${textSecondary} font-medium`}>Priority</th>
                          <th className={`px-3 py-2 text-left ${textSecondary} font-medium`}>Sprint</th>
                          <th className={`px-3 py-2 text-left ${textSecondary} font-medium`}>Recurrence</th>
                        </tr>
                      </thead>
                      <tbody>
                        {preview.rows.map((row) => (
                          <tr 
                            key={row.row_number}
                            className={`border-t ${borderColor} ${!row.is_valid ? 'bg-red-500/5' : ''}`}
                          >
                            <td className={`px-3 py-2 ${textSecondary}`}>{row.row_number}</td>
                            <td className="px-3 py-2">
                              {row.is_valid ? (
                                <Check className="w-4 h-4 text-green-500" />
                              ) : (
                                <div className="group relative">
                                  <AlertCircle className="w-4 h-4 text-red-500" />
                                  <div className="absolute left-0 bottom-full mb-1 hidden group-hover:block z-10">
                                    <div className="bg-red-600 text-white text-xs rounded px-2 py-1 whitespace-nowrap">
                                      {row.errors.join(', ')}
                                    </div>
                                  </div>
                                </div>
                              )}
                            </td>
                            <td className={`px-3 py-2 ${textPrimary} max-w-[200px] truncate`}>
                              {row.title || <span className="text-red-500 italic">Missing</span>}
                            </td>
                            <td className={`px-3 py-2 ${textSecondary}`}>{row.priority}</td>
                            <td className={`px-3 py-2 ${textSecondary}`}>{row.sprint_slot || '-'}</td>
                            <td className={`px-3 py-2 ${textSecondary}`}>{row.recurrence || '-'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {preview.invalid_rows > 0 && (
                  <p className={`mt-3 text-sm ${textSecondary}`}>
                    <AlertCircle className="w-4 h-4 inline mr-1 text-[var(--status-warning)]" />
                    {preview.invalid_rows} row(s) will be skipped due to validation errors. 
                    Hover over the error icon to see details.
                  </p>
                )}
              </div>
            )}

            {/* Step: Importing */}
            {step === 'importing' && (
              <div className="text-center py-12">
                <Loader2 className="w-12 h-12 text-app-action animate-spin mx-auto mb-4" />
                <p className={`font-medium ${textPrimary}`}>Importing tasks...</p>
                <p className={`text-sm ${textSecondary} mt-1`}>
                  Creating commitments and syncing to Google Tasks
                </p>
              </div>
            )}

            {/* Step: Complete */}
            {step === 'complete' && importResult && (
              <div className="text-center py-8">
                <div className="w-16 h-16 rounded-full bg-green-500/20 flex items-center justify-center mx-auto mb-4">
                  <Check className="w-8 h-8 text-green-500" />
                </div>
                <h3 className={`text-xl font-bold ${textPrimary} mb-2`}>Import Complete!</h3>
                
                <div className="grid grid-cols-3 gap-4 mt-6 max-w-md mx-auto">
                  <div className={`p-4 rounded-xl border ${borderColor}`}>
                    <div className={`text-2xl font-bold text-green-500`}>{importResult.imported_count}</div>
                    <div className={`text-sm ${textSecondary}`}>Imported</div>
                  </div>
                  <div className={`p-4 rounded-xl border ${borderColor}`}>
                    <div className={`text-2xl font-bold text-app-action`}>{importResult.synced_to_google}</div>
                    <div className={`text-sm ${textSecondary}`}>Synced to Google</div>
                  </div>
                  <div className={`p-4 rounded-xl border ${borderColor}`}>
                    <div className={`text-2xl font-bold ${importResult.skipped_count > 0 ? 'text-[var(--status-warning)]' : textSecondary}`}>
                      {importResult.skipped_count}
                    </div>
                    <div className={`text-sm ${textSecondary}`}>Skipped</div>
                  </div>
                </div>

                {importResult.skipped_count > 0 && importResult.skipped_rows.length > 0 && (
                  <div className={`mt-6 p-4 rounded-xl border ${borderColor} text-left max-w-md mx-auto`}>
                    <h4 className={`font-medium ${textPrimary} mb-2`}>Skipped Rows</h4>
                    <ul className={`text-sm ${textSecondary} space-y-1`}>
                      {importResult.skipped_rows.slice(0, 5).map((skip, i) => (
                        <li key={i}>Row {skip.row}: {skip.reason}</li>
                      ))}
                      {importResult.skipped_rows.length > 5 && (
                        <li>...and {importResult.skipped_rows.length - 5} more</li>
                      )}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Footer */}
          <div className={`flex items-center justify-between p-6 border-t ${borderColor}`}>
            <button
              onClick={step === 'complete' ? handleClose : handleBackToUpload}
              className={`px-4 py-2 rounded-lg ${textSecondary} hover:bg-[var(--section-tint)] ${isDarkMode ? 'hover:bg-neutral-800' : ''}`}
            >
              {step === 'complete' ? 'Close' : step === 'upload' ? 'Cancel' : 'Back'}
            </button>
            
            {step === 'preview' && (
              <button
                onClick={handleExecuteImport}
                disabled={loading || preview?.valid_rows === 0}
                className="flex items-center gap-2 px-6 py-2 rounded-lg bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                {loading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Upload className="w-4 h-4" />
                )}
                Import {preview?.valid_rows} Tasks
              </button>
            )}
            
            {step === 'complete' && (
              <button
                onClick={handleClose}
                className="px-6 py-2 rounded-lg bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover transition-colors"
              >
                Done
              </button>
            )}
          </div>
    </AccessibleDialog>
  );
};

export default BulkImportModal;
