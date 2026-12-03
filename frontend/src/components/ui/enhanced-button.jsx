// /app/frontend/src/components/ui/enhanced-button.jsx
/**
 * Enhanced Button Component for Upsprint
 * Provides consistent hover states and micro-animations
 */

import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';

export const EnhancedButton = ({
  children,
  onClick,
  variant = 'primary', // 'primary', 'secondary', 'ghost', 'danger', 'action'
  size = 'md', // 'sm', 'md', 'lg'
  disabled = false,
  loading = false,
  fullWidth = false,
  icon,
  iconPosition = 'left',
  className = '',
  isDarkMode = true,
  ...props
}) => {
  const shouldReduceMotion = useReducedMotion();
  const baseClasses = 'inline-flex items-center justify-center font-medium transition-all duration-200 rounded-full focus:outline-none focus:ring-2 focus:ring-offset-2';
  
  const sizeClasses = {
    sm: 'px-4 py-2 text-sm gap-1.5',
    md: 'px-6 py-2.5 text-sm gap-2',
    lg: 'px-8 py-3 text-base gap-2.5'
  };
  
  const variantClasses = {
    primary: `bg-app-action bg-gradient-to-b from-white/[0.15] to-black/[0.08] text-[var(--app-on-action)] hover:bg-app-action-hover focus:ring-app-action shadow-lg shadow-app-action/25 ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`,
    secondary: isDarkMode 
      ? `bg-[#292a2d] text-[#9AA0A6] hover:bg-[#3c4043] focus:ring-app-action ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`
      : `bg-[var(--section-tint)] text-[var(--text-secondary)] hover:bg-[var(--border-light)] focus:ring-app-action ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`,
    ghost: isDarkMode
      ? `text-[#9AA0A6] hover:bg-[#292a2d] focus:ring-app-action ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`
      : `text-[var(--text-secondary)] hover:bg-[var(--section-tint)] focus:ring-app-action ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`,
    danger: `bg-red-600 bg-gradient-to-b from-white/[0.15] to-black/[0.08] text-white hover:bg-red-700 focus:ring-red-500 shadow-lg shadow-red-600/25 ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`,
    action: `bg-app-action bg-gradient-to-b from-white/[0.15] to-black/[0.08] text-[var(--app-on-action)] hover:bg-app-action-hover focus:ring-app-action shadow-lg shadow-app-action/25 ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`
  };
  const widthClass = fullWidth ? 'w-full' : '';
  
  return (
    <motion.button
      whileHover={disabled || shouldReduceMotion ? {} : { scale: 1.02 }}
      whileTap={disabled || shouldReduceMotion ? {} : { scale: 0.98 }}
      onClick={disabled || loading ? undefined : onClick}
      disabled={disabled || loading}
      className={`${baseClasses} ${sizeClasses[size]} ${variantClasses[variant]} ${widthClass} ${className}`}
      {...props}
    >
      {loading ? (
        <>
          <svg className="animate-spin h-4 w-4" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
          </svg>
          <span>Loading...</span>
        </>
      ) : (
        <>
          {icon && iconPosition === 'left' && <span className="flex-shrink-0">{icon}</span>}
          {children}
          {icon && iconPosition === 'right' && <span className="flex-shrink-0">{icon}</span>}
        </>
      )}
    </motion.button>
  );
};

// Icon button variant
export const IconButton = ({
  icon,
  onClick,
  variant = 'ghost',
  size = 'md',
  disabled = false,
  tooltip,
  isDarkMode = true,
  className = '',
  ...props
}) => {
  const shouldReduceMotion = useReducedMotion();
  const sizeClasses = {
    sm: 'p-1.5',
    md: 'p-2',
    lg: 'p-3'
  };
  
  const iconSizes = {
    sm: 'w-4 h-4',
    md: 'w-5 h-5',
    lg: 'w-6 h-6'
  };
  
  const variantClasses = {
    ghost: isDarkMode
      ? 'text-neutral-400 hover:text-white hover:bg-[#292a2d]'
      : 'text-[var(--text-secondary)] hover:text-[var(--ink)] hover:bg-[var(--section-tint)]',
    primary: 'text-[var(--app-on-action)] bg-app-action hover:bg-app-action-hover',
    action: 'text-[var(--app-on-action)] bg-app-action hover:bg-app-action-hover'
  };
  return (
    <motion.button
      whileHover={disabled || shouldReduceMotion ? {} : { scale: 1.1 }}
      whileTap={disabled || shouldReduceMotion ? {} : { scale: 0.9 }}
      onClick={disabled ? undefined : onClick}
      disabled={disabled}
      title={tooltip}
      className={`rounded-full transition-colors ${sizeClasses[size]} ${variantClasses[variant]} ${disabled ? 'opacity-50 cursor-not-allowed' : ''} ${className}`}
      {...props}
    >
      <span className={iconSizes[size]}>{icon}</span>
    </motion.button>
  );
};

// Button group for related actions
export const ButtonGroup = ({ children, className = '' }) => {
  return (
    <div className={`inline-flex rounded-full overflow-hidden shadow-sm ${className}`}>
      {React.Children.map(children, (child, index) => {
        if (!React.isValidElement(child)) return child;
        return React.cloneElement(child, {
          className: `${child.props.className || ''} rounded-none first:rounded-l-full last:rounded-r-full border-r border-white/10 last:border-r-0`
        });
      })}
    </div>
  );
};

export default EnhancedButton;
