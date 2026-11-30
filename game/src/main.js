// GRAFT: the session that binds the island, the carried body, the walker and the overlay
// into one loop. Physics and rendering live in their own modules; this file owns the rules
// between them: what mining and placing do, what a hard landing costs, and when a run ends.

import { AIR, BODY, BLOCKS, blockName, CEILING, CRYSTAL, FLINT, PALETTE_HUD, PLAYER, SHARD, SHIMMER, SLATE } from './config.js';
import { World } from './world.js';
import { Renderer } from './renderer.js';
import { Player } from './player.js';
import { Input } from './input.js';
import { Growth } from './growth.js';
import { Body } from './body.js';
import { Hud } from './hud.js';
import { Audio } from './audio.js';
import { buildMesh } from './mesher.js';
import { buildGolem, buildHands, buildDebris } from './golem.js';
import { stageShot } from './shots.js';

// ---------------------------------------------------------------------------
// Engine and the URL that selects a seed (and, for the screenshots, a scene)
// ---------------------------------------------------------------------------

const canvas = document.getElementById('gl');
const renderer = new Renderer(canvas);
const hud = new Hud();
const audio = new Audio();
const input = new Input(canvas);

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number(params.get('seed'));
const baseSeed = Number.isFinite(seedParam) && seedParam > 0 ? Math.floor(seedParam) : 7;

const state = {
  mode: 'title',
  elapsed: 0,
  absorbed: 0,
  shed: 0,
  shards: 0,
  maxBody: BODY.start,
  thirdPerson: false,
  shot,
};

const BEST_TIME_KEY = 'graft.bestTime';
const SPARK_LIMIT = 220;
const DEBRIS_LIMIT = 90;

// Loose particles: sparks are additive points, debris are tumbling block cubes.
const sparks = [];
const debris = [];

let world = null;
let player = null;
let growth = null;
let body = null;
let apex = null; // highest y since the feet last left the ground
let heartTimer = 0;
let moteTimer = 0;
let staticFrames = 0;

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

/** Keep the fastest crystal run on this browser; return what is now the best. */
function recordBest(seconds) {
  let best = 0;
  try {
    best = Number(localStorage.getItem(BEST_TIME_KEY)) || 0;
  } catch {
    best = 0;
  }
  if (!best || seconds < best) {
    best = seconds;
    try {
      localStorage.setItem(BEST_TIME_KEY, String(Math.round(seconds)));
    } catch {
      // Storage can be unavailable; a run still ends with its own time.
    }
  }
  return best;
}

/** A burst of additive sparks flying up and out from a point. */
function burst(x, y, z, color, count, speed) {
  const spin = speed ?? 2.6;
  for (let i = 0; i < count; i++) {
    const around = Math.random() * Math.PI * 2;
    const tilt = Math.random() * Math.PI - Math.PI / 2;
    const v = spin * (0.35 + Math.random() * 0.9);
    sparks.push({
      x,
      y,
      z,
      vx: Math.cos(around) * Math.cos(tilt) * v,
      vy: Math.abs(Math.sin(tilt)) * v + 0.8,
      vz: Math.sin(around) * Math.cos(tilt) * v,
      life: 0.85,
      max: 0.85,
      size: 0.1 + Math.random() * 0.12,
      color,
    });
  }
  if (sparks.length > SPARK_LIMIT) sparks.splice(0, sparks.length - SPARK_LIMIT);
}

/** The block's ink as a 0..1 RGB triple, for tinting sparks. */
function blockColor(id) {
  const hex = (BLOCKS[id] && BLOCKS[id].ink) || '#8a7a63';
  return [
    parseInt(hex.slice(1, 3), 16) / 255,
    parseInt(hex.slice(3, 5), 16) / 255,
    parseInt(hex.slice(5, 7), 16) / 255,
  ];
}

/** Called by Growth as each new pith block appears: a small puff, not every block. */
function onGrow(x, y, z, id) {
  if (Math.random() < 0.35) {
    const color = id === 5 ? [1, 0.78, 0.38] : [0.72, 0.9, 0.6];
    burst(x + 0.5, y + 0.5, z + 0.5, color, 4, 1.4);
  }
}

