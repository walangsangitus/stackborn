// Loamfall: the loop that ties the world, the growth, the walker and the screen together.

import { AIR, EMBER, GOAL, PALETTE_HUD, blockName, CEILING } from './config.js';
import { World } from './world.js';
import { Renderer } from './renderer.js';
import { Player } from './player.js';
import { Input } from './input.js';
import { Growth } from './growth.js';
import { Hud } from './hud.js';
import { Audio } from './audio.js';
import { buildMesh } from './mesher.js';
import { stageShot } from './shots.js';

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
  seeds: GOAL.startingSeeds,
  glimmer: 0,
  elapsed: 0,
  mode: 'title',
  woken: false,
  shot,
};

const sparks = [];
let world = null;
let player = null;
let growth = null;
let staticFrames = 0;

function burst(x, y, z, color, count, speed) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const b = Math.random() * Math.PI - Math.PI / 2;
    const v = (speed ?? 2.6) * (0.35 + Math.random() * 0.9);
    sparks.push({
      x,
      y,
      z,
      vx: Math.cos(a) * Math.cos(b) * v,
      vy: Math.abs(Math.sin(b)) * v + 0.8,
      vz: Math.sin(a) * Math.cos(b) * v,
      life: 0.85,
      max: 0.85,
      size: 0.10 + Math.random() * 0.12,
      color,
    });
  }
  if (sparks.length > 220) sparks.splice(0, sparks.length - 220);
}

function onGrow(x, y, z, id) {
  if (Math.random() < 0.55) {
    burst(x + 0.5, y + 0.5, z + 0.5, id === 5 ? [1, 0.78, 0.38] : [0.72, 0.9, 0.6], 5, 1.6);
  }
  if (id === 5) audio.grow();
}

function upload() {
  const mesh = buildMesh(world);
  renderer.uploadMesh(mesh.vertices);
  world.dirty = false;
}

function newGame(seed) {
  world = new World(seed);
  player = new Player(world);
  growth = new Growth(world, seed, onGrow);
  state.seeds = GOAL.startingSeeds;
  state.glimmer = 0;
  state.elapsed = 0;
  state.woken = false;
  state.mode = 'title';
  sparks.length = 0;
  upload();
  hud.setStats(state.seeds, state.glimmer, GOAL.glimmerToWake);
  hud.setPlaying(false);
  hud.showTitle();
  hud.setHint('click to set foot on the island');
  if (shot) stageShot(shot, { world, growth, player, hud, state });
}

function beginPlay() {
  audio.resume();
  audio.ambience();
  state.mode = 'play';
  hud.hideScreens();
  hud.setPlaying(true);
  hud.setStats(state.seeds, state.glimmer, GOAL.glimmerToWake);
  hud.setHint('WASD walk · space jump · left click cut · right click plant');
  input.requestLock();
}

function restart(seed) {
  newGame(seed);
  if (!shot) {
    beginPlay();
  }
}

function wake() {
  if (state.woken) return;
  state.woken = true;
  world.wakeEmber();
  upload();
  audio.wake();
  burst(world.ember.x + 0.5, world.ember.y + 0.5, world.ember.z + 0.5, [1, 0.72, 0.35], 40, 4);
  hud.toast('the Emberstone wakes', 3);
}

function win() {
  state.mode = 'win';
  hud.setPlaying(false);
  hud.showWin(state.seeds, state.glimmer, state.elapsed);
  audio.win();
  input.releaseLock();
}

function lose(why) {
  state.mode = 'lose';
  hud.setPlaying(false);
  hud.showLose(state.seeds, state.glimmer, why);
  audio.fall();
  input.releaseLock();
}

