import React, { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Hand, HeartHandshake, MessageSquare, TrendingUp } from 'lucide-react';

/**
 * CircleMessages - Non-interruptive message board for circles
 * Messages are collected throughout the day and delivered as a 5 PM daily digest
 */
const CircleMessages = ({ circleId, isDarkMode, user }) => {
  const [messages, setMessages] = useState([]);
  const [digest, setDigest] = useState(null);
  const [loading, setLoading] = useState(true);
  const [newMessage, setNewMessage] = useState('');
  const [messageType, setMessageType] = useState('text');
  const [posting, setPosting] = useState(false);
  const [activeTab, setActiveTab] = useState('digest'); // 'digest' or 'post'

  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const token = localStorage.getItem('ultradia-token');

  const messageTypes = [
    { id: 'text', label: 'Message', icon: MessageSquare, placeholder: 'Share a thought with your circle...' },
    { id: 'checkin', label: 'Check-in', icon: Hand, placeholder: "How's your day going? Share your status..." },
    { id: 'progress_update', label: 'Progress', icon: TrendingUp, placeholder: 'Share what you accomplished today...' },
    { id: 'encouragement', label: 'Encouragement', icon: HeartHandshake, placeholder: 'Send some encouragement to your circle...' },
  ];

  const fetchDigest = useCallback(async () => {
    if (!token || !circleId) {
      setLoading(false);
      return;
    }

    try {
      const res = await fetch(`${API_URL}/api/circles/${circleId}/digest`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });

      if (res.ok) {
        const data = await res.json();
        setDigest(data);
        setMessages(data.messages || []);
      }
    } catch (err) {
      console.error('Error fetching digest:', err);
    } finally {
      setLoading(false);
    }
  }, [API_URL, token, circleId]);

  useEffect(() => {
    fetchDigest();
  }, [fetchDigest]);

  const handlePostMessage = async () => {
    if (!newMessage.trim() || posting) return;

    setPosting(true);
    try {
      const res = await fetch(`${API_URL}/api/circles/${circleId}/messages`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          message_type: messageType,
          content: newMessage.trim()
        })
      });

      if (res.ok) {
        setNewMessage('');
        // Add to local list immediately for feedback
        const newMsg = {
          message_id: Date.now().toString(),
          user_id: user?.user_id,
          user_name: user?.name || 'You',
          user_picture: user?.picture,
          message_type: messageType,
          content: newMessage.trim(),
          created_at: new Date().toISOString()
        };
        setMessages(prev => [newMsg, ...prev]);
      }
    } catch (err) {
      console.error('Error posting message:', err);
    } finally {
      setPosting(false);
    }
  };

  const formatTime = (isoString) => {
    const date = new Date(isoString);
    return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
  };

  const getTypeIcon = (type) => {
    return messageTypes.find(t => t.id === type)?.icon || MessageSquare;
  };

  // Styling
  const cardBg = isDarkMode ? 'bg-[#202124]' : 'bg-white';
  const textPrimary = isDarkMode ? 'text-white' : 'text-neutral-900';
  const textSecondary = isDarkMode ? 'text-neutral-400' : 'text-neutral-500';
  const borderColor = isDarkMode ? 'border-neutral-800' : 'border-neutral-200';

  if (loading) {
    return (
      <div className={`${cardBg} rounded-2xl p-6 border ${borderColor}`}>
        <div className="flex items-center justify-center py-8">
          <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-app-action"></div>
        </div>
      </div>
    );
  }

  return (
    <div className={`${cardBg} rounded-2xl border ${borderColor} overflow-hidden`} data-testid="circle-messages">
      {/* Header with tabs */}
      <div className={`px-6 py-4 border-b ${borderColor}`}>
        <div className="flex items-center justify-between">
          <div>
            <h3 className={`font-semibold ${textPrimary}`}>Circle Messages</h3>
            <p className={`text-xs ${textSecondary}`}>
              Messages are compiled into a 5 PM daily digest
            </p>
          </div>
          <div className={`flex rounded-lg p-1 ${isDarkMode ? 'bg-[#292a2d]' : 'bg-gray-100'}`}>
            <button
              onClick={() => setActiveTab('digest')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
                activeTab === 'digest'
                  ? 'bg-app-action text-[var(--app-on-action)]'
                  : (isDarkMode ? 'text-neutral-400' : 'text-gray-500')
              }`}
            >
              Today's Digest
            </button>
            <button
              onClick={() => setActiveTab('post')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
                activeTab === 'post'
                  ? 'bg-app-action text-[var(--app-on-action)]'
                  : (isDarkMode ? 'text-neutral-400' : 'text-gray-500')
              }`}
            >
              Post Message
            </button>
          </div>
        </div>
      </div>

      <AnimatePresence mode="wait">
        {activeTab === 'digest' ? (
          <motion.div
            key="digest"
            initial={{ opacity: 0, x: -10 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 10 }}
            className="p-6"
          >
            {/* Member Stats Section */}
            {digest?.member_stats?.length > 0 && (
              <div className="mb-6">
                <p className={`text-xs uppercase tracking-wider mb-3 ${textSecondary}`}>
                  Today's Progress
                </p>
                <div className="space-y-2">
                  {digest.member_stats.slice(0, 5).map((member, idx) => (
                    <div 
                      key={member.user_id}
                      className={`flex items-center gap-3 p-2 rounded-lg ${
                        isDarkMode ? 'bg-[#292a2d]' : 'bg-gray-50'
                      }`}
                    >
                      <span className={`w-5 text-center text-xs font-bold ${
                        idx === 0 ? 'text-app-action' : textSecondary
                      }`}>
                        {idx + 1}
                      </span>
                      {member.picture ? (
                        <img src={member.picture} alt={member.name} className="w-6 h-6 rounded-full" />
                      ) : (
                        <div className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-medium ${
                          isDarkMode ? 'bg-[#3c4043] text-neutral-400' : 'bg-gray-200 text-gray-500'
                        }`}>
                          {member.name?.charAt(0) || '?'}
                        </div>
                      )}
                      <span className={`flex-1 text-sm ${textPrimary}`}>{member.name}</span>
                      <div className="flex items-center gap-2 text-xs">
                        <span className="text-app-action">
                          {member.sprints_completed} sprints
                        </span>
                        <span className={textSecondary}>•</span>
                        <span className={textSecondary}>
                          {member.tasks_completed} tasks
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Messages Section */}
            <div>
              <p className={`text-xs uppercase tracking-wider mb-3 ${textSecondary}`}>
                Messages ({messages.length})
              </p>
              {messages.length > 0 ? (
                <div className="space-y-3 max-h-[400px] overflow-y-auto">
                  {messages.map((msg) => (
                    <div 
                      key={msg.message_id}
                      className={`p-3 rounded-xl ${isDarkMode ? 'bg-[#292a2d]' : 'bg-gray-50'}`}
                    >
                      <div className="flex items-start gap-3">
                        {msg.user_picture ? (
                          <img src={msg.user_picture} alt={msg.user_name} className="w-8 h-8 rounded-full" />
                        ) : (
                          <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-medium ${
                            isDarkMode ? 'bg-[#3c4043] text-neutral-400' : 'bg-gray-200 text-gray-500'
                          }`}>
                            {msg.user_name?.charAt(0) || '?'}
                          </div>
                        )}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-1">
                            <span className={`text-sm font-medium ${textPrimary}`}>{msg.user_name}</span>
                            {(() => {
                              const TypeIcon = getTypeIcon(msg.message_type);
                              return <TypeIcon className={textSecondary} size={16} strokeWidth={1.5} aria-label={msg.message_type || 'message'} />;
                            })()}
                            <span className={`text-xs ${textSecondary}`}>{formatTime(msg.created_at)}</span>
                          </div>
                          <p className={`text-sm ${textPrimary}`}>{msg.content}</p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className={`text-center py-8 ${textSecondary}`}>
                  <p className="mb-2">No messages today yet</p>
                  <p className="text-xs">Be the first to share with your circle!</p>
                </div>
              )}
            </div>
          </motion.div>
        ) : (
          <motion.div
            key="post"
            initial={{ opacity: 0, x: 10 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -10 }}
            className="p-6"
          >
            {/* Message Type Selector */}
            <div className="mb-4">
              <p className={`text-xs uppercase tracking-wider mb-2 ${textSecondary}`}>
                Message Type
              </p>
              <div className="grid grid-cols-2 gap-2">
                {messageTypes.map((type) => (
                  <button
                    key={type.id}
                    onClick={() => setMessageType(type.id)}
                    className={`p-3 rounded-xl text-left transition-all ${
                      messageType === type.id
                        ? 'bg-app-action text-[var(--app-on-action)]'
                        : (isDarkMode ? 'bg-[#292a2d] text-neutral-400 hover:bg-[#292a2d]' : 'bg-gray-100 text-gray-600 hover:bg-gray-200')
                    }`}
                  >
                    <span className="text-lg mr-2">{type.icon}</span>
                    <span className="text-sm font-medium">{type.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Message Input */}
            <div className="mb-4">
              <textarea
                value={newMessage}
                onChange={(e) => setNewMessage(e.target.value)}
                placeholder={messageTypes.find(t => t.id === messageType)?.placeholder}
                rows={4}
                className={`w-full p-4 rounded-xl border resize-none ${
                  isDarkMode
                    ? 'bg-[#292a2d] border-[#3c4043] text-white placeholder-[#5f6368]'
                    : 'bg-gray-50 border-neutral-200 text-neutral-900 placeholder-gray-400'
                } focus:outline-none focus:ring-2 focus:ring-app-action`}
                data-testid="message-input"
              />
            </div>

            {/* Post Button */}
            <button
              onClick={handlePostMessage}
              disabled={!newMessage.trim() || posting}
              className={`w-full py-3 rounded-xl font-medium transition-all flex items-center justify-center gap-2 ${
                !newMessage.trim() || posting
                  ? (isDarkMode ? 'bg-[#292a2d] text-[#5f6368]' : 'bg-gray-100 text-gray-400')
                  : 'bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover'
              }`}
              data-testid="post-message-btn"
            >
              {posting ? (
                <>
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  Posting...
                </>
              ) : (
                <>
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
                  </svg>
                  Post to Digest
                </>
              )}
            </button>

            {/* Info note */}
            <p className={`text-xs mt-3 text-center ${textSecondary}`}>
              Your message will appear in the 5 PM daily digest
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default CircleMessages;
