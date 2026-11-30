// Every tuning number of Pocket Quarry in one place: the world's size, the blocks, the player's
// body and speed, and how far it reaches. Tiles are the unit of length; seconds the unit of time.

/** The fixed simulation step, in seconds. */
export const STEP = 1 / 60;
/** The drawing surface, in pixels; the canvas is scaled to the window. */
export const VIEW = { width: 1280, height: 720 };
/** One tile on screen, in pixels. */
export const TILE = 32;
/** The world, in tiles. */
export const WORLD = { width: 72, height: 44, surface: 14 };
/** How many gems a world hides, and how many lava pools lie at its bottom. */
export const GEMS = 6;
export const LAVA_POOLS = 4;
/** Every this many seconds each loose block with air under it falls one tile: the twist. */
export const FALL_EVERY = 0.12;

export const AIR = 0;
export const GRASS = 1;
export const DIRT = 2;
export const STONE = 3;
export const SAND = 4;
export const GEM = 5;
export const LAVA = 6;
export const BEDROCK = 7;

/** Each block kind: its name, its flat colour, whether it is solid, and whether it falls when nothing holds it. */
export const BLOCKS = [
  { name: 'Air', color: null, solid: false, loose: false },
  { name: 'Grass', color: '#4f9a3a', solid: true, loose: false },
  { name: 'Dirt', color: '#8a5a36', solid: true, loose: false },
  { name: 'Stone', color: '#7b7f87', solid: true, loose: false },
  { name: 'Sand', color: '#d8c27a', solid: true, loose: true },
  { name: 'Gem', color: '#43d1e0', solid: true, loose: false },
  { name: 'Lava', color: '#e2541c', solid: false, loose: false },
  { name: 'Bedrock', color: '#2c2d33', solid: true, loose: false },
];

/** The blocks the player can place, in hotbar order (keys 1 to 3); grass digs out as dirt. */
export const HOTBAR = [DIRT, SAND, STONE];

export const PLAYER = { width: 0.75, height: 1.7, speed: 6, jump: 11.5, gravity: 32, reach: 4.5 };
export const BEST_KEY = 'pocket-quarry-best';