/** Re-mesh the island after any edit and hand the vertices to the renderer. */
function upload() {
  const mesh = buildMesh(world);
  renderer.uploadMesh(mesh.vertices);
  world.dirty = false;
}

function syncBody() {
  hud.setBody(body.list(), body.reach());
}

/** A little living growth around the home island, decor only: it can be mined like anything else. */
function seedAmbient() {
  const spots = [
    [-6, 5],
    [7, -4],
    [2, 9],
    [-9, -6],
    [10, 6],
  ];
  for (const [offsetX, offsetZ] of spots) {
    const x = world.home.x + offsetX;
    const z = world.home.z + offsetZ;
    const y = world.topAt(x, z);
    if (y < 0) continue;
    growth.plant({ x, y, z, nx: 0, ny: 1, nz: 0 });
  }
  for (let i = 0; i < 10; i++) growth.beat();
  world.dirty = true;
}

// ---------------------------------------------------------------------------
// Starting, ending and restarting a run
// ---------------------------------------------------------------------------

function newGame(seed) {
  world = new World(seed);
  player = new Player(world);
  growth = new Growth(world, seed, onGrow);
  body = new Body(BODY.start);
  player.stackSize = body.size();

  state.elapsed = 0;
  state.absorbed = 0;
  state.shed = 0;
  state.shards = 0;
  state.maxBody = BODY.start;
  state.mode = 'title';
  state.thirdPerson = false;

  apex = null;
  heartTimer = 0;
  sparks.length = 0;
  debris.length = 0;

  renderer.setDebris(null);
  renderer.setGolem(null);
  renderer.setEyes(null);
  renderer.setTargetBox(null);
  hud.setLowStack(false);
  hud.setPlaying(false);
  hud.setTimer(0);
  hud.setTarget(null);
  hud.setShards(0, world.shards.length);
  hud.setCompass(0, 0, false);
  hud.showTitle();
  hud.setHint('click to set foot on the island');

  renderer.setMotes(ambientEmitters());
  seedAmbient();
  upload();
  syncBody();

  if (shot) stageShot(shot, { world, growth, player, hud, state, body, sparks, debris, renderer });
}

function beginPlay() {
  audio.resume();
  audio.ambience();
  state.mode = 'play';
  hud.hideScreens();
  hud.setPlaying(true);
  syncBody();
  hud.setHint('left click mines onto your back · right click places the top block');
  input.requestLock();
}

function restart(seed) {
  newGame(seed);
  if (!shot) beginPlay();
}

function win() {
  if (state.mode !== 'play') return;
  state.mode = 'win';
  hud.setPlaying(false);
  hud.setLowStack(false);
  hud.setCompass(0, 0, false);
  hud.showWin(
    state.absorbed,
    state.shed,
    state.maxBody,
    state.elapsed,
    state.shards,
    world.shards.length,
    recordBest(state.elapsed)
  );
  audio.win();
  input.releaseLock();
}

function lose(why) {
  if (state.mode !== 'play') return;
  state.mode = 'lose';
  hud.setPlaying(false);
  hud.setLowStack(false);
  hud.setCompass(0, 0, false);
  hud.showLose(why, body.size());
  audio.fall();
  input.releaseLock();
}

/** The body is gone: empty the HUD column, throw the remains and end the run. */
function crumble() {
  hud.setBody([], 0);
  burst(player.x, player.y + 0.8, player.z, [0.7, 0.62, 0.48], 30, 3.2);
  renderer.shake(1.7);
  lose('your body crumbled to nothing');
}

// ---------------------------------------------------------------------------
// The two verbs: cut a block onto the body, or place the top one back down
// ---------------------------------------------------------------------------

