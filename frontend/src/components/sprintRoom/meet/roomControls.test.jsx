import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { RoomCurrentCommitment } from './RoomCurrentCommitment';
import { YourPeopleRow } from '../../today/YourPeopleRow';
import { RoomInviteButton } from '../RoomInviteButton';
import { waitUntil } from '../../today/testDom';
jest.mock('@/lib/toast', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
let host, root;
beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div'); document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });
const show = async (element) => act(async () => root.render(element));
const button = (name) => [...host.querySelectorAll('button')].find(b => b.textContent.trim() === name);
const click = async (node) => act(async () => node.click());

test('current work updates immediately and has Done, Next and a task picker', async () => {
  const done = jest.fn(), next = jest.fn(), choose = jest.fn();
  await show(<RoomCurrentCommitment task={{ id: 'a', title: 'Call clients' }}
    onDone={done} onNext={next} onTitleClick={choose} />);
  await click(button('Done')); await click(button('Next'));
  await click(host.querySelector('[aria-label^="Choose a Commitment"]'));
  expect(done).toHaveBeenCalledTimes(1); expect(next).toHaveBeenCalledTimes(1); expect(choose).toHaveBeenCalledTimes(1);
  await show(<RoomCurrentCommitment task={{ id: 'b', title: 'Prepare the CMA' }} label="Up next" />);
  expect(host.querySelector('[data-testid="room-current-commitment-title"]').textContent).toBe('Prepare the CMA');
  expect(host.textContent).toContain('Up next');
  expect(host.querySelector('input')).toBeNull();
});

test('only the empty state offers input, preserving its draft until a save is acknowledged', async () => {
  const create = jest.fn();
  await show(<RoomCurrentCommitment empty draftValue="Review the listing" onCreate={create} />);
  const input = host.querySelector('input');
  expect(input.placeholder).toBe("What's next? Type a task and press Enter");
  await act(async () => input.closest('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  expect(create).toHaveBeenCalledWith('Review the listing');
  expect(input.value).toBe('Review the listing');
});

test('people are limited to eight, show favorite/live labels and offer Sprint and Message', async () => {
  const sprint = jest.fn(), message = jest.fn();
  const people = Array.from({ length: 10 }, (_, i) => ({
    user_id: `p${i}`, name: `Agent ${i}`, is_favorite: i === 0, is_sprinting: i === 0,
  }));
  await show(<YourPeopleRow people={people} onSprint={sprint} onMessage={message} />);
  expect(host.querySelectorAll('[aria-haspopup="menu"]').length).toBe(8);
  const trigger = host.querySelector('[data-testid="your-person-p0"]');
  expect(trigger.getAttribute('aria-label')).toMatch(/Favorite.*Sprinting now/);
  await click(trigger); await click(button('Sprint with them'));
  expect(sprint).toHaveBeenCalledWith(people[0]);
  await click(trigger); await click(button('Message'));
  expect(message).toHaveBeenCalledWith(people[0]);
});

test('empty people has Invite and Escape closes the member menu with focus restored', async () => {
  const invite = jest.fn();
  await show(<YourPeopleRow onInvite={invite} />);
  expect(host.textContent).toContain('People you sprint with show up here');
  await click(button('Invite'));
  expect(invite).toHaveBeenCalledTimes(1);
  await show(<YourPeopleRow people={[{ user_id: 'a', name: 'Agent' }]} />);
  const trigger = host.querySelector('[data-testid="your-person-a"]');
  await click(trigger);
  await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  expect(document.activeElement).toBe(trigger);
  expect(host.querySelector('[role="menu"]')).toBeNull();
});

test('preview invites explain organization access and Escape restores trigger focus', async () => {
  Object.defineProperty(navigator, 'clipboard', { configurable: true,
    value: { writeText: jest.fn().mockResolvedValue(undefined) } });
  await show(<RoomInviteButton preview requiresSignIn roomTitle="Fulton Grace Focus"
    inviteUrl="https://fultongrace.upsprint.io/home?room=fulton-grace" />);
  const trigger = host.querySelector('button');
  trigger.focus();
  await click(trigger);
  expect(host.querySelector('[role="dialog"]').textContent).toContain('Sign in with an account that has access to Fulton Grace Focus.');
  expect(host.querySelector('[role="dialog"]').textContent).not.toMatch(/no signup required/);
  await act(async () => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  await waitUntil(() => expect(document.activeElement).toBe(trigger));
  expect(host.querySelector('[role="dialog"]')).toBeNull();
});
