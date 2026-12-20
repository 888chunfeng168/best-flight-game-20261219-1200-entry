// Aurora Courier — game flow, flight model and mission logic.
// You are the lone courier pilot of the Ember Archipelago: thread lantern
// rings, drop medicine to villages, rescue a crew from a squall, and
// always bring the little cream-and-ember plane home to Ember Field.

import { VIEW, PLANE, MISSIONS, CONTROLS, PALETTE, GRADES } from "./config.js";
import {
  ISLANDS, RUNWAY, VILLAGES, BEACON, BIRD_FLOCKS,
  terrainHeight, makeRings, makeProps, makeClouds,
} from "./world.js";
import { input, attachInput, takePress, clearPresses } from "./input.js";
import { ensureAudio, updateEngine, sfx, toggleMute, isMuted } from "./audio.js";
import {
  makeCamera, drawSky, drawTerrain, drawRunway, drawRings, drawProps,
  drawClouds, drawPlane, drawPlaneShadow, drawRain, drawParticles, drawBirds,
  drawHud, panel, hudText, clamp,
} from "./render.js";

const canvas = document.getElementById("sky");
const ctx = canvas.getContext("2d");
const W = VIEW.width, H = VIEW.height;

const props = makeProps();
const clouds = makeClouds();
const params = new URLSearchParams(location.search);
const shot = params.get("shot");

const state = {
  screen: "title", // title | flying | paused | complete | crashed
  missionIndex: 0,
  mission: MISSIONS[0],
  plane: null,
  rings: [],
  objectives: [],
  objectiveIndex: 0,
  objective: "",
  objectiveSub: "",
  target: null,
  targetScreen: null,
  targetRange: "",
  score: 0,
  elapsed: 0,
  time: 0,
  cargoLeft: 0,
  crates: [],
  particles: [],
  cameraMode: "chase",
  warning: "",
  toast: "",
  toastUntil: 0,
  islands: ISLANDS,
  endTitle: "",
  endLines: [],
  grade: "",
  buttons: [],
  warningBeepAt: 0,
};

function freshPlane() {
  return {
    x: 0, y: 430, z: 1500,
    heading: 0, pitch: 0.04, bank: 0,
    speed: 92, throttle: PLANE.cruiseThrottle,
    fuel: PLANE.startFuel, hull: PLANE.startHull,
    verticalSpeed: 0, grounded: false,
  };
}

// Build the ordered objective list for a sortie: rings first, then the
// special job (cargo villages / rescue beacon), always landing last.
function buildObjectives(mission) {
  const list = [];
  for (let i = 0; i < mission.rings; i++) list.push({ kind: "ring", ringIndex: i });
  if (mission.cargo > 0) {
    for (let i = 0; i < mission.cargo; i++) list.push({ kind: "cargo", village: VILLAGES[i] });
  }
  if (mission.rescue) list.push({ kind: "rescue" });
  list.push({ kind: "landing" });
  return list;
}

function startMission(index) {
  state.missionIndex = index;
  state.mission = MISSIONS[index];
  state.plane = freshPlane();
  state.rings = makeRings(state.mission.rings);
  state.objectives = buildObjectives(state.mission);
  state.objectiveIndex = 0;
  state.score = 0;
  state.elapsed = 0;
  state.cargoLeft = state.mission.cargo;
  state.crates = [];
  state.particles = [];
  state.screen = "flying";
  state.warning = "";
  refreshObjective();
  toast(`${state.mission.name} — ${state.mission.brief}`, 5);
}

function currentObjective() {
  return state.objectives[state.objectiveIndex] || null;
}

function refreshObjective() {
  const obj = currentObjective();
  if (!obj) { state.target = null; return; }
  if (obj.kind === "ring") {
    const ring = state.rings[obj.ringIndex];
    state.objective = `Thread lantern ring ${obj.ringIndex + 1} of ${state.rings.length}`;
    state.objectiveSub = "Through the gold hoop — mind speed in the turn";
    state.target = { x: ring.x, y: ring.y, z: ring.z, label: `RING ${obj.ringIndex + 1}` };
  } else if (obj.kind === "cargo") {
    state.objective = `Drop medicine at ${obj.village.name}`;
    state.objectiveSub = state.cargoLeft > 0
      ? "Low over the painted circle, then SPACE"
      : "Crates empty — land at Ember Field to reload";
    state.target = state.cargoLeft > 0
      ? { x: obj.village.x, y: terrainHeight(obj.village.x, obj.village.z) + 30, z: obj.village.z, label: obj.village.name.toUpperCase() }
      : { x: RUNWAY.x, y: RUNWAY.elevation + 30, z: RUNWAY.z, label: "EMBER FIELD · RELOAD" };
  } else if (obj.kind === "rescue") {
    state.objective = "Reach the stranded crew's beacon";
    state.objectiveSub = "Follow the light, below 650 ft over the boat";
    state.target = { x: BEACON.x, y: 160, z: BEACON.z, label: "RESCUE BEACON" };
  } else {
    state.objective = "Land at Ember Field";
    state.objectiveSub = "Line up on the lit runway, gentle sink, wings level";
    state.target = { x: RUNWAY.x, y: RUNWAY.elevation + 40, z: RUNWAY.z + 420, label: "EMBER FIELD" };
  }
}

