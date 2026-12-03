import { deferWithUndo } from './undoableAction';
import { toast } from './toast';

jest.mock('./toast', () => ({ toast: { warning: jest.fn(() => 'toast-1'), dismiss: jest.fn() } }));

describe('deferWithUndo', () => {
  beforeEach(() => { jest.useFakeTimers(); toast.warning.mockReset().mockReturnValue('toast-1'); toast.dismiss.mockReset(); });
  afterEach(() => jest.useRealTimers());

  it('proceeds when the undo window ends', async () => {
    const result = deferWithUndo('Removed', { delayMs: 1000 });
    expect(toast.warning).toHaveBeenCalledWith('Removed', expect.objectContaining({ action: expect.objectContaining({ label: 'Undo' }) }));
    jest.advanceTimersByTime(1000);
    await expect(result).resolves.toBe(true);
    expect(toast.dismiss).toHaveBeenCalledWith('toast-1');
  });

  it('cancels when Undo is clicked', async () => {
    const result = deferWithUndo('Removed', { delayMs: 1000 });
    toast.warning.mock.calls[0][1].action.onClick();
    jest.advanceTimersByTime(1000);
    await expect(result).resolves.toBe(false);
  });

  it('proceeds immediately when the page is closed', async () => {
    const result = deferWithUndo('Removed', { delayMs: 60000 });
    window.dispatchEvent(new Event('pagehide'));
    await expect(result).resolves.toBe(true);
  });
});
