// Loamfall: every tunable number and the block table, in one place.

export const WORLD_W = 112; // x
export const WORLD_H = 48; // y
export const WORLD_D = 80; // z

export const AIR = 0;
export const LOAM = 1; // dark soil
export const SEDGE = 2; // the grassy crust
export const FLINT = 3; // grey living rock
export const PITH = 4; // what a seed grows into
export const LANTERN = 5; // a grown bud that carries glimmer
export const EMBER = 6; // the far heart you must wake

export const MOSS = 7; // the darker crust that patches the sedge

// Faces are indexed in the mesher's order: +X, -X, +Y, -Y, +Z, -Z.
// top / side / bottom name a tile in the 12-tile atlas (see renderer's buildAtlas).
export const BLOCKS = [
  null,
  { name: 'loam', top: 0, side: 0, bottom: 0, solid: true, glow: 0 },
  { name: 'sedge', top: 1, side: 2, bottom: 0, solid: true, glow: 0 },
  { name: 'flint', top: 3, side: 3, bottom: 3, solid: true, glow: 0 },
  { name: 'pith', top: 5, side: 4, bottom: 4, solid: true, glow: 0 },
  { name: 'lantern', top: 6, side: 6, bottom: 6, solid: true, glow: 1 },
  { name: 'ember', top: 7, side: 7, bottom: 7, solid: true, glow: 1 },
  { name: 'moss', top: 8, side: 9, bottom: 0, solid: true, glow: 0 },
];

export const ATLAS_TILES = 10;

export function isSolid(id) {
  return id !== AIR;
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

export const CEILING = { fallBelowY: 3 };

export const PALETTE = {
  skyTop: [0.055, 0.078, 0.16],
  skyMid: [0.12, 0.17, 0.29],
  skyHorizon: [0.58, 0.42, 0.4],
  fog: [0.13, 0.17, 0.24],
  fogNear: 34,
  fogFar: 96,
  sun: [1.0, 0.93, 0.82],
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
