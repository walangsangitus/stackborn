// The visible body: the LIFO stack drawn as a column of its own blocks, seen in third person.

import { BLOCKS, ATLAS_TILES } from './config.js';

const CORNERS = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];
const ORDER = [0, 1, 2, 0, 2, 3];
const WIDTH = 0.9;

/** One triangle soup for the whole body column in world space, feet at `feetY`. */
export function buildGolem(stack, cx, feetY, cz) {
  const out = [];
  const half = WIDTH / 2;
  for (let i = 0; i < stack.length; i++) {
    const block = BLOCKS[stack[i]];
    if (!block) continue;
    const y0 = feetY + i;
    const y1 = y0 + 1;
    const x0 = cx - half;
    const x1 = cx + half;
    const z0 = cz - half;
    const z1 = cz + half;
    const faces = [
      { tile: block.side, shade: 0.94, o: [x1, y0, z0], t1: [0, 0, WIDTH], t2: [0, 1, 0] },
      { tile: block.side, shade: 0.62, o: [x0, y0, z0], t1: [0, 0, WIDTH], t2: [0, 1, 0] },
      { tile: block.top, shade: 1.0, o: [x0, y1, z0], t1: [WIDTH, 0, 0], t2: [0, 0, WIDTH] },
      { tile: block.bottom, shade: 0.42, o: [x0, y0, z0], t1: [WIDTH, 0, 0], t2: [0, 0, WIDTH] },
      { tile: block.side, shade: 0.72, o: [x0, y0, z1], t1: [WIDTH, 0, 0], t2: [0, 1, 0] },
      { tile: block.side, shade: 0.56, o: [x0, y0, z0], t1: [WIDTH, 0, 0], t2: [0, 1, 0] },
    ];
    for (const face of faces) {
      const u0 = (face.tile + 0.04) / ATLAS_TILES;
      const u1 = (face.tile + 0.96) / ATLAS_TILES;
      for (let k = 0; k < 6; k++) {
        const c = CORNERS[ORDER[k]];
        out.push(
          face.o[0] + c[0] * face.t1[0] + c[1] * face.t2[0],
          face.o[1] + c[0] * face.t1[1] + c[1] * face.t2[1],
          face.o[2] + c[0] * face.t1[2] + c[1] * face.t2[2],
          face.shade,
          block.glow || 0,
          u0 + (u1 - u0) * c[0],
          0.04 + 0.92 * (1 - c[1])
        );
      }
    }
  }
  return new Float32Array(out);
}