/** Mine: the block's type is pushed onto the body. Hardness gates what the body can cut. */
function cut() {
  const hit = player.target(body.reach());
  if (!hit) return;
  const block = BLOCKS[hit.id];
  if (!block) return;
  const need = block.hard || 1;

  if (!body.canMine(block)) {
    audio.deny();
    hud.toast(`${block.name} needs ${need} blocks in your body — you carry ${body.size()}`, 2.4);
    return;
  }
  if (!body.push(hit.id)) {
    hud.toast('your body is full: place something first');
    return;
  }

  world.set(hit.x, hit.y, hit.z, AIR);
  state.absorbed += 1;
  state.maxBody = Math.max(state.maxBody, body.size());
  audio.dig(block.name, body.size());
  burst(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5, blockColor(hit.id), 9, 2.2);
  syncBody();
  hud.toast(`+${block.name} · body ${body.size()} · reach ${body.reach().toFixed(2)}`, 1.3);

  if (hit.id === SHARD) {
    body.bonus += 2;
    state.shards += 1;
    const shard = world.shards.find((s) => s.x === hit.x && s.y === hit.y && s.z === hit.z);
    if (shard) shard.found = true;
    burst(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5, [1, 0.58, 0.24], 26, 3.8);
    audio.crystal();
    hud.setShards(state.shards, world.shards.length);
    hud.toast(`ember shard ${state.shards}/${world.shards.length} · max body +2`, 2.6);
  }

  if (hit.id === CRYSTAL) {
    burst(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5, [0.75, 0.93, 1], 38, 4.4);
    audio.crystal();
    hud.toast('the crystal comes loose', 3);
    win();
  }
}

/** Would a block at this cell intersect the walker's box? Sized from PLAYER, like physics. */
function overlapsPlayer(x, y, z) {
  const { radius, height } = PLAYER;
  return (
    x + 1 > player.x - radius &&
    x < player.x + radius &&
    z + 1 > player.z - radius &&
    z < player.z + radius &&
    y + 1 > player.y &&
    y < player.y + height
  );
}

/** Place: the top block of the body is popped and set down. The last block is your body. */
function place() {
  const hit = player.target(body.reach());
  if (!hit) return;

  if (body.size() <= 1) {
    audio.deny();
    hud.toast('the last block is your body — placing it would crumble you', 2.6);
    return;
  }

  const x = hit.x + hit.nx;
  const y = hit.y + hit.ny;
  const z = hit.z + hit.nz;
  if (world.get(x, y, z) !== AIR) return;
  if (overlapsPlayer(x, y, z)) {
    hud.toast('step back: your own body is in the way');
    return;
  }

  const id = body.pop();
  world.set(x, y, z, id);
  audio.place();
  burst(x + 0.5, y + 0.5, z + 0.5, blockColor(id), 7, 1.6);
  syncBody();
  hud.toast(`-${blockName(id)} · body ${body.size()} · reach ${body.reach().toFixed(2)}`, 1.3);
}

/** Q: shed the top block and dash forward on the freed weight for a second. */
function shedDash() {
  if (state.mode !== 'play') return;
  if (body.size() <= 1) {
    audio.deny();
    hud.toast('the last block is your body — shedding it would crumble you', 2.4);
    return;
  }

  const id = body.pop();
  burst(player.x, player.y + 0.6, player.z, blockColor(id), 12, 3);
  player.dashBoost();
  audio.whoosh();
  syncBody();
  hud.toast(`-${blockName(id)} · shed-dash`, 1.3);
}

// ---------------------------------------------------------------------------
// Landing: a fall longer than the body can absorb sheds its top blocks
// ---------------------------------------------------------------------------

