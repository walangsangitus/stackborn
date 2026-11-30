// The visible body: a humanoid figure built FROM the LIFO stack.
// Head = top block, torso bands = the blocks below it, limbs tinted by their average colour.
// Everything is geometry only: the stack, hardness, reach and fall rules live elsewhere.

import { BLOCKS, ATLAS_TILES } from './config.js';

const LIMB_TILE = 11;
const CORNERS = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];
const ORDER = [0, 1, 2, 0, 2, 3];
const FACE_SHADE = [0.94, 0.62, 1.0, 0.42, 0.72, 0.56];
const LIMB_SHADE = [0.9, 0.62, 1.0, 0.44, 0.74, 0.58];

function hexRgb(hex) {
  if (typeof hex !== 'string' || !/^#[0-9a-f]{6}$/i.test(hex)) return [1, 1, 1];
  return [parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255];
}

/** Average the colour of the blocks nearest the top, so limbs belong to the figure. */
function limbTint(stack) {
  const near = stack.slice(-4);
  const acc = [0, 0, 0];
  for (const id of near) {
    const block = BLOCKS[id];
    if (!block) continue;
    const c = hexRgb(block.ink);
    acc[0] += c[0];
    acc[1] += c[1];
    acc[2] += c[2];
  }
  const n = Math.max(1, near.length);
  return [Math.min(1, (acc[0] / n) * 1.18), Math.min(1, (acc[1] / n) * 1.18), Math.min(1, (acc[2] / n) * 1.18)];
}

function rotateX(p, pivot, angle) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const y = p[1] - pivot[1];
  const z = p[2] - pivot[2];
  return [p[0], pivot[1] + y * c - z * s, pivot[2] + y * s + z * c];
}

/**
 * One box in figure-local space (x right, y up, z forward), optionally rotated about the
 * local X axis around a pivot, then placed in the world through the figure's basis.
 */
function emitBox(out, box) {
  const { origin, basis, center, size, pivot, rotX, tile, tileTop, tileBottom, glow, tint, shade } = box;
  const faces = [
    { o: [size[0] / 2, -size[1] / 2, -size[2] / 2], t1: [0, 0, size[2]], t2: [0, size[1], 0], s: FACE_SHADE[0], t: tile },
    { o: [-size[0] / 2, -size[1] / 2, -size[2] / 2], t1: [0, 0, size[2]], t2: [0, size[1], 0], s: FACE_SHADE[1], t: tile },
    { o: [-size[0] / 2, size[1] / 2, -size[2] / 2], t1: [size[0], 0, 0], t2: [0, 0, size[2]], s: FACE_SHADE[2], t: tileTop },
    { o: [-size[0] / 2, -size[1] / 2, -size[2] / 2], t1: [size[0], 0, 0], t2: [0, 0, size[2]], s: FACE_SHADE[3], t: tileBottom },
    { o: [-size[0] / 2, -size[1] / 2, size[2] / 2], t1: [size[0], 0, 0], t2: [0, size[1], 0], s: FACE_SHADE[4], t: tile },
    { o: [-size[0] / 2, -size[1] / 2, -size[2] / 2], t1: [size[0], 0, 0], t2: [0, size[1], 0], s: FACE_SHADE[5], t: tile },
  ];
  for (const face of faces) {
    const u0 = (face.t + 0.04) / ATLAS_TILES;
    const u1 = (face.t + 0.96) / ATLAS_TILES;
    for (let k = 0; k < 6; k++) {
      const c = CORNERS[ORDER[k]];
      let p = [
        center[0] + face.o[0] + c[0] * face.t1[0] + c[1] * face.t2[0],
        center[1] + face.o[1] + c[0] * face.t1[1] + c[1] * face.t2[1],
        center[2] + face.o[2] + c[0] * face.t1[2] + c[1] * face.t2[2],
      ];
      if (rotX) p = rotateX(p, pivot, rotX);
      out.push(
        origin[0] + basis.r[0] * p[0] + basis.u[0] * p[1] + basis.f[0] * p[2],
        origin[1] + basis.r[1] * p[0] + basis.u[1] * p[1] + basis.f[1] * p[2],
        origin[2] + basis.r[2] * p[0] + basis.u[2] * p[1] + basis.f[2] * p[2],
        face.s * (shade ?? 1),
        glow || 0,
        tint[0],
        tint[1],
        tint[2],
        u0 + (u1 - u0) * c[0],
        0.04 + 0.92 * (1 - c[1])
      );
    }
  }
}

