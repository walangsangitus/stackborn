// Staged scenes behind the ?shot= parameter. Each scene dresses the body, edits the island
// with the player's own rules, aims the camera and leaves the frame for main.js to draw.
// The eight names are a contract with shots.json and the screenshot harness.

import { PLAYER, FLINT, LOAM, MOSS, PITH, LANTERN, SEDGE, AIR, CRYSTAL } from './config.js';

export const SHOT_NAMES = ['start', 'play', 'build', 'end', 'cover', 'title', 'mine', 'fall'];

const EYE_HEIGHT = PLAYER.eye;

// ── staging helpers ─────────────────────────────────────────────────────────

/** Put the eye at a world point and aim it at another, with no walker bob. */
function placeEye(player, eye, target) {
  player.x = eye[0];
  player.y = eye[1] - EYE_HEIGHT;
  player.z = eye[2];
  player.yaw = Math.atan2(target[0] - eye[0], -(target[2] - eye[2]));
  player.pitch = Math.atan2(
    target[1] - eye[1],
    Math.hypot(target[0] - eye[0], target[2] - eye[2])
  );
  player.bob = 0;
  player.vy = 0;
}

/** Stand on the highest solid block of a column and face a point. */
function standOn(world, player, x, z, target, pitchBias = 0) {
  const top = world.topAt(Math.floor(x), Math.floor(z));
  player.x = x;
  player.z = z;
  player.y = (top < 0 ? 30 : top) + 1.0;
  player.vy = 0;
  player.vx = 0;
  player.vz = 0;
  player.bob = 0;
  player.onGround = true;
  if (target) aimAt(player, target, pitchBias);
}

/** Turn the head toward a point, measured from the standing eye. */
function aimAt(player, target, pitchBias = 0) {
  const dx = target[0] - player.x;
  const dz = target[2] - player.z;
  const dy = target[1] - (player.y + EYE_HEIGHT);
  player.yaw = Math.atan2(dx, -dz);
  player.pitch = Math.atan2(dy, Math.hypot(dx, dz)) + pitchBias;
}

/** Is there a solid block anywhere along the segment between two points? */
function pathClear(world, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const steps = Math.ceil(Math.hypot(dx, dy, dz) / 0.3);
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = Math.floor(a[0] + dx * t);
    const y = Math.floor(a[1] + dy * t);
    const z = Math.floor(a[2] + dz * t);
    if (world.solid(x, y, z)) return false;
  }
  return true;
}

/** Search rings of standing spots around a target for the clearest, best-level view. */
function survey(world, target, opts = {}) {
  const radii = opts.radii ?? [12, 15, 18];
  const lift = opts.lift ?? 2.4;
  const biasY = opts.biasY ?? 0;
  let best = null;

  for (const radius of radii) {
    for (let i = 0; i < 24; i++) {
      const angle = (i / 24) * Math.PI * 2;
      const x = target[0] + Math.cos(angle) * radius;
      const z = target[2] + Math.sin(angle) * radius;
      const top = world.topAt(Math.round(x), Math.round(z));
      if (top < 0) continue;

      const eye = [x, top + 1 + lift, z];
      if (world.solid(Math.floor(x), Math.floor(eye[1]), Math.floor(z))) continue;
      if (!pathClear(world, eye, target)) continue;

      const score =
        -Math.abs(eye[1] - (target[1] + biasY)) + (opts.bonus ? opts.bonus(eye, i) : 0);
      if (!best || score > best.score) best = { eye, score };
    }
  }
  return best ? best.eye : null;
}

/** Stack blocks as a player would: one in the air cell above the last. */
function fillColumn(world, x, y, z, ids) {
  let at = y;
  for (const id of ids) {
    if (world.get(x, at, z) !== AIR) break;
    world.set(x, at, z, id);
    at++;
  }
}

/** A short placed stair climbing away from a rim block. */
function runStair(world, start, dir, steps, ids) {
  let at = { ...start };
  for (let i = 0; i < steps; i++) {
    at = {
      x: at.x + dir[0],
      y: at.y + (i % 2 === 0 ? 1 : 0),
      z: at.z + dir[2],
    };
    if (world.get(at.x, at.y, at.z) === AIR) {
      world.set(at.x, at.y, at.z, ids[i % ids.length]);
    }
  }
  return at;
}

