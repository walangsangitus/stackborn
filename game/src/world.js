// The block grid: generation from a seed (rolling ground, a dirt crust over stone, sand pockets,
// six gems in the stone and lava pools at the bottom), reading and writing cells, digging and
// placing, and the twist: sand that nothing holds up falls, a tile at a time.
import { AIR, BEDROCK, BLOCKS, DIRT, FALL_EVERY, GEM, GEMS, GRASS, LAVA, LAVA_POOLS, SAND, STONE, WORLD } from './config.js';

export function createWorld(random) {
  const w = WORLD.width;
  const h = WORLD.height;
  const cells = new Uint8Array(w * h);
  const state = { cells, gems: [], surface: new Int16Array(w), fallClock: 0 };

  const index = (x, y) => y * w + x;
  const inside = (x, y) => x >= 0 && y >= 0 && x < w && y < h;
  const get = (x, y) => (inside(x, y) ? cells[index(x, y)] : BEDROCK);
  const set = (x, y, id) => {
    if (inside(x, y)) cells[index(x, y)] = id;
  };
  const solid = (x, y) => BLOCKS[get(x, y)].solid;

  function generate() {
    cells.fill(AIR);
    state.gems.length = 0;
    let ground = WORLD.surface;
    for (let x = 0; x < w; x += 1) {
      ground += Math.round((random() - 0.5) * 2.2);
      ground = Math.max(WORLD.surface - 4, Math.min(WORLD.surface + 4, ground));
      state.surface[x] = ground;
      for (let y = ground; y < h; y += 1) {
        const depth = y - ground;
        set(x, y, depth === 0 ? GRASS : depth < 4 ? DIRT : STONE);
      }
      set(x, h - 1, BEDROCK);
    }
    // Sand pockets just under the crust.
    for (let pocket = 0; pocket < 9; pocket += 1) {
      const cx = Math.floor(random() * w);
      const cy = state.surface[cx] + 3 + Math.floor(random() * 6);
      for (let dy = -1; dy <= 1; dy += 1) for (let dx = -2; dx <= 2; dx += 1) if (get(cx + dx, cy + dy) === STONE) set(cx + dx, cy + dy, SAND);
    }
    // Lava pools near the bottom, each a shallow basin.
    for (let pool = 0; pool < LAVA_POOLS; pool += 1) {
      const cx = 6 + Math.floor(random() * (w - 12));
      for (let dx = -3; dx <= 3; dx += 1) for (let dy = 0; dy < 2; dy += 1) set(cx + dx, h - 3 - dy, LAVA);
    }
    // The gems, spread across the width and buried in stone.
    for (let gem = 0; gem < GEMS; gem += 1) {
      const x = Math.floor(((gem + 0.5) / GEMS) * w + (random() - 0.5) * 6);
      const y = state.surface[Math.max(0, Math.min(w - 1, x))] + 7 + Math.floor(random() * (h - WORLD.surface - 14));
      set(x, y, GEM);
      state.gems.push([x, y]);
    }
  }

  /** Dig the cell; returns the block that was there (grass digs out as dirt), or AIR when nothing could be dug. */
  function dig(x, y) {
    const id = get(x, y);
    if (id === AIR || id === BEDROCK || id === LAVA || !inside(x, y)) return AIR;
    set(x, y, AIR);
    return id === GRASS ? DIRT : id;
  }

  /** Place block `id` in an empty cell; false when the cell is taken. */
  function place(x, y, id) {
    if (!inside(x, y) || get(x, y) !== AIR) return false;
    set(x, y, id);
    return true;
  }

  /** The twist: every loose block with air (or lava) under it drops one tile. Returns how many fell. */
  function settle(dt) {
    state.fallClock += dt;
    if (state.fallClock < FALL_EVERY) return 0;
    state.fallClock -= FALL_EVERY;
    let fell = 0;
    for (let y = h - 2; y >= 0; y -= 1) {
      for (let x = 0; x < w; x += 1) {
        const id = get(x, y);
        if (!BLOCKS[id].loose) continue;
        const below = get(x, y + 1);
        if (below === AIR || below === LAVA) {
          set(x, y + 1, below === LAVA ? STONE : id);
          set(x, y, AIR);
          fell += 1;
        }
      }
    }
    return fell;
  }

  /** The top solid cell of column x. */
  function topAt(x) {
    for (let y = 0; y < h; y += 1) if (solid(x, y)) return y;
    return h - 1;
  }

  generate();
  return { state, get, set, solid, dig, place, settle, topAt, generate, width: w, height: h };
}

