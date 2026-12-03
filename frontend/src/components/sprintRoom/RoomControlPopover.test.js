import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { RoomControlPopover } from './RoomControlPopover';
import { roomThemeStyle } from './roomTheme';

test('room popovers stay in a narrow viewport and close with Escape or outside click', async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement('div');
  const anchor = document.createElement('button');
  document.body.append(container, anchor);
  const width = window.innerWidth;
  Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true });
  anchor.getBoundingClientRect = () => ({ top: 700, right: 46 });
  const onClose = jest.fn();
  const root = createRoot(container);
  try {
    await act(async () => root.render(
      <RoomControlPopover anchorRef={{ current: anchor }} onClose={onClose} label="Devices" testId="popover">
        Devices
      </RoomControlPopover>,
    ));
    const popup = document.querySelector('[data-testid="popover"]');
    expect(popup.parentElement).toBe(document.body);
    expect(popup.classList.contains('sprint-room-theme')).toBe(true);
    expect(popup.style.getPropertyValue('--room-bg')).toBe(roomThemeStyle()['--room-bg']);
    expect(popup.style.left).toBe('12px');
    expect(parseFloat(popup.style.left) + parseFloat(popup.style.width)).toBeLessThan(390);
    await act(async () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(anchor);
    await act(async () => popup.previousElementSibling.click());
    expect(onClose).toHaveBeenCalledTimes(2);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    anchor.remove();
    Object.defineProperty(window, 'innerWidth', { value: width, configurable: true });
  }
});
