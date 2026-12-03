import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import AccessibleDialog from '@/components/a11y/AccessibleDialog';

// Quiz questions - 7 total covering focus, accountability, and transparency
const QUIZ_QUESTIONS = [
  {
    id: 1,
    category: 'focus',
    question: "When working on an important task, how often do you find yourself distracted by notifications, emails, or other interruptions?",
    options: [
      { value: 1, label: "Constantly - I can't seem to focus for more than a few minutes" },
      { value: 2, label: "Frequently - Every 15-20 minutes I get pulled away" },
      { value: 3, label: "Sometimes - I manage to focus for about 30-45 minutes" },
      { value: 4, label: "Rarely - I can maintain deep focus for 60+ minutes" },
      { value: 5, label: "Almost never - I easily enter flow states for 90+ minutes" }
    ]
  },
  {
    id: 2,
    category: 'execution',
    question: "When you set daily goals or commitments, what typically happens by end of day?",
    options: [
      { value: 1, label: "I rarely set goals, and when I do, they don't get done" },
      { value: 2, label: "I complete less than half of what I planned" },
      { value: 3, label: "I complete about half of my planned tasks" },
      { value: 4, label: "I complete most of what I planned (70-80%)" },
      { value: 5, label: "I consistently complete everything I commit to" }
    ]
  },
  {
    id: 3,
    category: 'focus',
    question: "How do you feel about structured time blocks (like 90-minute sprints) for deep work?",
    options: [
      { value: 1, label: "That sounds impossible - I can't work that way" },
      { value: 2, label: "I've tried but always abandon the structure quickly" },
      { value: 3, label: "I'm curious but haven't seriously tried it" },
      { value: 4, label: "I use time blocks occasionally and find them helpful" },
      { value: 5, label: "I thrive with structured time blocks - it's how I do my best work" }
    ]
  },
  {
    id: 4,
    category: 'accountability',
    question: "How comfortable are you sharing your work goals with others who will check in on your progress?",
    options: [
      { value: 1, label: "Very uncomfortable - I prefer to work privately" },
      { value: 2, label: "Somewhat uncomfortable - I'd rather not be held accountable" },
      { value: 3, label: "Neutral - I could go either way" },
      { value: 4, label: "Comfortable - I find it motivating when others know my goals" },
      { value: 5, label: "Very comfortable - External accountability drives my best performance" }
    ]
  },
  {
    id: 5,
    category: 'accountability',
    question: "When someone in your community or team misses their Commitment, what's your typical response?",
    options: [
      { value: 1, label: "I don't notice or don't care - their work is their business" },
      { value: 2, label: "I notice but wouldn't say anything" },
      { value: 3, label: "I might mention it casually if it comes up" },
      { value: 4, label: "I'd check in supportively to see what happened" },
      { value: 5, label: "I'd have a direct conversation - we hold each other to our word" }
    ]
  },
  {
    id: 6,
    category: 'transparency',
    question: "How do you feel about sharing progress with people you focus alongside?",
    options: [
      { value: 1, label: "Absolutely not - my work habits are private" },
      { value: 2, label: "Uncomfortable - I'd feel judged or pressured" },
      { value: 3, label: "Mixed feelings - some visibility is okay" },
      { value: 4, label: "Open to it - transparency could help me stay on track" },
      { value: 5, label: "Love it - visible progress motivates me and helps the team" }
    ]
  },
  {
    id: 7,
    category: 'transparency',
    question: "If your completion rate and streaks were displayed on a community leaderboard, how would you react?",
    options: [
      { value: 1, label: "I'd hate it and probably stop using the platform" },
      { value: 2, label: "I'd feel anxious and uncomfortable" },
      { value: 3, label: "I'd be okay with it if I could opt out" },
      { value: 4, label: "I'd find it motivating to see where I stand" },
      { value: 5, label: "I'd love the competitive element - it pushes me to do better" }
    ]
  }
];