function figureMetrics(n) {
  const height = 1.28 + 0.105 * Math.min(n, 20) + Math.max(0, n - 20) * 0.03;
  const bulk = 0.86 + Math.min(n, 14) * 0.026;
  return {
    height,
    bulk,
    legH: height * 0.34,
    torsoH: height * 0.45,
    headH: height * 0.21,
    legW: 0.2 * bulk,
    legD: 0.22 * bulk,
    torsoW: 0.6 * bulk,
    torsoD: 0.36 * bulk,
    armW: 0.16 * bulk,
    headW: 0.55 * bulk,
    headD: 0.43 * bulk,
  };
}

/**
 * The third-person figure. Returns the mesh plus the two eye points on the head block.
 * `walk` is a phase, `moving` 0..1, `time` seconds for idle sway.
 */
export function buildGolem(stack, cx, feetY, cz, opts = {}) {
  const out = [];
  const n = Math.max(1, stack.length);
  const m = figureMetrics(n);
  const yaw = opts.yaw || 0;
  const origin = [cx, feetY, cz];
  const basis = {
    r: [Math.cos(yaw), 0, Math.sin(yaw)],
    u: [0, 1, 0],
    f: [Math.sin(yaw), 0, -Math.cos(yaw)],
  };
  const moving = opts.moving || 0;
  const swing = moving * 0.62 * Math.sin(opts.walk || 0);
  const idle = Math.sin((opts.time || 0) * 1.7) * 0.055 * (1 - moving);
  const tint = limbTint(stack);
  const dark = [tint[0] * 0.82, tint[1] * 0.82, tint[2] * 0.82];
  const white = [1, 1, 1];

  const shoulderY = m.legH + m.torsoH - 0.05;
  const shoulderX = m.torsoW / 2 + m.armW * 0.55;
  const armLen = m.torsoH * 0.92;

  // Torso: one band per block under the head, bottom of the stack at the waist.
  const torsoCount = n > 1 ? n - 1 : 1;
  const bandH = m.torsoH / torsoCount;
  for (let i = 0; i < torsoCount; i++) {
    const block = BLOCKS[n > 1 ? stack[i] : stack[0]];
    if (!block) continue;
    const inset = i % 2 === 0 ? 1 : 0.965;
    emitBox(out, {
      origin,
      basis,
      center: [0, m.legH + (i + 0.5) * bandH, 0],
      size: [m.torsoW * inset, bandH * 0.98, m.torsoD * inset],
      pivot: [0, m.legH, 0],
      rotX: idle * 0.4,
      tile: block.side,
      tileTop: block.top,
      tileBottom: block.bottom,
      glow: block.glow,
      tint: white,
      shade: i % 2 === 0 ? 1 : 0.93,
    });
  }

  // Head: exactly the top block, banded like the rest but with the eyes on its face.
  const headBlock = BLOCKS[stack[stack.length - 1]] || BLOCKS[1];
  emitBox(out, {
    origin,
    basis,
    center: [0, m.legH + m.torsoH + m.headH / 2, 0],
    size: [m.headW, m.headH, m.headD],
    pivot: [0, m.legH + m.torsoH, 0],
    rotX: idle * 0.3,
    tile: headBlock.side,
    tileTop: headBlock.top,
    tileBottom: headBlock.bottom,
    glow: headBlock.glow,
    tint: white,
  });

  // Arms swing opposite the legs.
  for (const side of [-1, 1]) {
    const shoulder = [side * shoulderX, shoulderY, 0];
    emitBox(out, {
      origin,
      basis,
      center: [shoulder[0], shoulderY - armLen / 2, 0],
      size: [m.armW, armLen, m.armW],
      pivot: shoulder,
      rotX: -side * swing + idle,
      tile: LIMB_TILE,
      tileTop: LIMB_TILE,
      tileBottom: LIMB_TILE,
      tint,
    });
    emitBox(out, {
      origin,
      basis,
      center: [shoulder[0], shoulderY - armLen - m.headH * 0.18, 0],
      size: [m.armW * 1.12, m.headH * 0.32, m.armW * 1.12],
      pivot: shoulder,
      rotX: -side * swing + idle,
      tile: LIMB_TILE,
      tileTop: LIMB_TILE,
      tileBottom: LIMB_TILE,
      tint: dark,
    });
  }

  // Legs swing together, opposite their arm.
  for (const side of [-1, 1]) {
    const hip = [side * m.legW * 0.62, m.legH, 0];
    emitBox(out, {
      origin,
      basis,
      center: [hip[0], m.legH / 2, 0],
      size: [m.legW, m.legH, m.legD],
      pivot: hip,
      rotX: side * swing,
      tile: LIMB_TILE,
      tileTop: LIMB_TILE,
      tileBottom: LIMB_TILE,
      tint: dark,
    });
    emitBox(out, {
      origin,
      basis,
      center: [hip[0], m.legW * 0.4, m.legD * 0.18],
      size: [m.legW * 1.14, m.legW * 0.55, m.legD * 1.25],
      pivot: hip,
      rotX: side * swing,
      tile: LIMB_TILE,
      tileTop: LIMB_TILE,
      tileBottom: LIMB_TILE,
      tint: tint,
    });
  }

  const eyeY = m.legH + m.torsoH + m.headH * 0.56;
  // Eyes sit on whichever face the camera can see, so the head always reads as a face.
  const eyeZ = (opts.eyeSide || 1) * (m.headD / 2 + 0.035);
  const eyeX = m.headW * 0.22;
  const toWorld = (lx, ly, lz) => [
    cx + basis.r[0] * lx + basis.f[0] * lz,
    feetY + ly,
    cz + basis.r[2] * lx + basis.f[2] * lz,
  ];
  const eyes = [-1, 1].map((side) => {
    const p = toWorld(side * eyeX, eyeY, eyeZ);
    return { x: p[0], y: p[1], z: p[2], color: [1, 0.84, 0.42], size: 0.055 + m.height * 0.022 };
  });

  return { vertices: new Float32Array(out), eyes, height: m.height };
}

