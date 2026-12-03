import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import PopupCloseButton from './PopupCloseButton';
import MethodExplainerModal from './onboarding/MethodExplainerModal';
import CalendarGuide from './CalendarGuide';
import ContextSwitchWarning from './ContextSwitchWarning';
import SprintSetupModal from './SprintSetupModal';
import TimezoneSelector from './TimezoneSelector';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
jest.mock('./ProFeatureGate', () => () => null);

global.IS_REACT_ACT_ENVIRONMENT = true;
let node, root;
beforeEach(() => {
  node = document.createElement('div');
  document.body.appendChild(node);
  root = createRoot(node);
});
afterEach(async () => {
  await act(async () => root.unmount());
  node.remove();
});

test('close is accessible, touch-friendly and never submits or clicks the backdrop', async () => {
  const close = jest.fn(), submit = jest.fn(), backdrop = jest.fn();
  await act(async () => root.render(
    <div onClick={backdrop}>
      <form onSubmit={submit}>
        <input required aria-label="Required field" />
        <PopupCloseButton onClose={close} />
      </form>
    </div>,
  ));
  const button = node.querySelector('button[aria-label="Close popup"]');
  expect(button.type).toBe('button');
  expect(button.className).toContain('right-3');
  expect(button.className).toContain('top-3');
  expect(button.className).toContain('min-h-11');
  await act(async () => button.click());
  expect(close).toHaveBeenCalledTimes(1);
  expect(submit).not.toHaveBeenCalled();
  expect(backdrop).not.toHaveBeenCalled();
});

test.each([
  ['Method explanation', MethodExplainerModal, { isOpen: true }, 'Close Method explanation'],
  ['calendar guide', CalendarGuide, {}, 'Close calendar guide'],
  ['Sprint setup', SprintSetupModal, { isOpen: true, task: { id: 'one', title: 'Call past clients' } }, 'Close Sprint setup'],
  ['timezone selection', TimezoneSelector, { isModal: true, currentTimezone: 'America/Chicago' }, 'Close timezone selection'],
])('%s can close without proceeding', async (_name, Component, props, label) => {
  const onClose = jest.fn(), onStart = jest.fn();
  await act(async () => root.render(<Component {...props} onClose={onClose} onStart={onStart} onTimezoneChange={onStart} />));
  await act(async () => node.querySelector(`button[aria-label="${label}"]`).click());
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onStart).not.toHaveBeenCalled();
});

test('closing a focus warning cancels the switch, not the running Sprint', async () => {
  const onCancel = jest.fn(), onProceed = jest.fn();
  await act(async () => root.render(
    <ContextSwitchWarning isOpen switchData={{ estimated_refocus_minutes: 5 }} onCancel={onCancel} onProceed={onProceed} />,
  ));
  await act(async () => node.querySelector('button[aria-label="Close focus warning"]').click());
  expect(onCancel).toHaveBeenCalledTimes(1);
  expect(onProceed).not.toHaveBeenCalled();
});

test('the shared popup close dismisses its content without submitting its enclosing form', async () => {
  global.ResizeObserver ||= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  const onSubmit = jest.fn(), onChange = jest.fn();
  await act(async () => root.render(
    <form onSubmit={onSubmit}>
      <Popover defaultOpen onOpenChange={onChange}>
        <PopoverTrigger type="button">Choose a date</PopoverTrigger>
        <PopoverContent><p>Calendar choices</p></PopoverContent>
      </Popover>
    </form>,
  ));
  const close = document.querySelector('button[aria-label="Close popup"]');
  expect(close).toBeTruthy();
  await act(async () => close.click());
  expect(onChange).toHaveBeenCalledWith(false);
  expect(document.body.textContent).not.toContain('Calendar choices');
  expect(onSubmit).not.toHaveBeenCalled();
});
