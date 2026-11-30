// Staged scenes for the screenshots: each one sets a body stack, builds a little
// structure with the same rules the player has, picks a camera and flags the frame ready.

import { PLAYER, FLINT, LOAM, MOSS, PITH, LANTERN, SEDGE, AIR, CRYSTAL } from './config.js';

export const SHOT_NAMES = ['start', 'play', 'build', 'end'];

function place(player, eye, target) {
  player.x = eye[0];
  player.y = eye[1] - PLAYER.eye;
  player.z = eye[2];
  const dx = target[0] - eye[0];
  const dy = target[1] - eye[1];
  const dz = target[2] - eye[2];
  player.yaw = Math.atan2(dx, -dz);
  player.pitch = Math.atan2(dy, Math.hypot(dx, dz));
  player.bob = 0;
  player.vy = 0;
}

/** No solid block between two points: the camera may actually see what it aims at. */
function clearPath(world, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const steps = Math.ceil(Math.hypot(dx, dy, dz) / 0.3);
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = a[0] + dx * t;
    const y = a[1] + dy * t;
    const z = a[2] + dz * t;
    if (world.solid(Math.floor(x), Math.floor(y), Math.floor(z))) return false;
  }
  return true;
}

/** Try rings of standing spots around `target` and keep the clearest, best-framed one. */
function findView(world, target, opts) {
  const radii = opts.radii ?? [12, 15, 18];
  let best = null;
  for (const r of radii) {
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const x = target[0] + Math.cos(a) * r;
      const z = target[2] + Math.sin(a) * r;
      const top = world.topAt(Math.round(x), Math.round(z));
      if (top < 0) continue;
      const eye = [x, top + 1 + (opts.lift ?? 2.4), z];
      if (world.solid(Math.floor(x), Math.floor(eye[1]), Math.floor(z))) continue;
      if (!clearPath(world, eye, target)) continue;
      const level = -Math.abs(eye[1] - (target[1] + (opts.biasY ?? 0)));
      const score = level + (opts.bonus ? opts.bonus(eye, i) : 0);
      if (!best || score > best.score) best = { eye, score };
    }
  }
  return best ? best.eye : null;
}

/** Stack blocks the way a player would: one on top of the last, each in the air cell. */
function stackBlocks(world, x, y, z, ids) {
  const placed = [];
  let at = y;
  for (const id of ids) {
    if (world.get(x, at, z) !== AIR) break;
    world.set(x, at, z, id);
    placed.push({ x, y: at, z });
    at++;
  }
  return placed;
}

/** A short stair of placed blocks climbing from a rim block in a direction. */
function stair(world, start, dir, steps, ids) {
  let at = { ...start };
  for (let i = 0; i < steps; i++) {
    at = { x: at.x + dir[0], y: at.y + (i % 2 === 0 ? 1 : 0), z: at.z + dir[2] };
    const id = ids[i % ids.length];
    if (world.get(at.x, at.y, at.z) === AIR) world.set(at.x, at.y, at.z, id);
  }
  return at;
}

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

function setBody(hud, state, body, ids) {
  if (body) body.stack = ids.slice();
  if (hud) hud.setBody(ids, body ? body.reach() : 4 + 0.25 * ids.length);
}

export function stageShot(name, ctx) {
  const { world, player, hud, state, body } = ctx;
  const homeX = world.home.x;
  const homeZ = world.home.z;

  if (name === 'start') {
    const top = world.topAt(homeX + 2, homeZ + 1);
    if (top > 0) {
      stackBlocks(world, homeX + 2, top + 1, homeZ + 1, [LOAM, SEDGE, FLINT]);
      stair(world, { x: homeX + 2, y: top + 3, z: homeZ + 1 }, [1, 0, 0], 3, [MOSS, PITH, LOAM]);
    }
    setBody(hud, state, body, [LOAM, SEDGE, MOSS]);
    const target = [homeX + 6, world.topAt(homeX + 6, homeZ + 2) + 4, homeZ + 2];
    const eye = findView(world, target, { radii: [26, 30, 34], lift: 7, biasY: 2 }) || [14, 46, 70];
    place(player, eye, [homeX + 4, target[1] - 2, homeZ]);
    if (hud) {
      hud.setPlaying(false);
      hud.showTitle();
      hud.setCompass(0, 0, false);
    }
    return;
  }

  if (name === 'play') {
    const top = world.topAt(homeX + 4, homeZ - 2);
    if (top > 0) {
      stackBlocks(world, homeX + 4, top + 1, homeZ - 2, [PITH, LANTERN, MOSS, SEDGE]);
      stair(world, { x: homeX + 4, y: top + 4, z: homeZ - 2 }, [0, 0, -1], 4, [LOAM, FLINT, LOAM, MOSS]);
    }
    setBody(hud, state, body, [LOAM, SEDGE, PITH, MOSS, FLINT, LANTERN]);
    const target = [homeX + 4, world.topAt(homeX + 4, homeZ - 2) + 3.6, homeZ - 2];
    const eye = findView(world, target, { radii: [9, 12, 15], lift: 1.4, biasY: -0.5 }) || [29, 33, 52];
    place(player, eye, target);
    state.thirdPerson = true;
    if (hud) {
      hud.hideScreens();
      hud.setPlaying(true);
      hud.setHint('left click mines onto your back · right click places the top block');
      hud.setCompass(24, Math.hypot(world.crystal.x - player.x, world.crystal.z - player.z), true, '↑ ');
    }
    return;
  }

  if (name === 'build') {
    const rim = rimBlock(world, homeX, homeZ, 1, 0.55);
    if (rim) stair(world, rim, [1, 0, 0], 6, [FLINT, LOAM, MOSS, SEDGE, PITH, LOAM]);
    setBody(hud, state, body, [LOAM, MOSS, SEDGE, PITH, FLINT, LOAM, MOSS, FLINT, SEDGE]);
    const c = world.crystal;
    state.thirdPerson = true;
    if (hud) {
      hud.hideScreens();
      hud.setPlaying(true);
      hud.setHint('place the top block first · reach grows with the stack');
      hud.setCompass(-14, Math.hypot(c.x - homeX, c.z - homeZ), true, '↑ ');
    }
    if (rim) {
      const eye = [rim.x + 2.6, rim.y + 3.4, rim.z + 1.1];
      place(player, eye, [c.x + 0.5, c.y + 0.5, c.z + 0.5]);
    }
    return;
  }

  if (name === 'end') {
    const c = world.crystal;
    // Clear the top crystal so the scene reads as "mined".
    let topY = c.y;
    while (topY > 0 && world.get(c.x, topY, c.z) === CRYSTAL) {
      world.set(c.x, topY, c.z, AIR);
      topY--;
    }
    setBody(hud, state, body, [FLINT, LOAM, SEDGE, MOSS, PITH, LOAM, FLINT, SEDGE, MOSS, LOAM]);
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
    const eye = findView(world, target, { radii: [6, 8, 10], lift: 2.6, biasY: 0.6 }) || [86, 50, 56];
    place(player, eye, target);
    return;
  }
}
