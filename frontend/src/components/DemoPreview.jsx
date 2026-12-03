import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { BrandWord } from './Logo';

const DemoPreview = ({ onGetStarted, isDarkMode }) => {
  const [demoCircles, setDemoCircles] = useState([]);
  const [demoProfile, setDemoProfile] = useState(null);
  const [demoFeed, setDemoFeed] = useState([]);
  const [activeTab, setActiveTab] = useState('circles');
  const [selectedCircle, setSelectedCircle] = useState(null);
  const [loading, setLoading] = useState(true);

  const API_URL = process.env.REACT_APP_BACKEND_URL;

  useEffect(() => {
    const fetchDemoData = async () => {
      try {
        const [circlesRes, profileRes, feedRes] = await Promise.all([
          fetch(`${API_URL}/api/demo/circles`),
          fetch(`${API_URL}/api/demo/profile`),
          fetch(`${API_URL}/api/demo/feed`)
        ]);
        
        const circles = await circlesRes.json();
        const profile = await profileRes.json();
        const feed = await feedRes.json();
        
        setDemoCircles(circles);
        setDemoProfile(profile);
        setDemoFeed(feed);
        setSelectedCircle(circles[0]);
      } catch (error) {
        console.error('Error fetching demo data:', error);
      } finally {
        setLoading(false);
      }
    };

    fetchDemoData();
  }, [API_URL]);

  const formatTimeAgo = (dateStr) => {
    const date = new Date(dateStr);
    const now = new Date();
    const diffMs = now - date;
    const diffMins = Math.floor(diffMs / 60000);
    
    if (diffMins < 60) return `${diffMins}m ago`;
    const diffHours = Math.floor(diffMins / 60);
    if (diffHours < 24) return `${diffHours}h ago`;
    return `${Math.floor(diffHours / 24)}d ago`;
  };

  if (loading) {
    return (
      <div className={`min-h-screen flex items-center justify-center ${isDarkMode ? 'bg-[#202124]' : 'bg-[#f8f9fa]'}`}>
        <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-[#C8862C]"></div>
      </div>
    );
  }

  return (
    <div className={`min-h-screen ${isDarkMode ? 'bg-[#202124] text-white' : 'bg-[#f8f9fa] text-neutral-900'}`} data-testid="demo-preview">
      {/* Header */}
      <div className={`border-b ${isDarkMode ? 'border-neutral-800 bg-[#202124]' : 'border-neutral-200 bg-white'}`}>
        <div className="max-w-6xl mx-auto px-6 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <img src="/upsprint-logo-red-dots.svg" alt="UpSprint.io" className="w-8 h-8" />
              <BrandWord className="font-semibold text-lg" />
              <span className={`text-xs px-2 py-1 rounded-full ${isDarkMode ? 'bg-[#E0A458]/20 text-[#E0A458]' : 'bg-[#C8862C]/15 text-[#C8862C]'}`}>
                DEMO MODE
              </span>
            </div>
            <button
              onClick={onGetStarted}
              className="px-6 py-2.5 rounded-full text-sm font-medium bg-[#C8862C] text-white hover:bg-[#B57522] transition-colors"
              data-testid="demo-get-started"
            >
              Become an <span className="text-[#ea4335]">Ultradian</span>
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-6 py-8">
        {/* Demo Banner */}
        <motion.div 
          className={`rounded-2xl p-6 mb-8 ${isDarkMode ? 'bg-[#E0A458]/10 border border-[#E0A458]/25' : 'bg-[#C8862C]/10 border border-[#C8862C]/25'}`}
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
            <div>
              <h2 className={`text-xl font-semibold mb-2 ${isDarkMode ? 'text-[#E0A458]' : 'text-[#C8862C]'}`}>
                Welcome to the <span className="text-[#ea4335]">Ultradian</span> Community
              </h2>
              <p className={`text-sm ${isDarkMode ? 'text-[#9AA0A6]' : 'text-neutral-500'}`}>
                This is a preview of our community platform. See how <span className="text-[#ea4335]">Ultradians</span> collaborate, hold each other accountable, and execute transparently.
              </p>
            </div>
            <button
              onClick={onGetStarted}
              className="flex-shrink-0 px-5 py-2.5 rounded-full text-sm font-medium bg-[#C8862C] text-white hover:bg-[#B57522] transition-colors"
            >
              Join the Community
            </button>
          </div>
        </motion.div>

        {/* Tabs */}
        <div className="flex gap-2 mb-8">
          {[
            { id: 'circles', label: 'Circles' },
            { id: 'feed', label: 'Activity Feed' },
            { id: 'profile', label: 'Profile' }
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`px-4 py-2 rounded-full text-sm font-medium transition-colors ${
                activeTab === tab.id
                  ? (isDarkMode ? 'bg-[#E0A458] text-white' : 'bg-[#C8862C] text-white')
                  : (isDarkMode ? 'bg-[#292a2d] text-[#9AA0A6] hover:bg-[#3c4043]' : 'bg-white text-neutral-500 hover:bg-gray-100')
              }`}
              data-testid={`tab-${tab.id}`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Circles Tab */}
        {activeTab === 'circles' && (
          <div className="grid md:grid-cols-3 gap-6">
            {/* Circle List */}
            <div className="md:col-span-1 space-y-4">
              <h3 className={`text-sm uppercase tracking-wider mb-4 ${isDarkMode ? 'text-neutral-400' : 'text-[#9AA0A6]'}`}>
                Discover Circles
              </h3>
              {demoCircles.map((circle, idx) => (
                <motion.div
                  key={circle.circle_id}
                  initial={{ opacity: 0, x: -20 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: idx * 0.1 }}
                  onClick={() => setSelectedCircle(circle)}
                  className={`p-4 rounded-xl cursor-pointer transition-all ${
                    selectedCircle?.circle_id === circle.circle_id
                      ? (isDarkMode ? 'bg-[#E0A458]/20 border-2 border-[#E0A458]' : 'bg-[#C8862C]/10 border-2 border-[#C8862C]')
                      : (isDarkMode ? 'bg-[#292a2d] hover:bg-[#3c4043] border border-[#3c4043]' : 'bg-white hover:bg-gray-50 border border-neutral-200')
                  }`}
                  data-testid={`circle-card-${circle.circle_id}`}
                >
                  <h4 className="font-semibold mb-1">{circle.name}</h4>
                  <p className={`text-xs mb-3 ${isDarkMode ? 'text-neutral-400' : 'text-neutral-500'}`}>
                    Led by {circle.owner_name}
                  </p>
                  <div className="flex items-center gap-4 text-xs">
                    <span className={isDarkMode ? 'text-[#9AA0A6]' : 'text-neutral-500'}>
                      {circle.member_count}/{circle.max_members} members
                    </span>
                    <span className="text-[#C8862C] font-medium">
                      {circle.avg_completion_rate}% avg rate
                    </span>
                  </div>
                </motion.div>
              ))}
            </div>

            {/* Circle Detail */}
            <div className="md:col-span-2">
              {selectedCircle && (
                <motion.div
                  key={selectedCircle.circle_id}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className={`rounded-2xl p-6 ${isDarkMode ? 'bg-[#292a2d] border border-[#3c4043]' : 'bg-white border border-neutral-200'}`}
                >
                  <div className="flex items-start justify-between mb-6">
                    <div>
                      <h3 className="text-2xl font-semibold mb-2">{selectedCircle.name}</h3>
                      <p className={`${isDarkMode ? 'text-neutral-400' : 'text-neutral-500'}`}>
                        {selectedCircle.description}
                      </p>
                    </div>
                    <button
                      onClick={onGetStarted}
                      className="px-4 py-2 rounded-full text-sm font-medium bg-[#C8862C] text-white hover:bg-[#B57522] transition-colors"
                      data-testid="request-join-demo"
                    >
                      Request to Join
                    </button>
                  </div>

                  {/* Circle Stats */}
                  <div className="grid grid-cols-3 gap-4 mb-6">
                    <div className={`p-4 rounded-xl text-center ${isDarkMode ? 'bg-[#202124]' : 'bg-[#f8f9fa]'}`}>
                      <div className="text-2xl font-semibold text-[#C8862C]">{selectedCircle.member_count}</div>
                      <div className={`text-xs ${isDarkMode ? 'text-neutral-400' : 'text-neutral-500'}`}>Members</div>
                    </div>
                    <div className={`p-4 rounded-xl text-center ${isDarkMode ? 'bg-[#202124]' : 'bg-[#f8f9fa]'}`}>
                      <div className="text-2xl font-semibold text-[#C8862C]">{selectedCircle.avg_completion_rate}%</div>
                      <div className={`text-xs ${isDarkMode ? 'text-neutral-400' : 'text-neutral-500'}`}>Avg Completion</div>
                    </div>
                    <div className={`p-4 rounded-xl text-center ${isDarkMode ? 'bg-[#202124]' : 'bg-[#f8f9fa]'}`}>
                      <div className="text-2xl font-semibold text-[#C8862C]">{selectedCircle.max_members - selectedCircle.member_count}</div>
                      <div className={`text-xs ${isDarkMode ? 'text-neutral-400' : 'text-neutral-500'}`}>Spots Left</div>
                    </div>
                  </div>

                  {/* Members Preview */}
                  <h4 className={`text-sm uppercase tracking-wider mb-4 ${isDarkMode ? 'text-neutral-400' : 'text-[#9AA0A6]'}`}>
                    Members
                  </h4>
                  <div className="space-y-3">
                    {selectedCircle.members_preview?.map((member, idx) => (
                      <div 
                        key={idx} 
                        className={`flex items-center justify-between p-3 rounded-lg ${isDarkMode ? 'bg-[#202124]' : 'bg-[#f8f9fa]'}`}
                      >
                        <div className="flex items-center gap-3">
                          <div className={`w-10 h-10 rounded-full flex items-center justify-center text-sm font-semibold ${
                            member.role === 'owner' 
                              ? 'bg-[#C8862C] text-white' 
                              : (isDarkMode ? 'bg-[#3c4043] text-[#9AA0A6]' : 'bg-gray-200 text-neutral-500')
                          }`}>
                            {member.name.split(' ').map(n => n[0]).join('')}
                          </div>
                          <div>
                            <div className="font-medium text-sm">{member.name}</div>
                            <div className={`text-xs ${isDarkMode ? 'text-neutral-400' : 'text-neutral-500'}`}>
                              {member.role === 'owner' ? 'Circle Leader' : 'Member'}
                            </div>
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-sm font-medium text-[#C8862C]">{member.completion_rate}%</div>
                          <div className={`text-xs ${isDarkMode ? 'text-neutral-400' : 'text-neutral-500'}`}>
                            {member.streak} day streak
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </motion.div>
              )}
            </div>
          </div>
        )}

        {/* Feed Tab */}
        {activeTab === 'feed' && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="max-w-2xl mx-auto"
          >
            <h3 className={`text-sm uppercase tracking-wider mb-6 ${isDarkMode ? 'text-neutral-400' : 'text-[#9AA0A6]'}`}>
              Circle Activity Feed
            </h3>
            <div className="space-y-4">
              {demoFeed.map((item, idx) => (
                <motion.div
                  key={item.feed_id}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: idx * 0.1 }}
                  className={`p-4 rounded-xl ${isDarkMode ? 'bg-[#292a2d] border border-[#3c4043]' : 'bg-white border border-neutral-200'}`}
                  data-testid={`feed-item-${item.feed_id}`}
                >
                  <div className="flex items-start gap-3">
                    <div className={`w-10 h-10 rounded-full flex items-center justify-center text-sm font-semibold ${
                      item.action_type === 'milestone' 
                        ? 'bg-[#C8862C] text-white' 
                        : (isDarkMode ? 'bg-[#3c4043] text-[#9AA0A6]' : 'bg-gray-200 text-neutral-500')
                    }`}>
                      {item.user_name.split(' ').map(n => n[0]).join('')}
                    </div>
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        <span className="font-semibold text-sm">{item.user_name}</span>
                        <span className={`text-xs ${isDarkMode ? 'text-[#5f6368]' : 'text-[#9AA0A6]'}`}>
                          {formatTimeAgo(item.created_at)}
                        </span>
                      </div>
                      <p className={`text-sm ${isDarkMode ? 'text-[#9AA0A6]' : 'text-[#5F6368]'}`}>
                        {item.action}
                      </p>
                      <span className={`inline-block mt-2 text-xs px-2 py-1 rounded-full ${
                        isDarkMode ? 'bg-[#3c4043] text-neutral-400' : 'bg-gray-100 text-neutral-500'
                      }`}>
                        {item.circle_name}
                      </span>
                    </div>
                    {item.action_type === 'milestone' && (
                      <div className="text-2xl">🎉</div>
                    )}
                  </div>
                </motion.div>
              ))}
            </div>
          </motion.div>
        )}

        {/* Profile Tab */}
        {activeTab === 'profile' && demoProfile && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="max-w-2xl mx-auto"
          >
            {/* Profile Header */}
            <div className={`rounded-2xl p-8 mb-6 ${isDarkMode ? 'bg-[#292a2d] border border-[#3c4043]' : 'bg-white border border-neutral-200'}`}>
              <div className="flex items-start gap-6">
                <div className="w-24 h-24 rounded-full bg-[#C8862C] flex items-center justify-center text-3xl font-semibold text-white">
                  {demoProfile.name.split(' ').map(n => n[0]).join('')}
                </div>
                <div className="flex-1">
                  <div className="flex items-center gap-3 mb-2">
                    <h2 className="text-2xl font-semibold">{demoProfile.name}</h2>
                    <span className={`text-xs px-2.5 py-1 rounded-full font-medium ${
                      isDarkMode ? 'bg-[#E0A458]/20 text-[#E0A458]' : 'bg-[#C8862C]/15 text-[#C8862C]'
                    }`}>
                      PRO
                    </span>
                  </div>
                  <p className={`text-sm mb-1 ${isDarkMode ? 'text-[#E0A458]' : 'text-[#C8862C]'}`}>
                    {demoProfile.title}
                  </p>
                  <p className={`text-sm ${isDarkMode ? 'text-neutral-400' : 'text-neutral-500'}`}>
                    {demoProfile.bio}
                  </p>
                </div>
              </div>
            </div>

            {/* Execution Stats */}
            <h3 className={`text-sm uppercase tracking-wider mb-4 ${isDarkMode ? 'text-neutral-400' : 'text-[#9AA0A6]'}`}>
              Execution Statistics
            </h3>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
              {[
                { label: 'Sprints Completed', value: demoProfile.total_sprints_completed },
                { label: 'Commitments Executed', value: demoProfile.total_commitments_completed },
                { label: 'Current Streak', value: `${demoProfile.current_streak_days} days` },
                { label: 'Completion Rate', value: `${demoProfile.completion_rate}%` }
              ].map((stat, idx) => (
                <motion.div
                  key={idx}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: idx * 0.1 }}
                  className={`p-4 rounded-xl text-center ${isDarkMode ? 'bg-[#292a2d] border border-[#3c4043]' : 'bg-white border border-neutral-200'}`}
                >
                  <div className="text-2xl font-semibold text-[#C8862C]">{stat.value}</div>
                  <div className={`text-xs ${isDarkMode ? 'text-neutral-400' : 'text-neutral-500'}`}>{stat.label}</div>
                </motion.div>
              ))}
            </div>

            {/* Additional Stats */}
            <div className={`rounded-2xl p-6 ${isDarkMode ? 'bg-[#292a2d] border border-[#3c4043]' : 'bg-white border border-neutral-200'}`}>
              <div className="grid grid-cols-2 gap-6">
                <div>
                  <p className={`text-xs uppercase tracking-wider mb-2 ${isDarkMode ? 'text-neutral-400' : 'text-[#9AA0A6]'}`}>
                    Longest Streak
                  </p>
                  <p className="text-xl font-semibold">{demoProfile.longest_streak_days} days</p>
                </div>
                <div>
                  <p className={`text-xs uppercase tracking-wider mb-2 ${isDarkMode ? 'text-neutral-400' : 'text-[#9AA0A6]'}`}>
                    Circles
                  </p>
                  <p className="text-xl font-semibold">{demoProfile.circles_count} active</p>
                </div>
                <div>
                  <p className={`text-xs uppercase tracking-wider mb-2 ${isDarkMode ? 'text-neutral-400' : 'text-[#9AA0A6]'}`}>
                    Member Since
                  </p>
                  <p className="text-xl font-semibold">June 2024</p>
                </div>
                <div>
                  <p className={`text-xs uppercase tracking-wider mb-2 ${isDarkMode ? 'text-neutral-400' : 'text-[#9AA0A6]'}`}>
                    Total Commitments
                  </p>
                  <p className="text-xl font-semibold">{demoProfile.total_commitments_created}</p>
                </div>
              </div>
            </div>
          </motion.div>
        )}

        {/* Bottom CTA */}
        <motion.div 
          className={`mt-12 rounded-2xl p-8 text-center ${isDarkMode ? 'bg-[#202124] border border-neutral-800' : 'bg-white border border-neutral-200'}`}
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.5 }}
        >
          <h3 className="text-2xl font-semibold mb-4">Ready to Join the Community?</h3>
          <p className={`mb-6 ${isDarkMode ? 'text-neutral-400' : 'text-neutral-500'}`}>
            Stop going it alone. Find your circle and start executing with collaborative accountability.
          </p>
          <button
            onClick={onGetStarted}
            className="px-8 py-3 rounded-full text-sm font-medium bg-[#C8862C] text-white hover:bg-[#B57522] transition-colors"
            data-testid="demo-bottom-cta"
          >
            Become an Ultradian
          </button>
        </motion.div>
      </div>
    </div>
  );
};

export default DemoPreview;
