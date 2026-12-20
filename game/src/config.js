// Aurora Courier — shared tuning, palette and the four courier sorties.
// Every number the flight model and renderer share lives here so a sortie
// can be retuned without hunting through the drawing code.

export const VIEW = { width: 1280, height: 900, focal: 760 };

export const PLANE = {
  minSpeed: 34,          // knots-ish units; below this the wing stalls
  maxSpeed: 168,
  cruiseThrottle: 0.62,
  turnRate: 0.62,        // radians of heading per second at full bank
  pitchRate: 0.55,
  maxBank: 1.05,
  maxPitch: 0.62,
  fuelBurn: 0.55,        // percent per second at full throttle
  startFuel: 100,
  startHull: 100,
};

export const PALETTE = {
  ink: "#0b2239",
  paper: "#fff6e3",
  brass: "#e8a33d",
  ember: "#e4572e",
  teal: "#12808a",
  mint: "#7fe0c3",
  hud: "#b9ffd9",
  hudDim: "rgba(140, 255, 205, 0.55)",
  warn: "#ffb347",
  danger: "#ff5d5d",
};

// The Ember Archipelago: a chain of volcanic islands running north.
// Each sortie changes the sky, the weather and what "done" means.
export const MISSIONS = [
  {
    id: "ring-run",
    name: "1 · Lantern Ring Run",
    brief: "Thread every glowing lantern ring over the lagoon, then land at Ember Field.",
    sky: ["#8fd0f2", "#cdeef7", "#ffe9c4"],
    sun: [0.78, 0.16],
    weather: "clear",
    wind: 0.4,
    rings: 6,
    cargo: 0,
    rescue: false,
    parSeconds: 150,
  },
  {
    id: "cargo-drop",
    name: "2 · Medicine Drop",
    brief: "Carry three medicine crates to the marked villages. Fly low, press SPACE to drop.",
    sky: ["#7fb8e8", "#f6d9a8", "#ffc98f"],
    sun: [0.2, 0.24],
    weather: "breeze",
    wind: 1.6,
    rings: 2,
    cargo: 3,
    rescue: false,
    parSeconds: 210,
  },
  {
    id: "storm-rescue",
    name: "3 · Storm Rescue",
    brief: "A fishing crew is flashing a beacon in the squall. Reach it, then bring them home.",
    sky: ["#4a6b8a", "#7d97ad", "#b8c4c9"],
    sun: [0.62, 0.1],
    weather: "storm",
    wind: 4.2,
    rings: 3,
    cargo: 0,
    rescue: true,
    parSeconds: 240,
  },
  {
    id: "dusk-landing",
    name: "4 · Dusk Landing Trial",
    brief: "One circuit at dusk: two rings, then grease the landing on the lit runway.",
    sky: ["#3b4a7a", "#c96f4a", "#f2b879"],
    sun: [0.5, 0.34],
    weather: "dusk",
    wind: 0.9,
    rings: 2,
    cargo: 0,
    rescue: false,
    parSeconds: 150,
  },
];

// Sortie grades by final score, best first; the debrief card reads these.
export const GRADES = [
  [4200, "S"], [3400, "A"], [2600, "B"], [0, "C"],
];

export const CONTROLS = [
  ["Q / E", "rudder (flat turn)"],
  ["W / S or ↑ / ↓", "pitch nose down / up"],
  ["A / D or ← / →", "bank and turn"],
  ["SHIFT / CTRL", "throttle up / down"],
  ["Mouse hold + move", "gentle steer"],
  ["SPACE", "drop cargo crate"],
  ["C", "chase / cockpit camera"],
  ["P", "pause"],
  ["M", "sound on / off"],
  ["1 – 4", "choose sortie on title"],
];