/** The last solid block walking out from the home island in a direction. */
function rimBlock(world, cx, cz, dx, dz) {
  let last = null;
  for (let i = 2; i < 40; i++) {
    const x = Math.round(cx + dx * i);
    const z = Math.round(cz + dz * i);
    const y = world.topAt(x, z);
    if (y < 0) break;
    last = { x, y, z };
  }
  return last;
}

/** Mirror the stack onto the HUD without touching the body's own rules. */
function dressBody(hud, body, ids) {
  if (body) body.stack = ids.slice();
  if (hud) hud.setBody(ids, body ? body.reach() : 4 + 0.25 * ids.length);
}

/** A short stream of chips between the cut face and the hands. */
function particleLine(sparks, from, to, count, colors) {
  if (!sparks) return;
  for (let i = 0; i < count; i++) {
    const u = i / (count - 1);
    const spread = 0.32 * (1 - u * 0.55);
    sparks.push({
      x: from[0] + (to[0] - from[0]) * u + (Math.random() - 0.5) * spread,
      y: from[1] + (to[1] - from[1]) * u + (Math.random() - 0.5) * spread,
      z: from[2] + (to[2] - from[2]) * u + (Math.random() - 0.5) * spread,
      vx: 0,
      vy: 0,
      vz: 0,
      life: 9,
      max: 9,
      size: 0.055 + Math.random() * 0.055,
      color: colors[i % colors.length],
    });
  }
}

/** Compass bearing from the walker to a point, wrapped to ±180°. */
function bearing(player, tx, tz) {
  let rel = Math.atan2(tx - player.x, -(tz - player.z)) - player.yaw;
  while (rel > Math.PI) rel -= Math.PI * 2;
  while (rel < -Math.PI) rel += Math.PI * 2;
  return (rel * 180) / Math.PI;
}

// ── scenes ──────────────────────────────────────────────────────────────────

function coverScene({ world, player, hud, state, body, growth }) {
  const c = world.crystal;
  standOn(world, player, 65.5, 44.5, null);
  aimAt(player, [c.x + 0.5, player.y + EYE_HEIGHT, c.z + 0.5]);
  player.pitch = 0.05;
  player.fov = 58;
  dressBody(hud, body, [LOAM, SEDGE, MOSS, PITH, FLINT, LANTERN, MOSS, SEDGE, LOAM]);
  if (growth) growth.limbs.length = 0;
  state.thirdPerson = true;
  state.elapsed = 96;
  state.shards = 1;
  state.absorbed = 23;
  state.shed = 2;

  if (hud) {
    hud.hideScreens();
    hud.setPlaying(true);
    hud.setTimer(state.elapsed);
    hud.setShards(1, world.shards.length);
    hud.setHint('mine to grow your body · place to lighten it');
    const tx = c.x + 0.5;
    const tz = c.z + 0.5;
    hud.setCompass(bearing(player, tx, tz), Math.hypot(tx - player.x, tz - player.z), true, '↑ ');
  }
}

function titleScene({ world, player, hud }) {
  const c = world.crystal;
  standOn(world, player, 62.5, 62.5, null);
  aimAt(player, [c.x + 0.5, player.y + EYE_HEIGHT, c.z + 0.5]);
  player.pitch = 0.03;
  if (hud) {
    hud.setPlaying(false);
    hud.showTitle();
    hud.setCompass(0, 0, false);
  }
}