function toast(message, seconds = 3.2) {
  state.toast = message;
  state.toastUntil = state.time + seconds;
}

function burst(x, y, z, colour, count = 26, size = 13) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = 40 + Math.random() * 130;
    state.particles.push({
      x, y, z,
      vx: Math.cos(a) * sp, vy: Math.random() * 90 - 20, vz: Math.sin(a) * sp,
      life: 0.9 + Math.random() * 0.7, colour, size: size * (0.6 + Math.random() * 0.8),
    });
  }
}

function completeObjective(points, message) {
  state.score += points;
  toast(message, 3.6);
  state.objectiveIndex++;
  refreshObjective();
}

function finishSortie() {
  const plane = state.plane;
  const timeBonus = Math.max(0, Math.round((state.mission.parSeconds - state.elapsed) * 4));
  const fuelBonus = Math.round(plane.fuel * 3);
  const hullBonus = Math.round(plane.hull * 4);
  state.score += 800 + timeBonus + fuelBonus + hullBonus;
  state.grade = (GRADES.find(([floor]) => state.score >= floor) || [0, "C"])[1];
  state.endTitle = "Sortie complete — welcome home, courier";
  const mins = Math.floor(state.elapsed / 60), secs = Math.floor(state.elapsed % 60);
  state.endLines = [
    `Landing bonus 800 · time bonus ${timeBonus} · fuel ${fuelBonus} · hull ${hullBonus}`,
    `Time ${mins}:${String(secs).padStart(2, "0")} (par ${Math.floor(state.mission.parSeconds / 60)}:${String(state.mission.parSeconds % 60).padStart(2, "0")})`,
    `Fuel remaining ${Math.round(plane.fuel)}% · hull ${Math.round(plane.hull)}%`,
    `Final score ${state.score}`,
  ];
  state.screen = "complete";
  sfx.fanfare();
}

function crash(reason) {
  state.plane.hull = Math.max(0, state.plane.hull);
  state.endTitle = "The courier is down";
  state.endLines = [
    reason,
    `Score kept: ${state.score}`,
    "The islanders will fish you out — the mail, less so.",
  ];
  state.grade = "—";
  state.screen = "crashed";
  sfx.thump();
}

function dropCrate() {
  const obj = currentObjective();
  if (!obj || obj.kind !== "cargo" || state.cargoLeft <= 0) {
    if (obj && obj.kind === "cargo") toast("No crates left — land at Ember Field to reload", 3);
    return;
  }
  const plane = state.plane;
  state.cargoLeft--;
  state.crates.push({
    x: plane.x, y: plane.y - 24, z: plane.z,
    vx: Math.sin(plane.heading) * plane.speed * 1.7,
    vy: plane.verticalSpeed * 2,
    vz: -Math.cos(plane.heading) * plane.speed * 1.7,
    village: obj.village,
  });
  sfx.drop();
  toast(`Crate away for ${obj.village.name} — ${state.cargoLeft} left`, 2.6);
  refreshObjective();
}

function updateCrates(dt) {
  for (const crate of state.crates) {
    crate.vy -= 150 * dt;
    if (crate.vy < -95) crate.vy = -95; // little parachute
    crate.x += crate.vx * dt;
    crate.y += crate.vy * dt;
    crate.z += crate.vz * dt;
    crate.vx *= (1 - 0.55 * dt);
    crate.vz *= (1 - 0.55 * dt);
    const ground = Math.max(terrainHeight(crate.x, crate.z), 0);
    if (crate.y <= ground + 8) {
      crate.landed = true;
      const dx = crate.x - crate.village.x, dz = crate.z - crate.village.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 470) {
        burst(crate.x, ground + 30, crate.z, "#7fe0c3", 30, 12);
        sfx.crateGood();
        completeObjective(700, `Medicine delivered to ${crate.village.name}  +700`);
      } else {
        burst(crate.x, ground + 24, crate.z, "#ffb347", 18, 11);
        toast(dist < 900
          ? `Crate landed ${Math.round(dist)} m short of ${crate.village.name} — closer and lower`
          : `Crate lost ${Math.round(dist)} m from ${crate.village.name}`, 3.6);
        refreshObjective();
      }
    }
  }
  state.crates = state.crates.filter((c) => !c.landed);
}

