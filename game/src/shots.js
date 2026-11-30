// Staged scenes for the screenshots: each one grows its own structure with the game's growth,
// then picks a camera with a clear line of sight and flags the frame ready.

import { PLAYER, GOAL } from './config.js';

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

function growFrom(world, growth, block, dir) {
  if (!world.solid(block.x, block.y, block.z)) return null;
  const limb = growth.plant({ x: block.x, y: block.y, z: block.z, nx: dir[0], ny: dir[1], nz: dir[2] });
  if (!limb) return null;
  let guard = 0;
  while (!limb.done && guard++ < 120) growth.beat();
  return { x: limb.x, y: limb.y, z: limb.z };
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

function grove(world, growth, cx, cz, spots) {
  for (const [ox, oz] of spots) {
    const x = cx + ox;
    const z = cz + oz;
    const y = world.topAt(x, z);
    if (y < 0) continue;
    growth.plant({ x, y, z, nx: 0, ny: 1, nz: 0 });
  }
  for (let i = 0; i < 30; i++) growth.beat();
}

function bridge(world, growth, rim, dir, hops) {
  const tips = [];
  let at = rim;
  for (let i = 0; i < hops && at; i++) {
    at = growFrom(world, growth, at, dir);
    if (at) tips.push(at);
  }
  return tips;
}

export function stageShot(name, ctx) {
  const { world, growth, player, hud, state } = ctx;
  const homeX = 40;
  const homeZ = 40;

  if (name === 'start') {
    grove(world, growth, homeX, homeZ, [
      [-5, 4],
      [3, 6],
      [-9, -3],
      [8, -5],
      [-3, -8],
      [6, 1],
    ]);
    const rim = rimBlock(world, homeX, homeZ, 1, 0);
    if (rim) bridge(world, growth, rim, [1, 0, 0], 2);
    const target = [homeX + 8, world.topAt(homeX + 8, homeZ - 4) + 3, homeZ - 4];
    const eye = findView(world, target, { radii: [26, 30, 34], lift: 7, biasY: 2 }) || [14, 46, 70];
    place(player, eye, [homeX + 4, target[1] - 2, homeZ]);
    hud.showTitle();
    hud.setPlaying(false);
    return;
  }

  if (name === 'play') {
    grove(world, growth, homeX + 5, homeZ - 3, [
      [-4, 5],
      [1, 7],
      [5, 3],
      [-1, -1],
      [8, -4],
      [3, -7],
    ]);
    const rim = rimBlock(world, homeX, homeZ, 1, -0.12);
    if (rim) bridge(world, growth, rim, [1, 0, 0], 2);
    for (let i = 0; i < 10; i++) growth.beat();
    const gx = homeX + 6;
    const gz = homeZ - 3;
    const target = [gx, world.topAt(gx, gz) + 4, gz];
    const eye = findView(world, target, { radii: [10, 13, 16], lift: 1.6, biasY: -1 }) || [30, 33, 54];
    state.seeds = 11;
    state.glimmer = 4;
    hud.hideScreens();
    hud.setPlaying(true);
    hud.setStats(state.seeds, state.glimmer, GOAL.glimmerToWake);
    hud.setHint('right click a face to plant · left click to cut');
    place(player, eye, target);
    return;
  }

  if (name === 'build') {
    const rim = rimBlock(world, homeX, homeZ, 1, -0.05);
    const tips = rim ? bridge(world, growth, rim, [1, 0, 0], 3) : [];
    const mid = tips[0];
    if (mid) {
      const up = growFrom(world, growth, mid, [0, 1, 0]);
      if (up) growFrom(world, growth, up, [0, 0, -1]);
      growFrom(world, growth, mid, [1, 0, 0]);
    }
    for (let i = 0; i < 12; i++) growth.beat();
    state.seeds = 7;
    state.glimmer = 9;
    hud.hideScreens();
    hud.setPlaying(true);
    hud.setStats(state.seeds, state.glimmer, GOAL.glimmerToWake);
    hud.setHint('prune a limb to steer where it grows');
    if (rim) {
      const eye = [rim.x + 2.4, rim.y + 3.2, rim.z + 1.2];
      place(player, eye, [world.ember.x + 0.5, world.ember.y + 1, world.ember.z + 0.5]);
    }
    return;
  }

  if (name === 'end') {
    const rim = rimBlock(world, homeX, homeZ, 1, 0);
    if (rim) bridge(world, growth, rim, [1, 0, 0], 4);
    for (let i = 0; i < 8; i++) growth.beat();
    state.seeds = 5;
    state.glimmer = GOAL.glimmerToWake;
    state.elapsed = 194;
    world.wakeEmber();
    hud.setPlaying(false);
    hud.setStats(state.seeds, state.glimmer, GOAL.glimmerToWake);
    hud.showWin(state.seeds, state.glimmer, state.elapsed);
    const e = world.ember;
    const target = [e.x + 0.5, e.y + 1.2, e.z + 0.5];
    const eye = findView(world, target, { radii: [7, 9], lift: 2.4, biasY: 1.2 }) || [86, 33, 48];
    place(player, eye, target);
    return;
  }
}
