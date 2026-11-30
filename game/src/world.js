// The voxel world: a home island, a winding trail to a sky-spire, a slate ridge,
// a void-crack canyon and two small floating islands, with two tiny silhouettes
// parked at the horizon for the skyline.

import { AIR, LOAM, SEDGE, FLINT, PITH, LANTERN, EMBER, MOSS, CRYSTAL, SLATE, SHIMMER, HEARTBARK, SHARD, CRYSTAL_POS, WORLD_W, WORLD_H, WORLD_D, isSolid } from './config.js';
import { fbm2, hash3, mulberry32 } from './random.js';

export class World {
  constructor(seed) {
    this.seed = seed >>> 0;
    this.data = new Uint8Array(WORLD_W * WORLD_H * WORLD_D);
    this.dirty = true;
    this.ember = { x: 0, y: 0, z: 0 };
    this.crystal = { x: CRYSTAL_POS.x, y: CRYSTAL_POS.y, z: CRYSTAL_POS.z };
    this.spawn = { x: 0, y: 0, z: 0 };
    this.home = { x: 46, z: 64 };
    this.canyon = null;
    this.shards = [];
    this.carve();
  }

  width() {
    return WORLD_W;
  }

  height() {
    return WORLD_H;
  }

  depth() {
    return WORLD_D;
  }

  index(x, y, z) {
    return (y * WORLD_D + z) * WORLD_W + x;
  }

  inBounds(x, y, z) {
    return x >= 0 && x < WORLD_W && y >= 0 && y < WORLD_H && z >= 0 && z < WORLD_D;
  }

  get(x, y, z) {
    if (!this.inBounds(x, y, z)) return AIR;
    return this.data[(y * WORLD_D + z) * WORLD_W + x];
  }

  set(x, y, z, id) {
    if (!this.inBounds(x, y, z)) return false;
    const i = (y * WORLD_D + z) * WORLD_W + x;
    if (this.data[i] === id) return false;
    this.data[i] = id;
    this.dirty = true;
    return true;
  }

  solid(x, y, z) {
    return isSolid(this.get(x, y, z));
  }

  /** The highest solid block in a column, or -1 for open sky. */
  topAt(x, z) {
    for (let y = WORLD_H - 1; y >= 0; y--) {
      if (this.get(x, y, z) !== AIR) return y;
    }
    return -1;
  }

  /**
   * Build the island in layers, each drawn last on top of the ones before it: the home
   * island and trail, the ridge and floating islands, the far ember island, the spire,
   * then the canyon cut through the trail, its bridge, roots and trees, and the shards.
   */
  carve() {
    const rnd = mulberry32(this.seed ^ 0x9e3779b9);
    const homeCx = this.home.x;
    const homeCz = this.home.z;
    this.island(homeCx, homeCz, 17, 26, 10, 1, true, rnd);

    // A winding walkable trail carries the route from home toward the spire.
    this.trail(homeCx + 4, homeCz - 2, CRYSTAL_POS.x - 3, CRYSTAL_POS.z + 2);

    // A long slate ridge raises the skyline north of the trail.
    this.ridge(86, 44, 44, 5.5, 34, 7, rnd);

    // Two small floating islands hover over the route.
    this.floating(78, 56, 5.6, 33, 4, 4);
    this.floating(101, 78, 6.4, 35, 5, 5);

    // Two tiny silhouettes hang out near the horizon: scenery, not destinations.
    this.silhouette(124, 22, 3.2, 40, 61);
    this.silhouette(112, 114, 3.9, 44, 73);

    // The far ember island sits off the route to the south.
    const farCx = 100;
    const farCz = 102;
    this.island(farCx, farCz, 7, 26, 6, 2, false, rnd);
    const emberY = this.topAt(farCx, farCz) + 1;
    this.set(farCx, emberY, farCz, EMBER);
    this.ember = { x: farCx, y: emberY, z: farCz };

    // The sky-spire: the highest land in the world, crystal at y50.
    const spireCx = CRYSTAL_POS.x;
    const spireCz = CRYSTAL_POS.z;
    this.island(spireCx, spireCz, 5, 40, 15, 3, false, rnd);
    let spireTop = this.topAt(spireCx, spireCz);
    if (spireTop < 0) spireTop = CRYSTAL_POS.y - 6;
    for (let y = spireTop + 1; y <= CRYSTAL_POS.y; y++) {
      this.set(spireCx, y, spireCz, y === CRYSTAL_POS.y ? CRYSTAL : FLINT);
    }
    // A few loose shards of crystal around the peak, so the summit reads from afar.
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const y = CRYSTAL_POS.y;
      if (this.get(spireCx + dx, y, spireCz + dz) === AIR) this.set(spireCx + dx, y, spireCz + dz, CRYSTAL);
    }

