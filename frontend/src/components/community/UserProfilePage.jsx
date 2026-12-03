import React, { useState, useEffect } from 'react';
import PopupCloseButton from '../PopupCloseButton';
import AccessibleDialog from '@/components/a11y/AccessibleDialog';
import { motion } from 'framer-motion';
import { EnhancedButton } from '../ui/enhanced-button';
import { OCCUPATIONS } from '../onboarding/occupations';
import { INDUSTRIES } from '../onboarding/industries';
import { getProfilePlanLabel } from '@/lib/planAccess';
import PublicWorkLogSettings from './PublicWorkLogSettings';
import ProfileCompletionSection from '../ProfileCompletionSection';

const UserProfilePage = ({ isDarkMode, user, userId = null }) => {
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  // 2-click rule: your own profile opens ready to edit (More, Profile, Save).
  const [isEditing, setIsEditing] = useState(() => !userId || userId === user?.user_id);
  const [editForm, setEditForm] = useState({ bio: '', title: '', occupation: '', industry: '' });
  // LinkedIn import state
  const [showLinkedInModal, setShowLinkedInModal] = useState(false);
  const [linkedInForm, setLinkedInForm] = useState({
    headline: '',
    company: '',
    about: ''
  });
  const [linkedInImporting, setLinkedInImporting] = useState(false);
  const [linkedInError, setLinkedInError] = useState('');

  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const token = localStorage.getItem('ultradia-token');
  
  // Determine if viewing own profile or another user's
  const isOwnProfile = !userId || userId === user?.user_id;

  useEffect(() => {
    const fetchProfile = async () => {
      setLoading(true);
      try {
        const endpoint = isOwnProfile 
          ? `${API_URL}/api/profile/me`
          : `${API_URL}/api/profile/${userId}`;
        
        const res = await fetch(endpoint, {
          headers: token ? { 'Authorization': `Bearer ${token}` } : {}
        });
        
        if (res.ok) {
          const data = await res.json();
          setProfile(data);
          setEditForm({ bio: data.bio || '', title: data.title || '', occupation: data.occupation || '', industry: data.industry || '' });
        }
      } catch (err) {
        console.error('Error fetching profile:', err);
      } finally {
        setLoading(false);
      }
    };

    fetchProfile();
  }, [API_URL, token, userId, isOwnProfile]);

  const handleSaveProfile = async () => {
    if (!token) return;
    
    try {
      const res = await fetch(`${API_URL}/api/profile/me`, {
        method: 'PUT',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(editForm)
      });

      if (res.ok) {
        const data = await res.json();
        setProfile(data);
        setIsEditing(false);
      }
    } catch (err) {
      console.error('Error updating profile:', err);
    }
  };

  const handleLinkedInImport = async () => {
    console.log('LinkedIn import clicked');
    console.log('Token:', token ? 'exists' : 'missing');
    console.log('Form data:', linkedInForm);
    
    setLinkedInError('');
    setLinkedInImporting(true);
    
    if (!token) {
      setLinkedInError('Please log out and log back in to use this feature');
      setLinkedInImporting(false);
      return;
    }

    // If URL provided, try to extract username from it
    let extractedData = {
      headline: linkedInForm.headline,
      company: linkedInForm.company,
      about: linkedInForm.about
    };

    if (linkedInForm.url) {
      // Extract username from LinkedIn URL
      const urlMatch = linkedInForm.url.match(/linkedin\.com\/in\/([^\/\?]+)/);
      if (urlMatch) {
        const username = urlMatch[1].replace(/-/g, ' ');
        // Use username as fallback for headline if not set
        if (!extractedData.headline) {
          extractedData.headline = username.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
        }
      }
    }
    
    try {
      const res = await fetch(`${API_URL}/api/user/linkedin/import`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          manual_data: extractedData,
          linkedin_url: linkedInForm.url || null
        })
      });

      console.log('Response status:', res.status);
      
      if (res.ok) {
        const data = await res.json();
        console.log('Import success:', data);
        // Update local profile with imported data
        setProfile(prev => ({
          ...prev,
          title: data.imported.headline || prev.title,
          company: data.imported.company || prev.company,
          bio: data.imported.about || prev.bio
        }));
        setEditForm({
          bio: data.imported.about || editForm.bio,
          title: data.imported.headline || editForm.title,
          occupation: editForm.occupation,
          industry: editForm.industry
        });
        setShowLinkedInModal(false);
        setLinkedInForm({ headline: '', company: '', about: '', url: '', rawContent: '' });
      } else {
        const error = await res.json();
        console.log('Import error:', error);
        setLinkedInError(error.detail || 'Failed to import');
      }
    } catch (err) {
      console.error('LinkedIn import error:', err);
      setLinkedInError('Failed to import LinkedIn data: ' + err.message);
    } finally {
      setLinkedInImporting(false);
    }
  };

  // Styling
  const bgColor = isDarkMode ? 'bg-[#202124]' : 'bg-[#f8f9fa]';
  const cardBg = isDarkMode ? 'bg-[#202124]' : 'bg-white';
  const textPrimary = isDarkMode ? 'text-white' : 'text-neutral-900';
  const textSecondary = isDarkMode ? 'text-neutral-400' : 'text-neutral-500';
  const borderColor = isDarkMode ? 'border-neutral-800' : 'border-neutral-200';

  if (loading) {
    return (
      <div className={`min-h-[60vh] flex items-center justify-center ${bgColor}`}>
        <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-app-action"></div>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className={`min-h-[60vh] flex items-center justify-center ${bgColor}`}>
        <div className={`text-center ${textSecondary}`}>Profile not found</div>
      </div>
    );
  }

  const profileTier = String(profile.subscription_tier || '').toLowerCase();
  const planLabel = getProfilePlanLabel(user, profileTier, isOwnProfile);
  const tierBadge = planLabel === 'Complimentary Pro' || planLabel === 'Pro'
    ? { label: planLabel, color: 'bg-app-action/15 text-app-action' }
    : planLabel === 'Coaching'
      ? { label: planLabel, color: 'bg-purple-500/20 text-purple-400' }
      : { label: 'Free', color: isDarkMode ? 'bg-[#3c4043] text-neutral-400' : 'bg-gray-100 text-gray-600' };

  return (
    <div className={`min-h-screen ${bgColor} py-8 px-4`} data-testid="user-profile-page">
      <div className="max-w-3xl mx-auto">
        {isOwnProfile && <ProfileCompletionSection user={user} />}
        
        {/* Profile Header */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className={`${cardBg} rounded-2xl p-8 mb-6 border ${borderColor}`}
        >
          <div className="flex flex-col md:flex-row items-start gap-6">
            {/* Avatar */}
            <div className="w-24 h-24 rounded-full bg-app-action flex items-center justify-center text-3xl font-bold text-[var(--app-on-action)] flex-shrink-0">
              {profile.picture ? (
                <img src={profile.picture} alt={profile.name} className="w-full h-full rounded-full object-cover" />
              ) : (
                profile.name?.split(' ').map(n => n[0]).join('') || '?'
              )}
            </div>

            {/* Info */}
            <div className="flex-1">
              <div className="flex items-center gap-3 mb-2">
                <h1 className={`text-2xl font-medium ${textPrimary}`}>{profile.name}</h1>
                <span className={`text-xs px-2.5 py-1 rounded-full font-medium ${tierBadge.color}`}>
                  {tierBadge.label}
                </span>
              </div>
              
              {isEditing ? (
                <div className="space-y-3">
                  <select
                    value={editForm.occupation || ''}
                    onChange={(e) => setEditForm({ ...editForm, occupation: e.target.value })}
                    className={`w-full px-4 py-2 rounded-lg border ${borderColor} ${cardBg} ${textPrimary}`}
                    data-testid="profile-occupation-select"
                  >
                    <option value="">What do you do?</option>
                    {OCCUPATIONS.filter((o) => o.value !== 'Other').map((o) => (
                      <option key={o.value} value={o.value}>{o.emoji} {o.label}</option>
                    ))}
                    {editForm.occupation && !OCCUPATIONS.some((o) => o.value === editForm.occupation) && (
                      <option value={editForm.occupation}>{editForm.occupation}</option>
                    )}
                  </select>
                  <select
                    value={editForm.industry || ''}
                    onChange={(e) => setEditForm({ ...editForm, industry: e.target.value })}
                    className={`w-full px-4 py-2 rounded-lg border ${borderColor} ${cardBg} ${textPrimary}`}
                    data-testid="profile-industry-select"
                  >
                    <option value="">What industry are you in? (optional)</option>
                    {INDUSTRIES.filter((o) => o.value !== 'Other').map((o) => (
                      <option key={o.value} value={o.value}>{o.emoji} {o.label}</option>
                    ))}
                    {editForm.industry && !INDUSTRIES.some((o) => o.value === editForm.industry) && (
                      <option value={editForm.industry}>{editForm.industry}</option>
                    )}
                  </select>
                  <input
                    type="text"
                    value={editForm.title}
                    onChange={(e) => setEditForm({ ...editForm, title: e.target.value })}
                    placeholder="Your title (e.g., Founder, Engineer)"
                    className={`w-full px-4 py-2 rounded-lg border ${borderColor} ${cardBg} ${textPrimary}`}
                    data-testid="profile-title-input"
                  />
                  <textarea
                    value={editForm.bio}
                    onChange={(e) => setEditForm({ ...editForm, bio: e.target.value })}
                    placeholder="Tell others about yourself..."
                    rows={3}
                    className={`w-full px-4 py-2 rounded-lg border ${borderColor} ${cardBg} ${textPrimary} resize-none`}
                    data-testid="profile-bio-input"
                  />
                  <div className="flex gap-2">
                    <EnhancedButton
                      onClick={handleSaveProfile}
                      variant="primary"
                      size="sm"
                      isDarkMode={isDarkMode}
                      data-testid="save-profile-btn"
                    >
                      Save
                    </EnhancedButton>
                    <EnhancedButton
                      onClick={() => {
                        setIsEditing(false);
                        setEditForm({ bio: profile.bio || '', title: profile.title || '', occupation: profile.occupation || '', industry: profile.industry || '' });
                      }}
                      variant="secondary"
                      size="sm"
                      isDarkMode={isDarkMode}
                    >
                      Cancel
                    </EnhancedButton>
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-2 mb-2">
                    {profile.occupation && (
                      <span
                        className="inline-flex items-center text-xs font-medium px-2.5 py-1 rounded-full bg-app-action/10 text-app-action"
                        data-testid="profile-occupation-badge"
                      >
                        {profile.occupation}
                      </span>
                    )}
                    {profile.industry && (
                      <span
                        className="inline-flex items-center text-xs font-medium px-2.5 py-1 rounded-full bg-[var(--section-tint)] text-theme-ink/70"
                        data-testid="profile-industry-badge"
                      >
                        {profile.industry}
                      </span>
                    )}
                  </div>
                  {profile.title && (
                    <p className="text-sm mb-1 text-app-action">
                      {profile.title}
                    </p>
                  )}
                  {profile.company && (
                    <p className={`text-sm mb-1 ${textSecondary}`}>
                      at {profile.company}
                    </p>
                  )}
                  {profile.bio && (
                    <p className={`text-sm ${textSecondary}`}>{profile.bio}</p>
                  )}
                  {!profile.title && !profile.bio && !profile.occupation && !profile.industry && (
                    <p className={`text-sm italic ${textSecondary}`}>No bio yet</p>
                  )}
                </>
              )}
            </div>

            {/* Edit Button (own profile only) */}
            {isOwnProfile && !isEditing && (
              <div className="flex flex-col gap-2">
                <button
                  onClick={() => setIsEditing(true)}
                  className={`px-4 py-2 rounded-lg text-sm font-medium ${isDarkMode ? 'bg-[#292a2d] text-[#9AA0A6] hover:bg-[#3c4043]' : 'bg-gray-100 text-neutral-500 hover:bg-gray-200'}`}
                  data-testid="edit-profile-btn"
                >
                  Edit Profile
                </button>
                <button
                  onClick={() => setShowLinkedInModal(true)}
                  className="px-4 py-2 rounded-lg text-sm font-medium bg-app-action/10 text-app-action hover:bg-app-action/20"
                  data-testid="import-linkedin-btn"
                >
                  Import from LinkedIn
                </button>
              </div>
            )}
          </div>
        </motion.div>

        {/* Pointers, where the old Profile & Stats content now lives.
            Stats → Results, timezone → Preferences, referral → Invite friends. */}
        {/* Execution Statistics moved to Results (single source of truth). */}
        {/* Where the rest of the old Profile & Stats page now lives */}
        {isOwnProfile && <PublicWorkLogSettings isDarkMode={isDarkMode} />}

        {isOwnProfile && (
          <div className={`${cardBg} rounded-2xl p-6 border ${borderColor}`} data-testid="profile-pointers">
            <h2 className={`text-sm uppercase tracking-wider mb-3 ${textSecondary}`}>Looking for something?</h2>
            <ul className={`text-sm space-y-2 ${textSecondary}`}>
              <li>Your execution statistics now live on the <span className={`font-medium ${textPrimary}`}>Results</span> tab.</li>
              <li>Timezone moved to <span className={`font-medium ${textPrimary}`}>Preferences</span>.</li>
              <li>Your invite link moved to <span className={`font-medium ${textPrimary}`}>Invite friends</span> in the menu.</li>
            </ul>
          </div>
        )}


        {/* LinkedIn Import Modal */}
        {showLinkedInModal && (
          <AccessibleDialog
            open
            onOpenChange={(next) => { if (!next) setShowLinkedInModal(false); }}
            title="Import from LinkedIn"
            description="Paste your LinkedIn profile URL or copy your profile content below."
            overlayClassName="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4"
            className={`relative ${cardBg} rounded-2xl p-6 w-full max-w-lg`}
            testId="linkedin-modal"
          >
              <PopupCloseButton
                onClose={() => setShowLinkedInModal(false)}
                label="Close LinkedIn import"
              />
              <h3 className={`pr-12 text-xl font-bold mb-2 ${textPrimary}`}>Import from LinkedIn</h3>
              <p className={`text-sm mb-4 ${textSecondary}`}>
                Paste your LinkedIn profile URL or copy your profile content below.
              </p>

              {linkedInError && (
                <div className="mb-4 p-3 rounded-lg bg-red-500/10 text-red-500 text-sm">
                  {linkedInError}
                </div>
              )}

              {/* LinkedIn URL Input */}
              <div className="mb-4">
                <label className={`text-sm font-medium block mb-2 ${textSecondary}`}>
                  LinkedIn Profile URL
                </label>
                <input
                  type="url"
                  value={linkedInForm.url || ''}
                  onChange={(e) => setLinkedInForm({ ...linkedInForm, url: e.target.value })}
                  placeholder="https://linkedin.com/in/yourprofile"
                  className={`w-full px-4 py-3 rounded-xl border ${borderColor} ${cardBg} ${textPrimary}`}
                  data-testid="linkedin-url"
                />
                <p className={`text-xs mt-1 ${textSecondary}`}>
                  We'll extract your name and headline from the URL
                </p>
              </div>

              {/* Divider */}
              <div className="relative my-5">
                <div className="absolute inset-0 flex items-center">
                  <div className={`w-full border-t ${borderColor}`}></div>
                </div>
                <div className="relative flex justify-center">
                  <span className={`px-3 text-xs uppercase ${cardBg} ${textSecondary}`}>or paste your profile content</span>
                </div>
              </div>

              {/* Large paste area for profile content */}
              <div className="mb-4">
                <label className={`text-sm font-medium block mb-2 ${textSecondary}`}>
                  Profile Content
                </label>
                <textarea
                  value={linkedInForm.rawContent || ''}
                  onChange={(e) => {
                    const content = e.target.value;
                    setLinkedInForm({ ...linkedInForm, rawContent: content });
                    // Try to auto-parse the content
                    const lines = content.split('\n').filter(l => l.trim());
                    if (lines.length > 0) {
                      // First non-empty line is often the headline
                      const headline = lines[0]?.trim() || '';
                      // Look for "at" or "@" for company
                      const companyLine = lines.find(l => l.toLowerCase().includes(' at ') || l.includes('@'));
                      let company = '';
                      if (companyLine) {
                        const atMatch = companyLine.match(/(?:at|@)\s+(.+)/i);
                        if (atMatch) company = atMatch[1].trim();
                      }
                      // Rest could be the about section
                      const about = lines.slice(1).join('\n').trim();
                      setLinkedInForm(prev => ({
                        ...prev,
                        headline: headline || prev.headline,
                        company: company || prev.company,
                        about: about || prev.about
                      }));
                    }
                  }}
                  placeholder="Copy and paste your entire LinkedIn profile here...

Example:
Senior Software Engineer | Tech Lead
Building scalable systems at Acme Corp

About:
Passionate about creating products that make a difference..."
                  rows={8}
                  className={`w-full px-4 py-3 rounded-xl border ${borderColor} ${cardBg} ${textPrimary} resize-none font-mono text-sm`}
                  data-testid="linkedin-raw-content"
                />
              </div>

              {/* Parsed Preview */}
              {(linkedInForm.headline || linkedInForm.company || linkedInForm.about) && (
                <div className={`mb-4 p-4 rounded-xl ${isDarkMode ? 'bg-[#202124]' : 'bg-[#f8f9fa]'}`}>
                  <p className={`text-xs uppercase tracking-wider mb-2 ${textSecondary}`}>Preview</p>
                  {linkedInForm.headline && (
                    <p className={`font-medium ${textPrimary}`}>{linkedInForm.headline}</p>
                  )}
                  {linkedInForm.company && (
                    <p className={`text-sm ${textSecondary}`}>at {linkedInForm.company}</p>
                  )}
                  {linkedInForm.about && (
                    <p className={`text-sm mt-2 ${textSecondary} line-clamp-2`}>{linkedInForm.about}</p>
                  )}
                </div>
              )}

              {/* Manual edit fields (collapsed by default) */}
              <details className="mb-4">
                <summary className="text-sm cursor-pointer text-app-action hover:underline">
                  Edit fields manually
                </summary>
                <div className="space-y-3 mt-3">
                  <input
                    type="text"
                    value={linkedInForm.headline}
                    onChange={(e) => setLinkedInForm({ ...linkedInForm, headline: e.target.value })}
                    placeholder="Headline / Title"
                    className={`w-full px-4 py-2 rounded-lg border ${borderColor} ${cardBg} ${textPrimary} text-sm`}
                    data-testid="linkedin-headline"
                  />
                  <input
                    type="text"
                    value={linkedInForm.company}
                    onChange={(e) => setLinkedInForm({ ...linkedInForm, company: e.target.value })}
                    placeholder="Company"
                    className={`w-full px-4 py-2 rounded-lg border ${borderColor} ${cardBg} ${textPrimary} text-sm`}
                    data-testid="linkedin-company"
                  />
                  <textarea
                    value={linkedInForm.about}
                    onChange={(e) => setLinkedInForm({ ...linkedInForm, about: e.target.value })}
                    placeholder="About / Summary"
                    rows={3}
                    className={`w-full px-4 py-2 rounded-lg border ${borderColor} ${cardBg} ${textPrimary} text-sm resize-none`}
                    data-testid="linkedin-about"
                  />
                </div>
              </details>

              <div className="flex gap-3">
                <button
                  onClick={() => {
                    setShowLinkedInModal(false);
                    setLinkedInForm({ headline: '', company: '', about: '', url: '', rawContent: '' });
                    setLinkedInError('');
                  }}
                  className={`flex-1 py-3 rounded-xl font-medium ${isDarkMode ? 'bg-[#292a2d] text-[#9AA0A6]' : 'bg-gray-100 text-neutral-500'}`}
                >
                  Cancel
                </button>
                <button
                  onClick={handleLinkedInImport}
                  disabled={linkedInImporting || (!linkedInForm.headline && !linkedInForm.company && !linkedInForm.about && !linkedInForm.url)}
                  className="flex-1 py-3 rounded-xl font-medium bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover disabled:opacity-50"
                  data-testid="linkedin-import-submit"
                >
                  {linkedInImporting ? 'Importing...' : 'Import to Profile'}
                </button>
              </div>
          </AccessibleDialog>
        )}
      </div>
    </div>
  );
};

// Helper function to calculate accountability score
export const calculateAccountabilityScore = (profile) => {
  const completionWeight = 0.4;
  const streakWeight = 0.3;
  const consistencyWeight = 0.3;

  const completionScore = Math.min((profile.completion_rate || 0), 100);
  // Profiles come in two shapes: dashboard /api/profile/me exposes
  // `current_streak`, others `current_streak_days`. Normalize HERE so every
  // caller gets the same streak contribution.
  const streakDays = profile.current_streak_days ?? profile.current_streak ?? 0;
  const streakScore = Math.min(streakDays * 3, 100); // 33+ days = 100
  const consistencyScore = profile.total_sprints_completed > 0 
    ? Math.min((profile.total_commitments_completed / Math.max(profile.total_sprints_completed, 1)) * 50, 100)
    : 0;

  const score = Math.round(
    completionScore * completionWeight +
    streakScore * streakWeight +
    consistencyScore * consistencyWeight
  );

  return Math.min(score, 100);
};

export default UserProfilePage;