function checkLanding() {
  if (!player.onGround) {
    if (apex === null || player.y > apex) apex = player.y;
    return;
  }
  if (apex === null) return;

  const drop = apex - player.y;
  apex = null;
  const safe = body.fallSafe();
  if (drop <= safe + 0.35) return;

  // A stone cap takes the whole landing on one block, however far the fall.
  const stoneCap = body.top() === FLINT || body.top() === SLATE;
  const knock = Math.min(body.size(), Math.max(1, Math.round(drop - safe)));
  const lost = body.knock(stoneCap ? Math.min(knock, 1) : knock);
  if (lost.length === 0) return;

  state.shed += lost.length;
  audio.heavyThud(lost.length);
  renderer.shake(0.55 + Math.min(1.1, lost.length * 0.22));
  burst(player.x, player.y + 0.4, player.z, [0.68, 0.6, 0.46], 10 + lost.length * 2, 2.8);

  // Each lost block becomes a tumbling cube thrown outward from the feet.
  for (let i = 0; i < lost.length; i++) {
    const angle = (i / lost.length) * Math.PI * 2 + Math.random() * 0.7;
    const out = 1.6 + Math.random() * 2.6;
    debris.push({
      x: player.x + Math.cos(angle) * 0.25,
      y: player.y + 0.5 + Math.random() * 0.7,
      z: player.z + Math.sin(angle) * 0.25,
      vx: Math.cos(angle) * out,
      vy: 2.4 + Math.random() * 2.4,
      vz: Math.sin(angle) * out,
      rot: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 9,
      id: lost[i],
      size: 0.24 + Math.random() * 0.12,
      life: 3,
    });
  }
  if (debris.length > DEBRIS_LIMIT) debris.splice(0, debris.length - DEBRIS_LIMIT);

  hud.flashKnock(lost.length);
  syncBody();
  if (body.size() === 0) {
    crumble();
    return;
  }
  hud.toast(`fall of ${drop.toFixed(1)}m: ${lost.length} block${lost.length > 1 ? 's' : ''} broke off`, 2);
}

// ---------------------------------------------------------------------------
// Per-frame readouts: what is aimed at, where the goal lies, what the body shows
// ---------------------------------------------------------------------------

/** Tint the crosshair pill and the line box by whether the body can cut the aimed block. */
function updateTarget() {
  const hit = player.target(body.reach());
  if (!hit) {
    hud.setTarget(null);
    renderer.setTargetBox(null);
    return;
  }
  const block = BLOCKS[hit.id];
  const need = block ? block.hard || 1 : 1;
  const mineable = block ? body.canMine(block) : false;
  hud.setTarget(`${blockName(hit.id)} · needs ${need} · you have ${body.size()}`, mineable ? 'mineable' : 'gated');
  renderer.setTargetBox({
    x: hit.x,
    y: hit.y,
    z: hit.z,
    color: mineable ? [0.42, 0.96, 0.86] : [1, 0.4, 0.3],
  });
}

/** Point the compass at the crystal, or at the nearest unseen shard on alternate five-second beats. */
function updateCompass() {
  const remaining = world.shards.filter((s) => !s.found);
  const wantShard = remaining.length > 0 && Math.floor(state.elapsed / 5) % 2 === 1;

  let target = world.crystal;
  let label = 'crystal';
  if (wantShard) {
    let nearest = remaining[0];
    let nearestDist = Infinity;
    for (const shard of remaining) {
      const d = Math.hypot(shard.x - player.x, shard.z - player.z);
      if (d < nearestDist) {
        nearestDist = d;
        nearest = shard;
      }
    }
    target = nearest;
    label = 'shard';
  }

  const dx = target.x + 0.5 - player.x;
  const dz = target.z + 0.5 - player.z;
  const dy = target.y + 0.5 - player.y;
  let relative = Math.atan2(dx, -dz) - player.yaw;
  while (relative > Math.PI) relative -= Math.PI * 2;
  while (relative < -Math.PI) relative += Math.PI * 2;

  const rise = dy > 2 ? '↑ ' : dy < -2 ? '↓ ' : '';
  hud.setCompass((relative * 180) / Math.PI, Math.hypot(dx, dz), state.mode === 'play', rise, label);
}

/**
 * Where the ambient life hangs: one glow cluster per lit landmark, plus the span of the
 * canyon whose fireflies drift along it. Sampled once, when the island is built.
 */
function ambientEmitters() {
  const c = world.crystal;
  const clusters = [{ x: c.x + 0.5, y: c.y + 0.5, z: c.z + 0.5 }];
  for (const shard of world.shards) {
    clusters.push({ x: shard.x + 0.5, y: shard.y + 0.6, z: shard.z + 0.5 });
  }

  const crack = world.canyonInfo;
  let floorY = 25;
  if (crack) {
    const probe = world.topAt(Math.round(crack.cx + 4), crack.z0 + 2);
    if (probe > 4) floorY = probe + 0.5;
  }

  return {
    clusters,
    canyon: crack ? { x: crack.cx, y: floorY, z0: crack.z0, z1: crack.z1 } : null,
  };
}