// Profile types based on scores
const PROFILE_TYPES = {
  SOLO_STARTER: {
    name: "Solo Starter",
    description: "You prefer working independently, and that's a fine place to start. Build your focus habits at your own pace. The community is there when you're ready for it.",
    color: "var(--text-secondary)",
    icon: "🌱",
    recommendations: [
      "Start with shorter 30 or 45-minute sprints before moving to 90",
      "Use the timer to run solo sessions and build the habit",
      "Join a Community Sprint when you want someone else in the picture"
    ]
  },
  EMERGING_EXECUTOR: {
    name: "Emerging Executor",
    description: "You can focus but consistency is the gap. You're open to accountability without wanting it to feel like a spotlight. Community Sprints can support both.",
    color: "var(--status-warning)",
    icon: "⚡",
    recommendations: [
      "Join Community Sprints and build a consistent daily rhythm",
      "Use daily check-ins to close the loop on your commitments",
      "Treat the community as support, not a report card"
    ]
  },
  TEAM_PLAYER: {
    name: "Team Player",
    description: "You already know how accountability works. Focusing alongside others can help you follow through. You'll do well in active Community Sprints.",
    color: "var(--status-success)",
    icon: "🤝",
    recommendations: [
      "Join or schedule Community Sprints and keep a consistent rhythm",
      "Mark your daily Commitments so your progress stays clear",
      "Encourage the members you focus alongside"
    ]
  },
  TRANSPARENT_LEADER: {
    name: "Transparent Leader",
    description: "You perform better when your work is visible. You hold yourself to your commitments and don't mind others seeing the same. That's the profile of someone who builds real streaks.",
    color: "#8B5CF6",
    icon: "🏆",
    recommendations: [
      "Schedule a Community Sprint and set the tone from day one",
      "Use the leaderboard to stay honest about your output",
      "Share what's working so newer members can learn from it"
    ]
  },
  ELITE_EXECUTOR: {
    name: "Elite Executor",
    description: "Focus, execution, and accountability are all locked in. You show up, you finish what you start, and you don't need anyone to chase you down.",
    color: "var(--app-action)",
    icon: "👑",
    recommendations: [
      "Explore the coaching tier if you want a sharper strategic edge",
      "Create Community Sprints and model a consistent rhythm",
      "Show others what consistent daily execution actually looks like"
    ]
  }
};

const getProfileType = (scores) => {
  const total = scores.focus + scores.execution + scores.accountability + scores.transparency;
  const avg = total / 7; // Average across all 7 questions
  
  if (avg <= 1.5) return PROFILE_TYPES.SOLO_STARTER;
  if (avg <= 2.5) return PROFILE_TYPES.EMERGING_EXECUTOR;
  if (avg <= 3.5) return PROFILE_TYPES.TEAM_PLAYER;
  if (avg <= 4.3) return PROFILE_TYPES.TRANSPARENT_LEADER;
  return PROFILE_TYPES.ELITE_EXECUTOR;
};

