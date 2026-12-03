import React, { useState, useEffect, useCallback } from 'react';

const EnergyIndicator = ({ isDarkMode, compact = false, onClick }) => {
  const [energy, setEnergy] = useState({ level: 'medium', score: 70 });
  const [loading, setLoading] = useState(true);

  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const token = localStorage.getItem('ultradia-token');

  const fetchEnergy = useCallback(async () => {
    if (!token) return;
    
    try {
      const response = await fetch(`${API_URL}/api/cognitive/status`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      
      if (response.ok) {
        const data = await response.json();
        setEnergy({
          level: data.energy.level,
          score: data.energy.score
        });
      }
    } catch (err) {
      console.error('Failed to fetch energy:', err);
    } finally {
      setLoading(false);
    }
  }, [API_URL, token]);

  useEffect(() => {
    fetchEnergy();
    // Refresh every 5 minutes
    const interval = setInterval(fetchEnergy, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, [fetchEnergy]);

  const getEnergyColor = () => {
    if (energy.score >= 80) return { bg: 'bg-app-action', text: 'text-app-action', ring: 'ring-app-action/30' };
    if (energy.score >= 50) return { bg: 'bg-yellow-500', text: 'text-yellow-500', ring: 'ring-yellow-500/30' };
    if (energy.score >= 25) return { bg: 'bg-orange-500', text: 'text-orange-500', ring: 'ring-orange-500/30' };
    return { bg: 'bg-red-500', text: 'text-red-500', ring: 'ring-red-500/30' };
  };

  const colors = getEnergyColor();
  const textPrimary = isDarkMode ? 'text-white' : 'text-neutral-900';
  const textSecondary = isDarkMode ? 'text-neutral-400' : 'text-neutral-500';

  if (loading) {
    return (
      <div className={`flex items-center gap-2 ${compact ? 'p-1' : 'p-2'}`}>
        <div className="w-4 h-4 border-2 border-purple-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (compact) {
    return (
      <button
        onClick={onClick}
        className={`flex items-center gap-2 px-3 py-1.5 rounded-full transition-all hover:ring-2 ${colors.ring} ${
          isDarkMode ? 'bg-neutral-800' : 'bg-neutral-100'
        }`}
        title="Open Cognitive Dashboard"
      >
        <div className={`w-2.5 h-2.5 rounded-full ${colors.bg}`} />
        <span className={`text-sm font-medium ${colors.text}`}>{energy.score}%</span>
      </button>
    );
  }

  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-3 px-4 py-2.5 rounded-xl transition-all hover:ring-2 ${colors.ring} ${
        isDarkMode ? 'bg-neutral-800/50 hover:bg-neutral-800' : 'bg-neutral-100 hover:bg-neutral-200'
      }`}
      title="Open Cognitive Dashboard"
    >
      {/* Mini Battery Indicator */}
      <div className="relative w-8 h-4 border-2 rounded-sm border-current opacity-60">
        <div className="absolute right-[-4px] top-1/2 -translate-y-1/2 w-1 h-2 bg-current rounded-r-sm opacity-60" />
        <div 
          className={`absolute left-0.5 top-0.5 bottom-0.5 rounded-sm ${colors.bg}`}
          style={{ width: `${Math.max(10, energy.score * 0.85)}%` }}
        />
      </div>
      <div className="text-left">
        <p className={`text-sm font-medium ${textPrimary}`}>{energy.score}%</p>
        <p className={`text-xs capitalize ${textSecondary}`}>{energy.level} energy</p>
      </div>
    </button>
  );
};

export default EnergyIndicator;