/** Loose blocks knocked off the body: the same boxes, tumbling in world space. */
export function buildDebris(cubes) {
  const out = [];
  const basis = { r: [1, 0, 0], u: [0, 1, 0], f: [0, 0, 1] };
  for (const c of cubes) {
    const block = BLOCKS[c.id] || BLOCKS[1];
    const s = c.size || 0.3;
    emitBox(out, {
      origin: [c.x, c.y, c.z],
      basis,
      center: [0, 0, 0],
      size: [s, s, s],
      pivot: [0, 0, 0],
      rotX: c.rot || 0,
      tile: block.side,
      tileTop: block.top,
      tileBottom: block.bottom,
      glow: block.glow,
      tint: [1, 1, 1],
    });
  }
  return new Float32Array(out);
}

/** First-person: two small hands tinted by the TOP block, bobbing with the walk. */
export function buildHands(stack, eye, yaw, pitch, opts = {}) {
  const out = [];
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const basis = {
    r: [Math.cos(yaw), 0, Math.sin(yaw)],
    u: [0, cp, sp],
    f: [Math.sin(yaw) * cp, sp, -Math.cos(yaw) * cp],
  };
  const top = BLOCKS[stack[stack.length - 1]];
  const tint = top ? hexRgb(top.ink) : [0.7, 0.7, 0.7];
  const bright = [Math.min(1, tint[0] * 1.15), Math.min(1, tint[1] * 1.15), Math.min(1, tint[2] * 1.15)];
  const moving = opts.moving || 0;
  const bob = Math.sin(opts.walk || 0) * 0.018 * moving + Math.sin((opts.time || 0) * 1.6) * 0.005;
  const origin = [eye.x, eye.y, eye.z];
  for (const side of [-1, 1]) {
    emitBox(out, {
      origin,
      basis,
      center: [side * 0.27, -0.33 + bob, 0.62],
      size: [0.15, 0.16, 0.36],
      pivot: [0, 0, 0],
      rotX: 0,
      tile: LIMB_TILE,
      tileTop: LIMB_TILE,
      tileBottom: LIMB_TILE,
      tint: bright,
    });
  }
  return new Float32Array(out);
}
