import React, { useState, useRef } from 'react';
import { motion } from 'framer-motion';
import AccessibleDialog from '@/components/a11y/AccessibleDialog';
import analytics from '../utils/analytics';
import { BrandText } from './Logo';

/**
 * FeedbackWidget - Global feedback affordance.
 *
 * A coral-outlined "Feedback" pill fixed to the bottom-left of every app
 * page. Clicking opens a right slide-in panel with a category select, required
 * message, optional (downscaled) screenshot, and Submit.
 * The left lane keeps it clear of the Sprint action, timer, and room dock,
 * which share the bottom-right floating stack.
 */

const CATEGORIES = ['Bug', 'Idea', 'Confusing', 'Praise', 'Other'];

// Client-side downscale to <= 1200px longest edge, JPEG, returned as base64 data URL.
const downscaleImage = (file, maxEdge = 1200, quality = 0.8) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('read failed'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('image decode failed'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxEdge || height > maxEdge) {
          if (width >= height) {
            height = Math.round((height * maxEdge) / width);
            width = maxEdge;
          } else {
            width = Math.round((width * maxEdge) / height);
            height = maxEdge;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });

// `open` + `onOpenChange` make the panel controllable (AppShell opens it from
// the account menu); `hideTrigger` drops the floating pill in that case.
// Uncontrolled usage (e.g. PickPlanPage) keeps the floating pill.
const FeedbackWidget = ({ user, open, onOpenChange, hideTrigger = false }) => {
  const [internalOpen, setInternalOpen] = useState(false);
  const controlled = open !== undefined;
  const isOpen = controlled ? open : internalOpen;
  const setIsOpen = (value) => {
    if (controlled) onOpenChange?.(value);
    else setInternalOpen(value);
  };
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');

  const [category, setCategory] = useState('Bug');
  const [message, setMessage] = useState('');
  const [screenshot, setScreenshot] = useState(null); // base64 data URL
  const [screenshotName, setScreenshotName] = useState('');
  const fileInputRef = useRef(null);

  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const token = localStorage.getItem('ultradia-token');

  const resetForm = () => {
    setCategory('Bug');
    setMessage('');
    setScreenshot(null);
    setScreenshotName('');
    setError('');
    setSubmitted(false);
  };

  const handleClose = () => {
    setIsOpen(false);
    setTimeout(resetForm, 300);
  };

  const handleFile = async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Please choose an image file.');
      return;
    }
    setError('');
    try {
      const dataUrl = await downscaleImage(file);
      setScreenshot(dataUrl);
      setScreenshotName(file.name);
    } catch (err) {
      console.error('Screenshot processing failed:', err);
      setError('Could not process that image.');
    }
  };

  const clearScreenshot = () => {
    setScreenshot(null);
    setScreenshotName('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSubmit = async () => {
    if (!message.trim() || submitting) return;
    setSubmitting(true);
    setError('');
    try {
      const res = await fetch(`${API_URL}/api/feedback`, {
        method: 'POST',
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          category,
          message: message.trim(),
          screenshot: screenshot || undefined,
          page_url: window.location.pathname,
          user_id: user?.user_id,
          user_email: user?.email,
        }),
      });
      if (!res.ok) throw new Error(`Submit failed (${res.status})`);
      setSubmitted(true);
      try {
        if (analytics && typeof analytics.track === 'function') {
          analytics.track('feedback_submitted', { category });
        }
      } catch (_) {
        /* analytics is best-effort */
      }
    } catch (err) {
      console.error('Failed to submit feedback:', err);
      setError('Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      {/* Coral-outlined Feedback pill */}
      {!isOpen && !hideTrigger && (
        <motion.button
          initial={{ scale: 0, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ delay: 0.6 }}
          onClick={() => setIsOpen(true)}
          className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] left-4 z-40 flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold shadow-sm transition-colors lg:bottom-6 lg:left-6"
          style={{
            backgroundColor: 'var(--surface)',
            color: 'var(--app-action)',
            border: '1.5px solid var(--app-action)',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.color = 'var(--app-action-hover)';
            e.currentTarget.style.borderColor = 'var(--app-action-hover)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.color = 'var(--app-action)';
            e.currentTarget.style.borderColor = 'var(--app-action)';
          }}
          data-testid="feedback-button"
          aria-label="Give feedback"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
          </svg>
          <span>Feedback</span>
        </motion.button>
      )}

      {/* Right slide-in panel */}
      <AccessibleDialog
        open={isOpen}
        onOpenChange={(next) => { if (!next) handleClose(); }}
        title="Feedback"
        description="Send a note to the UpSprint team."
        overlayClassName="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm"
        className="absolute top-0 right-0 h-full w-full max-w-md flex flex-col shadow-2xl"
        style={{ backgroundColor: 'var(--surface)', color: 'var(--ink)' }}
        overlayTestId="feedback-overlay"
        testId="feedback-panel"
      >
              {/* Header */}
              <div className="flex items-center justify-between px-6 py-4 border-b" style={{ borderColor: 'var(--border-light)' }}>
                <h3 className="font-semibold text-base" style={{ color: 'var(--ink)' }}>Feedback</h3>
                <button
                  onClick={handleClose}
                  className="p-2 rounded-lg transition-colors hover:bg-black/5"
                  aria-label="Close feedback"
                  data-testid="feedback-close"
                >
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>

              {submitted ? (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
                  <div
                    className="w-14 h-14 rounded-full flex items-center justify-center mb-4"
                    style={{ backgroundColor: 'var(--app-action-dim)' }}
                  >
                    <svg className="w-7 h-7" viewBox="0 0 24 24" fill="none" stroke="#16A34A" strokeWidth={2.5}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                    </svg>
                  </div>
                  <h4 className="text-lg font-semibold mb-1" style={{ color: 'var(--ink)' }}>Thank you!</h4>
                  <p className="text-sm mb-6" style={{ color: 'var(--text-secondary)' }}>
                    <BrandText>Your feedback helps us improve UpSprint.io.</BrandText>
                  </p>
                  <button
                    onClick={handleClose}
                    className="px-5 py-2.5 rounded-lg font-semibold text-sm transition-colors"
                    style={{ backgroundColor: 'var(--app-action)', color: 'var(--app-on-action)' }}
                    onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--app-action-hover)')}
                    onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'var(--app-action)')}
                    data-testid="feedback-done"
                  >
                    Done
                  </button>
                </div>
              ) : (
                <>
                  <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
                    {/* Category */}
                    <div>
                      <label className="block text-sm font-medium mb-2" style={{ color: 'var(--ink)' }}>
                        Category
                      </label>
                      <select
                        value={category}
                        onChange={(e) => setCategory(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-lg border bg-white text-sm focus:outline-none"
                        style={{ borderColor: 'rgba(26,23,20,0.2)', color: 'var(--ink)' }}
                        data-testid="feedback-category"
                      >
                        {CATEGORIES.map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </div>

                    {/* Message */}
                    <div>
                      <label className="block text-sm font-medium mb-2" style={{ color: 'var(--ink)' }}>
                        What's on your mind? <span style={{ color: '#DC143C' }}>*</span>
                      </label>
                      <textarea
                        value={message}
                        onChange={(e) => setMessage(e.target.value)}
                        rows={5}
                        placeholder="Tell us what happened, what you expected, or an idea…"
                        className="w-full px-3 py-2.5 rounded-lg border bg-white text-sm resize-none focus:outline-none"
                        style={{ borderColor: 'rgba(26,23,20,0.2)', color: 'var(--ink)' }}
                        data-testid="feedback-message"
                      />
                    </div>

                    {/* Screenshot */}
                    <div>
                      <label className="block text-sm font-medium mb-2" style={{ color: 'var(--ink)' }}>
                        Screenshot <span style={{ color: 'rgba(26,23,20,0.5)' }}>(optional)</span>
                      </label>
                      {screenshot ? (
                        <div className="flex items-center gap-3 p-2 rounded-lg border bg-white" style={{ borderColor: 'rgba(26,23,20,0.15)' }}>
                          <img src={screenshot} alt="preview" className="w-14 h-14 rounded object-cover" />
                          <span className="flex-1 text-xs truncate" style={{ color: 'rgba(26,23,20,0.7)' }}>{screenshotName}</span>
                          <button
                            onClick={clearScreenshot}
                            className="text-xs font-medium px-2 py-1 rounded hover:bg-black/5"
                            style={{ color: '#DC143C' }}
                            data-testid="feedback-remove-screenshot"
                          >
                            Remove
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => fileInputRef.current && fileInputRef.current.click()}
                          className="w-full px-3 py-2.5 rounded-lg border border-dashed text-sm font-medium transition-colors hover:bg-black/[0.02]"
                          style={{ borderColor: 'var(--app-action)', color: 'var(--app-action)' }}
                          data-testid="feedback-attach"
                        >
                          Attach a screenshot
                        </button>
                      )}
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        onChange={handleFile}
                        className="hidden"
                        data-testid="feedback-file-input"
                      />
                    </div>

                    {error && (
                      <p className="text-sm" style={{ color: '#DC143C' }} data-testid="feedback-error">{error}</p>
                    )}
                  </div>

                  {/* Footer */}
                  <div className="px-6 py-4 border-t" style={{ borderColor: 'rgba(26,23,20,0.12)' }}>
                    <button
                      onClick={handleSubmit}
                      disabled={!message.trim() || submitting}
                      className="w-full py-2.5 rounded-lg font-semibold text-sm transition-colors flex items-center justify-center gap-2"
                      style={
                        !message.trim() || submitting
                          ? { backgroundColor: 'rgba(26,23,20,0.1)', color: 'rgba(26,23,20,0.4)' }
                          : { backgroundColor: 'var(--app-action)', color: 'var(--app-on-action)' }
                      }
                      onMouseEnter={(e) => {
                        if (message.trim() && !submitting) e.currentTarget.style.backgroundColor = 'var(--app-action-hover)';
                      }}
                      onMouseLeave={(e) => {
                        if (message.trim() && !submitting) e.currentTarget.style.backgroundColor = 'var(--app-action)';
                      }}
                      data-testid="submit-feedback"
                    >
                      {submitting ? (
                        <>
                          <div className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                          Sending…
                        </>
                      ) : (
                        'Submit'
                      )}
                    </button>
                  </div>
                </>
              )}
      </AccessibleDialog>
    </>
  );
};

export default FeedbackWidget;
