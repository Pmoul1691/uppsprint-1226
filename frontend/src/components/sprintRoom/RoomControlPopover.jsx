import React, { useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import PopupCloseButton from '../PopupCloseButton';
import { roomThemeProps } from "./roomTheme";

// Portal to the page rather than a wrapped toolbar or a filtered stage.
// Clamp to the viewport so controls at either edge work on narrow screens.
export const RoomControlPopover = ({ anchorRef, onClose, width = 288, children, className, testId, label }) => {
  const [position, setPosition] = useState(null);
  useLayoutEffect(() => {
    const positionMenu = () => {
      const anchor = anchorRef.current?.getBoundingClientRect();
      if (!anchor) return;
      const menuWidth = Math.min(width, window.innerWidth - 24);
      setPosition({
        width: menuWidth,
        left: Math.max(12, Math.min(anchor.right - menuWidth, window.innerWidth - menuWidth - 12)),
        bottom: window.innerHeight - anchor.top + 8,
        maxHeight: Math.max(64, anchor.top - 24),
      });
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
        anchorRef.current?.focus();
      }
    };
    positionMenu();
    window.addEventListener('resize', positionMenu);
    window.addEventListener('scroll', positionMenu, true);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('resize', positionMenu);
      window.removeEventListener('scroll', positionMenu, true);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [anchorRef, onClose, width]);
  return createPortal(
    <>
      <div className="fixed inset-0 z-[110]" onClick={onClose} aria-hidden="true" />
      <div
        {...roomThemeProps()}
        role="dialog"
        aria-label={label}
        data-testid={testId}
        className={`sprint-room-theme fixed z-[120] overflow-y-auto pt-14 ${className}`}
        style={{ ...roomThemeProps().style, ...(position || { visibility: 'hidden' }) }}
      >
        <PopupCloseButton onClose={onClose} label={`Close ${label || 'Room controls'}`} className="text-[var(--ink)] hover:bg-[var(--paper)]" />
        {children}
      </div>
    </>,
    document.body,
  );
};
