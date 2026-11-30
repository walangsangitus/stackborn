// The screenshot scenes behind ?shot=start|play|end. Each one starts a fresh world from the seed
// and plays the real rules forward: the digger walks, digs a shaft down toward the nearest gems and
// builds a few blocks (the sand falls, as the twist says), so the same seed always gives the same frame.
import { GEM, LAVA, STEP } from './config.js';
import { MODE_PLAY, MODE_TITLE } from './game.js';

/** Hold the controls for `seconds` of play. */
function play(game, seconds, controls) {
  for (let t = 0; t < seconds; t += STEP) game.step(STEP, { move: 0, jump: false, slot: -1, dig: false, place: false, mouse: { x: 0, y: 0 }, ...controls });
}

/** Dig straight down under the digger (both columns its body stands on) `depth` tiles, a tile at a time, falling as it goes. */
function digDown(game, depth) {
  for (let i = 0; i < depth; i += 1) {
    const b = game.player.body;
    const y = Math.floor(b.y + 1.75);
    game.digAt(Math.floor(b.x), y);
    game.digAt(Math.floor(b.x + 0.74), y);
    play(game, 0.3, {});
  }
}

/** Dig the cells beside the digger, `steps` columns toward `side` (-1 or 1), walking into the gap. */
function tunnel(game, side, steps) {
  for (let i = 0; i < steps; i += 1) {
    const b = game.player.body;
    const x = Math.floor(b.x + 0.35) + side;
    const y = Math.floor(b.y + 1.2);
    game.digAt(x, y);
    game.digAt(x, y - 1);
    play(game, 0.1, { move: side });
  }
}

/**
 * Set `game` to the named scene (start, play or end; any other name is start), returning the best time
 * the screen shows.
 */
export function stageShot(name, game) {
  game.reset();
  if (name !== 'play' && name !== 'end') {
    game.run.mode = MODE_TITLE;
    return 0;
  }
  game.run.mode = MODE_PLAY;
  play(game, 0.5, {});
  // Walk to the column above the shallowest gem and dig down to its row, then tunnel to it.
  const b = game.player.body;
  const gems = game.world.state.gems.slice().sort((p, q) => p[1] - q[1] || Math.abs(p[0] - b.x) - Math.abs(q[0] - b.x));
  const [gx, gy] = gems[0];
  const side = gx > b.x ? 1 : -1;
  for (let i = 0; i < 400 && Math.floor(game.player.body.x + 0.35) !== gx - side * 3; i += 1) play(game, 0.05, { move: side, jump: true });
  play(game, 0.6, {});
  digDown(game, Math.max(0, gy - Math.floor(game.player.body.y + 1.7) + 1));
  tunnel(game, side, 4);
  if (game.world.get(gx, gy) === GEM) game.digAt(gx, gy);
  // Build a short stair back up: dirt, then sand on it, which holds; sand placed over the gap would drop.
  game.run.slot = 0;
  const px = Math.floor(game.player.body.x + 0.35) - side;
  const py = Math.floor(game.player.body.y);
  game.placeAt(px, py);
  game.run.slot = 1;
  game.placeAt(px, py - 1);
  play(game, 1.2, {});
  game.run.time += 71;
  game.run.message = `Gem ${game.run.gems} of 6`;
  if (name === 'end') {
    // Head for the nearest lava pool and dig down into it, as a greedy digger does: the run ends in the lava.
    let lavaX = -1;
    for (let x = 0; x < game.world.width; x += 1) if (game.world.get(x, game.world.height - 3) === LAVA && (lavaX < 0 || Math.abs(x - game.player.body.x) < Math.abs(lavaX - game.player.body.x))) lavaX = x;
    const way = lavaX > game.player.body.x ? 1 : -1;
    for (let i = 0; i < 60 && (lavaX + 0.5 - (game.player.body.x + 0.375)) * way > 0.5; i += 1) tunnel(game, way, 1);
    for (let i = 0; i < 60 && game.run.mode === MODE_PLAY; i += 1) digDown(game, 1);
    game.run.time += 40;
  }
  return 0;
}

