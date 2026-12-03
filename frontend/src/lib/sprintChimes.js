// A short, soft cue. No audio downloads, looping audio, or notification permission.
let context;
let lastCue = null;
export function unlockSprintAudio() {
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    if (!context || context.state === 'closed') context = new AudioContext();
    // Called from Start/Resume clicks, which browsers require for audio.
    if (context.state === 'suspended') context.resume().catch(() => {});
  } catch (_) { /* Audio support must never stop the Sprint. */ }
}

export function playSprintChime(kind) {
  if (!context || context.state !== 'running') return false;
  if (lastCue?.kind === kind && Date.now() - lastCue.at < 1500) return false;
  try {
    const notes = kind === 'recovery' ? [523.25, 659.25] : [659.25, 783.99, 1046.5];
    const start = context.currentTime;
    notes.forEach((frequency, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const at = start + index * 0.22;
      oscillator.type = 'sine';
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(0.055, at + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.65);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
      oscillator.start(at);
      oscillator.stop(at + 0.7);
    });
    lastCue = { kind, at: Date.now() };
    return true;
  } catch (_) {
    return false;
  }
}
