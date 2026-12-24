// Sounds for the playable instruments on the home page, made on the spot with the
// Web Audio API: no sound files to download.

let context: AudioContext | null = null;
let output: AudioNode | null = null;
let noise: AudioBuffer | null = null;

/** Browsers only allow sound after a tap or key press, so this is called from those. */
function audio() {
  if (!context) {
    context = new AudioContext();
    const compressor = context.createDynamicsCompressor();
    const volume = context.createGain();
    volume.gain.value = 0.55;
    volume.connect(compressor).connect(context.destination);
    output = volume;
  }
  if (context.state === "suspended") void context.resume();
  return { ctx: context, out: output! };
}

export const noteFrequency = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

function envelope(ctx: AudioContext, peak: number, attack: number, length: number, start = ctx.currentTime) {
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(peak, start + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  return gain;
}

/** An electric-piano style note. */
export function playKey(midi: number) {
  const { ctx, out } = audio();
  const now = ctx.currentTime;
  const frequency = noteFrequency(midi);
  const gain = envelope(ctx, 0.5, 0.005, 1.4, now);
  const tone = ctx.createBiquadFilter();
  tone.type = "lowpass";
  tone.frequency.value = 2600;
  gain.connect(tone).connect(out);
  for (const [type, multiple, level] of [["triangle", 1, 1], ["sine", 2, 0.25], ["sine", 4, 0.06]] as const) {
    const oscillator = ctx.createOscillator();
    const partial = ctx.createGain();
    oscillator.type = type;
    oscillator.frequency.value = frequency * multiple;
    partial.gain.value = level;
    oscillator.connect(partial).connect(gain);
    oscillator.start(now);
    oscillator.stop(now + 1.5);
  }
}

let amp: AudioNode | null = null;

/**
 * A small guitar amp that every string plays through: a little overdrive, then the tone of
 * a guitar speaker cabinet (no deep bass, a mid-range bump, no fizzy highs), then a short echo.
 */
function guitarAmp(ctx: AudioContext, out: AudioNode) {
  if (amp) return amp;
  const input = ctx.createGain();
  input.gain.value = 1.8; // how hard the strings drive the amp: higher is grittier

  const drive = ctx.createWaveShaper();
  const curve = new Float32Array(2048);
  for (let i = 0; i < curve.length; i++) {
    const x = (i / (curve.length - 1)) * 2 - 1;
    // Soft clipping, slightly lopsided like a valve amp.
    curve[i] = Math.tanh(2.2 * x + 0.15) - Math.tanh(0.15);
  }
  drive.curve = curve;
  drive.oversample = "4x";

  const lows = ctx.createBiquadFilter();
  lows.type = "highpass";
  lows.frequency.value = 90;
  const mids = ctx.createBiquadFilter();
  mids.type = "peaking";
  mids.frequency.value = 900;
  mids.Q.value = 0.8;
  mids.gain.value = 5;
  const cabinet = ctx.createBiquadFilter();
  cabinet.type = "lowpass";
  cabinet.frequency.value = 4200;
  cabinet.Q.value = 0.9;
  const level = ctx.createGain();
  level.gain.value = 0.32;

  input.connect(drive).connect(lows).connect(mids).connect(cabinet).connect(level).connect(out);

  // Slapback echo, like a small room or a delay pedal turned low.
  const echo = ctx.createDelay(1);
  echo.delayTime.value = 0.11;
  const echoLevel = ctx.createGain();
  echoLevel.gain.value = 0.22;
  level.connect(echo).connect(echoLevel).connect(out);

  amp = input;
  return amp;
}

/** A plucked electric guitar string (Karplus-Strong: a burst of noise fed back through a short delay). */
export function pluck(frequency: number, delay = 0) {
  const { ctx, out } = audio();
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * 3);
  const buffer = ctx.createBuffer(1, length, rate);
  const data = buffer.getChannelData(0);
  const period = Math.max(2, Math.round(rate / frequency));
  const ring = new Float32Array(period);
  // A pick near the bridge: bright noise with the deepest rumble taken out.
  let previous = 0;
  for (let i = 0; i < period; i++) {
    const value = Math.random() * 2 - 1;
    ring[i] = value - 0.5 * previous;
    previous = value;
  }
  // Steel strings ring longer and brighter than nylon: less smoothing, slower fade.
  for (let i = 0; i < length; i++) {
    const at = i % period;
    const sample = ring[at];
    data[i] = sample;
    ring[at] = 0.9985 * (0.62 * sample + 0.38 * ring[(at + 1) % period]);
  }
  // Fade the last moment so a long ring doesn't stop with a click.
  const fade = Math.floor(rate * 0.25);
  for (let i = 0; i < fade; i++) data[length - fade + i] *= 1 - i / fade;

  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const gain = ctx.createGain();
  gain.gain.value = 0.3;
  source.connect(gain).connect(guitarAmp(ctx, out));
  source.start(ctx.currentTime + delay);
}

// Strings from low to high, as frequencies. 0 means the string isn't played in that chord.
const OPEN_STRINGS = [82.41, 110, 146.83, 196, 246.94, 329.63];
export const CHORDS: { name: string; strings: number[] }[] = [
  { name: "G", strings: [98, 123.47, 146.83, 196, 246.94, 392] },
  { name: "D", strings: [0, 0, 146.83, 220, 293.66, 369.99] },
  { name: "Em", strings: [82.41, 123.47, 164.81, 196, 246.94, 329.63] },
  { name: "C", strings: [0, 130.81, 164.81, 196, 261.63, 329.63] },
];

