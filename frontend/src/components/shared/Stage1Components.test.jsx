import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { CommitmentRow, DayStrip, EmptyState, InlineError, LeaderTable, ResultsSummary, StatusPill } from './Stage1Components';

test('leader tables retain native row and cell structure in the instrumented preview', () => {
  const host = document.createElement('div');
  const markup = renderToStaticMarkup(<LeaderTable
    columns={[{ key: 'name', label: 'Member' }]}
    rows={[{ name: 'Synthetic member' }]}
  />);
  expect(markup).not.toMatch(/<(?:thead|tbody|tr)[^>]*>\s*<span/);
  host.innerHTML = markup;
  expect(host.querySelector('thead > tr > th')?.textContent).toBe('Member');
  expect(host.querySelector('tbody > tr > td')?.textContent).toBe('Synthetic member');
  expect(host.querySelector('tbody > span')).toBeNull();
  expect(host.querySelector('tr > span')).toBeNull();
});

test('an inline error pairs readable words with an accessible alert and decorative icon', () => {
  const markup = renderToStaticMarkup(<InlineError>Could not save. Try again.</InlineError>);
  expect(markup).toContain('role="alert"');
  expect(markup).toContain('Could not save. Try again.');
  expect(markup).toContain('aria-hidden="true"');
  expect(markup).toContain('stroke-width="1.5"');
});

describe('shared Stage 1 building blocks', () => {
  let host;
  let root;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
  });

  test('row details sit below the title instead of taking its horizontal space', async () => {
    await act(async () => root.render(
      <CommitmentRow title="Prepare the proposal">
        <p data-testid="row-detail">Active in this Sprint.</p>
      </CommitmentRow>,
    ));
    const title = host.querySelector('p');
    const detail = host.querySelector('[data-testid="row-detail"]');
    expect(title.parentElement.contains(detail)).toBe(true);
    expect(title.compareDocumentPosition(detail) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  test('day strip exposes planned and active sprint states and invokes selection', async () => {
    const onSelect = jest.fn();
    await act(async () => root.render(
      <DayStrip count={3} completed={1} active={2} selected={3} onSelect={onSelect} testIdPrefix="plan-sprint" />,
    ));

    expect(host.querySelector('[data-testid="plan-sprint-1"]').getAttribute('aria-label')).toContain('done');
    expect(host.querySelector('[data-testid="plan-sprint-2"]').getAttribute('aria-current')).toBe('step');
    expect(host.querySelector('[data-testid="plan-sprint-3"]').getAttribute('aria-pressed')).toBe('true');
    expect(host.querySelector('[data-testid="plan-sprint-3"]').className).toContain('w-12');
    await act(async () => host.querySelector('[data-testid="plan-sprint-3"]').click());
    expect(onSelect).toHaveBeenCalledWith(3);
  });

  test('day strip does not invent a planned Sprint or hide overflow counts', async () => {
    await act(async () => root.render(<DayStrip count={0} />));
    expect(host.querySelectorAll('button')).toHaveLength(0);
    await act(async () => root.render(<DayStrip count={11} completed={11} />));
    expect(host.querySelectorAll('button')).toHaveLength(8);
    expect(host.querySelector('[aria-label="3 more Sprints"]')).not.toBeNull();
  });

  test('commitment row provides a native labeled checkbox and status meaning', async () => {
    const onToggle = jest.fn();
    await act(async () => root.render(
      <><CommitmentRow title="Prepare the proposal" completed={false} onToggle={onToggle} checkboxTestId="commitment-done" />
        <StatusPill tone="recovery">Recovering</StatusPill><EmptyState title="Choose a Commitment" /></>,
    ));

    const checkbox = host.querySelector('[data-testid="commitment-done"]');
    expect(checkbox.type).toBe('checkbox');
    expect(checkbox.getAttribute('aria-label')).toBe('Prepare the proposal');
    expect(checkbox.className).toContain('h-6');
    expect(checkbox.parentElement.className).toContain('h-11');
    expect(checkbox.parentElement.className).toContain('w-11');
    expect(host.textContent).toContain('Recovering');
    expect(host.textContent).toContain('Choose a Commitment');
    await act(async () => checkbox.click());
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  test('results summary uses real completed and planned counts with a day strip', async () => {
    await act(async () => root.render(
      <ResultsSummary completedCount={2} plannedCount={3} skipped={[3]} />,
    ));
    expect(host.textContent).toContain('2 of 3 Sprints');
    expect(host.querySelector('[data-testid="results-sprint-1"]')).toBeTruthy();
    expect(host.querySelector('[data-testid="results-sprint-3"]').getAttribute('aria-label')).toContain('skipped');
  });

  test('results preserve completions beyond plan and show completed work with no target', async () => {
    await act(async () => root.render(<ResultsSummary completedCount={3} plannedCount={2} />));
    expect(host.textContent).toContain('3 of 2 Sprints');
    await act(async () => root.render(<ResultsSummary completedCount={2} plannedCount={0} />));
    expect(host.textContent).toContain('2 Sprints completed');
    expect(host.textContent).not.toContain('No Sprints planned');
  });
});