function updateParticles(dt) {
  for (const p of state.particles) {
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    p.vy -= 60 * dt;
    p.life -= dt * 0.8;
  }
  state.particles = state.particles.filter((p) => p.life > 0);
}

// One step of the flight model. Throttle, pitch and bank trade against
// each other: climb bleeds speed, a steep bank turns hard but sinks,
// and below stall speed the nose drops whether you like it or not.
function updateFlight(dt) {
  const plane = state.plane;
  const mission = state.mission;
  state.elapsed += dt;

  if (takePress("KeyP") || takePress("Escape")) { state.screen = "paused"; return; }
  if (takePress("KeyC")) {
    state.cameraMode = state.cameraMode === "chase" ? "cockpit" : "chase";
    toast(state.cameraMode === "cockpit" ? "Cockpit camera" : "Chase camera", 1.6);
  }
  if (takePress("KeyM")) toast(toggleMute() ? "Sound off" : "Sound on", 1.6);
  if (takePress("Space")) dropCrate();
  if (takePress("KeyR")) { startMission(state.missionIndex); return; }

  plane.throttle = clamp(plane.throttle + input.throttleDelta * 0.5 * dt, 0, 1);
  if (plane.fuel <= 0) plane.throttle = Math.max(0, plane.throttle - dt * 0.4);
  plane.fuel = Math.max(0, plane.fuel - plane.throttle * PLANE.fuelBurn * dt);

  let stickPitch = -input.pitch;   // W / up-arrow pulls the nose up
  let stickRoll = input.roll;
  if (input.mouseSteer) {
    stickRoll = input.mouseSteer.x;
    stickPitch = -input.mouseSteer.y;
  }
  const authority = clamp(plane.speed / 95, 0.35, 1.15);
  const targetBank = stickRoll * PLANE.maxBank;
  plane.bank += (targetBank - plane.bank) * Math.min(1, dt * 3.4 * authority);
  const targetPitch = stickPitch * PLANE.maxPitch;
  plane.pitch += (targetPitch - plane.pitch) * Math.min(1, dt * 2.6 * authority);

  const stalled = plane.speed < PLANE.minSpeed + 6 && !plane.grounded;
  if (stalled) plane.pitch -= dt * 0.55;

  const targetSpeed = 26 + plane.throttle * 142 - plane.pitch * 46;
  plane.speed += (targetSpeed - plane.speed) * Math.min(1, dt * 0.55);
  plane.speed = clamp(plane.speed, 12, PLANE.maxSpeed);

  plane.heading += Math.sin(plane.bank) * PLANE.turnRate * dt * clamp(plane.speed / 90, 0.4, 1.25);
  plane.heading += input.rudder * 0.16 * dt; // Q/E rudder: a flat, skidding turn

  // Weather: a steady push plus squall gusts that shove the wings.
  const gust = mission.weather === "storm"
    ? Math.sin(state.time * 1.7) * 0.09 + Math.sin(state.time * 4.3) * 0.05
    : Math.sin(state.time * 0.9) * 0.012 * mission.wind;
  plane.bank = clamp(plane.bank + gust * dt * 3, -1.25, 1.25);

  const prevZ = plane.z;
  const groundSpeed = plane.speed * 2.9;
  plane.x += Math.sin(plane.heading) * Math.cos(plane.pitch) * groundSpeed * dt;
  plane.z += -Math.cos(plane.heading) * Math.cos(plane.pitch) * groundSpeed * dt;
  plane.x += mission.wind * 7 * dt; // prevailing easterly drift
  const sinkFromBank = Math.abs(Math.sin(plane.bank)) * 26;
  const newVertical = Math.sin(plane.pitch) * plane.speed * 1.55 - sinkFromBank
    - (stalled ? 42 : 0);
  plane.verticalSpeed += (newVertical - plane.verticalSpeed) * Math.min(1, dt * 3);
  plane.y += plane.verticalSpeed * dt;
  plane.y = Math.min(plane.y, 2600);

  // Exhaust puffs at high throttle.
  if (plane.throttle > 0.72 && Math.random() < dt * 22) {
    state.particles.push({
      x: plane.x - Math.sin(plane.heading) * 60,
      y: plane.y - 8,
      z: plane.z + Math.cos(plane.heading) * 60,
      vx: 0, vy: 6, vz: 0, life: 0.55,
      colour: "rgba(240,240,235,0.8)", size: 9,
    });
  }

  updateCrates(dt);
  updateParticles(dt);
  checkObjectives(prevZ);
  checkGround(stalled);
  updateWarning(stalled);
  updateEngine(plane.throttle, plane.speed, true);
}

