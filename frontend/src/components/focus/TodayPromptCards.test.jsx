import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { PromptQueueProvider } from '@/context/PromptQueueContext';
import TodayPromptCards from './TodayPromptCards';

jest.mock('@/context/TimerContext', () => ({ useTimer: () => ({ activeTask: null }) }));
jest.mock('@/contexts/SprintRoomContext', () => ({ useSprintRoom: () => ({ step: 'inactive', externalSession: null }) }));
jest.mock('@/components/onboarding/FocusPriceInterestPrompt', () => ({ __esModule: true,
  default: ({ variant, onDismiss }) => <div data-testid="price" data-variant={variant}><button onClick={onDismiss}>close</button></div> }));
jest.mock('@/components/onboarding/SmsOnboardingStep', () => ({ __esModule: true,
  default: ({ variant }) => <div data-testid="sms" data-variant={variant} /> }));

global.IS_REACT_ACT_ENVIRONMENT = true;
let root; let container;
beforeEach(() => { localStorage.clear(); container = document.createElement('div'); root = createRoot(container); });
afterEach(async () => { await act(async () => root.unmount()); });

const flush = async () => { for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 0)); };
const ui = (props) => (
  <PromptQueueProvider enabled userId="u1">
    <TodayPromptCards ready apiUrl="" smsConfig={{ eligible: true }} priceWanted onPriceAnswer={jest.fn()} {...props} />
  </PromptQueueProvider>
);

test('first-run, price and text cards show one at a time as inline cards', async () => {
  const onPriceDismiss = jest.fn();
  await act(async () => { root.render(ui({ firstRunWanted: true, onPriceDismiss })); await flush(); });
  expect(container.querySelector('[data-testid="today-first-run-card"]')).not.toBeNull();
  expect(container.querySelector('[data-testid="price"]')).toBeNull();
  await act(async () => { container.querySelector('[data-testid="today-first-run-got-it"]').click(); await flush(); });
  expect(container.querySelector('[data-testid="price"]').dataset.variant).toBe('card');
  expect(container.querySelector('[data-testid="sms"]')).toBeNull();
  await act(async () => { container.querySelector('[data-testid="price"] button').click(); await flush(); });
  expect(onPriceDismiss).toHaveBeenCalled();
  expect(container.querySelector('[data-testid="sms"]').dataset.variant).toBe('card');
});

test('nothing shows until Today is ready', async () => {
  await act(async () => { root.render(ui({ ready: false, firstRunWanted: true })); await flush(); });
  expect(container.querySelector('[data-testid="today-prompt-card"]')).toBeNull();
});
