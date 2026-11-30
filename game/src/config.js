// GRAFT: every tunable number and the block table, in one place.

export const WORLD_W = 160; // x
export const WORLD_H = 64; // y
export const WORLD_D = 128; // z

export const AIR = 0;
export const LOAM = 1; // dark soil
export const SEDGE = 2; // the grassy crust
export const FLINT = 3; // grey living rock
export const PITH = 4; // what a seed grows into
export const LANTERN = 5; // a grown bud that carries glimmer
export const EMBER = 6; // smouldering deep rock

export const MOSS = 7; // the darker crust that patches the sedge

export const CRYSTAL = 8; // the win: hardness 10

export const SLATE = 9; // the long ridge: dark layered stone

export const SHIMMER = 10; // opal veins in the canyon rim

export const HEARTBARK = 11; // the trunk of a heartbark tree

export const SHARD = 12; // a hidden ember shard: raises the body cap

// Faces are indexed in the mesher's order: +X, -X, +Y, -Y, +Z, -Z.
// top / side / bottom name a tile in the atlas (see renderer's buildAtlas).
// hard is the body-stack size you need before the block can be mined.
export const BLOCKS = [
  null,
  { name: 'loam', top: 0, side: 0, bottom: 0, solid: true, glow: 0, hard: 1, ink: '#5b4636' },
  { name: 'sedge', top: 1, side: 2, bottom: 0, solid: true, glow: 0, hard: 1, ink: '#83945a' },
  { name: 'flint', top: 3, side: 3, bottom: 3, solid: true, glow: 0, hard: 6, ink: '#5e6b76' },
  { name: 'pith', top: 5, side: 4, bottom: 4, solid: true, glow: 0, hard: 2, ink: '#c2d3a0' },
  { name: 'lantern', top: 6, side: 6, bottom: 6, solid: true, glow: 1, hard: 4, ink: '#ffd27a' },
  { name: 'ember', top: 7, side: 7, bottom: 7, solid: true, glow: 1, hard: 8, ink: '#f2703f' },
  { name: 'moss', top: 8, side: 9, bottom: 0, solid: true, glow: 0, hard: 2, ink: '#66784a' },
  { name: 'crystal', top: 10, side: 10, bottom: 10, solid: true, glow: 1, hard: 10, ink: '#bfe9ff' },
  { name: 'slate', top: 12, side: 12, bottom: 12, solid: true, glow: 0, hard: 5, ink: '#4a5663' },
  { name: 'shimmer', top: 13, side: 13, bottom: 13, solid: true, glow: 1, hard: 4, ink: '#b9e6da' },
  { name: 'heartbark', top: 15, side: 14, bottom: 14, solid: true, glow: 0, hard: 2, ink: '#8a5a52' },
  { name: 'shard', top: 16, side: 16, bottom: 16, solid: true, glow: 1, hard: 2, ink: '#ff9a4a' },
];

export const ATLAS_TILES = 17;

export function isSolid(id) {
  const b = BLOCKS[id];
  return !!b && b.solid !== false;
}

export function blockName(id) {
  const b = BLOCKS[id];
  return b ? b.name : 'air';
}

export const PLAYER = {
  eye: 1.62,
  height: 1.78,
  radius: 0.3,
  gravity: 27,
  jump: 8.6,
  walk: 4.5,
  sprint: 6.6,
  reach: 6,
  accel: 42,
  friction: 12,
};

// The twist: you are a stack. Mining pushes a block onto your body, placing pops
// the top one off. Every block you carry lengthens your reach and softens falls.
export const BODY = {
  start: 3,
  reachBase: 4,
  reachPerBlock: 0.25,
  fallBase: 4,
  fallPerBlock: 0.5,
  maxBlocks: 32,
};

// What the block on top of your body grants while it stays on top.
export const PERKS = {
  mossJump: 1.5,
  shimmerLight: 6,
};

export const CRYSTAL_POS = { x: 116, z: 64, y: 50 };

export const CEILING = { fallBelowY: 3 };

// Golden hour: violet lid, rose band, amber horizon, and fog that matches the low sun.
export const PALETTE = {
  skyTop: [0.12, 0.09, 0.21],
  skyMid: [0.44, 0.23, 0.24],
  skyHorizon: [0.97, 0.61, 0.29],
  fog: [0.37, 0.23, 0.19],
  fogNear: 38,
  fogFar: 120,
  sun: [1.0, 0.86, 0.64],
};

export const GOAL = {
  glimmerToWake: 12,
  startingSeeds: 18,
  growEvery: 0.52,
  limbMin: 5,
  limbMax: 9,
  lanternChance: 0.16,
};

export const PALETTE_HUD = {
  seed: '#c8e07a',
  glimmer: '#7fe6d1',
};
