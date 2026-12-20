// All sound is synthesised with WebAudio: a puttering radial engine whose
// pitch follows the throttle, wind that rises with airspeed, a soft chime
// for a ring, a thud for a crate, and a warning warble near the ground.
// No audio files, no network — oscillators and filtered noise only.

let ctx = null;
let master = null;
let engineOsc = null;
let engineGain = null;
let windGain = null;
let muted = false;

export function ensureAudio() {
  if (ctx) {
    if (ctx.state === "suspended") ctx.resume();
    return;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.5;
  master.connect(ctx.destination);

  // Engine: two detuned sawtooths through a low-pass, the classic putter.
  engineOsc = ctx.createOscillator();
  engineOsc.type = "sawtooth";
  engineOsc.frequency.value = 62;
  const engineOsc2 = ctx.createOscillator();
  engineOsc2.type = "square";
  engineOsc2.frequency.value = 31;
  const engineFilter = ctx.createBiquadFilter();
  engineFilter.type = "lowpass";
  engineFilter.frequency.value = 420;
  engineGain = ctx.createGain();
  engineGain.gain.value = 0;
  engineOsc.connect(engineFilter);
  engineOsc2.connect(engineFilter);
  engineFilter.connect(engineGain);
  engineGain.connect(master);
  engineOsc.start();
  engineOsc2.start();
  engineOsc._partner = engineOsc2;

  // Wind: looping white noise through a band-pass.
  const len = ctx.sampleRate * 2;
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    const white = Math.random() * 2 - 1;
    last = (last + 0.04 * white) / 1.04; // brown-ish, softer
    data[i] = last * 3.2;
  }
  const wind = ctx.createBufferSource();
  wind.buffer = buffer;
  wind.loop = true;
  const windFilter = ctx.createBiquadFilter();
  windFilter.type = "bandpass";
  windFilter.frequency.value = 640;
  windFilter.Q.value = 0.55;
  windGain = ctx.createGain();
  windGain.gain.value = 0;
  wind.connect(windFilter);
  windFilter.connect(windGain);
  windGain.connect(master);
  wind.start();
}

export function updateEngine(throttle, speed, running) {
  if (!ctx || !engineOsc) return;
  const t = ctx.currentTime;
  const rpm = running ? 46 + throttle * 88 : 0;
  engineOsc.frequency.setTargetAtTime(rpm, t, 0.08);
  engineOsc._partner.frequency.setTargetAtTime(rpm / 2, t, 0.08);
  engineGain.gain.setTargetAtTime(running ? 0.055 + throttle * 0.075 : 0, t, 0.1);
  windGain.gain.setTargetAtTime(running ? Math.min(0.16, speed / 900) : 0, t, 0.15);
}

function blip(freq, dur, type, gain, slideTo) {
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  const t = ctx.currentTime;
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g);
  g.connect(master);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

export const sfx = {
  ring() { blip(880, 0.35, "sine", 0.16); setTimeout(() => blip(1318, 0.45, "sine", 0.14), 90); },
  drop() { blip(320, 0.4, "triangle", 0.12, 140); },
  crateGood() { blip(660, 0.3, "triangle", 0.16); setTimeout(() => blip(990, 0.4, "triangle", 0.14), 110); },
  beacon() { blip(1180, 0.18, "sine", 0.1); },
  warning() { blip(520, 0.16, "square", 0.045); },
  stallHorn() { blip(392, 0.32, "sawtooth", 0.05, 370); },
  thump() { blip(90, 0.5, "sine", 0.3, 42); },
  fanfare() {
    [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => blip(f, 0.5, "triangle", 0.15), i * 140));
  },
};

export function toggleMute() {
  muted = !muted;
  if (master) master.gain.value = muted ? 0 : 0.5;
  return muted;
}

export function isMuted() {
  return muted;
}
