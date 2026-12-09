/**
 * Celebratory Web Audio API chime for unlocked achievements & helper to trigger achievement checks.
 * Gentle volume and soft sine/triangle envelope so it never startles a rider.
 */

export function playAchievementChime(): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => { /* ignore autoplay block */ });
    }

    const now = ctx.currentTime;
    // Ascending major arpeggio: C5 -> E5 -> G5 -> C6
    const notes = [523.25, 659.25, 783.99, 1046.5];

    notes.forEach((freq, idx) => {
      const start = now + idx * 0.085;
      const duration = idx === notes.length - 1 ? 0.55 : 0.24;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = idx === notes.length - 1 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.11, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(start);
      osc.stop(start + duration + 0.02);
    });

    // Close AudioContext after chime finishes to free hardware resources
    setTimeout(() => {
      void ctx.close().catch(() => { /* ignore */ });
    }, 1200);
  } catch {
    // Ignore audio failures silently
  }
}

export const ACHIEVEMENT_CHECK_EVENT = 'payanam:check-achievements';

export function triggerAchievementCheck(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(ACHIEVEMENT_CHECK_EVENT));
}