    // A deep void-crack canyon splits the trail, bridged by a narrow slate span.
    const canyon = { cx: 88, z0: 52, z1: 82, halfW: 1.8, bridgeZ: 58 };
    this.canyonInfo = canyon;
    this.carveCanyon(canyon);
    this.shimmerVeins(canyon);
    this.bridge(canyon);

    this.roots(homeCx, homeCz, 17, 3);
    this.roots(farCx, farCz, 7, 4);
    this.roots(spireCx, spireCz, 5, 6);
    this.roots(86, 44, 9, 7);

    this.trees(homeCx, homeCz);

    // Three hidden ember shards: one on each floating island, one on the canyon rim.
    this.addShard(78, this.topAt(78, 56) + 1, 56);
    this.addShard(101, this.topAt(101, 78) + 1, 78);
    const shardZ = 64;
    const rimX = Math.floor(canyon.cx - this.canyonHalf(shardZ)) - 1;
    const rimTop = this.topAt(rimX, shardZ);
    if (rimTop > 4) this.addShard(rimX, rimTop + 1, shardZ);

    // A few buds on the home island so the first harvest is a walk, not a wait.
    const homeBuds = [
      { x: homeCx - 6, z: homeCz + 5 },
      { x: homeCx + 7, z: homeCz - 4 },
      { x: homeCx + 2, z: homeCz + 9 },
    ];
    for (const b of homeBuds) {
      const y = this.topAt(b.x, b.z);
      if (y > 0) this.set(b.x, y, b.z, LANTERN);
    }

