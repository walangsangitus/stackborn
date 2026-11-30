// Turns the voxel array into one triangle soup with baked face shading, ambient occlusion
// and glow, so the renderer draws the whole island in a single call.

import { BLOCKS, AIR, ATLAS_TILES, isSolid } from './config.js';

const FACE_NORMALS = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];
// A low, warm sun from +X/+Y: strong face contrast so the relief reads at a glance.
const FACE_SHADE = [0.94, 0.6, 1.0, 0.4, 0.72, 0.54];
const AO_SHADE = [0.4, 0.62, 0.82, 1.0];
const CORNERS = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];
const FLOATS_PER_VERTEX = 10;
// Two triangles over the four face corners: (0,1,2) and (0,2,3), shared by every face.
const TRIANGLE_ORDER = [0, 1, 2, 0, 2, 3];

function faceBasis(n) {
  if (n[0] !== 0) return { base: [n[0] > 0 ? 1 : 0, 0, 0], t1: [0, 0, 1], t2: [0, 1, 0] };
  if (n[1] !== 0) return { base: [0, n[1] > 0 ? 1 : 0, 0], t1: [1, 0, 0], t2: [0, 0, 1] };
  return { base: [0, 0, n[2] > 0 ? 1 : 0], t1: [1, 0, 0], t2: [0, 1, 0] };
}

function tileFor(block, faceIndex) {
  if (faceIndex === 2) return block.top;
  if (faceIndex === 3) return block.bottom;
  return block.side;
}

class FloatSink {
  constructor(capacity) {
    this.data = new Float32Array(capacity);
    this.length = 0;
  }

  push(a, b, c, d, e, f, g, h, i9, j) {
    if (this.length + 10 > this.data.length) {
      const bigger = new Float32Array(Math.max(this.data.length * 2, this.length + 10));
      bigger.set(this.data);
      this.data = bigger;
    }
    const d2 = this.data;
    let i = this.length;
    d2[i] = a;
    d2[i + 1] = b;
    d2[i + 2] = c;
    d2[i + 3] = d;
    d2[i + 4] = e;
    d2[i + 5] = f;
    d2[i + 6] = g;
    d2[i + 7] = h;
    d2[i + 8] = i9;
    d2[i + 9] = j;
    this.length = i + 10;
  }

  result() {
    return this.data.subarray(0, this.length);
  }
}

/** Bake every visible block face of `world` into positions, shade, glow and atlas uv. */
export function buildMesh(world) {
  const sink = new FloatSink(1 << 18);
  let faces = 0;
  const W = world.data;

  for (let y = 0; y < world.height(); y++) {
    for (let z = 0; z < world.depth(); z++) {
      for (let x = 0; x < world.width(); x++) {
        const id = W[world.index(x, y, z)];
        if (id === AIR) continue;
        const block = BLOCKS[id];
        if (!block) continue;

        for (let f = 0; f < 6; f++) {
          const n = FACE_NORMALS[f];
          if (world.solid(x + n[0], y + n[1], z + n[2])) continue;

          const { base, t1, t2 } = faceBasis(n);
          const shade = FACE_SHADE[f];
          const glow = block.glow;
          const tile = tileFor(block, f);
          const u0 = (tile + 0.04) / ATLAS_TILES;
          const u1 = (tile + 0.96) / ATLAS_TILES;
          const bx = x + base[0];
          const by = y + base[1];
          const bz = z + base[2];

          const ao = [];
          for (let c = 0; c < 4; c++) {
            const c1 = CORNERS[c][0];
            const c2 = CORNERS[c][1];
            const s1 = c1 === 1 ? 1 : -1;
            const s2 = c2 === 1 ? 1 : -1;
            const ax = x + n[0] + s1 * t1[0];
            const ay = y + n[1] + s1 * t1[1];
            const az = z + n[2] + s1 * t1[2];
            const bx2 = x + n[0] + s2 * t2[0];
            const by2 = y + n[1] + s2 * t2[1];
            const bz2 = z + n[2] + s2 * t2[2];
            const cx2 = x + n[0] + s1 * t1[0] + s2 * t2[0];
            const cy2 = y + n[1] + s1 * t1[1] + s2 * t2[1];
            const cz2 = z + n[2] + s1 * t1[2] + s2 * t2[2];
            const side1 = isSolid(world.get(ax, ay, az)) ? 1 : 0;
            const side2 = isSolid(world.get(bx2, by2, bz2)) ? 1 : 0;
            const corner = isSolid(world.get(cx2, cy2, cz2)) ? 1 : 0;
            ao.push(3 - (side1 + side2 + (side1 === 1 && side2 === 1 ? 1 : corner)));
          }

          for (let k = 0; k < 6; k++) {
            const c = TRIANGLE_ORDER[k];
            const c1 = CORNERS[c][0];
            const c2 = CORNERS[c][1];
            const px = bx + c1 * t1[0] + c2 * t2[0];
            const py = by + c1 * t1[1] + c2 * t2[1];
            const pz = bz + c1 * t1[2] + c2 * t2[2];
            const light = shade * AO_SHADE[ao[c]];
            const u = u0 + (u1 - u0) * c1;
            const v = 0.04 + 0.92 * (1 - c2);
            sink.push(px, py, pz, light, glow, 1, 1, 1, u, v);
          }
          faces++;
        }
      }
    }
  }

  return { vertices: sink.result(), faces };
}