/** One string of a chord; strings the chord leaves out ring open. */
export function pluckString(chord: number, string: number) {
  pluck(CHORDS[chord].strings[string] || OPEN_STRINGS[string]);
}

/** All the strings of a chord, one after another like a real strum. */
export function strum(chord: number, upward = false) {
  const strings = CHORDS[chord].strings.filter(Boolean);
  const ordered = upward ? [...strings].reverse() : strings;
  ordered.forEach((frequency, index) => pluck(frequency, index * 0.018));
}

function noiseBuffer(ctx: AudioContext) {
  if (!noise) {
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  return noise;
}

/** The drum head: a snare-like crack with a bit of body. */
export function snare() {
  const { ctx, out } = audio();
  const now = ctx.currentTime;
  const rattle = ctx.createBufferSource();
  rattle.buffer = noiseBuffer(ctx);
  const filter = ctx.createBiquadFilter();
  filter.type = "highpass";
  filter.frequency.value = 1200;
  rattle.connect(filter).connect(envelope(ctx, 0.6, 0.002, 0.22, now)).connect(out);
  rattle.start(now);
  rattle.stop(now + 0.25);
  const body = ctx.createOscillator();
  body.type = "triangle";
  body.frequency.setValueAtTime(210, now);
  body.frequency.exponentialRampToValueAtTime(110, now + 0.12);
  body.connect(envelope(ctx, 0.7, 0.002, 0.16, now)).connect(out);
  body.start(now);
  body.stop(now + 0.2);
}

/** The drum's side: a deep tom. */
export function tom() {
  const { ctx, out } = audio();
  const now = ctx.currentTime;
  const body = ctx.createOscillator();
  body.type = "sine";
  body.frequency.setValueAtTime(150, now);
  body.frequency.exponentialRampToValueAtTime(60, now + 0.35);
  body.connect(envelope(ctx, 0.9, 0.003, 0.45, now)).connect(out);
  body.start(now);
  body.stop(now + 0.5);
}

// Notes the microphone sings, in turn: a pentatonic run always sounds good.
const VOICE_NOTES = [57, 60, 62, 64, 67, 69];
let voiceStep = 0;

/** The microphone: a short sung "ahh" with vibrato. */
export function sing() {
  const { ctx, out } = audio();
  const now = ctx.currentTime;
  const midi = VOICE_NOTES[voiceStep++ % VOICE_NOTES.length];
  const voice = ctx.createOscillator();
  voice.type = "sawtooth";
  voice.frequency.value = noteFrequency(midi);
  const vibrato = ctx.createOscillator();
  const depth = ctx.createGain();
  vibrato.frequency.value = 5.5;
  depth.gain.setValueAtTime(0, now);
  depth.gain.linearRampToValueAtTime(5, now + 0.35);
  vibrato.connect(depth).connect(voice.frequency);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.5, now + 0.08);
  gain.gain.setValueAtTime(0.5, now + 0.55);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 1);
  gain.connect(out);
  // Formant filters shape the buzz into an "ahh".
  for (const [frequency, level] of [[800, 1], [1150, 0.6], [2900, 0.25]]) {
    const formant = ctx.createBiquadFilter();
    formant.type = "bandpass";
    formant.frequency.value = frequency;
    formant.Q.value = 9;
    const amount = ctx.createGain();
    amount.gain.value = level;
    voice.connect(formant).connect(amount).connect(gain);
  }
  voice.start(now);
  vibrato.start(now);
  voice.stop(now + 1.05);
  vibrato.stop(now + 1.05);
}

/** Gets sound ready for later. Call it from a click or key press. */
export function wakeSound() {
  audio();
}

export const canPlaySound = () => context?.state === "running";

/** Two soft, rising bell notes for a new message. */
export function playDing() {
  const { ctx, out } = audio();
  for (const [midi, delay] of [[81, 0], [88, 0.11]] as const) {
    const start = ctx.currentTime + delay;
    const gain = envelope(ctx, 0.28, 0.008, 0.7, start);
    gain.connect(out);
    for (const [multiple, level] of [[1, 1], [3, 0.12]] as const) {
      const oscillator = ctx.createOscillator();
      const partial = ctx.createGain();
      oscillator.frequency.value = noteFrequency(midi) * multiple;
      partial.gain.value = level;
      oscillator.connect(partial).connect(gain);
      oscillator.start(start);
      oscillator.stop(start + 0.75);
    }
  }
}

/** One round of ringing: a little arpeggio for an incoming call, two low notes while you wait for an answer. */
export function playRing(incoming: boolean) {
  const { ctx, out } = audio();
  const notes = incoming
    ? [[76, 0], [81, 0.16], [85, 0.32], [88, 0.48], [85, 0.72], [88, 0.88]] as const
    : [[64, 0], [64, 0.45]] as const;
  for (const [midi, delay] of notes) {
    const start = ctx.currentTime + delay;
    const gain = envelope(ctx, incoming ? 0.3 : 0.12, 0.01, incoming ? 0.5 : 0.35, start);
    const oscillator = ctx.createOscillator();
    oscillator.type = incoming ? "triangle" : "sine";
    oscillator.frequency.value = noteFrequency(midi);
    oscillator.connect(gain).connect(out);
    oscillator.start(start);
    oscillator.stop(start + 0.55);
  }
}
