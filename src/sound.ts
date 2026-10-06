// All sounds are synthesised with Web Audio, so there are no audio files to
// license or load. Paper sounds are shaped noise; rewards are soft sine tones.

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noiseBuffer: AudioBuffer | null = null;

function audio(): AudioContext | null {
  try {
    if (!ctx) {
      ctx = new AudioContext();
      master = ctx.createGain();
      master.gain.value = 0.7;
      master.connect(ctx.destination);
      noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

/** Call from a user gesture (click, entering VR) so browsers allow sound. */
export function unlockAudio(): void {
  audio();
}

function noise(dur: number, freq: number, q: number, gain: number, delay = 0, type: BiquadFilterType = "bandpass"): void {
  const a = audio();
  if (!a || !noiseBuffer || !master) return;
  const t = a.currentTime + delay;
  const src = a.createBufferSource();
  src.buffer = noiseBuffer;
  src.playbackRate.value = 0.8 + Math.random() * 0.4;
  const filter = a.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = freq;
  filter.Q.value = q;
  const g = a.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(filter).connect(g).connect(master);
  src.start(t, Math.random() * 0.5, dur + 0.05);
}

function tone(freq: number, dur: number, gain: number, delay = 0, type: OscillatorType = "sine"): void {
  const a = audio();
  if (!a || !master) return;
  const t = a.currentTime + delay;
  const osc = a.createOscillator();
  osc.type = type;
  osc.frequency.value = freq;
  const g = a.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(master);
  osc.start(t);
  osc.stop(t + dur + 0.05);
}

export const sfx = {
  /** Picking up the paper. */
  crinkle(): void {
    for (let i = 0; i < 4; i++) noise(0.05 + Math.random() * 0.04, 3000 + Math.random() * 3000, 1.2, 0.25, i * 0.025);
  },
  /** Paper sliding while you fold. */
  rustle(amount: number): void {
    noise(0.08, 1800 + amount * 2500, 0.7, 0.05 + amount * 0.08);
  },
  /** The crease locking flat. */
  snap(): void {
    noise(0.04, 2400, 0.9, 0.55);
    noise(0.12, 900, 0.8, 0.25, 0.01, "lowpass");
    tone(180, 0.06, 0.15, 0, "triangle");
  },
  /** A fold springing back open. */
  swish(): void {
    noise(0.18, 1500, 0.6, 0.12);
  },
  click(): void {
    tone(880, 0.05, 0.12, 0, "triangle");
  },
  /** The creature comes alive. */
  alive(): void {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, 0.5, 0.16, i * 0.08));
    noise(0.4, 6000, 2, 0.05, 0.1, "highpass");
  },
  /** Landing in the garden. */
  pop(): void {
    tone(660, 0.12, 0.18, 0, "sine");
    tone(990, 0.15, 0.1, 0.04, "sine");
  },
  /** New paper colour unlocked. */
  fanfare(): void {
    [392, 523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => tone(f, 0.6, 0.13, i * 0.07));
  },
  /** A paper plane leaving the hand. */
  whoosh(): void {
    noise(0.5, 900, 0.5, 0.25);
    noise(0.35, 2600, 0.8, 0.12, 0.08);
  },
  step(): void {
    tone(740, 0.12, 0.1);
  },
};
