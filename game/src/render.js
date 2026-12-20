// Rendering Aurora Courier: a hand-rolled projected-3D view on one canvas.
// Terrain is a heightfield grid drawn far-to-near, the courier plane is a
// built-up vector sprite, and the HUD is lit instruments — compass tape,
// speed and altitude tapes, artificial horizon, fuel and hull gauges.

import { VIEW, PALETTE } from "./config.js";
import { terrainHeight, groundColour, RUNWAY } from "./world.js";

const W = VIEW.width, H = VIEW.height;

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function lerp(a, b, t) { return a + (b - a) * t; }

// Camera derived from the plane each frame; project() turns world points
// into screen points and returns null behind the camera.
export function makeCamera(plane, mode) {
  const fx = Math.sin(plane.heading), fz = -Math.cos(plane.heading);
  const rx = Math.cos(plane.heading), rz = Math.sin(plane.heading);
  const back = mode === "cockpit" ? -6 : 300;
  const lift = mode === "cockpit" ? 14 : 104;
  const cam = {
    x: plane.x - fx * back,
    y: plane.y + lift,
    z: plane.z - fz * back,
    fx, fz, rx, rz,
    horizon: H * 0.455 + plane.pitch * 430,
    roll: -plane.bank * 0.62,
    mode,
  };
  cam.project = (x, y, z) => {
    const dx = x - cam.x, dz = z - cam.z;
    const depth = dx * fx + dz * fz;
    if (depth < 24) return null;
    const right = dx * rx + dz * rz;
    let sx = W / 2 + (right / depth) * VIEW.focal;
    let sy = cam.horizon - ((y - cam.y) / depth) * VIEW.focal;
    // Roll the whole world a little against the bank so turns feel flown.
    const cx = W / 2, cy = H * 0.52;
    const cos = Math.cos(cam.roll), sin = Math.sin(cam.roll);
    const ox = sx - cx, oy = sy - cy;
    sx = cx + ox * cos - oy * sin;
    sy = cy + ox * sin + oy * cos;
    return { x: sx, y: sy, depth, scale: VIEW.focal / depth };
  };
  return cam;
}

export function drawSky(ctx, mission, time) {
  const grad = ctx.createLinearGradient(0, 0, 0, H * 0.72);
  grad.addColorStop(0, mission.sky[0]);
  grad.addColorStop(0.55, mission.sky[1]);
  grad.addColorStop(1, mission.sky[2]);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
  // Sun with a warm halo (dimmed to a pale disc in the storm).
  const sx = mission.sun[0] * W, sy = mission.sun[1] * H;
  const storm = mission.weather === "storm";
  const halo = ctx.createRadialGradient(sx, sy, 8, sx, sy, storm ? 130 : 300);
  halo.addColorStop(0, storm ? "rgba(240,244,240,0.5)" : "rgba(255,236,180,0.95)");
  halo.addColorStop(0.25, storm ? "rgba(220,228,228,0.18)" : "rgba(255,205,120,0.45)");
  halo.addColorStop(1, "rgba(255,205,120,0)");
  ctx.fillStyle = halo;
  ctx.fillRect(sx - 320, sy - 320, 640, 640);
  ctx.fillStyle = storm ? "#e8ecea" : "#fff3cf";
  ctx.beginPath();
  ctx.arc(sx, sy, storm ? 30 : 42, 0, Math.PI * 2);
  ctx.fill();
  void time;
}

