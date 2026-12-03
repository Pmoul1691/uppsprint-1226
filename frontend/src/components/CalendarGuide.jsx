import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import PopupCloseButton from './PopupCloseButton';

const CalendarGuide = ({ isDarkMode, onClose }) => {
  const cardBg = isDarkMode ? 'bg-[#202124]' : 'bg-[var(--surface)]';
  const textPrimary = isDarkMode ? 'text-white' : 'text-[var(--ink)]';
  const textSecondary = isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]';
  const borderColor = isDarkMode ? 'border-neutral-800' : 'border-[var(--border-light)]';
  
  const categories = [
    { name: "Revenue", keyword: "#revenue", example: "Sales call, client work, deals" },
    { name: "Creative", keyword: "#creative", example: "Strategy, planning, deep thinking" },
    { name: "Relationship", keyword: "#relationship", example: "Meetings, 1:1s, networking" },
    { name: "Admin", keyword: "#admin", example: "Email, paperwork, reports" },
    { name: "Development", keyword: "#development", example: "Learning, training, courses" },
    { name: "Personal", keyword: "#personal", example: "Doctor, gym, family" },
  ];
  
  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4"
        onClick={onClose}
      >
        <motion.div
          initial={{ scale: 0.95, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          exit={{ scale: 0.95, opacity: 0 }}
          className={`relative w-full max-w-md ${cardBg} rounded-2xl shadow-2xl overflow-hidden`}
          onClick={(e) => e.stopPropagation()}
        >
          <PopupCloseButton onClose={onClose} label="Close calendar guide" />
          {/* Header */}
          <div className={`p-5 pr-16 border-b ${borderColor}`}>
            <h2 className={`text-lg font-bold ${textPrimary}`}>How to Categorize Events</h2>
            <p className={`text-sm ${textSecondary} mt-1`}>
              Add one of these tags to your calendar event's description field
            </p>
          </div>
          
          {/* Content */}
          <div className="p-5">
            {/* Simple instruction */}
            <div className={`mb-5 p-4 rounded-lg ${isDarkMode ? 'bg-neutral-800' : 'bg-[var(--section-tint)]'}`}>
              <p className={`text-sm ${textPrimary} font-medium mb-2`}>
                In Google Calendar, click "Add description" and type:
              </p>
              <code className="text-app-action text-lg font-mono">#category</code>
            </div>
            
            {/* Category list */}
            <div className="space-y-3">
              {categories.map((cat) => (
                <div key={cat.name} className="flex items-center justify-between">
                  <div>
                    <code className="text-app-action font-mono text-sm">{cat.keyword}</code>
                    <p className={`text-xs ${textSecondary}`}>{cat.example}</p>
                  </div>
                  <span className={`text-sm ${textPrimary}`}>{cat.name}</span>
                </div>
              ))}
            </div>
            
            {/* Example */}
            <div className={`mt-5 p-4 rounded-lg border ${borderColor}`}>
              <p className={`text-xs ${textSecondary} uppercase mb-2`}>Example</p>
              <p className={`text-sm ${textPrimary}`}>
                Event: <strong>"Call with John"</strong>
              </p>
              <p className={`text-sm ${textSecondary} mt-1`}>
                Description: <code className="text-app-action">#revenue</code> Discuss Q4 contract
              </p>
            </div>
          </div>
          
          {/* Footer */}
          <div className={`p-4 border-t ${borderColor}`}>
            <button
              onClick={onClose}
              className="w-full py-3 bg-app-action text-[var(--app-on-action)] font-medium rounded-lg hover:bg-app-action-hover transition-colors"
            >
              Got it
            </button>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
};

export default CalendarGuide;
