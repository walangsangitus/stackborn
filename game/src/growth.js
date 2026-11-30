// The twist: nothing is stacked. A planted seed grows a limb of pith, one block per beat,
// budding into lanterns and forking as it creeps. Cut it back and it stops where you cut.

import { AIR, PITH, LANTERN, GOAL } from './config.js';
import { mulberry32 } from './random.js';

export class Growth {
  constructor(world, seed, onGrow) {
    this.world = world;
    this.rng = mulberry32((seed ^ 0x51ed270b) >>> 0);
    this.onGrow = onGrow || (() => {});
    this.limbs = [];
    this.timer = 0;
    this.grown = 0;
    this.buds = 0;
    this.maxLimbs = 90;
  }

  /** Plant on the face of a block: the limb begins in the air cell beside it. */
  plant(hit) {
    if (this.limbs.length >= this.maxLimbs) return null;
    // A face with no normal names no direction: there is nothing to grow away from.
    if (hit.nx === 0 && hit.ny === 0 && hit.nz === 0) return null;
    const x = hit.x + hit.nx;
    const y = hit.y + hit.ny;
    const z = hit.z + hit.nz;
    if (this.world.get(x, y, z) !== AIR) return null;
    if (this.world.get(hit.x, hit.y, hit.z) === AIR) return null;
    const limb = {
      x,
      y,
      z,
      dir: [hit.nx, hit.ny, hit.nz],
      steps: 0,
      max: GOAL.limbMin + Math.floor(this.rng() * (GOAL.limbMax - GOAL.limbMin + 1)),
      done: false,
      forked: false,
      bud: this.rng() < GOAL.lanternChance * 1.6,
    };
    this.limbs.push(limb);
    return limb;
  }

  /** One beat of growth for every living limb. */
  tick(dt) {
    this.timer += dt;
    const every = GOAL.growEvery;
    let beats = 0;
    while (this.timer >= every && beats < 3) {
      this.timer -= every;
      beats++;
      this.beat();
    }
    if (beats === 0 && this.timer > every * 4) this.timer = 0;
  }

  beat() {
    let alive = 0;
    for (const limb of this.limbs) {
      if (limb.done) continue;
      alive++;
      this.growLimb(limb);
    }
    if (this.limbs.length > 24) this.limbs = this.limbs.filter((l) => !l.done);
    this.living = alive;
  }

  growLimb(limb) {
    const [dx, dy, dz] = limb.dir;
    const behindX = limb.x - dx;
    const behindY = limb.y - dy;
    const behindZ = limb.z - dz;
    if (this.world.get(behindX, behindY, behindZ) === AIR) {
      limb.done = true;
      return;
    }
    if (limb.steps >= limb.max) {
      limb.done = true;
      return;
    }
    const nx = limb.x + dx;
    const ny = limb.y + dy;
    const nz = limb.z + dz;
    if (this.world.get(nx, ny, nz) !== AIR) {
      limb.done = true;
      return;
    }
    const tip = limb.steps + 1 >= limb.max;
    const bud = limb.bud && (tip || this.rng() < GOAL.lanternChance);
    const id = bud ? LANTERN : PITH;
    this.world.set(nx, ny, nz, id);
    limb.steps++;
    limb.x = nx;
    limb.y = ny;
    limb.z = nz;
    this.grown++;
    if (bud) this.buds++;
    this.onGrow(nx, ny, nz, id);
    if (tip) limb.done = true;
    if (!limb.forked && limb.steps >= 3 && dy !== 0 && this.rng() < 0.45) this.fork(limb);
    if (!limb.forked && limb.steps >= 2 && dy === 0 && this.rng() < 0.25) this.fork(limb);
  }

  /** A limb that runs upward now and then throws a side shoot. */
  fork(limb) {
    limb.forked = true;
    if (this.limbs.length >= this.maxLimbs) return;
    const sideways = [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 0, 1],
      [0, 0, -1],
    ];
    const choice = sideways[Math.floor(this.rng() * sideways.length)];
    const sx = limb.x + choice[0];
    const sy = limb.y + choice[1];
    const sz = limb.z + choice[2];
    if (this.world.get(sx, sy, sz) !== AIR) return;
    this.limbs.push({
      x: limb.x,
      y: limb.y,
      z: limb.z,
      dir: choice,
      steps: 0,
      max: 2 + Math.floor(this.rng() * 3),
      done: false,
      forked: true,
      bud: this.rng() < GOAL.lanternChance * 2,
    });
  }

  /** Everything still growing, for the HUD. */
  count() {
    return this.limbs.filter((l) => !l.done).length;
  }
}
