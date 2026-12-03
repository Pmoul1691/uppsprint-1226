import React, { useState, useEffect, useRef } from 'react';
import { EnhancedButton } from './ui/enhanced-button';
import AccessibleDialog from '@/components/a11y/AccessibleDialog';

const API_URL = process.env.REACT_APP_BACKEND_URL;

const VoiceToCommitment = ({ isDarkMode, isOpen, onClose, onTasksCreated }) => {
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [parsedTasks, setParsedTasks] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [textInput, setTextInput] = useState('');
  const [inputMode, setInputMode] = useState('voice'); // 'voice' or 'text'
  
  const recognitionRef = useRef(null);

  useEffect(() => {
    // Check for browser speech recognition support
    if ('webkitSpeechRecognition' in window || 'SpeechRecognition' in window) {
      const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
      recognitionRef.current = new SpeechRecognition();
      recognitionRef.current.continuous = true;
      recognitionRef.current.interimResults = true;
      recognitionRef.current.lang = 'en-US';

      recognitionRef.current.onresult = (event) => {
        let finalTranscript = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          if (event.results[i].isFinal) {
            finalTranscript += event.results[i][0].transcript;
          }
        }
        if (finalTranscript) {
          setTranscript(prev => prev + ' ' + finalTranscript);
        }
      };

      recognitionRef.current.onerror = (event) => {
        console.error('Speech recognition error:', event.error);
        setIsListening(false);
        if (event.error === 'not-allowed') {
          setError('Microphone access denied. Please allow microphone access and try again.');
        }
      };

      recognitionRef.current.onend = () => {
        setIsListening(false);
      };
    }

    return () => {
      if (recognitionRef.current) {
        recognitionRef.current.stop();
      }
    };
  }, []);

  const toggleListening = () => {
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
    } else {
      setTranscript('');
      setParsedTasks([]);
      setError(null);
      recognitionRef.current?.start();
      setIsListening(true);
    }
  };

  const parseTasksFromText = async (text) => {
    if (!text.trim()) return;

    setLoading(true);
    setError(null);

    try {
      const token = localStorage.getItem('ultradia-token');
      const response = await fetch(`${API_URL}/api/ai/parse-tasks`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ text: text.trim() }),
      });

      if (!response.ok) {
        throw new Error('Failed to create commitments from that input');
      }

      const data = await response.json();
      setParsedTasks(data.tasks || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = () => {
    const text = inputMode === 'voice' ? transcript : textInput;
    parseTasksFromText(text);
  };

  const createCommitments = async () => {
    const token = localStorage.getItem('ultradia-token');
    let successCount = 0;
    let googleSyncCount = 0;
    
    for (const task of parsedTasks) {
      try {
        const res = await fetch(`${API_URL}/api/commitments`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            title: task.title,
            description: task.description || '',
            priority: task.priority || 'medium',
            sprint_slot: task.sprint_slot || null,
          }),
        });
        
        if (res.ok) {
          successCount++;
          const data = await res.json();
          if (data.google_task_id) {
            googleSyncCount++;
          }
        }
      } catch (err) {
        console.error('Failed to create commitment:', err);
      }
    }

    if (onTasksCreated) {
      onTasksCreated(parsedTasks);
    }
    
    // Reset state
    setTranscript('');
    setTextInput('');
    setParsedTasks([]);
    onClose();
  };

  const sprintNames = {
    1: '6:00 AM - Early Morning',
    2: '9:15 AM - Late Morning',
    3: '11:00 AM - Midday',
    4: '2:00 PM - Early Afternoon',
    5: '4:00 PM - Late Afternoon',
    6: '7:00 PM - Evening',
  };

  const priorityColors = {
    high: 'text-red-500',
    medium: 'text-[var(--status-warning)]',
    low: 'text-green-500',
  };

  const hasVoiceSupport = typeof window !== 'undefined' && ('webkitSpeechRecognition' in window || 'SpeechRecognition' in window);

  return (
    <AccessibleDialog
      open={isOpen}
      onOpenChange={(next) => { if (!next) onClose(); }}
      title="Voice to Commitment"
      description="Speak or type the commitments you want to make."
      overlayClassName="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4"
      className={`w-full max-w-lg rounded-2xl shadow-2xl ${isDarkMode ? 'bg-[#202124]' : 'bg-[var(--surface)]'}`}
    >
        {/* Header */}
        <div className={`px-6 py-4 border-b ${isDarkMode ? 'border-neutral-800' : 'border-[var(--border-light)]'}`}>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-app-action to-app-action-hover flex items-center justify-center">
                <span className="text-xl">🎤</span>
              </div>
              <div>
                <h2 className={`text-lg font-semibold ${isDarkMode ? 'text-white' : 'text-[var(--ink)]'}`}>
                  Voice to Commitment
                </h2>
                <p className={`text-sm ${isDarkMode ? 'text-gray-400' : 'text-[var(--text-secondary)]'}`}>
                   Speak or type the commitments you want to make
                </p>
              </div>
            </div>
            <button
              onClick={onClose}
              className={`p-2 rounded-lg hover:bg-[var(--section-tint)] ${isDarkMode ? 'hover:bg-[#292a2d] text-gray-400' : 'text-[var(--text-secondary)]'}`}
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="p-6">
          {/* Input Mode Toggle */}
          <div className="flex gap-2 mb-4">
            <button
              onClick={() => setInputMode('voice')}
              className={`flex-1 py-2 px-4 rounded-lg text-sm font-medium transition-all flex items-center justify-center gap-2 ${
                inputMode === 'voice'
                  ? 'bg-app-action text-[var(--app-on-action)]'
                  : isDarkMode
                    ? 'bg-[#292a2d] text-gray-300'
                    : 'bg-[var(--section-tint)] text-[var(--text-secondary)]'
              }`}
            >
              🎤 Voice
            </button>
            <button
              onClick={() => setInputMode('text')}
              className={`flex-1 py-2 px-4 rounded-lg text-sm font-medium transition-all flex items-center justify-center gap-2 ${
                inputMode === 'text'
                  ? 'bg-app-action text-[var(--app-on-action)]'
                  : isDarkMode
                    ? 'bg-[#292a2d] text-gray-300'
                    : 'bg-[var(--section-tint)] text-[var(--text-secondary)]'
              }`}
            >
              ⌨️ Type
            </button>
          </div>

          {/* Voice Input */}
          {inputMode === 'voice' && (
            <div className="mb-4">
              {hasVoiceSupport ? (
                <>
                  <button
                    onClick={toggleListening}
                    className={`w-full py-6 rounded-xl transition-all flex flex-col items-center justify-center gap-2 ${
                      isListening
                        ? 'bg-red-500 text-white animate-pulse'
                        : isDarkMode
                          ? 'bg-[#292a2d] text-gray-300 hover:bg-[#3c4043]'
                          : 'bg-[var(--section-tint)] text-[var(--text-secondary)] hover:bg-[var(--border-light)]'
                    }`}
                  >
                    <div className={`w-16 h-16 rounded-full flex items-center justify-center ${
                      isListening ? 'bg-white/20' : 'bg-app-action/20'
                    }`}>
                      {isListening ? (
                        <svg className="w-8 h-8" fill="currentColor" viewBox="0 0 24 24">
                          <rect x="6" y="6" width="12" height="12" rx="2" />
                        </svg>
                      ) : (
                        <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z" />
                        </svg>
                      )}
                    </div>
                    <span className="text-sm font-medium">
                      {isListening ? 'Listening... (tap to stop)' : 'Tap to start speaking'}
                    </span>
                  </button>

                  {transcript && (
                    <div className={`mt-4 p-4 rounded-xl ${isDarkMode ? 'bg-[#292a2d]' : 'bg-[var(--section-tint)]'}`}>
                      <p className={`text-xs uppercase tracking-wider mb-2 ${isDarkMode ? 'text-gray-400' : 'text-[var(--text-secondary)]'}`}>
                        Transcript
                      </p>
                      <p className={`text-sm ${isDarkMode ? 'text-gray-300' : 'text-[var(--ink)]'}`}>
                        {transcript}
                      </p>
                    </div>
                  )}
                </>
              ) : (
                <div className={`p-4 rounded-xl ${isDarkMode ? 'bg-[#292a2d]' : 'bg-[var(--section-tint)]'}`}>
                  <p className={`text-sm ${isDarkMode ? 'text-gray-400' : 'text-[var(--text-secondary)]'}`}>
                    Voice input is not supported in this browser. Please use the text input instead.
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Text Input */}
          {inputMode === 'text' && (
            <div className="mb-4">
              <textarea
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                placeholder="Describe the commitments you want to make... e.g., 'I need to finish the report, send emails to the team, and prepare for tomorrow's meeting'"
                rows={4}
                className={`w-full p-4 rounded-xl border resize-none ${
                  isDarkMode
                    ? 'bg-[#292a2d] border-[#3c4043] text-white placeholder-gray-500'
                    : 'bg-[var(--section-tint)] border-[var(--border-light)] text-[var(--ink)] placeholder-[var(--text-light)]'
                }`}
              />
            </div>
          )}

          {/* Parse Button */}
          <button
            onClick={handleSubmit}
            disabled={loading || (inputMode === 'voice' ? !transcript : !textInput)}
            className={`w-full py-3 rounded-xl font-medium transition-all flex items-center justify-center gap-2 ${
              loading || (inputMode === 'voice' ? !transcript : !textInput)
                ? 'bg-[var(--border-light)] text-[var(--text-light)] cursor-not-allowed'
                : 'bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover'
            }`}
          >
            {loading ? (
              <>
                <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                 Turning your words into commitments...
              </>
            ) : (
              <>
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
                </svg>
                 Create commitments
              </>
            )}
          </button>

          {/* Error */}
          {error && (
            <div className="mt-4 p-4 rounded-xl bg-red-50 text-red-600 text-sm">
              {error}
            </div>
          )}

          {/* Parsed Tasks */}
          {parsedTasks.length > 0 && (
            <div className="mt-6">
              <p className={`text-xs uppercase tracking-wider mb-3 ${isDarkMode ? 'text-gray-400' : 'text-[var(--text-secondary)]'}`}>
                Commitments ready ({parsedTasks.length})
              </p>
              <div className="space-y-2">
                {parsedTasks.map((task, index) => (
                  <div
                    key={index}
                    className={`p-4 rounded-xl ${isDarkMode ? 'bg-[#292a2d]' : 'bg-[var(--section-tint)]'}`}
                  >
                    <div className="flex items-start justify-between">
                      <div className="flex-1">
                        <p className={`font-medium ${isDarkMode ? 'text-white' : 'text-[var(--ink)]'}`}>
                          {task.title}
                        </p>
                        {task.description && (
                          <p className={`text-sm mt-1 ${isDarkMode ? 'text-gray-400' : 'text-[var(--text-secondary)]'}`}>
                            {task.description}
                          </p>
                        )}
                        <div className="flex items-center gap-3 mt-2">
                          <span className={`text-xs font-medium ${priorityColors[task.priority] || 'text-[var(--text-secondary)]'}`}>
                            {task.priority?.toUpperCase()}
                          </span>
                          <span className={`text-xs ${isDarkMode ? 'text-gray-500' : 'text-[var(--text-light)]'}`}>
                            Sprint {task.sprint_slot}: {sprintNames[task.sprint_slot] || 'Unassigned'}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Create Commitments Button */}
              <EnhancedButton
                onClick={createCommitments}
                variant="primary"
                size="lg"
                fullWidth
                isDarkMode={isDarkMode}
                className="mt-4 !bg-app-action hover:!bg-app-action-hover"
                icon={
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                  </svg>
                }
              >
                 Add {parsedTasks.length} commitment{parsedTasks.length > 1 ? 's' : ''} to Commitments
              </EnhancedButton>
            </div>
          )}
        </div>
    </AccessibleDialog>
  );
};

export default VoiceToCommitment;
