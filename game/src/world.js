// Terrain for GRAFT, built once at boot and then edited in place by the player.
//
// The island is laid down in layers, each one drawn over the last: the home island and its
// trail, a slate crest and two floating isles, two horizon silhouettes for the skyline, the
// far ember island, and the sky-spire. A void crack is then cut through the trail, veined,
// bridged, rooted and planted before the three shards and the spawn point go in.

import {
  AIR,
  LOAM,
  SEDGE,
  FLINT,
  PITH,
  LANTERN,
  EMBER,
  MOSS,
  CRYSTAL,
  SLATE,
  SHIMMER,
  HEARTBARK,
  SHARD,
  CRYSTAL_POS,
  WORLD_W,
  WORLD_H,
  WORLD_D,
  isSolid,
} from './config.js';
import { fbm2, hash3, mulberry32 } from './random.js';

export class World {
  constructor(seed) {
    this.seed = seed >>> 0;
    this.data = new Uint8Array(WORLD_W * WORLD_H * WORLD_D);
    this.dirty = true;

    // Landmarks filled in by build(); they are read by the compass and the HUD.
    this.ember = { x: 0, y: 0, z: 0 };
    this.crystal = { x: CRYSTAL_POS.x, y: CRYSTAL_POS.y, z: CRYSTAL_POS.z };
    this.spawn = { x: 0, y: 0, z: 0 };
    this.home = { x: 46, z: 64 };
    this.canyon = null;
    this.shards = [];

    this.build();
  }

  // ── grid access ──────────────────────────────────────────────────────────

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

  /** Highest non-air block in a column, or -1 when the column is open sky. */
  topAt(x, z) {
    for (let y = WORLD_H - 1; y >= 0; y--) {
      if (this.get(x, y, z) !== AIR) return y;
    }
    return -1;
  }

  // ── generation ───────────────────────────────────────────────────────────

  build() {
    const rnd = mulberry32(this.seed ^ 0x9e3779b9);
    const homeX = this.home.x;
    const homeZ = this.home.z;
    const peakX = CRYSTAL_POS.x;
    const peakZ = CRYSTAL_POS.z;

    this.islandMass(homeX, homeZ, 17, 26, 10, 1, true, rnd);

    // A winding walkable causeway carries the route from home toward the spire.
    this.causeway(homeX + 4, homeZ - 2, peakX - 3, peakZ + 2);

    // A long slate crest raises the skyline north of the route.
    this.slateCrest(86, 44, 44, 5.5, 34, 7);

    // Two detached isles hang over the route.
    this.floatingIsle(78, 56, 5.6, 33, 4, 4);
    this.floatingIsle(101, 78, 6.4, 35, 5, 5);

    // Two tiny silhouettes sit out near the horizon: scenery, never a destination.
    this.horizonSilhouette(124, 22, 3.2, 40, 61);
    this.horizonSilhouette(112, 114, 3.9, 44, 73);

    // The far ember island waits off the route to the south.
    const farX = 100;
    const farZ = 102;
    this.islandMass(farX, farZ, 7, 26, 6, 2, false, rnd);
    const emberY = this.topAt(farX, farZ) + 1;
    this.set(farX, emberY, farZ, EMBER);
    this.ember = { x: farX, y: emberY, z: farZ };

    // The sky-spire: the world's highest land, crystal at y50.
    this.islandMass(peakX, peakZ, 5, 40, 15, 3, false, rnd);
    let summit = this.topAt(peakX, peakZ);
    if (summit < 0) summit = CRYSTAL_POS.y - 6;
    for (let y = summit + 1; y <= CRYSTAL_POS.y; y++) {
      this.set(peakX, y, peakZ, y === CRYSTAL_POS.y ? CRYSTAL : FLINT);
    }
    // Loose crystal around the peak so the summit reads from a distance.
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const y = CRYSTAL_POS.y;
      if (this.get(peakX + dx, y, peakZ + dz) === AIR) this.set(peakX + dx, y, peakZ + dz, CRYSTAL);
    }

    // A deep void crack splits the causeway, crossed by a narrow slate span.
    const crack = { cx: 88, z0: 52, z1: 82, halfW: 1.8, bridgeZ: 58 };
    this.canyonInfo = crack;
    this.cutVoidCrack(crack);
    this.opalRimVeins(crack);
    this.slateSpan(crack);

    this.hangingRoots(homeX, homeZ, 17, 3);
    this.hangingRoots(farX, farZ, 7, 4);
    this.hangingRoots(peakX, peakZ, 5, 6);
    this.hangingRoots(86, 44, 9, 7);

