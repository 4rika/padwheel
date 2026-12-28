let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedCtx) {
    sharedCtx = new Ctor();
  }
  if (sharedCtx.state === "suspended") {
    void sharedCtx.resume();
  }
  return sharedCtx;
}

function playTone(
  ctx: AudioContext,
  opts: {
    type: OscillatorType;
    startOffset: number;
    freqStart: number;
    freqEnd?: number;
    peakGain: number;
    attack: number;
    duration: number;
  }
): void {
  const now = ctx.currentTime + opts.startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = opts.type;
  osc.frequency.setValueAtTime(opts.freqStart, now);
  if (opts.freqEnd !== undefined && opts.freqEnd !== opts.freqStart) {
    osc.frequency.exponentialRampToValueAtTime(opts.freqEnd, now + opts.duration * 0.82);
  }
  const safePeak = Math.max(0.0005, opts.peakGain);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(safePeak, now + opts.attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + opts.duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + opts.duration + 0.015);
}

/** Soft crystalline navigation click (PS5-inspired) */
export function playHudTick(volume: number): void {
  const ctx = getAudioContext();
  if (!ctx || volume <= 0) return;
  const v = Math.min(volume, 1);
  playTone(ctx, {
    type: "sine",
    startOffset: 0,
    freqStart: 587.33, // D5
    freqEnd: 783.99, // G5
    peakGain: Math.min(v * 0.11, 0.16),
    attack: 0.004,
    duration: 0.042,
  });
  playTone(ctx, {
    type: "triangle",
    startOffset: 0,
    freqStart: 1174.66, // D6 subtle shimmer
    freqEnd: 1567.98,
    peakGain: Math.min(v * 0.032, 0.05),
    attack: 0.003,
    duration: 0.03,
  });
}

/** Smooth ascending fifth chime for category switch (LB / RB / Tab / Scroll) */
export function playHudCategory(volume: number): void {
  const ctx = getAudioContext();
  if (!ctx || volume <= 0) return;
  const v = Math.min(volume, 1);
  playTone(ctx, {
    type: "sine",
    startOffset: 0,
    freqStart: 392.0, // G4
    freqEnd: 523.25, // C5
    peakGain: Math.min(v * 0.11, 0.16),
    attack: 0.008,
    duration: 0.085,
  });
  playTone(ctx, {
    type: "sine",
    startOffset: 0.035,
    freqStart: 783.99, // G5
    freqEnd: 1046.5, // C6
    peakGain: Math.min(v * 0.055, 0.08),
    attack: 0.008,
    duration: 0.095,
  });
}

/** Warm harmonic chord on slot launch / confirm */
export function playHudConfirm(volume: number): void {
  const ctx = getAudioContext();
  if (!ctx || volume <= 0) return;
  const v = Math.min(volume, 1);
  playTone(ctx, {
    type: "sine",
    startOffset: 0,
    freqStart: 587.33, // D5
    peakGain: Math.min(v * 0.13, 0.19),
    attack: 0.006,
    duration: 0.095,
  });
  playTone(ctx, {
    type: "sine",
    startOffset: 0.045,
    freqStart: 880.0, // A5
    peakGain: Math.min(v * 0.13, 0.19),
    attack: 0.008,
    duration: 0.13,
  });
  playTone(ctx, {
    type: "sine",
    startOffset: 0.06,
    freqStart: 1174.66, // D6 shimmer
    peakGain: Math.min(v * 0.045, 0.07),
    attack: 0.01,
    duration: 0.14,
  });
}

/** Warm rising harmonic bloom when Radial Wheel / Overlay opens */
export function playHudOpen(volume: number): void {
  const ctx = getAudioContext();
  if (!ctx || volume <= 0) return;
  const v = Math.min(volume, 1);
  playTone(ctx, {
    type: "sine",
    startOffset: 0,
    freqStart: 293.66, // D4
    freqEnd: 440.0, // A4
    peakGain: Math.min(v * 0.11, 0.16),
    attack: 0.012,
    duration: 0.12,
  });
  playTone(ctx, {
    type: "sine",
    startOffset: 0.018,
    freqStart: 587.33, // D5
    freqEnd: 880.0, // A5
    peakGain: Math.min(v * 0.055, 0.08),
    attack: 0.014,
    duration: 0.145,
  });
}

/** Gentle descending soft tone on close / back / cancel */
export function playHudBack(volume: number): void {
  const ctx = getAudioContext();
  if (!ctx || volume <= 0) return;
  const v = Math.min(volume, 1);
  playTone(ctx, {
    type: "sine",
    startOffset: 0,
    freqStart: 440.0, // A4
    freqEnd: 329.63, // E4
    peakGain: Math.min(v * 0.085, 0.12),
    attack: 0.006,
    duration: 0.075,
  });
}