function checkObjectives(prevZ) {
  const plane = state.plane;
  const obj = currentObjective();
  if (!obj) return;
  if (obj.kind === "ring") {
    const ring = state.rings[obj.ringIndex];
    const crossed = (prevZ - ring.z) * (plane.z - ring.z) <= 0 && prevZ !== plane.z;
    const lateral = Math.hypot(plane.x - ring.x, plane.y - ring.y);
    const close = Math.hypot(plane.x - ring.x, plane.y - ring.y, plane.z - ring.z) < ring.radius * 0.72;
    if ((crossed && lateral < ring.radius) || close) {
      ring.done = true;
      burst(ring.x, ring.y, ring.z, "#ffbe40", 34, 13);
      sfx.ring();
      const centred = lateral < ring.radius * 0.42;
      completeObjective(centred ? 650 : 450,
        centred ? "Dead centre through the lantern ring  +650" : "Through the lantern ring  +450");
    } else if (crossed && lateral >= ring.radius && Math.abs(plane.z - ring.z) < 400) {
      toast("Missed the hoop — circle back and line up again", 3);
    }
  } else if (obj.kind === "rescue") {
    const dist = Math.hypot(plane.x - BEACON.x, plane.z - BEACON.z);
    if (dist < 520 && plane.y < 680) {
      burst(BEACON.x, 180, BEACON.z, "#7fe0c3", 36, 13);
      sfx.crateGood();
      completeObjective(900, "Crew winched aboard — now get them home  +900");
    } else if (dist < 900 && state.time > state.warningBeepAt) {
      sfx.beacon();
      state.warningBeepAt = state.time + 1.1;
    }
  }
}

function onRunway(plane) {
  return Math.abs(plane.x - RUNWAY.x) < RUNWAY.width / 2 + 26
    && Math.abs(plane.z - RUNWAY.z) < RUNWAY.length / 2;
}

function checkGround(stalled) {
  const plane = state.plane;
  const ground = terrainHeight(plane.x, plane.z);
  const floorY = Math.max(ground, 0) + 17;
  if (plane.y > floorY) { plane.grounded = false; return; }

  const gentle = plane.verticalSpeed > -34 && Math.abs(plane.bank) < 0.3 && plane.pitch > -0.2;
  if (onRunway(plane) && gentle && !stalled) {
    plane.y = RUNWAY.elevation + 17;
    plane.grounded = true;
    plane.pitch = Math.max(plane.pitch, 0);
    plane.bank *= 0.8;
    if (Math.random() < 0.5) {
      state.particles.push({
        x: plane.x, y: plane.y - 8, z: plane.z, vx: 0, vy: 14, vz: 0,
        life: 0.6, colour: "rgba(235,230,220,0.9)", size: 11,
      });
    }
    const obj = currentObjective();
    if (obj && obj.kind === "landing" && plane.speed < 96) {
      finishSortie();
    } else if (obj && obj.kind === "cargo" && state.cargoLeft <= 0 && plane.speed < 60) {
      state.cargoLeft = state.mission.cargo;
      toast("Crates reloaded at Ember Field — throttle up and go", 3.6);
      refreshObjective();
    } else if (plane.speed < 55 && obj && obj.kind !== "landing") {
      toast("Touchdown at Ember Field — objectives remain, throttle up to depart", 3.4);
    }
    // Rolling resistance.
    if (plane.throttle < 0.25) plane.speed = Math.max(0, plane.speed - 26 * 0.016);
    return;
  }
  if (ground < 2) {
    burst(plane.x, 30, plane.z, "#bfe8ff", 44, 15);
    crash("You ditched in the lagoon. The plane floats; the mail does not.");
  } else if (!gentle) {
    burst(plane.x, plane.y, plane.z, "#ff9a5c", 44, 15);
    crash(plane.verticalSpeed <= -34
      ? "You arrived far too fast vertically — the undercarriage folded."
      : "A wingtip caught the ground and cartwheeled the courier.");
  } else {
    plane.hull -= 34;
    plane.y = floorY + 30;
    plane.pitch = Math.abs(plane.pitch) + 0.12;
    plane.speed *= 0.72;
    sfx.thump();
    toast(`Rough field landing — hull ${Math.round(plane.hull)}%. Climb away!`, 3.4);
    if (plane.hull <= 0) crash("One rough landing too many; the airframe gave up.");
  }
}