function cut() {
  const hit = player.target();
  if (!hit) return;
  if (hit.id === EMBER) {
    hud.toast('the Emberstone will not cut');
    return;
  }
  const value = world.harvestValue(hit.x, hit.y, hit.z);
  if (!value) return;
  world.set(hit.x, hit.y, hit.z, AIR);
  state.seeds += value.seeds;
  if (value.glimmer > 0) {
    state.glimmer += value.glimmer;
    audio.harvest();
    burst(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5, [1, 0.8, 0.4], 14, 2.4);
    hud.toast('glimmer ' + state.glimmer + ' / ' + GOAL.glimmerToWake);
  } else {
    audio.dig(blockName(hit.id));
    burst(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5, [0.62, 0.54, 0.44], 9, 2.2);
  }
  hud.setStats(state.seeds, state.glimmer, GOAL.glimmerToWake);
}

function plantSeed() {
  if (state.seeds <= 0) {
    hud.toast('no seeds left: cut a block to find one');
    return;
  }
  const hit = player.target();
  if (!hit) {
    hud.toast('aim at a face to plant');
    return;
  }
  if (!growth.plant(hit)) {
    hud.toast('nothing will root there');
    return;
  }
  state.seeds--;
  audio.plant();
  burst(hit.x + 0.5 + hit.nx, hit.y + 0.5 + hit.ny, hit.z + 0.5 + hit.nz, [0.7, 0.92, 0.6], 8, 1.8);
  hud.setStats(state.seeds, state.glimmer, GOAL.glimmerToWake);
  hud.setHint('watch it creep: cut a limb to steer it');
}

function nearEmber() {
  const e = world.ember;
  const dx = player.x - (e.x + 0.5);
  const dy = player.y - e.y;
  const dz = player.z - (e.z + 0.5);
  return Math.hypot(dx, dy, dz) < 3.4;
}

function step(dt) {
  for (let i = sparks.length - 1; i >= 0; i--) {
    const s = sparks[i];
    s.life -= dt;
    if (s.life <= 0) {
      sparks.splice(i, 1);
      continue;
    }
    s.vy -= 9 * dt;
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.z += s.vz * dt;
  }

  if (state.mode !== 'play') return;

  state.elapsed += dt;
  const look = input.takeLook();
  player.look(look.x, look.y);
  player.update(dt, input);
  growth.tick(dt);
  if (world.dirty) upload();

  if (player.y < CEILING.fallBelowY) {
    lose('the void took you');
    return;
  }

  if (nearEmber()) {
    if (state.glimmer >= GOAL.glimmerToWake) {
      wake();
      win();
    } else if (!state.woken) {
      const need = GOAL.glimmerToWake - state.glimmer;
      hud.toast('the Emberstone is cold: bring ' + need + ' more glimmer');
    }
  }

  if (state.glimmer >= GOAL.glimmerToWake) {
    hud.setHint('the far island calls: grow your way across');
  } else {
    hud.setHint('cut a lantern bud for glimmer · right click a face to plant');
  }
}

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
  if (button === 2) plantSeed();
}

input.onMouseDown = onMouseDown;
input.onLockChange = (locked) => {
  if (!locked && state.mode === 'play' && !shot) hud.setHint('paused: click to take the island back');
};

window.addEventListener('keydown', (e) => {
  if (shot) return;
  if (e.code === 'KeyM') {
    const muted = audio.toggleMute();
    hud.toast(muted ? 'sound off' : 'sound on', 1.2);
  }
  if (e.code === 'KeyR' && (state.mode === 'win' || state.mode === 'lose')) restart(baseSeed + 1);
});

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (shot) {
    step(Math.min(dt, 0.016));
    renderer.draw(player, sparks);
    if (staticFrames++ > 2) window.__shotReady = true;
  } else {
    step(dt);
    hud.update(dt);
    renderer.draw(player, sparks);
  }
  input.endFrame();
  requestAnimationFrame(frame);
}

window.addEventListener('resize', () => renderer.resize());

newGame(baseSeed);
renderer.draw(player, sparks);
requestAnimationFrame(frame);

// A small handle for the page's debug line and for screenshots.
window.loamfall = {
  state,
  get player() {
    return player;
  },
  get world() {
    return world;
  },
  get growth() {
    return growth;
  },
  colors: PALETTE_HUD,
};
