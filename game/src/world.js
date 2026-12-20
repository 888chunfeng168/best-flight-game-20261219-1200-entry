// The Ember Archipelago itself: a deterministic heightfield of volcanic
// islands in a warm sea, one runway, villages, lantern rings and beacons.
// Nothing here knows about the canvas; it only answers "what is where".

function hash2(x, z) {
  let h = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return h - Math.floor(h);
}

function smoothNoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z);
  const xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const a = hash2(xi, zi), b = hash2(xi + 1, zi);
  const c = hash2(xi, zi + 1), d = hash2(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

// Island seeds: [x, z, radius, peakHeight]. North is -z.
export const ISLANDS = [
  [0, 0, 1500, 260],        // home island, holds Ember Field
  [-2600, -3400, 1900, 620],
  [2400, -5200, 2100, 780],
  [-900, -7800, 2400, 940],
  [3300, -10200, 1800, 560],
  [-3600, -11800, 2200, 860],
  [600, -14200, 2600, 1080],
  [-2400, 3600, 1700, 480],
  [4200, 1800, 1600, 420],
  [-5200, -1600, 1500, 520],
  [5600, -7600, 1900, 700],
  [-5800, -9200, 1700, 640],
];

export const RUNWAY = {
  x: 0, z: 900, heading: 0, length: 1900, width: 196, elevation: 46,
};

export function terrainHeight(x, z) {
  let h = -26; // sea floor, so open water sits below zero
  for (const [ix, iz, radius, peak] of ISLANDS) {
    const dx = x - ix, dz = z - iz;
    const d2 = (dx * dx + dz * dz) / (radius * radius);
    if (d2 > 2.6) continue;
    const fall = Math.exp(-d2 * 1.55);
    const ridge = 0.72 + 0.55 * smoothNoise(x / 620 + ix * 0.01, z / 620);
    h = Math.max(h, -30 + peak * fall * ridge);
  }
  // Flatten a shelf for the airfield so the runway sits on honest ground.
  const rx = Math.abs(x - RUNWAY.x), rz = Math.abs(z - RUNWAY.z);
  if (rx < 520 && rz < 1250) {
    const t = Math.max(rx / 520, rz / 1250);
    const blend = Math.min(1, Math.max(0, (1 - t) * 2.2));
    h = h * (1 - blend) + RUNWAY.elevation * blend;
  }
  return h;
}

export function isWater(x, z) {
  return terrainHeight(x, z) < 2;
}

// Colour of a patch of ground by height and slope, in the game's one style:
// warm sand, jungle green, volcanic rock, pale summit.
export function groundColour(height, slope, shade) {
  let base;
  if (height < 2) base = [36, 138, 164];            // lagoon teal
  else if (height < 26) base = [240, 218, 168];     // sand
  else if (height < 260) base = [82, 156, 90];      // jungle
  else if (height < 560) base = [104, 140, 82];     // high scrub
  else if (height < 840) base = [138, 118, 100];    // volcanic rock
  else base = [230, 224, 210];                      // pale summit
  const light = Math.max(0.72, Math.min(1.14, shade - slope * 0.3));
  const r = Math.round(Math.min(255, base[0] * light));
  const g = Math.round(Math.min(255, base[1] * light));
  const b = Math.round(Math.min(255, base[2] * light));
  return `rgb(${r},${g},${b})`;
}

// Villages that receive medicine crates, and the rescue beacon site.
export const VILLAGES = [
  { name: "Tava Village", x: -2350, z: -3650 },
  { name: "Rookery Hamlet", x: 2250, z: -5450 },
  { name: "Saltmarsh Camp", x: -760, z: -8050 },
];
export const BEACON = { name: "Stranded crew", x: 3150, z: -10400 };

// Lantern rings for a sortie: a hand-flown line north over the islands,
// each ring at a height that asks for a climb or a dive.
export function makeRings(count) {
  const line = [
    [0, 420, -1500], [-700, 560, -2900], [500, 700, -4400],
    [-450, 520, -6000], [750, 820, -7600], [-250, 640, -9300],
    [420, 900, -11000], [0, 700, -12800],
  ];
  return line.slice(0, count).map(([x, y, z], i) => ({
    x, y, z, radius: 190, done: false, index: i,
  }));
}

// Decorative props scattered deterministically: palms near shore, huts in
// villages, lighthouse on the home point. Pure data for the renderer.
export function makeProps() {
  const props = [];
  for (const [ix, iz, radius] of ISLANDS) {
    for (let i = 0; i < 46; i++) {
      const a = hash2(ix + i * 3, iz - i) * Math.PI * 2;
      const d = radius * (0.32 + hash2(i, ix) * 0.55);
      const x = ix + Math.cos(a) * d, z = iz + Math.sin(a) * d;
      const h = terrainHeight(x, z);
      if (h > 8 && h < 300) props.push({ kind: "palm", x, z, y: h, s: 0.8 + hash2(i, iz) * 0.7 });
    }
  }
  for (const v of VILLAGES) {
    for (let i = 0; i < 9; i++) {
      const x = v.x + (hash2(i, v.x) - 0.5) * 520;
      const z = v.z + (hash2(v.z, i) - 0.5) * 520;
      props.push({ kind: "hut", x, z, y: Math.max(terrainHeight(x, z), 6), s: 1 });
    }
  }
  props.push({ kind: "lighthouse", x: 640, z: 2100, y: Math.max(terrainHeight(640, 2100), 10), s: 1 });
  props.push({ kind: "tower", x: 330, z: 700, y: RUNWAY.elevation, s: 1 });
  props.push({ kind: "hangar", x: -360, z: 1150, y: RUNWAY.elevation, s: 1 });
  return props;
}

// Frigate-bird flocks circling the thermals off three headlands.
export const BIRD_FLOCKS = [
  { x: -1500, y: 780, z: -2600, radius: 620, count: 9 },
  { x: 1900, y: 920, z: -6100, radius: 760, count: 11 },
  { x: -300, y: 840, z: -9800, radius: 680, count: 8 },
];

// Clouds drift slowly east; positions wrap inside a big box around origin.
export function makeClouds() {
  const clouds = [];
  for (let i = 0; i < 58; i++) {
    clouds.push({
      x: (hash2(i, 7) - 0.5) * 19000,
      z: -hash2(3, i) * 17000 + 3000,
      y: 1280 + hash2(i, 11) * 720,
      s: 150 + hash2(i, 13) * 240,
    });
  }
  return clouds;
}