/** Keep the figure, its eyes, the hands and the lamp in step with the stack and the camera. */
function updateView() {
  const playing = state.mode === 'play';
  renderer.setLamp(player.x, player.y + 1.2, player.z, playing && body.top() === SHIMMER);
  renderer.setDebris(debris.length ? buildDebris(debris) : null);

  // The beacon hangs over the crystal on the title screen and during play, never after.
  if (playing || state.mode === 'title') {
    const c = world.crystal;
    renderer.setBeacon({ x: c.x + 0.5, y: c.y + 0.5, z: c.z + 0.5 });
  } else {
    renderer.setBeacon(null);
  }

  const moving = playing ? Math.min(1, Math.hypot(player.vx, player.vz) / 4.5) : 0;

  if (state.thirdPerson) {
    const cam = player.camera(true, body.size());
    const forwardX = Math.sin(player.yaw);
    const forwardZ = -Math.cos(player.yaw);
    const eyeSide = (cam.x - player.x) * forwardX + (cam.z - player.z) * forwardZ > 0 ? 1 : -1;
    const figure = buildGolem(body.list(), player.x, player.y, player.z, {
      yaw: player.yaw,
      walk: player.bobPhase,
      moving,
      time: state.elapsed,
      eyeSide,
    });
    renderer.setGolem(figure.vertices);
    renderer.setEyes(figure.eyes);
    return;
  }

  renderer.setEyes(null);
  if (playing) {
    renderer.setGolem(
      buildHands(body.list(), player.camera(false, body.size()), player.yaw, player.pitch, {
        walk: player.bobPhase,
        moving,
        time: state.elapsed,
      })
    );
  } else {
    renderer.setGolem(null);
  }
}

// ---------------------------------------------------------------------------
// The frame
// ---------------------------------------------------------------------------

function tickSparks(dt) {
  for (let i = sparks.length - 1; i >= 0; i--) {
    const spark = sparks[i];
    spark.life -= dt;
    if (spark.life <= 0) {
      sparks.splice(i, 1);
      continue;
    }
    spark.vy -= 9 * dt;
    spark.x += spark.vx * dt;
    spark.y += spark.vy * dt;
    spark.z += spark.vz * dt;
  }
}

function tickDebris(dt) {
  for (let i = debris.length - 1; i >= 0; i--) {
    const chunk = debris[i];
    chunk.life -= dt;
    if (chunk.life <= 0 || chunk.y < -12) {
      debris.splice(i, 1);
      continue;
    }
    chunk.vy -= 16 * dt;
    chunk.x += chunk.vx * dt;
    chunk.y += chunk.vy * dt;
    chunk.z += chunk.vz * dt;

    // Bounce off the first solid block below the cube, losing most of the energy.
    const below = Math.floor(chunk.y - chunk.size * 0.5);
    if (chunk.vy < 0 && world.solid(Math.floor(chunk.x), below, Math.floor(chunk.z))) {
      chunk.y = below + 1 + chunk.size * 0.5 + 0.002;
      chunk.vy = -chunk.vy * 0.34;
      chunk.vx *= 0.62;
      chunk.vz *= 0.62;
      chunk.spin *= 0.7;
    }
    chunk.rot += chunk.spin * dt;
  }
}

