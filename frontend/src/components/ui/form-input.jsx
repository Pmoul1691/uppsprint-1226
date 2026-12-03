// /app/frontend/src/components/ui/form-input.jsx
/**
 * Enhanced Form Input Components for Upsprint
 * Provides inline validation and consistent styling
 */

import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

export const FormInput = ({
  label,
  type = 'text',
  value,
  onChange,
  placeholder,
  error,
  helperText,
  required = false,
  disabled = false,
  isDarkMode = true,
  icon,
  className = '',
  ...props
}) => {
  const [focused, setFocused] = useState(false);
  
  const cardBg = isDarkMode ? 'bg-[#202124]' : 'bg-[var(--surface)]';
  const textPrimary = isDarkMode ? 'text-white' : 'text-neutral-900';
  const textSecondary = isDarkMode ? 'text-neutral-400' : 'text-neutral-500';
  const borderColor = error 
    ? 'border-red-500' 
    : focused 
      ? 'border-app-action' 
      : (isDarkMode ? 'border-neutral-700' : 'border-neutral-300');
  
  return (
    <div className={`space-y-1.5 ${className}`}>
      {label && (
        <label className={`block text-sm font-medium ${textSecondary}`}>
          {label}
          {required && <span className="text-red-500 ml-1">*</span>}
        </label>
      )}
      
      <div className="relative">
        {icon && (
          <div className={`absolute left-3 top-1/2 -translate-y-1/2 ${textSecondary}`}>
            {icon}
          </div>
        )}
        
        <input
          type={type}
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          disabled={disabled}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          className={`w-full px-4 py-3 rounded-xl border-2 transition-colors ${borderColor} ${cardBg} ${textPrimary} ${
            icon ? 'pl-10' : ''
          } ${disabled ? 'opacity-50 cursor-not-allowed' : ''} focus:outline-none`}
          {...props}
        />
        
        {/* Focus ring animation */}
        <AnimatePresence>
          {focused && !error && (
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="absolute inset-0 rounded-xl ring-2 ring-app-action/20 pointer-events-none"
            />
          )}
        </AnimatePresence>
      </div>
      
      {/* Error or helper text */}
      <AnimatePresence>
        {(error || helperText) && (
          <motion.p
            initial={{ opacity: 0, y: -5 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -5 }}
            className={`text-xs ${error ? 'text-red-500' : textSecondary}`}
          >
            {error || helperText}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
};

export const FormTextarea = ({
  label,
  value,
  onChange,
  placeholder,
  error,
  helperText,
  required = false,
  disabled = false,
  isDarkMode = true,
  rows = 3,
  maxLength,
  className = '',
  ...props
}) => {
  const [focused, setFocused] = useState(false);
  
  const cardBg = isDarkMode ? 'bg-[#202124]' : 'bg-[var(--surface)]';
  const textPrimary = isDarkMode ? 'text-white' : 'text-neutral-900';
  const textSecondary = isDarkMode ? 'text-neutral-400' : 'text-neutral-500';
  const borderColor = error 
    ? 'border-red-500' 
    : focused 
      ? 'border-app-action' 
      : (isDarkMode ? 'border-neutral-700' : 'border-neutral-300');
  
  return (
    <div className={`space-y-1.5 ${className}`}>
      {label && (
        <label className={`block text-sm font-medium ${textSecondary}`}>
          {label}
          {required && <span className="text-red-500 ml-1">*</span>}
        </label>
      )}
      
      <div className="relative">
        <textarea
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          disabled={disabled}
          rows={rows}
          maxLength={maxLength}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          className={`w-full px-4 py-3 rounded-xl border-2 transition-colors resize-none ${borderColor} ${cardBg} ${textPrimary} ${
            disabled ? 'opacity-50 cursor-not-allowed' : ''
          } focus:outline-none`}
          {...props}
        />
        
        {maxLength && (
          <span className={`absolute bottom-2 right-3 text-xs ${textSecondary}`}>
            {value?.length || 0}/{maxLength}
          </span>
        )}
      </div>
      
      <AnimatePresence>
        {(error || helperText) && (
          <motion.p
            initial={{ opacity: 0, y: -5 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -5 }}
            className={`text-xs ${error ? 'text-red-500' : textSecondary}`}
          >
            {error || helperText}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
};

export const FormSelect = ({
  label,
  value,
  onChange,
  options, // [{ value, label }]
  error,
  helperText,
  required = false,
  disabled = false,
  isDarkMode = true,
  placeholder,
  className = '',
  ...props
}) => {
  const [focused, setFocused] = useState(false);
  
  const cardBg = isDarkMode ? 'bg-[#202124]' : 'bg-[var(--surface)]';
  const textPrimary = isDarkMode ? 'text-white' : 'text-neutral-900';
  const textSecondary = isDarkMode ? 'text-neutral-400' : 'text-neutral-500';
  const borderColor = error 
    ? 'border-red-500' 
    : focused 
      ? 'border-app-action' 
      : (isDarkMode ? 'border-neutral-700' : 'border-neutral-300');
  
  return (
    <div className={`space-y-1.5 ${className}`}>
      {label && (
        <label className={`block text-sm font-medium ${textSecondary}`}>
          {label}
          {required && <span className="text-red-500 ml-1">*</span>}
        </label>
      )}
      
      <select
        value={value}
        onChange={onChange}
        disabled={disabled}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        className={`w-full px-4 py-3 rounded-xl border-2 transition-colors ${borderColor} ${cardBg} ${textPrimary} ${
          disabled ? 'opacity-50 cursor-not-allowed' : ''
        } focus:outline-none appearance-none cursor-pointer`}
        style={{
          backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 24 24' stroke='%239ca3af'%3E%3Cpath stroke-linecap='round' stroke-linejoin='round' stroke-width='2' d='M19 9l-7 7-7-7'%3E%3C/path%3E%3C/svg%3E")`,
          backgroundRepeat: 'no-repeat',
          backgroundPosition: 'right 12px center',
          backgroundSize: '20px',
          paddingRight: '40px'
        }}
        {...props}
      >
        {placeholder && (
          <option value="" disabled>{placeholder}</option>
        )}
        {options.map(opt => (
          <option key={opt.value} value={opt.value}>{opt.label}</option>
        ))}
      </select>
      
      <AnimatePresence>
        {(error || helperText) && (
          <motion.p
            initial={{ opacity: 0, y: -5 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -5 }}
            className={`text-xs ${error ? 'text-red-500' : textSecondary}`}
          >
            {error || helperText}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
};

// Validation helpers
export const validators = {
  required: (value) => !value?.trim() ? 'This field is required' : null,
  email: (value) => {
    if (!value) return null;
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return !emailRegex.test(value) ? 'Please enter a valid email' : null;
  },
  minLength: (min) => (value) => {
    if (!value) return null;
    return value.length < min ? `Must be at least ${min} characters` : null;
  },
  maxLength: (max) => (value) => {
    if (!value) return null;
    return value.length > max ? `Must be no more than ${max} characters` : null;
  },
  pattern: (regex, message) => (value) => {
    if (!value) return null;
    return !regex.test(value) ? message : null;
  }
};

// Hook for form validation
export const useFormValidation = (initialValues, validationRules) => {
  const [values, setValues] = useState(initialValues);
  const [errors, setErrors] = useState({});
  const [touched, setTouched] = useState({});
  
  const setValue = (field, value) => {
    setValues(prev => ({ ...prev, [field]: value }));
    
    // Validate on change if field was touched
    if (touched[field] && validationRules[field]) {
      const error = validationRules[field](value);
      setErrors(prev => ({ ...prev, [field]: error }));
    }
  };
  
  const setFieldTouched = (field) => {
    setTouched(prev => ({ ...prev, [field]: true }));
    
    // Validate on blur
    if (validationRules[field]) {
      const error = validationRules[field](values[field]);
      setErrors(prev => ({ ...prev, [field]: error }));
    }
  };
  
  const validateAll = () => {
    const newErrors = {};
    let isValid = true;
    
    Object.keys(validationRules).forEach(field => {
      const error = validationRules[field](values[field]);
      if (error) {
        newErrors[field] = error;
        isValid = false;
      }
    });
    
    setErrors(newErrors);
    setTouched(Object.keys(validationRules).reduce((acc, key) => ({ ...acc, [key]: true }), {}));
    
    return isValid;
  };
  
  const reset = () => {
    setValues(initialValues);
    setErrors({});
    setTouched({});
  };
  
  return {
    values,
    errors,
    touched,
    setValue,
    setFieldTouched,
    validateAll,
    reset,
    isValid: Object.keys(errors).length === 0
  };
};

export default FormInput;