function updateWarning(stalled) {
  const plane = state.plane;
  const ground = terrainHeight(plane.x, plane.z);
  const agl = plane.y - Math.max(ground, 0);
  if (stalled) state.warning = "STALL — nose down, add throttle";
  else if (plane.fuel <= 0) state.warning = "FUEL EMPTY — glide for Ember Field";
  else if (plane.fuel < 18) state.warning = "LOW FUEL";
  else if (agl < 150 && plane.verticalSpeed < -26 && !plane.grounded) state.warning = "SINK RATE — pull up";
  else if (agl < 110 && !plane.grounded && !onRunway(plane)) state.warning = "TERRAIN — climb";
  else state.warning = "";
  if (state.warning && state.time > state.warningBeepAt + 1.6) {
    if (stalled) sfx.stallHorn(); else sfx.warning();
    state.warningBeepAt = state.time;
  }
}

// ---- Drawing the special markers ------------------------------------------

function drawGroundCircle(ctx2, cam, x, z, radius, colour, time) {
  const y = Math.max(terrainHeight(x, z), 0) + 6;
  ctx2.beginPath();
  let started = false;
  for (let i = 0; i <= 44; i++) {
    const a = (i / 44) * Math.PI * 2;
    const p = cam.project(x + Math.cos(a) * radius, y, z + Math.sin(a) * radius);
    if (!p) continue;
    if (!started) { ctx2.moveTo(p.x, p.y); started = true; }
    else ctx2.lineTo(p.x, p.y);
  }
  ctx2.closePath();
  ctx2.fillStyle = colour.replace("A", "0.16");
  ctx2.fill();
  ctx2.strokeStyle = colour.replace("A", String(0.75 + Math.sin(time * 3.4) * 0.25));
  ctx2.lineWidth = 4;
  ctx2.stroke();
}

function drawMarkers(cam) {
  const obj = currentObjective();
  if (obj && obj.kind === "cargo" && state.cargoLeft > 0) {
    drawGroundCircle(ctx, cam, obj.village.x, obj.village.z, 470, "rgba(255,190,64,A)", state.time);
    drawGroundCircle(ctx, cam, obj.village.x, obj.village.z, 190, "rgba(127,224,195,A)", state.time);
  }
  if (obj && obj.kind === "rescue") {
    drawGroundCircle(ctx, cam, BEACON.x, BEACON.z, 400, "rgba(255,120,90,A)", state.time);
    // Flashing beacon column and the little boat.
    const base = cam.project(BEACON.x, 6, BEACON.z);
    const top = cam.project(BEACON.x, 620, BEACON.z);
    if (base && top) {
      const flash = 0.35 + 0.65 * Math.abs(Math.sin(state.time * 2.6));
      ctx.strokeStyle = `rgba(255,214,120,${flash})`;
      ctx.lineWidth = clamp(base.scale * 22, 2, 10);
      ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(top.x, top.y); ctx.stroke();
      ctx.fillStyle = "#7a4a2c";
      ctx.beginPath();
      ctx.ellipse(base.x, base.y, clamp(base.scale * 150, 6, 70), clamp(base.scale * 34, 2, 16), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#f2ede0";
      ctx.beginPath();
      ctx.moveTo(base.x, base.y);
      ctx.lineTo(base.x, base.y - clamp(base.scale * 190, 8, 84));
      ctx.lineTo(base.x + clamp(base.scale * 110, 5, 50), base.y);
      ctx.closePath(); ctx.fill();
    }
  }
  // Falling crates under little parachutes.
  for (const crate of state.crates) {
    const p = cam.project(crate.x, crate.y, crate.z);
    if (!p) continue;
    const s = clamp(p.scale * 60, 4, 34);
    ctx.fillStyle = "#e4572e";
    ctx.beginPath(); ctx.arc(p.x, p.y - s * 0.9, s * 0.85, Math.PI, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.8)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(p.x - s * 0.8, p.y - s * 0.9); ctx.lineTo(p.x, p.y);
    ctx.moveTo(p.x + s * 0.8, p.y - s * 0.9); ctx.lineTo(p.x, p.y);
    ctx.stroke();
    ctx.fillStyle = "#8a5a33";
    ctx.fillRect(p.x - s * 0.42, p.y, s * 0.84, s * 0.7);
    ctx.strokeStyle = "#5f3c1f";
    ctx.strokeRect(p.x - s * 0.42, p.y, s * 0.84, s * 0.7);
  }
}

function drawCockpitFrame() {
  // Dashboard coaming and window posts for the cockpit camera.
  ctx.fillStyle = "#14232f";
  ctx.beginPath();
  ctx.moveTo(0, H);
  ctx.lineTo(0, H - 210);
  ctx.quadraticCurveTo(W / 2, H - 300, W, H - 210);
  ctx.lineTo(W, H);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#1d3444";
  ctx.beginPath();
  ctx.moveTo(120, H);
  ctx.lineTo(300, H - 238);
  ctx.quadraticCurveTo(W / 2, H - 292, W - 300, H - 238);
  ctx.lineTo(W - 120, H);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = "#0a1826";
  ctx.lineWidth = 16;
  ctx.beginPath(); ctx.moveTo(46, H - 180); ctx.lineTo(150, 90); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(W - 46, H - 180); ctx.lineTo(W - 150, 90); ctx.stroke();
  ctx.fillStyle = "#0a1826";
  ctx.fillRect(0, 0, W, 20);
  // Yoke.
  ctx.strokeStyle = "#0a1826";
  ctx.lineWidth = 17;
  ctx.beginPath();
  ctx.arc(W / 2, H - 66, 86, Math.PI * 1.08, Math.PI * 1.92);
  ctx.stroke();
}

// ---- Screens ----------------------------------------------------------------

function button(x, y, w, h, label, action, accent = false) {
  state.buttons.push({ x, y, w, h, action });
  ctx.fillStyle = accent ? "#e4572e" : "rgba(10,40,60,0.78)";
  ctx.strokeStyle = accent ? "#ffb347" : "rgba(140,255,205,0.55)";
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 12); ctx.fill(); ctx.stroke();
  hudText(ctx, label, x + w / 2, y + h / 2, 20, "#ffffff");
}