function step(dt) {
  tickSparks(dt);
  tickDebris(dt);

  if (state.mode !== 'play') {
    hud.setTarget(null);
    renderer.setTargetBox(null);
    return;
  }

  state.elapsed += dt;
  hud.setTimer(state.elapsed);

  const look = input.takeLook();
  player.look(look.x, look.y);
  player.stackSize = body.size();
  player.topId = body.top();
  player.update(dt, input);
  updateTarget();

  // A tall body narrows the view; a light one widens it, and a dash stretches it.
  const targetFov = 73 - Math.min(body.size(), 18) * 0.33 + (player.dash > 0 ? 9 : 0);
  player.fov += (targetFov - player.fov) * Math.min(1, dt * 4);

  growth.tick(dt);
  if (world.dirty) upload();
  checkLanding();
  if (state.mode !== 'play') return;
  if (body.size() === 0) {
    crumble();
    return;
  }

  // Down to the last block: red vignette and a heartbeat until the stack grows again.
  const lastBlock = body.size() === 1;
  hud.setLowStack(lastBlock);
  if (lastBlock) {
    heartTimer -= dt;
    if (heartTimer <= 0) {
      audio.heart();
      heartTimer = 1.0;
    }
  } else {
    heartTimer = 0;
  }

  updateCompass();

  // Pale motes drift off the crystal so the goal reads across the island.
  moteTimer -= dt;
  if (moteTimer <= 0) {
    moteTimer = 0.34;
    const c = world.crystal;
    burst(
      c.x + 0.5 + (Math.random() - 0.5) * 2.2,
      c.y - 0.2,
      c.z + 0.5 + (Math.random() - 0.5) * 2.2,
      [0.72, 0.92, 1],
      1,
      0.55
    );
  }

  if (player.y < CEILING.fallBelowY) {
    lose('the void took you');
    return;
  }

  if (body.size() < 10) {
    hud.setHint(`mine to grow your body · ${body.size()}/10 blocks · hardness ladder 1·2·4·6·8·10`);
  } else {
    hud.setHint('ten blocks: the crystal will yield now');
  }
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

function onMouseDown(button) {
  if (shot) return;
  if (state.mode === 'title') {
    beginPlay();
    return;
  }
  if (state.mode === 'win' || state.mode === 'lose') {
    restart(baseSeed + Math.floor(state.elapsed));
    return;
  }
  if (!input.locked) {
    input.requestLock();
    return;
  }
  if (button === 0) cut();
  if (button === 2) place();
}

input.onMouseDown = onMouseDown;
input.onLockChange = (locked) => {
  if (!locked && state.mode === 'play' && !shot) hud.setHint('paused: click to take the island back');
};

window.addEventListener('keydown', (event) => {
  if (shot) return;
  if (event.code === 'KeyM') {
    const muted = audio.toggleMute();
    hud.toast(muted ? 'sound off' : 'sound on', 1.2);
  }
  if (event.code === 'KeyR' && (state.mode === 'win' || state.mode === 'lose')) restart(baseSeed + 1);
  if (event.code === 'KeyQ') shedDash();
  if (event.code === 'KeyV') {
    state.thirdPerson = !state.thirdPerson;
    hud.toast(state.thirdPerson ? 'third person: your body is a stack' : 'first person', 1.4);
  }
});

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

let previousFrame = performance.now();

function frame(now) {
  const dt = Math.min(0.05, (now - previousFrame) / 1000);
  previousFrame = now;
  if (shot) {
    // Staged scenes advance on a fixed tick so a screenshot is repeatable.
    step(Math.min(dt, 0.016));
    updateView();
    renderer.draw(player.camera(state.thirdPerson, body.size()), sparks);
    if (staticFrames++ > 2) window.__shotReady = true;
  } else {
    step(dt);
    hud.update(dt);
    updateView();
    renderer.draw(player.camera(state.thirdPerson, body.size()), sparks);
  }
  input.endFrame();
  requestAnimationFrame(frame);
}

window.addEventListener('resize', () => renderer.resize());

newGame(baseSeed);
updateView();
renderer.draw(player.camera(state.thirdPerson, body.size()), sparks);
requestAnimationFrame(frame);

// A small handle for the page's debug line and for screenshots.
window.stackborn = {
  state,
  beginPlay,
  cut,
  place,
  restart,
  get player() {
    return player;
  },
  get world() {
    return world;
  },
  get body() {
    return body;
  },
  get growth() {
    return growth;
  },
  get renderer() {
    return renderer;
  },
  colors: PALETTE_HUD,
};
