// Original background beat for every reel, made from scratch in code (no samples, no copyright).
// Chords, tempo and pattern change with the reel's tone and date, so two days never sound the same.
// beat({ seconds, tone, seed }) -> Buffer with a 48 kHz stereo 16-bit WAV.
const SR = 48000;
const PROGS = {                      // MIDI root triads, 4 bars each
  violet: [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]],   // Am F C G
  blue:   [[50, 53, 57], [46, 50, 53], [53, 57, 60], [48, 52, 55]],   // Dm Bb F C
  teal:   [[52, 55, 59], [48, 52, 55], [55, 59, 62], [50, 54, 57]],   // Em C G D
  ember:  [[45, 48, 52], [41, 45, 48], [43, 47, 50], [40, 44, 47]],   // Am F G E
  festive:[[48, 52, 55], [45, 48, 52], [41, 45, 48], [43, 47, 50]],   // C Am F G
  mono:   [[47, 50, 54], [43, 47, 50], [50, 54, 57], [45, 49, 52]],   // Bm G D A
};
const f = (m) => 440 * 2 ** ((m - 69) / 12);
function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) / 4294967296) * 2 - 1; }; }

export function beat({ seconds, tone = 'violet', seed = 1 }) {
  const N = Math.ceil(SR * seconds), L = new Float32Array(N), R = new Float32Array(N), rnd = rng(seed);
  const bpm = 108 + (seed % 5) * 4, B = 60 / bpm, bar = 4 * B, prog = PROGS[tone] || PROGS.violet;
  const add = (len, gen, t0, gain, pan = 0) => {
    const i0 = Math.floor(t0 * SR), n = Math.min(Math.floor(len * SR), N - i0);
    for (let i = 0; i < n; i++) { const v = gen(i / SR) * gain; L[i0 + i] += v * (1 - pan * 0.6); R[i0 + i] += v * (1 + pan * 0.6); }
  };
  const kick = (t) => Math.sin(2 * Math.PI * (50 * t + (90 / 30) * (1 - Math.exp(-t * 30)))) * Math.exp(-t * 9);
  let lastN = 0; const clap = (t) => { const n = rnd(); const d = n - lastN; lastN = n; return d * Math.exp(-t * 22) * 0.6; };
  let h1 = 0, h2 = 0; const hat = (t) => { const n = rnd(); const d1 = n - h1; h1 = n; const d2 = d1 - h2; h2 = d1; return d2 * Math.exp(-t * 90) * 0.25; };
  const pad = (ms, d) => (t) => ms.reduce((s, m) => s + Math.sin(2 * Math.PI * f(m) * t) + 0.4 * Math.sin(2 * Math.PI * f(m) * 1.004 * t) + 0.2 * Math.sin(4 * Math.PI * f(m) * t), 0) * Math.min(1, t / 0.25) * Math.min(1, (d - t) / 0.3);
  const pluck = (m) => (t) => (Math.sin(2 * Math.PI * f(m) * t) + 0.3 * Math.sin(6 * Math.PI * f(m) * t) * Math.exp(-t * 10)) * Math.exp(-t * 7);
  const bass = (m) => (t) => Math.tanh(2 * Math.sin(2 * Math.PI * f(m) * t)) * Math.exp(-t * 2.2) * Math.min(1, t * 300);
  const arp = seed % 2 ? [0, 1, 2, 1, 0, 1, 2, 1] : [0, 2, 1, 2, 0, 2, 1, 2];
  for (let b = 0; b * bar < seconds; b++) {
    const t0 = b * bar, ch = prog[b % 4];
    add(bar, pad(ch.map((c) => c + 12), bar), t0, 0.045);
    add(bar * 0.9, bass(ch[0] - 12), t0, 0.16);
    for (let k = 0; k < 8; k++) add(0.5, pluck(ch[arp[k]] + 24 + (k === 3 || k === 7 ? 12 : 0)), t0 + (k * B) / 2, 0.1, k % 2 ? -0.5 : 0.5);
    if (b >= 1) {
      for (let k = 0; k < 4; k++) add(0.35, kick, t0 + k * B, 0.5);
      for (const k of [1, 3]) add(0.2, clap, t0 + k * B, 0.25);
      for (let k = 0; k < 8; k++) add(0.05, hat, t0 + (k * B) / 2, k % 2 ? 0.7 : 0.4, 0.3);
    }
  }
  // small room echo, fades, normalise
  const outL = new Float32Array(N), outR = new Float32Array(N);
  for (let i = 0; i < N; i++) { outL[i] = L[i]; outR[i] = R[i]; }
  for (const [d, g] of [[0.05, 0.3], [0.09, 0.22], [0.15, 0.15], [0.23, 0.1]]) {
    const s = Math.floor(d * SR); for (let i = s; i < N; i++) { outL[i] += L[i - s] * g * 0.5; outR[i] += R[i - s] * g * 0.5; }
  }
  let peak = 1e-9; const fi = 0.3 * SR, fo = 1.2 * SR;
  for (let i = 0; i < N; i++) { const g = Math.min(1, i / fi, (N - i) / fo); outL[i] *= g; outR[i] *= g; peak = Math.max(peak, Math.abs(outL[i]), Math.abs(outR[i])); }
  const buf = Buffer.alloc(44 + N * 4), k = 0.89 / peak;
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + N * 4, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(N * 4, 40);
  for (let i = 0; i < N; i++) { buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, outL[i] * k)) * 32767), 44 + i * 4); buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, outR[i] * k)) * 32767), 46 + i * 4); }
  return buf;
}

export const seedFor = (date) => [...String(date)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