function drawTitle() {
  ctx.fillStyle = "rgba(5,20,34,0.42)";
  ctx.fillRect(0, 0, W, H);
  panel(ctx, W / 2 - 470, 66, 940, 150, 0.66);
  hudText(ctx, "AURORA COURIER", W / 2, 122, 64, "#fff6e3");
  hudText(ctx, "Skies of the Ember Archipelago", W / 2, 176, 27, "#ffbe40");
  hudText(ctx, "One little plane. Four sorties. Every island is counting on the mail.", W / 2, 202, 18, PALETTE.hud);

  state.buttons = [];
  MISSIONS.forEach((mission, i) => {
    const x = W / 2 - 470 + (i % 2) * 482;
    const y = 244 + Math.floor(i / 2) * 158;
    const selected = state.missionIndex === i;
    panel(ctx, x, y, 458, 142, selected ? 0.78 : 0.58);
    if (selected) {
      ctx.strokeStyle = "#ffbe40";
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.roundRect(x, y, 458, 142, 12); ctx.stroke();
    }
    hudText(ctx, mission.name, x + 24, y + 32, 23, "#ffe9a8", "left");
    // Wrap the brief by hand into two lines.
    const words = mission.brief.split(" ");
    let line = "", lines = [];
    for (const word of words) {
      if ((line + word).length > 46) { lines.push(line); line = ""; }
      line += word + " ";
    }
    lines.push(line);
    lines.slice(0, 3).forEach((l, j) => hudText(ctx, l.trim(), x + 24, y + 66 + j * 24, 16.5, "#eaf6ff", "left", "normal"));
    hudText(ctx, `par ${Math.floor(mission.parSeconds / 60)}:${String(mission.parSeconds % 60).padStart(2, "0")} · weather ${mission.weather}`,
      x + 24, y + 126, 14, PALETTE.hudDim, "left");
    state.buttons.push({ x, y, w: 458, h: 142, action: () => { state.missionIndex = i; state.mission = MISSIONS[i]; } });
  });

  button(W / 2 - 190, 578, 380, 62, `▶  FLY ${MISSIONS[state.missionIndex].name.split("·")[1].trim().toUpperCase()}`,
    () => startMission(state.missionIndex), true);

  panel(ctx, W / 2 - 470, 662, 940, 196, 0.6);
  hudText(ctx, "CONTROLS", W / 2 - 446, 690, 16, "#ffe9a8", "left");
  CONTROLS.forEach(([key, what], i) => {
    const col = i < 5 ? 0 : 1;
    const row = i % 5;
    const x = W / 2 - 446 + col * 480;
    const y = 722 + row * 27;
    hudText(ctx, key, x, y, 15.5, "#ffffff", "left");
    hudText(ctx, what, x + 196, y, 15.5, PALETTE.hud, "left", "normal");
  });
}

