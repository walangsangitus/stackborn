// The voxel world: a floating loam island, drifting shards, and the far Emberstone.

import { AIR, LOAM, SEDGE, FLINT, PITH, LANTERN, EMBER, MOSS, CRYSTAL, CRYSTAL_POS, WORLD_W, WORLD_H, WORLD_D, isSolid } from './config.js';
import { fbm2, hash3, mulberry32 } from './random.js';

export class World {
  constructor(seed) {
    this.seed = seed >>> 0;
    this.data = new Uint8Array(WORLD_W * WORLD_H * WORLD_D);
    this.dirty = true;
    this.ember = { x: 0, y: 0, z: 0 };
    this.crystal = { x: CRYSTAL_POS.x, y: CRYSTAL_POS.y, z: CRYSTAL_POS.z };
    this.spawn = { x: 0, y: 0, z: 0 };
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

  carve() {
    const rnd = mulberry32(this.seed ^ 0x9e3779b9);
    const homeCx = 40;
    const homeCz = 40;
    this.island(homeCx, homeCz, 16.5, 26, 9, 1, true, rnd);

    const farCx = 95;
    const farCz = 40;
    this.island(farCx, farCz, 7.5, 27, 6, 2, false, rnd);
    const emberY = this.topAt(farCx, farCz) + 1;
    this.set(farCx, emberY, farCz, EMBER);
    this.ember = { x: farCx, y: emberY, z: farCz };

    // Drifting shards: small stepping stones with a bud or two of glimmer.
    const shards = [
      { x: 61, z: 27, r: 2.6, lanterns: 2 },
      { x: 66, z: 55, r: 2.2, lanterns: 1 },
      { x: 55, z: 60, r: 2.0, lanterns: 1 },
      { x: 78, z: 24, r: 2.4, lanterns: 2 },
    ];
    for (const s of shards) this.shard(s.x, s.z, s.r, s.lanterns, rnd);

    // The sky-spire: a narrow needle of rock whose peak holds the crystal at y48.
    const spireCx = CRYSTAL_POS.x;
    const spireCz = CRYSTAL_POS.z;
    this.island(spireCx, spireCz, 4.6, 38, 14, 3, false, rnd);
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

    this.roots(homeCx, homeCz, 16.5, 3);
    this.roots(farCx, farCz, 7.5, 4);
    this.roots(spireCx, spireCz, 4.6, 6);
    for (const s of shards) this.roots(s.x, s.z, s.r, 5);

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