function mineScene({ world, player, hud, state, body, growth, sparks }) {
  const c = world.crystal;
  // Stand on the home crust facing the spire: the cut face is at arm's length and the
  // void crack opens beyond it, so the frame reads as mining with the island behind it.
  standOn(world, player, 56.5, 64.5, null);
  player.yaw = Math.atan2(c.x + 0.5 - player.x, -(c.z + 0.5 - player.z));
  player.pitch = 0;

  // Carve a short wall face a few steps ahead: two courses, three blocks wide.
  const fx = Math.sin(player.yaw);
  const fz = -Math.cos(player.yaw);
  const rx = Math.cos(player.yaw);
  const rz = Math.sin(player.yaw);
  const centreX = player.x + fx * 3.4;
  const centreZ = player.z + fz * 3.4;
  const tx = Math.floor(centreX);
  const tz = Math.floor(centreZ);
  const base = world.topAt(tx, tz) + 1;
  const courses = [
    [SEDGE, LOAM],
    [FLINT, FLINT],
    [MOSS, SEDGE],
  ];
  for (let k = -1; k <= 1; k++) {
    const bx = Math.floor(centreX + rx * k);
    const bz = Math.floor(centreZ + rz * k);
    for (let dy = 0; dy < 2; dy++) {
      if (world.get(bx, base + dy, bz) !== AIR) continue;
      world.set(bx, base + dy, bz, courses[k + 1][dy]);
    }
  }

  const targetTop = base + 1;
  aimAt(player, [tx + 0.5, targetTop + 0.5, tz + 0.5]);
  player.fov = 70;
  dressBody(hud, body, [LOAM, MOSS, SEDGE, PITH, LANTERN, MOSS, SEDGE, LOAM]);
  if (growth) growth.limbs.length = 0;
  state.thirdPerson = false;
  state.mode = 'play';
  state.elapsed = 128;
  state.absorbed = 31;
  state.shards = 1;

  if (hud) {
    hud.hideScreens();
    hud.setPlaying(true);
    hud.setTimer(state.elapsed);
    hud.setShards(1, world.shards.length);
  }

  particleLine(
    sparks,
    [tx + 0.5, targetTop + 0.55, tz + 0.5],
    [player.x + fx * 1.4, player.y + 1.25, player.z + fz * 1.4],
    38,
    [
      [0.5, 0.98, 0.9],
      [0.83, 0.94, 0.68],
      [0.62, 0.86, 0.76],
    ]
  );
}

function fallScene({ world, player, hud, state, body, growth, debris }) {
  const c = world.crystal;
  standOn(world, player, 61.5, 61.5, null);
  aimAt(player, [c.x + 0.5, player.y + EYE_HEIGHT, c.z + 0.5]);
  player.pitch = 0.0;
  dressBody(hud, body, [LOAM, MOSS, SEDGE, PITH, LOAM]);
  if (growth) growth.limbs.length = 0;
  state.thirdPerson = true;
  state.elapsed = 154;
  state.absorbed = 18;
  state.shed = 9;

  if (hud) {
    hud.hideScreens();
    hud.setPlaying(true);
    hud.setTimer(state.elapsed);
    hud.setHint('hard falls shake blocks loose — a stone cap takes one, not all');
  }

  if (debris) {
    const lost = [FLINT, MOSS, SEDGE, PITH, LOAM, SEDGE, MOSS];
    for (let i = 0; i < lost.length; i++) {
      const angle = (i / lost.length) * Math.PI * 2 + 0.4;
      const radius = 0.9 + (i % 3) * 0.55;
      debris.push({
        x: player.x + Math.cos(angle) * radius,
        y: player.y + 0.7 + (i % 4) * 0.42,
        z: player.z + Math.sin(angle) * radius,
        vx: 0,
        vy: 0,
        vz: 0,
        rot: i * 1.1,
        spin: 0,
        id: lost[i],
        size: 0.26 + (i % 3) * 0.03,
        life: 9,
      });
    }
  }

  // Freeze the knock banner at full opacity instead of racing its animation.
  const flash = typeof document !== 'undefined' ? document.getElementById('knock-flash') : null;
  if (flash) {
    flash.textContent = '-7 KNOCKED OFF';
    flash.style.animation = 'none';
    flash.style.opacity = '1';
    flash.style.transform = 'translate(-50%, 0)';
  }
}

function startScene({ world, player, hud, state, body }) {
  const homeX = world.home.x;
  const homeZ = world.home.z;
  const top = world.topAt(homeX + 2, homeZ + 1);
  if (top > 0) {
    fillColumn(world, homeX + 2, top + 1, homeZ + 1, [LOAM, SEDGE, FLINT]);
    runStair(
      world,
      { x: homeX + 2, y: top + 3, z: homeZ + 1 },
      [1, 0, 0],
      3,
      [MOSS, PITH, LOAM]
    );
  }
  dressBody(hud, body, [LOAM, SEDGE, MOSS]);

  const target = [homeX + 6, world.topAt(homeX + 6, homeZ + 2) + 4, homeZ + 2];
  const eye =
    survey(world, target, { radii: [26, 30, 34], lift: 7, biasY: 2 }) || [14, 46, 70];
  placeEye(player, eye, [homeX + 4, target[1] - 2, homeZ]);

  if (hud) {
    hud.setPlaying(false);
    hud.showTitle();
    hud.setCompass(0, 0, false);
  }
}

