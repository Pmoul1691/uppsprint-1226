import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { toast } from '@/lib/toast';
import { BrandText } from '../Logo';

/* Invite friends, the referral surface, moved out of the retired
 * Profile & Stats page into its own kebab destination. Adds social share
 * buttons, an invite preview, and clarified invitation-limit copy. */
const InviteFriendsPage = ({ isDarkMode }) => {
  const [referralInfo, setReferralInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [copiedLink, setCopiedLink] = useState(false);

  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const token = localStorage.getItem('ultradia-token');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${API_URL}/api/referral/me`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        if (res.ok && !cancelled) setReferralInfo(await res.json());
      } catch (err) {
        console.error('Error fetching referral info:', err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [API_URL, token]);

  const link = referralInfo?.referral_link || '';
  const inviteMessage = `I've been using UpSprint.io to run deep-work sprints throughout the day. It's the first system that's actually stuck. Join me: ${link}`;

  const copyReferralLink = () => {
    if (!link) return;
    navigator.clipboard.writeText(link);
    setCopiedLink(true);
    toast.success('Invite link copied');
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const shareTargets = [
    {
      label: 'Email',
      testId: 'share-email',
      href: `mailto:?subject=${encodeURIComponent('Join me on UpSprint.io')}&body=${encodeURIComponent(inviteMessage)}`,
    },
    {
      label: 'WhatsApp',
      testId: 'share-whatsapp',
      href: `https://wa.me/?text=${encodeURIComponent(inviteMessage)}`,
    },
    {
      label: 'X / Twitter',
      testId: 'share-twitter',
      href: `https://twitter.com/intent/tweet?text=${encodeURIComponent(inviteMessage)}`,
    },
    {
      label: 'LinkedIn',
      testId: 'share-linkedin',
      href: `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(link)}`,
    },
  ];

  const cardBg = isDarkMode ? 'bg-[#202124]' : 'bg-[var(--surface)]';
  const textPrimary = isDarkMode ? 'text-white' : 'text-[var(--ink)]';
  const textSecondary = isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]';
  const borderColor = isDarkMode ? 'border-neutral-800' : 'border-[var(--border-light)]';

  if (loading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-app-action border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="min-h-screen py-8 px-4" data-testid="invite-friends-page">
      <div className="max-w-3xl mx-auto space-y-6">
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
          <h1 className={`text-2xl font-semibold ${textPrimary}`}>Invite friends</h1>
          <p className={`text-sm mt-1 ${textSecondary}`}>
            Share your personal link. When 10 friends join, you get a month of Pro free.
          </p>
        </motion.div>

        {referralInfo ? (
          <>
            {/* Link + copy */}
            <div className={`${cardBg} rounded-2xl p-6 border ${borderColor}`} data-testid="referral-section">
              <div className="flex items-center justify-between gap-4 mb-4 flex-wrap">
                <label className={`text-xs uppercase tracking-wider ${textSecondary}`}>
                  Your personal invite link
                </label>
                {/* SPEC-QUESTION: backend gives a fixed 12 invitations per account
                    (server_legacy_routes.py) with no monthly reset or expiry-based
                    refund. Copy states the honest total; confirm intended reset policy. */}
                <span className={`text-xs ${textSecondary}`} data-testid="invitations-remaining">
                  {referralInfo.invitations_remaining} of 12 invitations left on your account.
                </span>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={link}
                  readOnly
                  className={`flex-1 px-4 py-2 rounded-lg text-sm font-mono ${cardBg} ${textSecondary} border ${borderColor}`}
                  data-testid="referral-link-input"
                />
                <button
                  onClick={copyReferralLink}
                  className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${copiedLink ? 'bg-[var(--status-success)] text-white' : 'bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover'}`}
                  data-testid="copy-referral-link"
                >
                  {copiedLink ? 'Copied!' : 'Copy'}
                </button>
              </div>

              {/* Social share buttons */}
              <div className="flex flex-wrap gap-2 mt-4" data-testid="share-buttons">
                {shareTargets.map((t) => (
                  <a
                    key={t.label}
                    href={t.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`px-4 py-2 rounded-full border ${borderColor} text-sm font-medium ${textPrimary} hover:bg-[var(--section-tint)] transition-colors`}
                    data-testid={t.testId}
                  >
                    {t.label}
                  </a>
                ))}
              </div>
            </div>

            {/* Invite preview, exactly what your friend will see */}
            <div className={`${cardBg} rounded-2xl p-6 border ${borderColor}`} data-testid="invite-preview">
              <p className={`text-xs uppercase tracking-wider mb-3 ${textSecondary}`}>What your friend sees</p>
              <div className={`rounded-xl border ${borderColor} bg-[var(--section-tint)] p-4`}>
                <p className={`text-sm font-medium ${textPrimary}`}><BrandText>You were invited to UpSprint.io!</BrandText></p>
                <p className={`text-sm mt-1 ${textSecondary}`}>
                  They'll get a 10-day Pro trial when they join through your link.
                </p>
              </div>
            </div>

            {/* Progress to reward */}
            <div className={`${cardBg} rounded-2xl p-6 border ${borderColor}`}>
              <div className="flex items-center justify-between mb-2">
                <span className={`text-sm ${textSecondary}`}>Progress to free month</span>
                <span className={`text-sm font-medium ${textPrimary}`}>
                  {referralInfo.progress_to_reward}/10 referrals
                </span>
              </div>
              <div className="h-3 rounded-full overflow-hidden bg-[var(--section-tint)]">
                <div
                  className="h-full bg-app-action transition-all duration-500"
                  style={{ width: `${(referralInfo.progress_to_reward / 10) * 100}%` }}
                />
              </div>
              <p className={`text-xs mt-2 ${textSecondary}`}>
                {referralInfo.referrals_until_reward} more {referralInfo.referrals_until_reward === 1 ? 'referral' : 'referrals'} until your next free month of Pro.
              </p>

              <div className="grid grid-cols-3 gap-4 mt-4">
                {[
                  { label: 'Total referrals', value: referralInfo.referrals_count },
                  { label: 'Rewards earned', value: referralInfo.rewards_earned },
                  { label: 'Pro credits (months)', value: referralInfo.pro_credits_months },
                ].map((s) => (
                  <div key={s.label} className="text-center p-3 rounded-xl bg-[var(--section-tint)]">
                    <div className={`text-xl font-bold ${textPrimary}`}>{s.value}</div>
                    <div className={`text-xs ${textSecondary}`}>{s.label}</div>
                  </div>
                ))}
              </div>

              {referralInfo.referred_users && referralInfo.referred_users.length > 0 && (
                <div className="mt-4">
                  <h4 className={`text-sm font-medium mb-3 ${textSecondary}`}>Recent invites</h4>
                  <div className="space-y-2">
                    {referralInfo.referred_users.slice(0, 5).map((ref, idx) => (
                      <div key={idx} className="flex items-center justify-between p-2 rounded-lg bg-[var(--section-tint)]">
                        <span className={`text-sm ${textPrimary}`}>{ref.name}</span>
                        <span className={`text-xs px-2 py-0.5 rounded-full bg-[var(--app-action-dim)] text-app-action`}>
                          {ref.subscription_tier}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </>
        ) : (
          <div className={`${cardBg} rounded-2xl p-6 border ${borderColor} text-center ${textSecondary}`}>
            Couldn't load your invite link. Refresh to try again.
          </div>
        )}
      </div>
    </div>
  );
};

export default InviteFriendsPage;
