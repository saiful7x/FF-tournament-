const SOUND_PREF_KEY = 'fftour_sound_enabled';

export type SoundCue =
  | 'click'
  | 'join'
  | 'success'
  | 'room_alert'
  | 'invite'
  | 'coin'
  | 'error';

let audioCtx: AudioContext | null = null;
let soundUnlocked = false;
const listeners = new Set<(enabled: boolean) => void>();

export function isSoundEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(SOUND_PREF_KEY);
    if (raw === null) return true;
    return raw === 'true';
  } catch {
    return true;
  }
}

export function setSoundEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(SOUND_PREF_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage issues
  }
  for (const listener of listeners) {
    listener(enabled);
  }
  if (enabled) {
    playSound('click');
  }
}

export function subscribeSoundEnabled(cb: (enabled: boolean) => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    try {
      audioCtx = new Ctx();
    } catch {
      return null;
    }
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function initSoundUnlock(): () => void {
  if (typeof window === 'undefined' || soundUnlocked) return () => {};
  const unlock = () => {
    soundUnlocked = true;
    getAudioContext();
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
  return () => {
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };
}

function scheduleTone(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  type: OscillatorType = 'sine',
  peakGain = 0.08,
  endFreq?: number
) {
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (typeof endFreq === 'number') {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
  }

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(peakGain, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export function playSound(cue: SoundCue): void {
  if (!isSoundEnabled()) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    switch (cue) {
      case 'click':
        scheduleTone(ctx, 760, 0, 0.055, 'triangle', 0.04, 540);
        break;
      case 'join':
        scheduleTone(ctx, 523.25, 0, 0.11, 'triangle', 0.09);
        scheduleTone(ctx, 659.25, 0.09, 0.12, 'triangle', 0.09);
        scheduleTone(ctx, 783.99, 0.18, 0.22, 'sine', 0.1);
        break;
      case 'success':
        scheduleTone(ctx, 523.25, 0, 0.12, 'sine', 0.085);
        scheduleTone(ctx, 659.25, 0.08, 0.12, 'sine', 0.085);
        scheduleTone(ctx, 783.99, 0.16, 0.14, 'sine', 0.09);
        scheduleTone(ctx, 1046.5, 0.25, 0.34, 'triangle', 0.1);
        break;
      case 'coin':
        scheduleTone(ctx, 987.77, 0, 0.08, 'sine', 0.08);
        scheduleTone(ctx, 1318.51, 0.07, 0.24, 'sine', 0.09);
        break;
      case 'invite':
        scheduleTone(ctx, 880, 0, 0.1, 'sine', 0.075);
        scheduleTone(ctx, 1174.66, 0.11, 0.18, 'sine', 0.075);
        break;
      case 'room_alert':
        scheduleTone(ctx, 784, 0, 0.14, 'sawtooth', 0.055);
        scheduleTone(ctx, 988, 0.16, 0.14, 'sawtooth', 0.055);
        scheduleTone(ctx, 1175, 0.34, 0.28, 'triangle', 0.08);
        break;
      case 'error':
        scheduleTone(ctx, 260, 0, 0.12, 'sawtooth', 0.055, 190);
        scheduleTone(ctx, 200, 0.13, 0.18, 'sawtooth', 0.055, 140);
        break;
    }
  } catch {
    // Ignore audio context edge errors on locked mobile webviews
  }
}