function drawOverlayCard(title, lines, grade) {
  ctx.fillStyle = "rgba(5,20,34,0.48)";
  ctx.fillRect(0, 0, W, H);
  panel(ctx, W / 2 - 400, 210, 800, 380, 0.8);
  hudText(ctx, title, W / 2, 282, 38, "#fff6e3");
  if (grade) {
    ctx.fillStyle = "#e4572e";
    ctx.beginPath(); ctx.arc(W / 2, 372, 46, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#ffbe40"; ctx.lineWidth = 4; ctx.stroke();
    hudText(ctx, grade, W / 2, 374, 52, "#ffffff");
  }
  lines.forEach((line, i) => hudText(ctx, line, W / 2, 452 + i * 34, 20, PALETTE.hud, "center", "normal"));
  state.buttons = [];
  button(W / 2 - 330, 610, 300, 58, "↻  FLY IT AGAIN (R)", () => startMission(state.missionIndex), true);
  button(W / 2 + 30, 610, 300, 58, "TITLE SCREEN (T)", () => { state.screen = "title"; setupTitleFlight(); });
}

function drawPaused() {
  ctx.fillStyle = "rgba(5,20,34,0.5)";
  ctx.fillRect(0, 0, W, H);
  panel(ctx, W / 2 - 320, 250, 640, 330, 0.82);
  hudText(ctx, "PAUSED", W / 2, 322, 46, "#fff6e3");
  hudText(ctx, state.mission.name, W / 2, 366, 21, "#ffbe40");
  hudText(ctx, state.objective, W / 2, 404, 19, PALETTE.hud, "center", "normal");
  state.buttons = [];
  button(W / 2 - 170, 448, 340, 56, "▶  RESUME (P)", () => { state.screen = "flying"; }, true);
  button(W / 2 - 170, 518, 340, 52, "RESTART SORTIE (R)", () => startMission(state.missionIndex));
}

// Scenic autopilot behind the title: a gentle circuit over the lagoon.
function setupTitleFlight() {
  state.mission = MISSIONS[state.missionIndex];
  state.rings = makeRings(state.mission.rings);
  state.objectives = buildObjectives(state.mission);
  state.objectiveIndex = 0;
  state.plane = freshPlane();
  state.plane.y = 520;
  state.plane.z = 400;
  state.cargoLeft = state.mission.cargo;
  state.score = 0;
  state.elapsed = 0;
  refreshObjective();
}

function updateTitleFlight(dt) {
  const plane = state.plane;
  plane.heading += dt * 0.11;
  plane.bank += ((-0.34) - plane.bank) * dt * 1.5;
  plane.pitch = Math.sin(state.time * 0.5) * 0.05;
  plane.x += Math.sin(plane.heading) * plane.speed * 2.9 * dt;
  plane.z += -Math.cos(plane.heading) * plane.speed * 2.9 * dt;
  plane.y = 520 + Math.sin(state.time * 0.4) * 46;
  updateParticles(dt);
}

// ---- Screenshot staging ------------------------------------------------------
// ?shot=cover|cargo|storm|landing stages a deterministic, representative
// moment of real gameplay (same renderer, same HUD) for the entry photos.

function stageShot(name) {
  const setups = {
    cover: () => {
      startMission(0);
      Object.assign(state.plane, {
        x: 340, y: 462, z: -160, heading: -0.1, pitch: 0.05, bank: -0.2,
        speed: 104, throttle: 0.72, fuel: 88, hull: 100, verticalSpeed: 14,
      });
      state.score = 0; state.elapsed = 24; state.time = 12.3;
    },
    cargo: () => {
      startMission(1);
      Object.assign(state.plane, {
        x: -2720, y: 356, z: -2260, heading: 0.14, pitch: -0.03, bank: 0.22,
        speed: 86, throttle: 0.55, fuel: 76, hull: 100, verticalSpeed: -6,
      });
      state.rings.forEach((r) => { r.done = true; });
      state.objectiveIndex = 2;
      state.cargoLeft = 2;
      state.crates = [{
        x: -2280, y: 218, z: -3150, vx: 20, vy: -60, vz: -90, village: VILLAGES[0],
      }];
      state.score = 1300; state.elapsed = 96; state.time = 31.7;
      refreshObjective();
    },
    storm: () => {
      startMission(2);
      Object.assign(state.plane, {
        x: 1650, y: 640, z: -8500, heading: 0.48, pitch: 0.02, bank: 0.3,
        speed: 112, throttle: 0.8, fuel: 61, hull: 92, verticalSpeed: 4,
      });
      state.rings.forEach((r) => { r.done = true; });
      state.objectiveIndex = 3;
      state.score = 1950; state.elapsed = 141; state.time = 48.2;
      refreshObjective();
    },
    landing: () => {
      startMission(3);
      Object.assign(state.plane, {
        x: 430, y: 300, z: 2550, heading: -0.17, pitch: -0.04, bank: -0.12,
        speed: 78, throttle: 0.34, fuel: 54, hull: 100, verticalSpeed: -13,
      });
      state.rings.forEach((r) => { r.done = true; });
      state.objectiveIndex = 2;
      state.score = 1300; state.elapsed = 88; state.time = 66.4;
      refreshObjective();
    },
  };
  (setups[name] || setups.cover)();
  state.toast = "";
  state.toastUntil = 0;
  state.warning = name === "storm" ? "" : state.warning;
}

// ---- Main loop ----------------------------------------------------------------

function handleGlobalKeys() {
  if (state.screen === "title") {
    for (let i = 0; i < 4; i++) {
      if (takePress(`Digit${i + 1}`)) {
        state.missionIndex = i;
        setupTitleFlight();
      }
    }
    if (takePress("Enter") || takePress("Space")) startMission(state.missionIndex);
  } else if (state.screen === "paused") {
    if (takePress("KeyP") || takePress("Escape") || takePress("Enter")) state.screen = "flying";
    if (takePress("KeyR")) startMission(state.missionIndex);
    if (takePress("KeyT")) { state.screen = "title"; setupTitleFlight(); }
  } else if (state.screen === "complete" || state.screen === "crashed") {
    if (takePress("KeyR") || takePress("Enter")) startMission(state.missionIndex);
    if (takePress("KeyT")) { state.screen = "title"; setupTitleFlight(); }
  }
  if (takePress("KeyM") && state.screen !== "flying") {
    toast(toggleMute() ? "Sound off" : "Sound on", 1.6);
  }
}

function render() {
  const plane = state.plane;
  const cam = makeCamera(plane, state.cameraMode);
  drawSky(ctx, state.mission, state.time);
  drawTerrain(ctx, cam, plane, state.mission);
  drawRunway(ctx, cam, state.mission);
  drawMarkers(cam);
  drawProps(ctx, cam, props, state.time);
  drawRings(ctx, cam, state.rings,
    currentObjective() && currentObjective().kind === "ring" ? currentObjective().ringIndex : -1,
    state.time);
  drawParticles(ctx, cam, state.particles);
  drawBirds(ctx, cam, BIRD_FLOCKS, state.time);
  drawClouds(ctx, cam, clouds, state.mission, plane);
  if (state.cameraMode === "chase") {
    drawPlaneShadow(ctx, cam, plane);
    drawPlane(ctx, plane, state.time);
  } else {
    drawCockpitFrame();
  }
  if (state.mission.weather === "storm") drawRain(ctx, state.time, state.mission.wind);

  // Target diamond projection for the HUD.
  if (state.target) {
    const p = cam.project(state.target.x, state.target.y, state.target.z);
    state.targetScreen = p;
    const dist = Math.hypot(plane.x - state.target.x, plane.z - state.target.z);
    state.targetRange = dist >= 1000 ? `${(dist / 1000).toFixed(1)} km` : `${Math.round(dist)} m`;
  } else {
    state.targetScreen = null;
  }

  if (state.screen === "title") {
    drawTitle();
  } else {
    drawHud(ctx, state);
    if (state.screen === "paused") drawPaused();
    if (state.screen === "complete") drawOverlayCard(state.endTitle, state.endLines, state.grade);
    if (state.screen === "crashed") drawOverlayCard(state.endTitle, state.endLines, state.grade);
  }
}

let lastTimestamp = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - lastTimestamp) / 1000);
  lastTimestamp = now;
  if (!shot) {
    state.time += dt;
    handleGlobalKeys();
    if (state.screen === "flying") updateFlight(dt);
    else if (state.screen === "title") updateTitleFlight(dt);
    else updateParticles(dt);
    if (state.screen !== "flying") updateEngine(0, 0, false);
  }
  render();
  clearPresses();
  requestAnimationFrame(frame);
}

attachInput(canvas, () => ensureAudio());
canvas.addEventListener("pointerdown", (event) => {
  ensureAudio();
  const rect = canvas.getBoundingClientRect();
  const x = ((event.clientX - rect.left) / rect.width) * W;
  const y = ((event.clientY - rect.top) / rect.height) * H;
  for (const b of state.buttons) {
    if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) {
      b.action();
      break;
    }
  }
});

setupTitleFlight();
if (shot) stageShot(shot);
window.__aurora = state;
requestAnimationFrame(frame);