    this.heartbarkGroves(homeX, homeZ);

    // Three hidden ember shards: one per floating isle, one on the crack's rim.
    this.addShard(78, this.topAt(78, 56) + 1, 56);
    this.addShard(101, this.topAt(101, 78) + 1, 78);
    const rimZ = 64;
    const rimX = Math.floor(crack.cx - this.crackHalf(rimZ)) - 1;
    const rimTop = this.topAt(rimX, rimZ);
    if (rimTop > 4) this.addShard(rimX, rimTop + 1, rimZ);

    // A few buds near home, so the first harvest is a short walk rather than a search.
    const buds = [
      { x: homeX - 6, z: homeZ + 5 },
      { x: homeX + 7, z: homeZ - 4 },
      { x: homeX + 2, z: homeZ + 9 },
    ];
    for (const bud of buds) {
      const y = this.topAt(bud.x, bud.z);
      if (y > 0) this.set(bud.x, y, bud.z, LANTERN);
    }

    const spawnX = homeX + 1;
    const spawnZ = homeZ + 1;
    const spawnTop = this.topAt(spawnX, spawnZ) + 1;
    this.spawn = { x: spawnX + 0.5, y: spawnTop + 0.01, z: spawnZ + 0.5 };
    this.dirty = true;
  }

  /**
   * Fill one column from its top block downward: a chosen surface block, two courses of
   * loam, then flint to the keel. Callers hand the surface in already decided.
   */
  column(x, z, top, thickness, surfaceId, loamDepth = 2) {
    for (let y = top, fromTop = 0; y > top - thickness; y--, fromTop++) {
      let id = FLINT;
      if (fromTop === 0) id = surfaceId;
      else if (fromTop <= loamDepth) id = LOAM;
      this.set(x, y, z, id);
    }
  }

  /** A rounded lens of blocks: home, the far ember island, and the spire's footing. */
  islandMass(cx, cz, baseRadius, topY, depth, salt, home, rnd) {
    for (let x = 0; x < WORLD_W; x++) {
      for (let z = 0; z < WORLD_D; z++) {
        const dx = x - cx;
        const dz = z - cz;
        const dist = Math.sqrt(dx * dx + dz * dz);
        const wobble = fbm2(x * 0.11, z * 0.11, this.seed + salt * 31) * 5 - 2.5;
        const radius = baseRadius + wobble;
        if (dist > radius) continue;

        const rim = 1 - dist / Math.max(radius, 1);
        const bump = fbm2(x * 0.17, z * 0.17, this.seed + salt * 17) * 5.2 - 2.6;
        const shelf = (fbm2(x * 0.052, z * 0.052, this.seed + salt * 7) - 0.5) * 6.5;
        const top = Math.round(topY + bump + shelf + rim * 2.2);
        const thickness = Math.max(2, Math.round(1 + rim * depth + (bump > 0.6 ? 1 : 0)));
        const surface = fbm2(x * 0.28, z * 0.28, this.seed + salt * 97) > 0.52 ? MOSS : SEDGE;
        this.column(x, z, top, thickness, surface);

        if (home && rnd() < 0.009) {
          const y = this.topAt(x, z);
          if (y > 0) this.set(x, y + 1, z, FLINT);
        }
      }
    }
  }

  /** A lower, winding causeway that carries the route between points of interest. */
  causeway(x0, z0, x1, z1) {
    const span = Math.max(1, x1 - x0);
    for (let x = x0; x <= x1; x++) {
      const t = (x - x0) / span;
      const centreZ = z0 + (z1 - z0) * t + Math.sin(t * 7.5) * 7;
      const halfW = 5 + fbm2(x * 0.09, 3.7, this.seed + 211) * 4;

      for (let dz = -Math.ceil(halfW); dz <= Math.ceil(halfW); dz++) {
        const z = Math.round(centreZ + dz);
        if (z < 2 || z >= WORLD_D - 2) continue;
        const edge = Math.abs(dz) / halfW;
        if (edge > 1) continue;

        const bump = fbm2(x * 0.14, z * 0.14, this.seed + 53) * 4 - 2;
        const top = Math.round(25 + bump + (edge > 0.72 ? -1 : 0));
        const thickness = Math.max(
          3,
          Math.round(3 + (1 - edge) * 6 + fbm2(x * 0.2, z * 0.2, this.seed + 77) * 2),
        );
        const surface = fbm2(x * 0.24, z * 0.3, this.seed + 301) > 0.58 ? MOSS : SEDGE;
        this.column(x, z, top, thickness, surface);
      }
    }
  }

  /** A long jagged crest of dark stone against the sky: a ridge to look at, not to walk. */
  slateCrest(cx, cz, halfLen, halfWidth, topY, depth) {
    for (let x = cx - halfLen; x <= cx + halfLen; x++) {
      const nx = (x - cx) / halfLen;
      for (let z = cz - Math.ceil(halfWidth) - 2; z <= cz + Math.ceil(halfWidth) + 2; z++) {
        const nz = (z - cz) / (halfWidth + 1.5);
        const d = Math.hypot(nx, nz);
        const wobble = fbm2(x * 0.14, z * 0.2, this.seed + 401) * 0.5 - 0.25;
        if (d > 1 + wobble) continue;

        const profile = Math.max(0, 1 - d * d);
        const crest = fbm2(x * 0.06, z * 0.4, this.seed + 99) * 4 - 2;
        const top = Math.round(25 + profile * (topY - 25) + crest * profile);
        const thickness = Math.max(3, Math.round(4 + profile * depth));
        const surface = profile > 0.18 ? SLATE : LOAM;
        this.column(x, z, top, thickness, surface);
      }
    }
  }

  /** A small detached island: a lens of blocks hanging over the void, roots underneath. */
  floatingIsle(cx, cz, radius, topY, depth, salt) {
    const x0 = Math.floor(cx - radius - 3);
    const x1 = Math.ceil(cx + radius + 3);
    const z0 = Math.floor(cz - radius - 3);
    const z1 = Math.ceil(cz + radius + 3);

    for (let x = x0; x <= x1; x++) {
      for (let z = z0; z <= z1; z++) {
        const dist = Math.hypot(x - cx, z - cz);
        const wobble = fbm2(x * 0.3, z * 0.3, this.seed + salt * 13) * 1.6 - 0.8;
        const edge = radius + wobble;
        if (dist > edge) continue;

        const rim = 1 - dist / Math.max(edge, 1);
        const jitter = (fbm2(x * 0.5, z * 0.5, this.seed + salt * 7) - 0.5) * 1.6;
        const top = Math.round(topY + rim * 1.6 + jitter);
        const thickness = Math.max(1, Math.round(1 + rim * depth));
        const surface = hash3(x, 31, z, this.seed) > 0.55 ? MOSS : SEDGE;
        this.column(x, z, top, thickness, surface, 1);
      }
    }

    this.hangingRoots(cx, cz, radius, salt);
  }

  /**
   * A far-off isle that exists only to break the horizon: a shallow lens of a few dozen
   * blocks, no roots and no landmarks, so nothing invites a climb out to it.
   */
  horizonSilhouette(cx, cz, radius, topY, salt) {
    for (let x = Math.floor(cx - radius); x <= Math.ceil(cx + radius); x++) {
      for (let z = Math.floor(cz - radius); z <= Math.ceil(cz + radius); z++) {
        const dist = Math.hypot(x - cx, z - cz);
        const edge = radius + fbm2(x * 0.42, z * 0.42, this.seed + salt) * 0.9 - 0.45;
        if (dist > edge) continue;

        const rim = 1 - dist / Math.max(edge, 1);
        const top = Math.round(topY - (1 - rim) * 1.4);
        const thickness = Math.max(1, Math.round(1 + rim * 2));
        for (let y = top; y > top - thickness; y--) {
          this.set(x, y, z, y === top ? SEDGE : FLINT);
        }
      }
    }
  }

  /** A shard sits where it is placed; its position is kept for the compass. */
  addShard(x, y, z) {
    if (y < 0 || !this.inBounds(x, y, z)) return;
    this.set(x, y, z, SHARD);
    this.shards.push({ x, y, z, found: false });
  }

  // ── the crack ─────────────────────────────────────────────────────────────

  crackHalf(z) {
    const sway = Math.sin(z * 0.31) * 1.1;
    const noise = (fbm2(z * 0.2, 7.7, this.seed + 509) - 0.5) * 1.2;
    return 1.8 + (sway + noise) * 0.5;
  }

  /** Open the crack clean through every column it crosses: its floor is the void. */
  cutVoidCrack(c) {
    for (let z = c.z0; z <= c.z1; z++) {
      const half = this.crackHalf(z);
      for (let x = Math.floor(c.cx - half); x <= Math.ceil(c.cx + half); x++) {
        for (let y = 0; y < WORLD_H; y++) {
          if (this.get(x, y, z) !== AIR) this.set(x, y, z, AIR);
        }
      }
    }
  }

  /** Pale opal veins along both rims, exposed on the top few layers. */
  opalRimVeins(c) {
    for (let z = c.z0; z <= c.z1; z++) {
      const half = this.crackHalf(z);
      for (const side of [-1, 1]) {
        let x = Math.round(c.cx + side * (half + 2));
        // Step inward until the rim actually has ground above the void.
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

  /** The causeway's own surface height, ignoring whatever grows on top of it. */
  causewaySurfaceY(x, z) {
    return Math.round(25 + fbm2(x * 0.14, z * 0.14, this.seed + 53) * 4 - 2);
  }

  /** A two-wide slate span at rim height, so the crack can be crossed on foot. */
  slateSpan(c) {
    for (let dz = 0; dz < 2; dz++) {
      const z = c.bridgeZ + dz;
      const y = Math.round(
        (this.causewaySurfaceY(c.cx - 6, z) + this.causewaySurfaceY(c.cx + 6, z)) / 2,
      );
      if (y < 2) continue;
      for (let x = Math.round(c.cx - 6); x <= Math.round(c.cx + 6); x++) {
        if (this.get(x, y, z) === AIR) this.set(x, y, z, SLATE);
      }
    }
  }

  // ── planting ──────────────────────────────────────────────────────────────

  /** Heartbark trunks and moss, scattered evenly over every walkable surface. */
  heartbarkGroves(homeCx, homeCz) {
    for (let x = 4; x < WORLD_W - 4; x++) {
      for (let z = 4; z < WORLD_D - 4; z++) {
        if (hash3(x, 17, z, this.seed) > 0.018) continue;

        const y = this.topAt(x, z);
        if (y < 3 || y > 42) continue;
        const ground = this.get(x, y, z);
        if (ground !== SEDGE && ground !== MOSS) continue;
        if (Math.hypot(x - homeCx, z - homeCz) < 3) continue;
        if (Math.hypot(x - CRYSTAL_POS.x, z - CRYSTAL_POS.z) < 7) continue;

        const height = 3 + Math.floor(hash3(x, 23, z, this.seed) * 3);
        if (y + height + 2 >= WORLD_H) continue;

        for (let k = 1; k <= height; k++) this.set(x, y + k, z, HEARTBARK);

        const crownY = y + height;
        for (let dx = -1; dx <= 1; dx++) {
          for (let dz = -1; dz <= 1; dz++) {
            if (dx === 0 && dz === 0) continue;
            if (hash3(x + dx, 27, z + dz, this.seed) < 0.72) this.set(x + dx, crownY, z + dz, MOSS);
          }
        }
        this.set(x, crownY + 1, z, MOSS);
      }
    }
  }

  /** Living roots hang from the underside of every island and shard. */
  hangingRoots(cx, cz, radius, salt) {
    const reach = Math.ceil(radius + 4);
    const xStart = Math.max(0, Math.floor(cx - reach));
    const xEnd = Math.min(WORLD_W, Math.ceil(cx + reach));
    const zStart = Math.max(0, Math.floor(cz - reach));
    const zEnd = Math.min(WORLD_D, Math.ceil(cz + reach));

    for (let x = xStart; x < xEnd; x++) {
      for (let z = zStart; z < zEnd; z++) {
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

  // ── gameplay helpers ──────────────────────────────────────────────────────

  /** What cutting a block is worth, or null when the block cannot be cut. */
  harvestValue(x, y, z) {
    const id = this.get(x, y, z);
    if (id === LANTERN) return { seeds: 1, glimmer: 1 };
    if (id === PITH || id === LOAM || id === SEDGE || id === FLINT) return { seeds: 1, glimmer: 0 };
    return null;
  }

  /** The far ember island wakes in a ring of lanterns; returns how many actually lit. */
  wakeEmber() {
    const { x, y, z } = this.ember;
    let placed = 0;

    for (let a = 0; a < 8; a++) {
      const angle = (a / 8) * Math.PI * 2;
      const bx = Math.round(x + Math.cos(angle) * 2);
      const bz = Math.round(z + Math.sin(angle) * 2);
      let by = this.topAt(bx, bz);
      if (by < 0) by = y - 1;
      if (this.set(bx, by + 1, bz, LANTERN)) placed++;
    }

    return placed;
  }
}