    const sx = homeCx + 1;
    const sz = homeCz + 1;
    const sy = this.topAt(sx, sz) + 1;
    this.spawn = { x: sx + 0.5, y: sy + 0.01, z: sz + 0.5 };
    this.dirty = true;
  }

  /** A lower, winding causeway of land that carries the route between POIs. */
  trail(x0, z0, x1, z1) {
    const span = Math.max(1, x1 - x0);
    for (let x = x0; x <= x1; x++) {
      const t = (x - x0) / span;
      const cz = z0 + (z1 - z0) * t + Math.sin(t * 7.5) * 7;
      const halfW = 5 + fbm2(x * 0.09, 3.7, this.seed + 211) * 4;
      for (let dz = -Math.ceil(halfW); dz <= Math.ceil(halfW); dz++) {
        const z = Math.round(cz + dz);
        if (z < 2 || z >= WORLD_D - 2) continue;
        const edge = Math.abs(dz) / halfW;
        if (edge > 1) continue;
        const bump = fbm2(x * 0.14, z * 0.14, this.seed + 53) * 4 - 2;
        const top = Math.round(25 + bump + (edge > 0.72 ? -1 : 0));
        const thick = Math.max(3, Math.round(3 + (1 - edge) * 6 + fbm2(x * 0.2, z * 0.2, this.seed + 77) * 2));
        for (let y = top; y > top - thick; y--) {
          let id = FLINT;
          const fromTop = top - y;
          if (fromTop === 0) id = fbm2(x * 0.24, z * 0.3, this.seed + 301) > 0.58 ? MOSS : SEDGE;
          else if (fromTop <= 2) id = LOAM;
          this.set(x, y, z, id);
        }
      }
    }
  }

  /** A long, jagged slate crest: dark stone against the sky, not a walkway. */
  ridge(cx, cz, halfLen, halfWidth, topY, depth, rnd) {
    for (let x = cx - halfLen; x <= cx + halfLen; x++) {
      const nx = (x - cx) / halfLen;
      for (let z = cz - Math.ceil(halfWidth) - 2; z <= cz + Math.ceil(halfWidth) + 2; z++) {
        const nz = (z - cz) / (halfWidth + 1.5);
        const d = Math.hypot(nx, nz);
        const wob = fbm2(x * 0.14, z * 0.2, this.seed + 401) * 0.5 - 0.25;
        if (d > 1 + wob) continue;
        const profile = Math.max(0, 1 - d * d);
        const crest = fbm2(x * 0.06, z * 0.4, this.seed + 99) * 4 - 2;
        const top = Math.round(25 + profile * (topY - 25) + crest * profile);
        const thick = Math.max(3, Math.round(4 + profile * depth));
        for (let y = top; y > top - thick; y--) {
          let id = FLINT;
          const fromTop = top - y;
          if (fromTop === 0 && profile > 0.18) id = SLATE;
          else if (fromTop <= 2) id = LOAM;
          this.set(x, y, z, id);
        }
      }
    }
  }

  /** A small detached island: a lens of blocks hanging over the void. */
  floating(cx, cz, radius, topY, depth, salt) {
    for (let x = Math.floor(cx - radius - 3); x <= Math.ceil(cx + radius + 3); x++) {
      for (let z = Math.floor(cz - radius - 3); z <= Math.ceil(cz + radius + 3); z++) {
        const dist = Math.hypot(x - cx, z - cz);
        const wob = fbm2(x * 0.3, z * 0.3, this.seed + salt * 13) * 1.6 - 0.8;
        const edge = radius + wob;
        if (dist > edge) continue;
        const rim = 1 - dist / Math.max(edge, 1);
        const top = Math.round(topY + rim * 1.6 + (fbm2(x * 0.5, z * 0.5, this.seed + salt * 7) - 0.5) * 1.6);
        const thick = Math.max(1, Math.round(1 + rim * depth));
        for (let y = top; y > top - thick; y--) {
          let id = FLINT;
          const fromTop = top - y;
          if (fromTop === 0) id = hash3(x, 31, z, this.seed) > 0.55 ? MOSS : SEDGE;
          else if (fromTop <= 1) id = LOAM;
          this.set(x, y, z, id);
        }
      }
    }
    this.roots(cx, cz, radius, salt);
  }

  /**
   * A far-off island that exists only to break the horizon line: a shallow lens of a few
   * dozen blocks, no roots and no landmarks, so nothing invites a climb out to it.
   */
  silhouette(cx, cz, radius, topY, salt) {
    for (let x = Math.floor(cx - radius); x <= Math.ceil(cx + radius); x++) {
      for (let z = Math.floor(cz - radius); z <= Math.ceil(cz + radius); z++) {
        const dist = Math.hypot(x - cx, z - cz);
        const edge = radius + fbm2(x * 0.42, z * 0.42, this.seed + salt) * 0.9 - 0.45;
        if (dist > edge) continue;
        const rim = 1 - dist / Math.max(edge, 1);
        const top = Math.round(topY - (1 - rim) * 1.4);
        const thick = Math.max(1, Math.round(1 + rim * 2));
        for (let y = top; y > top - thick; y--) {
          this.set(x, y, z, y === top ? SEDGE : FLINT);
        }
      }
    }
  }

  /** A shard sits where it is cut; its position is recorded for the compass. */
  addShard(x, y, z) {
    if (y < 0 || !this.inBounds(x, y, z)) return;
    this.set(x, y, z, SHARD);
    this.shards.push({ x, y, z, found: false });
  }

  canyonHalf(z) {
    return 1.8 + (Math.sin(z * 0.31) * 1.1 + (fbm2(z * 0.2, 7.7, this.seed + 509) - 0.5) * 1.2) * 0.5;
  }

  /** Open a crack clean through every column it crosses: the bottom is the void. */
  carveCanyon(c) {
    for (let z = c.z0; z <= c.z1; z++) {
      const half = this.canyonHalf(z);
      for (let x = Math.floor(c.cx - half); x <= Math.ceil(c.cx + half); x++) {
        for (let y = 0; y < WORLD_H; y++) {
          if (this.get(x, y, z) !== AIR) this.set(x, y, z, AIR);
        }
      }
    }
  }

  /** Pale opal veins along the canyon rims, exposed on the top few layers. */
  shimmerVeins(c) {
    for (let z = c.z0; z <= c.z1; z++) {
      const half = this.canyonHalf(z);
      for (const side of [-1, 1]) {
        let x = Math.round(c.cx + side * (half + 2));
        for (let k = 0; k < 4; k++, x += side) {
          if (this.topAt(x, z) >= 3) break;
        }
        const top = this.topAt(x, z);
        if (top < 3) continue;
        if (hash3(x, 11, z, this.seed) > 0.66) {
          this.set(x, top, z, SHIMMER);
          for (let d = 1; d <= 4; d++) {
            if (hash3(x, 11 + d, z, this.seed) > 0.42) this.set(x, top - d, z, SHIMMER);
          }
        }
      }
    }
  }

  /** The trail's own surface height, independent of trees or roots above it. */
  trailTop(x, z) {
    return Math.round(25 + fbm2(x * 0.14, z * 0.14, this.seed + 53) * 4 - 2);
  }

  /** A two-wide slate bridge at rim height, so the canyon can be crossed on foot. */
  bridge(c) {
    for (let dz = 0; dz < 2; dz++) {
      const z = c.bridgeZ + dz;
      const y = Math.round((this.trailTop(c.cx - 6, z) + this.trailTop(c.cx + 6, z)) / 2);
      if (y < 2) continue;
      for (let x = Math.round(c.cx - 6); x <= Math.round(c.cx + 6); x++) {
        if (this.get(x, y, z) === AIR) this.set(x, y, z, SLATE);
      }
    }
  }

  /** Heartbark trees and moss scattered evenly over every walkable surface. */
  trees(homeCx, homeCz) {
    for (let x = 4; x < WORLD_W - 4; x++) {
      for (let z = 4; z < WORLD_D - 4; z++) {
        if (hash3(x, 17, z, this.seed) > 0.018) continue;
        const y = this.topAt(x, z);
        if (y < 3 || y > 42) continue;
        const id = this.get(x, y, z);
        if (id !== SEDGE && id !== MOSS) continue;
        if (Math.hypot(x - homeCx, z - homeCz) < 3) continue;
        if (Math.hypot(x - CRYSTAL_POS.x, z - CRYSTAL_POS.z) < 7) continue;
        const h = 3 + Math.floor(hash3(x, 23, z, this.seed) * 3);
        if (y + h + 2 >= WORLD_H) continue;
        for (let k = 1; k <= h; k++) this.set(x, y + k, z, HEARTBARK);
        const cy = y + h;
        for (let dx = -1; dx <= 1; dx++) {
          for (let dz = -1; dz <= 1; dz++) {
            if (dx === 0 && dz === 0) continue;
            if (hash3(x + dx, 27, z + dz, this.seed) < 0.72) this.set(x + dx, cy, z + dz, MOSS);
          }
        }
        this.set(x, cy + 1, z, MOSS);
      }
    }
  }

  island(cx, cz, baseRadius, topY, depth, salt, home, rnd) {
    for (let x = 0; x < WORLD_W; x++) {
      for (let z = 0; z < WORLD_D; z++) {
        const dx = x - cx;
        const dz = z - cz;
        const dist = Math.sqrt(dx * dx + dz * dz);
        const wob = fbm2(x * 0.11, z * 0.11, this.seed + salt * 31) * 5 - 2.5;
        const radius = baseRadius + wob;
        if (dist > radius) continue;
        const rim = 1 - dist / Math.max(radius, 1);
        const bump = fbm2(x * 0.17, z * 0.17, this.seed + salt * 17) * 5.2 - 2.6;
        const ridge = (fbm2(x * 0.052, z * 0.052, this.seed + salt * 7) - 0.5) * 6.5;
        const top = Math.round(topY + bump + ridge + rim * 2.2);
        const thick = Math.max(2, Math.round(1 + rim * depth + (bump > 0.6 ? 1 : 0)));
        for (let y = top; y > top - thick; y--) {
          let id = FLINT;
          const fromTop = top - y;
          if (fromTop === 0) id = fbm2(x * 0.28, z * 0.28, this.seed + salt * 97) > 0.52 ? MOSS : SEDGE;
          else if (fromTop <= 2) id = LOAM;
          this.set(x, y, z, id);
        }
        if (home && rnd() < 0.009) {
          const y = this.topAt(x, z);
          if (y > 0) this.set(x, y + 1, z, FLINT);
        }
      }
    }
  }

  shard(cx, cz, radius, lanterns, rnd) {
    const topY = 24 + Math.round(hash3(cx, 0, cz, this.seed) * 6);
    for (let x = 0; x < WORLD_W; x++) {
      for (let z = 0; z < WORLD_D; z++) {
        const dx = x - cx;
        const dz = z - cz;
        const dist = Math.sqrt(dx * dx + dz * dz);
        const edge = radius + fbm2(x * 0.5, z * 0.5, this.seed + 5) * 1.2 - 0.6;
        if (dist > edge) continue;
        const top = topY + (dist > radius - 0.8 ? -1 : 0);
        this.set(x, top, z, SEDGE);
        this.set(x, top - 1, z, LOAM);
        if (dist < radius - 1) this.set(x, top - 2, z, FLINT);
      }
    }
    for (let i = 0; i < lanterns; i++) {
      const a = rnd() * Math.PI * 2;
      const r = rnd() * (radius - 0.9);
      const x = Math.round(cx + Math.cos(a) * r);
      const z = Math.round(cz + Math.sin(a) * r);
      const y = this.topAt(x, z);
      if (y > 0) this.set(x, y + 1, z, LANTERN);
    }
  }

  /** Living roots hang from the underside of every island and shard. */
  roots(cx, cz, radius, salt) {
    const reach = Math.ceil(radius + 4);
    for (let x = Math.max(0, Math.floor(cx - reach)); x < Math.min(WORLD_W, Math.ceil(cx + reach)); x++) {
      for (let z = Math.max(0, Math.floor(cz - reach)); z < Math.min(WORLD_D, Math.ceil(cz + reach)); z++) {
        const dist = Math.hypot(x - cx, z - cz);
        if (dist < radius * 0.45 || dist > radius + 3) continue;
        const top = this.topAt(x, z);
        if (top < 0) continue;
        let bottom = top;
        while (bottom > 0 && this.solid(x, bottom - 1, z)) bottom--;
        if (hash3(x, 3, z, this.seed + salt) > 0.74) continue;
        const len = 1 + Math.floor(hash3(x, 5, z, this.seed + salt) * 4.5);
        for (let k = 1; k <= len; k++) {
          if (this.get(x, bottom - k, z) === AIR) this.set(x, bottom - k, z, PITH);
        }
        if (len >= 4 && hash3(x, 9, z, this.seed + salt) > 0.72) {
          this.set(x, bottom - len - 1, z, LANTERN);
        }
      }
    }
  }

  /** Pith grown into a bud turns to glimmer when cut. */
  harvestValue(x, y, z) {
    const id = this.get(x, y, z);
    if (id === LANTERN) return { seeds: 1, glimmer: 1 };
    if (id === PITH || id === LOAM || id === SEDGE || id === FLINT) return { seeds: 1, glimmer: 0 };
    return null;
  }

  wakeEmber() {
    const { x, y, z } = this.ember;
    let placed = 0;
    for (let a = 0; a < 8; a++) {
      const ang = (a / 8) * Math.PI * 2;
      const bx = Math.round(x + Math.cos(ang) * 2);
      const bz = Math.round(z + Math.sin(ang) * 2);
      let by = this.topAt(bx, bz);
      if (by < 0) by = y - 1;
      if (this.set(bx, by + 1, bz, LANTERN)) placed++;
    }
    return placed;
  }
}