// The heightfield: rows of quads in camera space, spacing growing with
// distance so the horizon is covered without wasting polygons up close.
export function drawTerrain(ctx, cam, plane, mission) {
  const rows = [];
  let d = 80;
  while (d < 15000) { rows.push(d); d = d * 1.155 + 42; }
  const cols = 66;
  const grid = [];
  for (let r = 0; r < rows.length; r++) {
    const depth = rows[r];
    const halfWidth = depth * 1.35 + 500;
    const line = [];
    for (let c = 0; c <= cols; c++) {
      const right = -halfWidth + (2 * halfWidth * c) / cols;
      const wx = cam.x + cam.fx * depth + cam.rx * right;
      const wz = cam.z + cam.fz * depth + cam.rz * right;
      const wy = terrainHeight(wx, wz);
      line.push({ wx, wy, wz, p: cam.project(wx, Math.max(wy, 0), wz) });
    }
    grid.push(line);
  }
  const dusk = mission.weather === "dusk";
  const storm = mission.weather === "storm";
  for (let r = grid.length - 2; r >= 0; r--) {
    for (let c = 0; c < cols; c++) {
      const a = grid[r][c], b = grid[r][c + 1];
      const e = grid[r + 1][c + 1], f = grid[r + 1][c];
      if (!a.p || !b.p || !e.p || !f.p) continue;
      const hAvg = (a.wy + b.wy + e.wy + f.wy) / 4;
      const slope = Math.abs(b.wy - a.wy) / 240 + Math.abs(f.wy - a.wy) / 240;
      let shade = 0.96 + ((Math.sin(a.wx * 0.011 + a.wz * 0.017) + 1) / 2) * 0.09;
      if (dusk) shade *= 0.72;
      if (storm) shade *= 0.8;
      ctx.fillStyle = groundColour(hAvg, slope, shade);
      ctx.beginPath();
      ctx.moveTo(a.p.x, a.p.y);
      ctx.lineTo(b.p.x, b.p.y);
      ctx.lineTo(e.p.x, e.p.y);
      ctx.lineTo(f.p.x, f.p.y);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = ctx.fillStyle;
      ctx.lineWidth = 1.4;
      ctx.stroke();
      // Lagoon sparkle: a pale glint on some water cells.
      if (hAvg < 2 && ((r * 31 + c * 17) % 13 === 0)) {
        ctx.fillStyle = "rgba(210,245,255,0.35)";
        ctx.beginPath();
        ctx.ellipse((a.p.x + e.p.x) / 2, (a.p.y + e.p.y) / 2,
          Math.max(2, a.p.scale * 60), Math.max(1, a.p.scale * 12), 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  void plane;
}

function poly(ctx, points, fill) {
  ctx.fillStyle = fill;
  ctx.beginPath();
  points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.closePath();
  ctx.fill();
}

// Ember Field: asphalt strip, threshold bars, centreline, lit edges.
export function drawRunway(ctx, cam, mission) {
  const { x, z, length, width, elevation } = RUNWAY;
  const y = elevation + 2;
  const corners = [
    cam.project(x - width / 2, y, z - length / 2),
    cam.project(x + width / 2, y, z - length / 2),
    cam.project(x + width / 2, y, z + length / 2),
    cam.project(x - width / 2, y, z + length / 2),
  ];
  if (corners.some((p) => !p)) return;
  poly(ctx, corners, "#3c4148");
  // Apron and taxiway blush.
  const apron = [
    cam.project(x - width / 2 - 260, y, z + 260),
    cam.project(x - width / 2, y, z + 260),
    cam.project(x - width / 2, y, z + 760),
    cam.project(x - width / 2 - 260, y, z + 760),
  ];
  if (apron.every(Boolean)) poly(ctx, apron, "#565b61");
  // Centreline dashes.
  ctx.fillStyle = "#f4f1e4";
  for (let i = 0; i < 11; i++) {
    const zz = z - length / 2 + 130 + i * 145;
    const p1 = cam.project(x - 7, y + 1, zz);
    const p2 = cam.project(x + 7, y + 1, zz);
    const p3 = cam.project(x + 7, y + 1, zz + 82);
    const p4 = cam.project(x - 7, y + 1, zz + 82);
    if (p1 && p2 && p3 && p4) poly(ctx, [p1, p2, p3, p4], "#f4f1e4");
  }
  // Threshold piano keys at both ends.
  for (const endZ of [z - length / 2 + 26, z + length / 2 - 110]) {
    for (let i = -2; i <= 2; i++) {
      const xx = x + i * 27;
      const p1 = cam.project(xx - 9, y + 1, endZ);
      const p2 = cam.project(xx + 9, y + 1, endZ);
      const p3 = cam.project(xx + 9, y + 1, endZ + 84);
      const p4 = cam.project(xx - 9, y + 1, endZ + 84);
      if (p1 && p2 && p3 && p4) poly(ctx, [p1, p2, p3, p4], "#ffffff");
    }
  }
  // Edge lights, brighter at dusk and in the storm.
  const lit = mission.weather === "dusk" || mission.weather === "storm";
  for (let i = 0; i <= 12; i++) {
    const zz = z - length / 2 + (length * i) / 12;
    for (const side of [-1, 1]) {
      const p = cam.project(x + side * (width / 2 + 16), y + 7, zz);
      if (!p) continue;
      const r = clamp(p.scale * 9, 1.4, 7);
      ctx.fillStyle = lit ? "#ffd97a" : "#fff2c0";
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
      if (lit) {
        ctx.fillStyle = "rgba(255,205,100,0.28)";
        ctx.beginPath(); ctx.arc(p.x, p.y, r * 3.1, 0, Math.PI * 2); ctx.fill();
      }
    }
  }
}

// Lantern rings: glowing hoops standing over the route. The active ring
// pulses gold, finished rings fade mint, the rest wait pale.
export function drawRings(ctx, cam, rings, activeIndex, time) {
  const sorted = [...rings].sort((a, b) => {
    const pa = cam.project(a.x, a.y, a.z), pb = cam.project(b.x, b.y, b.z);
    return (pb ? pb.depth : 0) - (pa ? pa.depth : 0);
  });
  for (const ring of sorted) {
    const centre = cam.project(ring.x, ring.y, ring.z);
    if (!centre) continue;
    const isActive = ring.index === activeIndex && !ring.done;
    const pulse = isActive ? 1 + Math.sin(time * 4.2) * 0.035 : 1;
    const pts = [];
    for (let i = 0; i <= 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      const p = cam.project(
        ring.x + Math.cos(a) * ring.radius * pulse,
        ring.y + Math.sin(a) * ring.radius * pulse,
        ring.z,
      );
      if (p) pts.push(p);
    }
    if (pts.length < 8) continue;
    const colour = ring.done ? "127,224,195" : isActive ? "255,190,64" : "235,248,255";
    ctx.beginPath();
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
    ctx.fillStyle = `rgba(${colour},${isActive ? 0.13 : ring.done ? 0.02 : 0.05})`;
    ctx.fill();
    ctx.strokeStyle = `rgba(${colour},${ring.done ? 0.3 : isActive ? 0.95 : 0.5})`;
    ctx.lineWidth = clamp(centre.scale * 26, 2, 15);
    ctx.stroke();
    ctx.strokeStyle = "rgba(255,255,255,0.85)";
    ctx.lineWidth = clamp(centre.scale * 7, 1, 4);
    ctx.stroke();
    // Lantern bulbs around the hoop.
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + time * (isActive ? 0.7 : 0.12);
      const p = cam.project(
        ring.x + Math.cos(a) * ring.radius * pulse,
        ring.y + Math.sin(a) * ring.radius * pulse,
        ring.z,
      );
      if (!p) continue;
      ctx.fillStyle = ring.done ? "#7fe0c3" : "#ffe9a8";
      ctx.beginPath();
      ctx.arc(p.x, p.y, clamp(p.scale * 15, 1.6, 8), 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawProp(ctx, cam, prop, time) {
  const base = cam.project(prop.x, prop.y, prop.z);
  if (!base || base.depth > 9500 || base.depth < 430) return;
  const s = Math.min(base.scale, prop.kind === "palm" || prop.kind === "hut" ? 0.5 : 0.6);
  if (prop.kind === "palm") {
    const top = cam.project(prop.x + 14 * prop.s, prop.y + 95 * prop.s, prop.z);
    if (!top) return;
    ctx.strokeStyle = "#6d4c2f";
    ctx.lineWidth = clamp(s * 9, 1, 5);
    ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(top.x, top.y); ctx.stroke();
    ctx.strokeStyle = "#2e7d46";
    ctx.lineWidth = clamp(s * 6, 1, 4);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + prop.x * 0.01;
      ctx.beginPath();
      ctx.moveTo(top.x, top.y);
      ctx.quadraticCurveTo(
        top.x + Math.cos(a) * s * 62, top.y - s * 30,
        top.x + Math.cos(a) * s * 92, top.y + s * 26,
      );
      ctx.stroke();
    }
  } else if (prop.kind === "hut") {
    const w = s * 74, h = s * 44;
    ctx.fillStyle = "#e8dcc0";
    ctx.fillRect(base.x - w / 2, base.y - h, w, h);
    ctx.fillStyle = "#a85b32";
    ctx.beginPath();
    ctx.moveTo(base.x - w * 0.62, base.y - h);
    ctx.lineTo(base.x, base.y - h - s * 42);
    ctx.lineTo(base.x + w * 0.62, base.y - h);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#5a3a22";
    ctx.fillRect(base.x - w * 0.11, base.y - h * 0.62, w * 0.22, h * 0.62);
  } else if (prop.kind === "lighthouse") {
    const h = s * 330, w = s * 52;
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = i % 2 ? "#f2ede0" : "#d84f35";
      const y0 = base.y - (h * i) / 5, y1 = base.y - (h * (i + 1)) / 5;
      const w0 = w * (1 - i * 0.07), w1 = w * (1 - (i + 1) * 0.07);
      poly(ctx, [
        { x: base.x - w0 / 2, y: y0 }, { x: base.x + w0 / 2, y: y0 },
        { x: base.x + w1 / 2, y: y1 }, { x: base.x - w1 / 2, y: y1 },
      ], ctx.fillStyle);
    }
    const lampY = base.y - h - s * 26;
    ctx.fillStyle = "#ffe9a8";
    ctx.beginPath(); ctx.arc(base.x, lampY, clamp(s * 26, 2, 13), 0, Math.PI * 2); ctx.fill();
    const sweep = Math.sin(time * 0.7) * 0.8;
    ctx.fillStyle = "rgba(255,233,168,0.20)";
    ctx.beginPath();
    ctx.moveTo(base.x, lampY);
    ctx.lineTo(base.x + Math.sin(sweep) * s * 620, lampY + s * 90);
    ctx.lineTo(base.x + Math.sin(sweep + 0.16) * s * 620, lampY + s * 190);
    ctx.closePath(); ctx.fill();
  } else if (prop.kind === "tower") {
    const w = s * 66, h = s * 210;
    ctx.fillStyle = "#d9d2bd";
    ctx.fillRect(base.x - w / 2, base.y - h, w, h);
    ctx.fillStyle = "#17456b";
    ctx.fillRect(base.x - w * 0.72, base.y - h - s * 52, w * 1.44, s * 52);
    ctx.fillStyle = "#bfe8ff";
    ctx.fillRect(base.x - w * 0.62, base.y - h - s * 44, w * 1.24, s * 30);
    ctx.fillStyle = "#d84f35";
    ctx.beginPath();
    ctx.moveTo(base.x - w * 0.8, base.y - h - s * 52);
    ctx.lineTo(base.x, base.y - h - s * 96);
    ctx.lineTo(base.x + w * 0.8, base.y - h - s * 52);
    ctx.closePath(); ctx.fill();
  } else if (prop.kind === "hangar") {
    const w = s * 330, h = s * 130;
    ctx.fillStyle = "#7d8a94";
    ctx.beginPath();
    ctx.moveTo(base.x - w / 2, base.y);
    ctx.quadraticCurveTo(base.x, base.y - h * 1.7, base.x + w / 2, base.y);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#4c5a63";
    ctx.beginPath();
    ctx.moveTo(base.x - w * 0.34, base.y);
    ctx.quadraticCurveTo(base.x, base.y - h * 1.25, base.x + w * 0.34, base.y);
    ctx.closePath(); ctx.fill();
  }
}

export function drawProps(ctx, cam, props, time) {
  const visible = props
    .map((prop) => ({ prop, p: cam.project(prop.x, prop.y, prop.z) }))
    .filter((v) => v.p && v.p.depth < 9500)
    .sort((a, b) => b.p.depth - a.p.depth);
  for (const v of visible) drawProp(ctx, cam, v.prop, time);
}

export function drawClouds(ctx, cam, clouds, mission, plane) {
  const storm = mission.weather === "storm";
  const sorted = clouds
    .map((c) => {
      // Wrap clouds around the plane so the sky never empties.
      let x = c.x, z = c.z;
      while (x - plane.x > 10000) x -= 20000;
      while (x - plane.x < -10000) x += 20000;
      while (z - plane.z > 9000) z -= 19000;
      while (z - plane.z < -11000) z += 19000;
      return { ...c, x, z, p: cam.project(x, c.y, z) };
    })
    .filter((c) => c.p && c.p.depth > 1100)
    .sort((a, b) => b.p.depth - a.p.depth);
  for (const c of sorted) {
    const w = Math.min(c.s * c.p.scale * 1.25, 460), h = w * 0.22;
    if (w < 14) continue;
    ctx.fillStyle = storm ? "rgba(96,112,128,0.78)" : "rgba(255,252,246,0.84)";
    for (const [ox, oy, s] of [[0, 0, 1], [-0.34, 0.14, 0.66], [0.36, 0.12, 0.72], [0.05, -0.22, 0.6]]) {
      ctx.beginPath();
      ctx.ellipse(c.p.x + ox * w, c.p.y + oy * h, (w / 2) * s, h * s, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = storm ? "rgba(70,84,100,0.5)" : "rgba(190,215,235,0.45)";
    ctx.beginPath();
    ctx.ellipse(c.p.x, c.p.y + h * 0.42, w * 0.42, h * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

// The courier plane from behind and above: cream fuselage, ember wings,
// teal cheatline, glass canopy, spinning prop disc and lit nav lights.
export function drawPlane(ctx, plane, time) {
  const cx = W / 2, cy = H * 0.585;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(plane.bank * 0.92);
  const bob = Math.sin(time * 2.1) * 2.2;
  ctx.translate(0, bob);

  // Main wing with ailerons and ember tips.
  const wingGrad = ctx.createLinearGradient(-330, 0, 330, 0);
  wingGrad.addColorStop(0, "#c94a26");
  wingGrad.addColorStop(0.18, "#e4572e");
  wingGrad.addColorStop(0.5, "#f2e3c2");
  wingGrad.addColorStop(0.82, "#e4572e");
  wingGrad.addColorStop(1, "#c94a26");
  ctx.fillStyle = wingGrad;
  ctx.beginPath();
  ctx.moveTo(-338, 26);
  ctx.quadraticCurveTo(-180, -16, -46, -8);
  ctx.lineTo(46, -8);
  ctx.quadraticCurveTo(180, -16, 338, 26);
  ctx.quadraticCurveTo(190, 44, 52, 40);
  ctx.lineTo(-52, 40);
  ctx.quadraticCurveTo(-190, 44, -338, 26);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "rgba(90,40,20,0.45)";
  ctx.lineWidth = 2;
  ctx.stroke();
  // Aileron hinge lines, deflecting with the bank.
  ctx.strokeStyle = "rgba(90,40,20,0.55)";
  for (const side of [-1, 1]) {
    const lift = side * plane.bank * 13;
    ctx.beginPath();
    ctx.moveTo(side * 205, 30 + lift * 0.3);
    ctx.lineTo(side * 322, 27 + lift);
    ctx.stroke();
  }
  // Roundels on the wings.
  for (const side of [-1, 1]) {
    ctx.fillStyle = "#12808a";
    ctx.beginPath(); ctx.ellipse(side * 248, 16, 34, 11, side * 0.05, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#ffe9a8";
    ctx.beginPath(); ctx.ellipse(side * 248, 16, 17, 6, side * 0.05, 0, Math.PI * 2); ctx.fill();
  }

  // Fuselage tapering away to the nose.
  const bodyGrad = ctx.createLinearGradient(-52, 0, 52, 0);
  bodyGrad.addColorStop(0, "#d9c49a");
  bodyGrad.addColorStop(0.5, "#fff6e3");
  bodyGrad.addColorStop(1, "#d9c49a");
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.moveTo(-34, 148);
  ctx.quadraticCurveTo(-54, 40, -40, -34);
  ctx.quadraticCurveTo(-26, -104, 0, -118);
  ctx.quadraticCurveTo(26, -104, 40, -34);
  ctx.quadraticCurveTo(54, 40, 34, 148);
  ctx.quadraticCurveTo(0, 160, -34, 148);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = "rgba(90,60,30,0.4)";
  ctx.stroke();
  // Teal cheatlines.
  ctx.strokeStyle = "#12808a";
  ctx.lineWidth = 7;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * 36, 138);
    ctx.quadraticCurveTo(side * 50, 30, side * 34, -52);
    ctx.stroke();
  }
  // Tailplane and fin, nearest the camera, over the rear fuselage.
  ctx.fillStyle = "#e4572e";
  ctx.beginPath();
  ctx.moveTo(-132, 122);
  ctx.quadraticCurveTo(0, 100, 132, 122);
  ctx.quadraticCurveTo(62, 146, 0, 144);
  ctx.quadraticCurveTo(-62, 146, -132, 122);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = "rgba(90,40,20,0.45)";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = "#12808a";
  ctx.beginPath();
  ctx.moveTo(-10, 148);
  ctx.quadraticCurveTo(-14, 72, 0, 54);
  ctx.quadraticCurveTo(16, 74, 12, 148);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#ffe9a8";
  ctx.font = "bold 21px 'Trebuchet MS', sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("✦", 0, 110);

  // Cargo panniers slung under the wing roots.
  for (const side of [-1, 1]) {
    ctx.fillStyle = "#8a5a33";
    ctx.beginPath();
    ctx.ellipse(side * 74, 52, 30, 17, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#5f3c1f";
    ctx.lineWidth = 3;
    ctx.stroke();
  }
  // Glass canopy with a sky reflection and the pilot's helmet.
  const canopy = ctx.createLinearGradient(0, -92, 0, 6);
  canopy.addColorStop(0, "#bfeaff");
  canopy.addColorStop(0.55, "#3d7ea6");
  canopy.addColorStop(1, "#17456b");
  ctx.fillStyle = canopy;
  ctx.beginPath();
  ctx.ellipse(0, -38, 30, 56, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#f2b879";
  ctx.beginPath(); ctx.arc(0, -22, 13, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#e4572e";
  ctx.beginPath(); ctx.arc(0, -27, 13, Math.PI, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.75)";
  ctx.beginPath(); ctx.ellipse(-11, -66, 7, 20, 0.35, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "#0b2239";
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.ellipse(0, -38, 30, 56, 0, 0, Math.PI * 2); ctx.stroke();

  // Propeller disc at the nose, blurred by speed.
  const blur = 0.16 + plane.throttle * 0.2;
  ctx.fillStyle = `rgba(30,34,40,${blur})`;
  ctx.beginPath(); ctx.ellipse(0, -122, 86, 15, 0, 0, Math.PI * 2); ctx.fill();
  const bladeA = time * (14 + plane.throttle * 46);
  ctx.strokeStyle = "rgba(40,36,32,0.8)";
  ctx.lineWidth = 6;
  for (const off of [0, Math.PI]) {
    ctx.beginPath();
    ctx.moveTo(0, -122);
    ctx.lineTo(Math.cos(bladeA + off) * 82, -122 + Math.sin(bladeA + off) * 13);
    ctx.stroke();
  }
  ctx.fillStyle = "#e8a33d";
  ctx.beginPath(); ctx.arc(0, -122, 9, 0, Math.PI * 2); ctx.fill();

  // Navigation lights: red left, green right, strobing white tail.
  const strobe = (time % 1.1) < 0.07;
  for (const [x, colour] of [[-338, "#ff4d4d"], [338, "#3dff7a"]]) {
    ctx.fillStyle = colour;
    ctx.beginPath(); ctx.arc(x, 26, 6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = colour + "44";
    ctx.beginPath(); ctx.arc(x, 26, 17, 0, Math.PI * 2); ctx.fill();
  }
  if (strobe) {
    ctx.fillStyle = "rgba(255,255,255,0.9)";
    ctx.beginPath(); ctx.arc(0, 152, 7, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

// Soft shadow blob where the plane's sun-shadow falls on the ground.
export function drawPlaneShadow(ctx, cam, plane) {
  const ground = terrainHeight(plane.x, plane.z);
  const p = cam.project(plane.x + 120, Math.max(ground, 0) + 3, plane.z + 60);
  if (!p) return;
  const heightAbove = clamp(plane.y - ground, 0, 1400);
  const alpha = clamp(0.34 - heightAbove / 4200, 0.04, 0.34);
  ctx.fillStyle = `rgba(8,30,40,${alpha})`;
  ctx.beginPath();
  ctx.ellipse(p.x, p.y, clamp(p.scale * 300, 8, 190), clamp(p.scale * 66, 3, 42),
    -plane.bank * 0.4, 0, Math.PI * 2);
  ctx.fill();
}

// Frigate birds riding thermals: simple flapping silhouettes that make
// the altitude feel inhabited and give the eye a speed reference.
export function drawBirds(ctx, cam, flocks, time) {
  ctx.strokeStyle = "rgba(20,34,46,0.85)";
  ctx.lineCap = "round";
  for (const flock of flocks) {
    for (let i = 0; i < flock.count; i++) {
      const a = time * 0.14 + (i / flock.count) * Math.PI * 2;
      const x = flock.x + Math.cos(a) * flock.radius;
      const z = flock.z + Math.sin(a) * flock.radius;
      const y = flock.y + Math.sin(time * 0.7 + i * 1.7) * 34;
      const p = cam.project(x, y, z);
      if (!p || p.depth > 8000 || p.depth < 750) continue;
      const s = clamp(p.scale * 40, 2.5, 13);
      const flap = Math.sin(time * 6 + i * 2.3) * s * 0.55;
      ctx.lineWidth = clamp(s * 0.16, 1, 3);
      ctx.beginPath();
      ctx.moveTo(p.x - s, p.y - flap);
      ctx.quadraticCurveTo(p.x - s * 0.35, p.y + s * 0.22, p.x, p.y);
      ctx.quadraticCurveTo(p.x + s * 0.35, p.y + s * 0.22, p.x + s, p.y - flap);
      ctx.stroke();
    }
  }
}

export function drawRain(ctx, time, wind) {
  ctx.strokeStyle = "rgba(210,230,245,0.5)";
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  for (let i = 0; i < 150; i++) {
    const seed = i * 137.5;
    const x = ((seed * 7.3 + time * (260 + wind * 90)) % (W + 120)) - 60;
    const y = ((seed * 3.1 + time * 980) % (H + 80)) - 40;
    ctx.moveTo(x, y);
    ctx.lineTo(x - 9 - wind * 3, y + 30);
  }
  ctx.stroke();
}

export function drawParticles(ctx, cam, particles) {
  for (const p of particles) {
    const s = cam.project(p.x, p.y, p.z);
    if (!s) continue;
    ctx.fillStyle = p.colour;
    ctx.globalAlpha = clamp(p.life, 0, 1);
    ctx.beginPath();
    ctx.arc(s.x, s.y, clamp(s.scale * p.size, 1, 16), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// ---- HUD instruments -------------------------------------------------------

function panel(ctx, x, y, w, h, alpha = 0.52) {
  ctx.fillStyle = `rgba(6,24,38,${alpha})`;
  ctx.strokeStyle = "rgba(140,255,205,0.4)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 12);
  ctx.fill();
  ctx.stroke();
}

function hudText(ctx, text, x, y, size, colour = PALETTE.hud, align = "center", weight = "bold") {
  ctx.fillStyle = colour;
  ctx.font = `${weight} ${size}px 'Trebuchet MS', 'Segoe UI', sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  ctx.fillText(text, x, y);
}

function drawCompass(ctx, plane) {
  const cx = W / 2, y = 44, half = 300;
  panel(ctx, cx - half - 14, 14, half * 2 + 28, 58);
  const headingDeg = ((plane.heading * 180) / Math.PI % 360 + 360) % 360;
  ctx.save();
  ctx.beginPath();
  ctx.rect(cx - half, 18, half * 2, 50);
  ctx.clip();
  for (let deg = -60; deg <= 60; deg += 5) {
    const world = Math.round((headingDeg + deg) / 5) * 5;
    const offset = ((world - headingDeg + 540) % 360) - 180;
    const x = cx + offset * 5.2;
    const norm = ((world % 360) + 360) % 360;
    const major = norm % 30 === 0;
    ctx.strokeStyle = PALETTE.hudDim;
    ctx.lineWidth = major ? 2.4 : 1.2;
    ctx.beginPath();
    ctx.moveTo(x, 58);
    ctx.lineTo(x, major ? 40 : 48);
    ctx.stroke();
    if (major) {
      const label = { 0: "N", 90: "E", 180: "S", 270: "W" }[norm] || String(norm / 10).padStart(2, "0");
      hudText(ctx, label, x, 30, 17, label.length === 1 ? "#ffe9a8" : PALETTE.hud);
    }
  }
  ctx.restore();
  // Lubber line and digital heading.
  ctx.fillStyle = "#ffe9a8";
  ctx.beginPath();
  ctx.moveTo(cx - 9, 14); ctx.lineTo(cx + 9, 14); ctx.lineTo(cx, 30);
  ctx.closePath(); ctx.fill();
  hudText(ctx, `${String(Math.round(headingDeg)).padStart(3, "0")}°`, cx, 88, 21, "#ffe9a8");
  void y;
}

function drawTape(ctx, x, label, value, unit, step, format) {
  const y0 = 292, y1 = 592, cy = (y0 + y1) / 2;
  panel(ctx, x, y0 - 16, 104, y1 - y0 + 32);
  hudText(ctx, label, x + 52, y0 + 8, 15, PALETTE.hudDim);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x + 4, y0 + 36, 96, y1 - y0 - 62);
  ctx.clip();
  const base = Math.round(value / step) * step;
  for (let v = base - step * 6; v <= base + step * 6; v += step) {
    if (v < 0) continue;
    const y = cy - ((v - value) / step) * 34;
    ctx.strokeStyle = PALETTE.hudDim;
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(x + 66, y); ctx.lineTo(x + 88, y); ctx.stroke();
    hudText(ctx, format(v), x + 34, y, 16, PALETTE.hud);
  }
  ctx.restore();
  // Current-value window with a pointer.
  ctx.fillStyle = "#0a2c3a";
  ctx.strokeStyle = "#ffe9a8";
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.roundRect(x + 8, cy - 24, 88, 48, 8); ctx.fill(); ctx.stroke();
  hudText(ctx, format(Math.round(value)), x + 52, cy - 7, 25, "#ffffff");
  hudText(ctx, unit, x + 52, cy + 15, 13, PALETTE.hudDim);
}

function drawGaugeBar(ctx, x, y, w, label, fraction, colour, text) {
  hudText(ctx, label, x, y, 14, PALETTE.hudDim, "left");
  ctx.fillStyle = "rgba(255,255,255,0.14)";
  ctx.beginPath(); ctx.roundRect(x + 74, y - 8, w, 16, 8); ctx.fill();
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.roundRect(x + 74, y - 8, Math.max(10, w * clamp(fraction, 0, 1)), 16, 8);
  ctx.fill();
  hudText(ctx, text, x + 84 + w, y, 15, "#ffffff", "left");
}

function drawArtificialHorizon(ctx, plane, cx, cy, r) {
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(-plane.bank);
  const pitchPx = plane.pitch * r * 1.15;
  ctx.fillStyle = "#3d8fc4";
  ctx.fillRect(-r * 1.6, -r * 1.6 + pitchPx, r * 3.2, r * 1.6);
  ctx.fillStyle = "#8a5a33";
  ctx.fillRect(-r * 1.6, pitchPx, r * 3.2, r * 1.6);
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.moveTo(-r * 1.6, pitchPx); ctx.lineTo(r * 1.6, pitchPx); ctx.stroke();
  ctx.strokeStyle = "rgba(255,255,255,0.65)";
  ctx.lineWidth = 1.6;
  for (const off of [-0.45, -0.22, 0.22, 0.45]) {
    ctx.beginPath();
    ctx.moveTo(-r * 0.34, pitchPx + off * r);
    ctx.lineTo(r * 0.34, pitchPx + off * r);
    ctx.stroke();
  }
  ctx.restore();
  // Fixed aircraft symbol and bezel.
  ctx.strokeStyle = "#ffe9a8";
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.62, cy); ctx.lineTo(cx - r * 0.2, cy);
  ctx.lineTo(cx, cy + r * 0.14); ctx.lineTo(cx + r * 0.2, cy);
  ctx.lineTo(cx + r * 0.62, cy);
  ctx.stroke();
  ctx.strokeStyle = "rgba(185,255,217,0.75)";
  ctx.lineWidth = 2.6;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
}

function drawMinimap(ctx, state) {
  const x = W - 216, y = 92, w = 188, h = 172;
  panel(ctx, x, y, w, h, 0.5);
  hudText(ctx, "EMBER CHART", x + w / 2, y + 17, 13, PALETTE.hudDim);
  const scale = w / 17000;
  const toMap = (wx, wz) => [x + w / 2 + (wx - state.plane.x) * scale, y + h / 2 + (wz - state.plane.z) * scale];
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x + 5, y + 28, w - 10, h - 36, 8); ctx.clip();
  ctx.fillStyle = "rgba(18,90,116,0.75)";
  ctx.fillRect(x, y, w, h);
  // Island blobs from the same seeds the terrain uses (approx circles).
  ctx.fillStyle = "rgba(96,168,96,0.9)";
  for (const [ix, iz, radius] of state.islands) {
    const [mx, my] = toMap(ix, iz);
    ctx.beginPath();
    ctx.ellipse(mx, my, radius * scale * 0.82, radius * scale * 0.82, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  const [rx, ry] = toMap(RUNWAY.x, RUNWAY.z);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(rx - 2, ry - 9, 4, 18);
  if (state.target) {
    const [tx, ty] = toMap(state.target.x, state.target.z);
    ctx.strokeStyle = "#ffbe40";
    ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.arc(clamp(tx, x + 12, x + w - 12), clamp(ty, y + 38, y + h - 12), 7, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.restore();
  // Own ship: a little arrow at centre, rotated to heading.
  ctx.save();
  ctx.translate(x + w / 2, y + h / 2);
  ctx.rotate(state.plane.heading);
  ctx.fillStyle = "#ffe9a8";
  ctx.beginPath();
  ctx.moveTo(0, -11); ctx.lineTo(7, 9); ctx.lineTo(0, 4); ctx.lineTo(-7, 9);
  ctx.closePath(); ctx.fill();
  ctx.restore();
  hudText(ctx, "N ↑", x + w - 24, y + 17, 13, "#ffe9a8");
}

export function drawHud(ctx, state) {
  const { plane, mission } = state;
  drawCompass(ctx, plane);
  drawTape(ctx, 26, "SPEED", plane.speed, "KT", 20, (v) => String(v));
  drawTape(ctx, W - 130, "ALTITUDE", Math.max(0, plane.y), "FT", 200, (v) => String(v));
  drawMinimap(ctx, state);

  // Objective card, top left, with score and clock inside it.
  panel(ctx, 26, 92, 404, 122);
  hudText(ctx, mission.name.toUpperCase(), 44, 114, 16, "#ffe9a8", "left");
  hudText(ctx, state.objective, 44, 140, 19, "#ffffff", "left");
  hudText(ctx, state.objectiveSub, 44, 164, 14.5, PALETTE.hudDim, "left");
  hudText(ctx, `SCORE ${state.score}`, 44, 192, 16, "#ffffff", "left");
  const mins = Math.floor(state.elapsed / 60), secs = Math.floor(state.elapsed % 60);
  hudText(ctx, `TIME ${mins}:${String(secs).padStart(2, "0")}`, 252, 192, 16, PALETTE.hud, "left");

  // Bottom instrument panel: horizon, throttle, fuel, hull, cargo.
  const py = H - 138;
  panel(ctx, W / 2 - 430, py, 860, 122, 0.58);
  drawArtificialHorizon(ctx, plane, W / 2 - 336, py + 52, 44);
  hudText(ctx, "ATTITUDE", W / 2 - 336, py + 108, 11, PALETTE.hudDim);
  drawGaugeBar(ctx, W / 2 - 252, py + 32, 186, "THROTTLE", plane.throttle, "#e8a33d",
    `${Math.round(plane.throttle * 100)}%`);
  drawGaugeBar(ctx, W / 2 - 252, py + 66, 186, "FUEL", plane.fuel / 100,
    plane.fuel < 22 ? PALETTE.danger : "#7fe0c3", `${Math.round(plane.fuel)}%`);
  drawGaugeBar(ctx, W / 2 + 84, py + 32, 186, "HULL", plane.hull / 100,
    plane.hull < 35 ? PALETTE.danger : "#8fd0f2", `${Math.round(plane.hull)}%`);
  // Cargo pips and vertical speed.
  hudText(ctx, "CARGO", W / 2 + 84, py + 66, 14, PALETTE.hudDim, "left");
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = i < state.cargoLeft ? "#e8a33d" : "rgba(255,255,255,0.16)";
    ctx.beginPath();
    ctx.roundRect(W / 2 + 158 + i * 34, py + 56, 26, 20, 4);
    ctx.fill();
  }
  const vs = Math.round(plane.verticalSpeed * 6);
  hudText(ctx, `V/S ${vs >= 0 ? "+" : ""}${vs}`, W / 2 + 306, py + 66, 16,
    vs < -55 ? PALETTE.warn : PALETTE.hud, "left");
  hudText(ctx, state.cameraMode === "cockpit" ? "CAM · COCKPIT (C)" : "CAM · CHASE (C)",
    W / 2 + 412, py + 102, 12, PALETTE.hudDim, "right");

  // Flight-path marker at centre.
  ctx.strokeStyle = "rgba(255,233,168,0.9)";
  ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.arc(W / 2, H * 0.455, 13, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(W / 2 - 30, H * 0.455); ctx.lineTo(W / 2 - 16, H * 0.455);
  ctx.moveTo(W / 2 + 16, H * 0.455); ctx.lineTo(W / 2 + 30, H * 0.455);
  ctx.stroke();

  // Target diamond with range, clamped to the screen edge when off-view.
  if (state.targetScreen) {
    const t = state.targetScreen;
    const x = clamp(t.x, 70, W - 70), y = clamp(t.y, 120, H - 190);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.PI / 4);
    ctx.strokeStyle = "#ffbe40";
    ctx.lineWidth = 3;
    ctx.strokeRect(-13, -13, 26, 26);
    ctx.restore();
    hudText(ctx, `${state.target.label} · ${state.targetRange}`, x, y + 34, 16, "#ffe9a8");
  }

  if (state.warning) {
    const flash = Math.sin(state.time * 7) > -0.2;
    if (flash) {
      panel(ctx, W / 2 - 210, 116, 420, 46, 0.66);
      hudText(ctx, state.warning, W / 2, 140, 22, PALETTE.warn);
    }
  }
  if (state.toast && state.time < state.toastUntil) {
    panel(ctx, W / 2 - 300, H - 196, 600, 48, 0.62);
    hudText(ctx, state.toast, W / 2, H - 172, 21, "#ffffff");
  }
}

export { panel, hudText, clamp, lerp };
