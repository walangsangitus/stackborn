// The rules of a run: the world and the digger, the blocks carried, the gems dug, the clock, and
// how a run ends (every gem dug, or the digger in lava). One step advances the twist's falling
// blocks, the body, and the dig or place the mouse asked for.
import { AIR, BLOCKS, DIRT, GEM, GEMS, HOTBAR, SAND, STONE, TILE, VIEW } from './config.js';
import { createWorld } from './world.js';
import { createPlayer } from './player.js';

export const MODE_TITLE = 'title';
export const MODE_PLAY = 'play';
export const MODE_PAUSED = 'paused';
export const MODE_WON = 'won';
export const MODE_LOST = 'lost';

export function createGame(random) {
  const world = createWorld(random);
  const player = createPlayer(world);
  const run = { mode: MODE_TITLE, time: 0, gems: 0, slot: 0, carried: { [DIRT]: 8, [SAND]: 4, [STONE]: 0 }, dug: 0, placed: 0, message: '' };
  const camera = { x: 0, y: 0 };

  function reset() {
    world.generate();
    player.spawn(Math.floor(world.width / 2));
    Object.assign(run, { time: 0, gems: 0, slot: 0, carried: { [DIRT]: 8, [SAND]: 4, [STONE]: 0 }, dug: 0, placed: 0, message: '' });
    follow(1);
  }

  /** Ease the camera toward the digger, kept inside the world. */
  function follow(rate) {
    const b = player.body;
    const tx = (b.x + 0.4) * TILE - VIEW.width / 2;
    const ty = (b.y + 0.8) * TILE - VIEW.height / 2;
    camera.x += (tx - camera.x) * rate;
    camera.y += (ty - camera.y) * rate;
    camera.x = Math.max(0, Math.min(world.width * TILE - VIEW.width, camera.x));
    camera.y = Math.max(0, Math.min(world.height * TILE - VIEW.height, camera.y));
  }

  /** The cell under a point of the screen. */
  function cellAt(px, py) {
    return { x: Math.floor((px + camera.x) / TILE), y: Math.floor((py + camera.y) / TILE) };
  }

  function digAt(cx, cy) {
    if (!player.reaches(cx, cy)) return false;
    const id = world.dig(cx, cy);
    if (id === AIR) return false;
    run.dug += 1;
    if (id === GEM) {
      run.gems += 1;
      run.message = run.gems === GEMS ? 'Last gem!' : `Gem ${run.gems} of ${GEMS}`;
      if (run.gems === GEMS) run.mode = MODE_WON;
    } else if (id in run.carried) run.carried[id] += 1;
    return true;
  }

  function placeAt(cx, cy) {
    const id = HOTBAR[run.slot];
    if (run.carried[id] <= 0 || !player.reaches(cx, cy) || player.overlaps(cx, cy)) return false;
    if (!world.place(cx, cy, id)) return false;
    run.carried[id] -= 1;
    run.placed += 1;
    return true;
  }

  /** One step of play. */
  function step(dt, controls) {
    if (run.mode !== MODE_PLAY) return;
    run.time += dt;
    world.settle(dt);
    if (player.update(dt, controls.move, controls.jump)) {
      run.mode = MODE_LOST;
      run.message = 'Burned in the lava';
    }
    if (controls.slot >= 0) run.slot = controls.slot;
    const cell = cellAt(controls.mouse.x, controls.mouse.y);
    if (controls.dig) digAt(cell.x, cell.y);
    if (controls.place) placeAt(cell.x, cell.y);
    follow(0.12);
  }

  reset();
  return { world, player, run, camera, reset, step, follow, cellAt, digAt, placeAt, blockName: (id) => BLOCKS[id].name };
}