function playScene({ world, player, hud, state, body }) {
  const homeX = world.home.x;
  const homeZ = world.home.z;
  const top = world.topAt(homeX + 4, homeZ - 2);
  if (top > 0) {
    fillColumn(world, homeX + 4, top + 1, homeZ - 2, [PITH, LANTERN, MOSS, SEDGE]);
    runStair(
      world,
      { x: homeX + 4, y: top + 4, z: homeZ - 2 },
      [0, 0, -1],
      4,
      [LOAM, FLINT, LOAM, MOSS]
    );
  }
  dressBody(hud, body, [LOAM, SEDGE, PITH, MOSS, FLINT, LANTERN]);

  const target = [homeX + 4, world.topAt(homeX + 4, homeZ - 2) + 3.6, homeZ - 2];
  const eye =
    survey(world, target, { radii: [9, 12, 15], lift: 1.4, biasY: -0.5 }) || [29, 33, 52];
  placeEye(player, eye, target);
  state.thirdPerson = true;

  if (hud) {
    hud.hideScreens();
    hud.setPlaying(true);
    hud.setHint('left click mines onto your back · right click places the top block');
    hud.setCompass(
      24,
      Math.hypot(world.crystal.x - player.x, world.crystal.z - player.z),
      true,
      '↑ '
    );
  }
}

function buildScene({ world, player, hud, state, body }) {
  const rim = rimBlock(world, world.home.x, world.home.z, 1, 0.55);
  if (rim) runStair(world, rim, [1, 0, 0], 6, [FLINT, LOAM, MOSS, SEDGE, PITH, LOAM]);
  dressBody(hud, body, [LOAM, MOSS, SEDGE, PITH, FLINT, LOAM, MOSS, FLINT, SEDGE]);

  const c = world.crystal;
  state.thirdPerson = true;
  if (hud) {
    hud.hideScreens();
    hud.setPlaying(true);
    hud.setHint('place the top block first · reach grows with the stack');
    hud.setCompass(-14, Math.hypot(c.x - world.home.x, c.z - world.home.z), true, '↑ ');
  }
  if (rim) {
    placeEye(
      player,
      [rim.x + 2.6, rim.y + 3.4, rim.z + 1.1],
      [c.x + 0.5, c.y + 0.5, c.z + 0.5]
    );
  }
}

function endScene({ world, player, hud, state, body }) {
  const c = world.crystal;

  // Clear the crystal column so the scene reads as already mined.
  let topY = c.y;
  while (topY > 0 && world.get(c.x, topY, c.z) === CRYSTAL) {
    world.set(c.x, topY, c.z, AIR);
    topY--;
  }

  dressBody(hud, body, [FLINT, LOAM, SEDGE, MOSS, PITH, LOAM, FLINT, SEDGE, MOSS, LOAM]);
  state.elapsed = 231;
  state.absorbed = 41;
  state.shed = 2;
  state.shards = 2;
  state.maxBody = 14;
  state.thirdPerson = true;

  if (hud) {
    hud.setPlaying(false);
    hud.showWin(41, 2, 14, state.elapsed, 2, 3);
    hud.setCompass(0, 0, false);
  }

  const target = [c.x + 0.5, c.y - 0.5, c.z + 0.5];
  const eye =
    survey(world, target, { radii: [6, 8, 10], lift: 2.6, biasY: 0.6 }) || [86, 50, 56];
  placeEye(player, eye, target);
}

// ── contract ────────────────────────────────────────────────────────────────

const SCENES = {
  cover: coverScene,
  title: titleScene,
  mine: mineScene,
  fall: fallScene,
  start: startScene,
  play: playScene,
  build: buildScene,
  end: endScene,
};

export function stageShot(name, ctx) {
  const scene = SCENES[name];
  if (scene) scene(ctx);
}
