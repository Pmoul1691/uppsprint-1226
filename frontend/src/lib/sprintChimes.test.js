test('phase sounds are soft, distinct, deduplicated, and safe without audio support', () => {
  jest.isolateModules(() => {
    const notes = [];
    const gains = [];
    const resume = jest.fn(() => Promise.resolve());
    const fake = {
      state: 'running', currentTime: 0, destination: {}, resume,
      createOscillator: () => {
        const oscillator = { frequency: {}, connect: jest.fn(), disconnect: jest.fn(), start: jest.fn(),
          stop: () => notes.push(oscillator.frequency.value) };
        return oscillator;
      },
      createGain: () => ({
        gain: {
          setValueAtTime: jest.fn(),
          linearRampToValueAtTime: level => gains.push(level),
          exponentialRampToValueAtTime: jest.fn(),
        },
        connect: jest.fn(), disconnect: jest.fn(),
      }),
    };
    const AudioContext = window.AudioContext;
    window.AudioContext = jest.fn(() => fake);
    const { unlockSprintAudio, playSprintChime } = require('./sprintChimes');
    expect(playSprintChime('recovery')).toBe(false);
    unlockSprintAudio();
    expect(playSprintChime('recovery')).toBe(true);
    expect(notes).toEqual([523.25, 659.25]);
    expect(playSprintChime('recovery')).toBe(false);
    expect(playSprintChime('complete')).toBe(true);
    expect(notes.slice(2)).toEqual([659.25, 783.99, 1046.5]);
    expect(Math.max(...gains)).toBeLessThan(0.06);
    fake.state = 'suspended';
    expect(playSprintChime('complete')).toBe(false);
    unlockSprintAudio();
    expect(resume).toHaveBeenCalledTimes(1);
    window.AudioContext = AudioContext;
  });
});

test('unsupported browsers and rejected resume do not throw', async () => {
  const saved = window.AudioContext;
  window.AudioContext = undefined;
  jest.isolateModules(() => {
    const { unlockSprintAudio, playSprintChime } = require('./sprintChimes');
    expect(() => unlockSprintAudio()).not.toThrow();
    expect(playSprintChime('recovery')).toBe(false);
    window.AudioContext = jest.fn(() => ({ state: 'suspended', resume: () => Promise.reject(new Error('blocked')) }));
    expect(() => unlockSprintAudio()).not.toThrow();
  });
  await Promise.resolve();
  window.AudioContext = saved;
});