const AssessmentQuiz = ({ isDarkMode, isOpen, onClose, onComplete }) => {
  const [currentQuestion, setCurrentQuestion] = useState(0);
  const [answers, setAnswers] = useState({});
  const [showResults, setShowResults] = useState(false);
  const [profile, setProfile] = useState(null);
  const [saving, setSaving] = useState(false);
  
  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const token = localStorage.getItem('ultradia-token');
  
  // Theme
  const bgColor = isDarkMode ? 'bg-[#202124]' : 'bg-[var(--surface)]';
  const textPrimary = isDarkMode ? 'text-white' : 'text-[var(--ink)]';
  const textSecondary = isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]';
  const borderColor = isDarkMode ? 'border-neutral-800' : 'border-[var(--border-light)]';
  const cardBg = isDarkMode ? 'bg-neutral-900' : 'bg-[var(--section-tint)]';
  
  const handleAnswer = (questionId, value) => {
    setAnswers(prev => ({ ...prev, [questionId]: value }));
  };
  
  const handleNext = () => {
    if (currentQuestion < QUIZ_QUESTIONS.length - 1) {
      setCurrentQuestion(prev => prev + 1);
    } else {
      calculateResults();
    }
  };
  
  const handlePrev = () => {
    if (currentQuestion > 0) {
      setCurrentQuestion(prev => prev - 1);
    }
  };
  
  const calculateResults = async () => {
    // Calculate scores by category
    const scores = {
      focus: 0,
      execution: 0,
      accountability: 0,
      transparency: 0
    };
    
    QUIZ_QUESTIONS.forEach(q => {
      const answer = answers[q.id] || 0;
      scores[q.category] += answer;
    });
    
    const profileResult = getProfileType(scores);
    setProfile(profileResult);
    setShowResults(true);
    
    // Save to backend
    if (token) {
      setSaving(true);
      try {
        await fetch(`${API_URL}/api/assessment/save`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            answers,
            scores,
            profile_type: profileResult.name,
            completed_at: new Date().toISOString()
          })
        });
      } catch (err) {
        console.error('Failed to save assessment:', err);
      } finally {
        setSaving(false);
      }
    }
  };
  
  const resetQuiz = () => {
    setCurrentQuestion(0);
    setAnswers({});
    setShowResults(false);
    setProfile(null);
  };
  
  const question = QUIZ_QUESTIONS[currentQuestion];
  const progress = ((currentQuestion + 1) / QUIZ_QUESTIONS.length) * 100;
  const canProceed = answers[question?.id] !== undefined;
  // Profile colors may be CSS custom properties, so appending a hex alpha
  // suffix (for example, `var(--status-success)15`) is invalid CSS.
  const profileWash = profile
    ? `color-mix(in srgb, ${profile.color} ${isDarkMode ? '22%' : '14%'}, transparent)`
    : undefined;
  
  return (
    <AccessibleDialog
      open={isOpen}
      onOpenChange={(next) => { if (!next) onClose(); }}
      title={showResults ? 'Your assessment results' : 'Focus & Accountability Assessment'}
      description="Complete the seven-question focus and accountability assessment."
      overlayClassName="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm"
      className={`w-full max-w-2xl max-h-[90vh] overflow-hidden rounded-2xl shadow-2xl ${bgColor} border ${borderColor}`}
      testId="assessment-quiz-modal"
    >
          {/* Header */}
          <div className={`px-6 py-4 border-b ${borderColor} flex items-center justify-between`}>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-app-action to-app-action-hover flex items-center justify-center">
                <span className="text-xl">📊</span>
              </div>
              <div>
                <h2 className={`text-lg font-semibold ${textPrimary}`}>
                  {showResults ? 'Your Results' : 'Focus & Accountability Assessment'}
                </h2>
                <p className={`text-sm ${textSecondary}`}>
                  {showResults ? 'Your profile and next steps' : `Question ${currentQuestion + 1} of ${QUIZ_QUESTIONS.length}`}
                </p>
              </div>
            </div>
            <button 
              onClick={onClose} 
              aria-label="Close focus assessment"
              className={`rounded-lg p-2 hover:bg-[var(--section-tint)] dark:hover:bg-neutral-800 ${textSecondary}`}
              data-testid="close-quiz-btn"
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
          
          {/* Progress Bar */}
          {!showResults && (
            <div className="px-6 pt-4">
              <div className="h-2 overflow-hidden rounded-full bg-[var(--section-tint)] dark:bg-neutral-700">
                <motion.div 
                  className="h-full bg-app-action rounded-full"
                  initial={{ width: 0 }}
                  animate={{ width: `${progress}%` }}
                  transition={{ duration: 0.3 }}
                />
              </div>
            </div>
          )}
          
          {/* Content */}
          <div className="p-6 overflow-y-auto max-h-[calc(90vh-180px)]">
            {showResults && profile ? (
              // Results View
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className="space-y-6"
              >
                {/* Profile Card */}
                <div 
                  className={`p-6 rounded-2xl text-center`}
                  style={{ backgroundColor: profileWash, border: `2px solid ${profile.color}` }}
                >
                  <span className="text-5xl mb-4 block">{profile.icon}</span>
                  <h3 className={`text-2xl font-semibold ${textPrimary} mb-2`}>{profile.name}</h3>
                  <p className={`${textSecondary}`}>{profile.description}</p>
                </div>
                
                {/* Recommendations */}
                <div className={`p-5 rounded-xl ${cardBg}`}>
                  <h4 className={`font-semibold mb-3 ${textPrimary}`}>Where to start</h4>
                  <div className="space-y-3">
                    {profile.recommendations.map((rec, i) => (
                      <div key={i} className="flex items-start gap-3">
                        <span className="text-app-action mt-0.5">✓</span>
                        <p className={`text-sm ${textPrimary}`}>{rec}</p>
                      </div>
                    ))}
                  </div>
                </div>
                
                {/* Score Breakdown */}
                <div className={`p-5 rounded-xl ${cardBg}`}>
                  <h4 className={`font-semibold mb-4 ${textPrimary}`}>Your Scores</h4>
                  <div className="grid grid-cols-2 gap-4">
                    {['focus', 'execution', 'accountability', 'transparency'].map(category => {
                      const categoryQuestions = QUIZ_QUESTIONS.filter(q => q.category === category);
                      const score = categoryQuestions.reduce((acc, q) => acc + (answers[q.id] || 0), 0);
                      const max = categoryQuestions.length * 5;
                      const pct = Math.round((score / max) * 100);
                      
                      return (
                        <div key={category}>
                          <div className="flex justify-between mb-1">
                            <span className={`text-sm capitalize ${textSecondary}`}>{category}</span>
                            <span className={`text-sm font-medium ${textPrimary}`}>{pct}%</span>
                          </div>
                          <div className="h-2 overflow-hidden rounded-full bg-[var(--section-tint)] dark:bg-neutral-700">
                            <div 
                              className="h-full rounded-full transition-all"
                              style={{ width: `${pct}%`, backgroundColor: profile.color }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
                
                {saving && (
                  <p className={`text-sm text-center ${textSecondary}`}>Saving your results...</p>
                )}
                
                {/* Actions */}
                <div className="flex gap-3">
                  <button
                    onClick={resetQuiz}
                    className={`flex-1 rounded-xl border px-4 py-3 font-medium transition-colors hover:bg-[var(--section-tint)] dark:hover:bg-neutral-800 ${borderColor} ${textPrimary}`}
                  >
                    Retake Quiz
                  </button>
                  <button
                    onClick={() => {
                      onComplete?.(profile);
                      onClose();
                    }}
                    className="flex-1 py-3 px-4 rounded-xl font-medium bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover transition-colors"
                    data-testid="continue-to-app-btn"
                  >
                    Continue to App
                  </button>
                </div>
              </motion.div>
            ) : (
              // Question View
              <motion.div
                key={currentQuestion}
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                className="space-y-6"
              >
                <h3 className={`text-xl font-semibold ${textPrimary}`}>
                  {question?.question}
                </h3>
                
                <div className="space-y-3">
                  {question?.options.map((option) => (
                    <button
                      key={option.value}
                      onClick={() => handleAnswer(question.id, option.value)}
                      className={`w-full p-4 rounded-xl text-left transition-all border-2 ${
                        answers[question.id] === option.value
                          ? 'border-app-action bg-app-action/10'
                          : `${borderColor} hover:border-app-action/50 ${cardBg}`
                      }`}
                      data-testid={`option-${option.value}`}
                    >
                      <span className={`text-sm ${textPrimary}`}>{option.label}</span>
                    </button>
                  ))}
                </div>
              </motion.div>
            )}
          </div>
          
          {/* Footer */}
          {!showResults && (
            <div className={`px-6 py-4 border-t ${borderColor} flex justify-between`}>
              <button
                onClick={handlePrev}
                disabled={currentQuestion === 0}
                className={`px-6 py-2 rounded-xl font-medium transition-colors ${
                  currentQuestion === 0
                    ? 'opacity-50 cursor-not-allowed'
                    : `border ${borderColor} ${textPrimary} hover:bg-[var(--section-tint)] dark:hover:bg-neutral-800`
                }`}
              >
                Previous
              </button>
              <button
                onClick={handleNext}
                disabled={!canProceed}
                className={`px-6 py-2 rounded-xl font-medium transition-colors ${
                  canProceed
                    ? 'bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover'
                    : 'bg-[var(--border-light)] text-[var(--text-light)] cursor-not-allowed'
                }`}
                data-testid="next-question-btn"
              >
                {currentQuestion === QUIZ_QUESTIONS.length - 1 ? 'See Results' : 'Next'}
              </button>
            </div>
          )}
    </AccessibleDialog>
  );
};

export default AssessmentQuiz;
