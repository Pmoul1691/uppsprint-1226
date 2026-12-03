import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import FocusPriceInterestPrompt from './FocusPriceInterestPrompt';

global.IS_REACT_ACT_ENVIRONMENT = true;

let node;
let root;

beforeEach(async () => {
  node = document.createElement('div');
  document.body.appendChild(node);
  root = createRoot(node);
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  node.remove();
});

test('asks the daily price question and records Yes without initiating checkout', async () => {
  const onAnswer = jest.fn().mockResolvedValue(undefined);
  await act(async () => { root.render(<FocusPriceInterestPrompt onAnswer={onAnswer} />); });
  expect(node.querySelector('[role="dialog"][aria-modal="true"]')).toBeTruthy();
  expect(node.textContent).toContain('Just out of curiosity... Would you pay $0.95 per day to reclaim your ability to focus on a daily basis?');
  expect(node.textContent).toContain("won't change your plan or start a payment");
  await act(async () => { [...node.querySelectorAll('button')].find(button => button.textContent.trim() === 'Yes, I would').click(); });
  expect(onAnswer).toHaveBeenCalledWith('yes');
});

test('keeps the question open if saving fails and lets a member skip it', async () => {
  const onAnswer = jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(undefined);
  await act(async () => { root.render(<FocusPriceInterestPrompt onAnswer={onAnswer} />); });
  await act(async () => { [...node.querySelectorAll('button')].find(button => button.textContent.trim() === 'Yes, I would').click(); });
  expect(node.querySelector('[role="alert"]').textContent).toContain("couldn't save");
  await act(async () => { [...node.querySelectorAll('button')].at(-1).click(); });
  expect(onAnswer).toHaveBeenLastCalledWith('not_now');
});

test('the top-right close immediately dismisses without answering or waiting for a save', async () => {
  const onAnswer = jest.fn(() => new Promise(() => {}));
  const onDismiss = jest.fn();
  await act(async () => root.render(<FocusPriceInterestPrompt onAnswer={onAnswer} onDismiss={onDismiss} />));
  const close = node.querySelector('button[aria-label="Close price question"]');
  expect(close.type).toBe('button');
  await act(async () => close.click());
  expect(onDismiss).toHaveBeenCalledTimes(1);
  expect(onAnswer).not.toHaveBeenCalled();
});