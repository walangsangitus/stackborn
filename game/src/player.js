// The walker: keyboard movement, gravity, block collision and the block you are looking at.

import { PLAYER, isSolid, AIR, MOSS, PERKS } from './config.js';

const EPS = 0.0004;

function blocked(world, x, y, z, r, h) {
  const minX = Math.floor(x - r);
  const maxX = Math.floor(x + r - 1e-6);
  const minY = Math.floor(y);
  const maxY = Math.floor(y + h - 1e-6);
  const minZ = Math.floor(z - r);
  const maxZ = Math.floor(z + r - 1e-6);
  for (let by = minY; by <= maxY; by++) {
    for (let bz = minZ; bz <= maxZ; bz++) {
      for (let bx = minX; bx <= maxX; bx++) {
        if (isSolid(world.get(bx, by, bz))) return true;
      }
    }
  }
  return false;
}

export class Player {
  constructor(world) {
    this.world = world;
    this.x = 0;
    this.y = 0;
    this.z = 0;
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;
    this.yaw = 0;
    this.pitch = -0.1;
    this.fov = 72;
    this.onGround = false;
    this.jumpBuffer = 0;
    this.topId = 0;
    this.dash = 0;
    this.bob = 0;
    this.bobPhase = 0;
    this.spawn();
  }

  spawn() {
    const s = this.world.spawn;
    this.x = s.x;
    this.z = s.z;
    // Feet always rest on the highest solid block of the spawn column, never inside it.
    const top = this.world.topAt(Math.floor(this.x), Math.floor(this.z));
    this.y = (top >= 0 ? top + 1 : 0) + 0.02;
    this.vx = this.vy = this.vz = 0;
    this.yaw = -0.55;
    this.pitch = -0.12;
    this.onGround = top >= 0;
    this.unstuck();
  }

  /** Safety net: if world edits or growth leave the body inside a block, lift it out. */
  unstuck() {
    const r = PLAYER.radius;
    const h = PLAYER.height;
    if (!blocked(this.world, this.x, this.y, this.z, r, h)) return false;
    for (let i = 0; i < 80; i++) {
      this.y += 0.25;
      if (!blocked(this.world, this.x, this.y, this.z, r, h)) {
        if (this.vy < 0) this.vy = 0;
        this.onGround = false;
        return true;
      }
    }
    const top = this.world.topAt(Math.floor(this.x), Math.floor(this.z));
    this.y = (top >= 0 ? top + 1 : 0) + 0.02;
    this.vy = 0;
    this.onGround = top >= 0;
    return true;
  }

  look(dx, dy, sensitivity) {
    const s = sensitivity ?? 0.0024;
    this.yaw += dx * s;
    this.pitch -= dy * s;
    const limit = Math.PI / 2 - 0.02;
    if (this.pitch > limit) this.pitch = limit;
    if (this.pitch < -limit) this.pitch = -limit;
    if (this.yaw > Math.PI) this.yaw -= Math.PI * 2;
    if (this.yaw < -Math.PI) this.yaw += Math.PI * 2;
  }

  eye() {
    return { x: this.x, y: this.y + PLAYER.eye + Math.sin(this.bobPhase) * this.bob, z: this.z };
  }

  forward() {
    const cp = Math.cos(this.pitch);
    return { x: Math.sin(this.yaw) * cp, y: Math.sin(this.pitch), z: -Math.cos(this.yaw) * cp };
  }

  /** The camera origin: the eye, never the feet. Used by the renderer and the third-person rig. */
  camera(thirdPerson, stackSize) {
    const e = this.eye();
    if (!thirdPerson) return { x: e.x, y: e.y, z: e.z, yaw: this.yaw, pitch: this.pitch, fov: this.fov };
    const cp = Math.cos(this.pitch);
    const fx = Math.sin(this.yaw) * cp;
    const fy = Math.sin(this.pitch);
    const fz = -Math.cos(this.yaw) * cp;
    const stack = Math.max(0, stackSize || 0);
    const figH = 1.28 + 0.105 * Math.min(stack, 20) + Math.max(0, stack - 20) * 0.03;
    const targetY = this.y + figH * 0.55;
    const target = { x: this.x, y: targetY, z: this.z };
    const want = 3.4 + figH * 1.25;
    let dist = want;
    // Pull the camera in rather than let it sit inside terrain.
    for (let d = 0.6; d <= want; d += 0.2) {
      const px = target.x - fx * d;
      const py = target.y - fy * d;
      const pz = target.z - fz * d;
      if (blocked(this.world, px, py - 0.25, pz, 0.12, 0.5)) {
        dist = Math.max(0.9, d - 0.35);
        break;
      }
    }
    const pos = { x: target.x - fx * dist, y: target.y - fy * dist, z: target.z - fz * dist };
    const dx = target.x - pos.x;
    const dy = target.y - pos.y;
    const dz = target.z - pos.z;
    return {
      x: pos.x,
      y: pos.y,
      z: pos.z,
      yaw: Math.atan2(dx, -dz),
      pitch: Math.atan2(dy, Math.hypot(dx, dz)),
      fov: this.fov,
    };
  }

  /** Heavier bodies walk slower; one block saved per loaded step. */
  speedScale() {
    const load = Math.min(this.stackSize || 0, 24);
    return 1 - load * 0.012;
  }

  /** The block directly under the feet, or AIR when airborne. */
  groundBlock() {
    if (!this.onGround) return 0;
    return this.world.get(Math.floor(this.x), Math.floor(this.y - 0.05), Math.floor(this.z));
  }

  /** Shedding a block throws the body forward for one second. */
  dashBoost() {
    this.dash = 1;
    const burst = PLAYER.sprint * 1.15;
    this.vx = Math.sin(this.yaw) * burst;
    this.vz = -Math.cos(this.yaw) * burst;
  }

  update(dt, input) {
    const { walk, sprint, accel, friction, gravity, jump, radius, height } = PLAYER;
    const fwd = input.down('KeyW') || input.down('ArrowUp') ? 1 : 0;
    const back = input.down('KeyS') || input.down('ArrowDown') ? 1 : 0;
    const left = input.down('KeyA') || input.down('ArrowLeft') ? 1 : 0;
    const right = input.down('KeyD') || input.down('ArrowRight') ? 1 : 0;
    this.dash = Math.max(0, this.dash - dt);
    const speed = (input.down('ShiftLeft') || input.down('ShiftRight') ? sprint : walk) * this.speedScale();

    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    let wishX = sin * (fwd - back) + cos * (right - left);
    let wishZ = -cos * (fwd - back) + sin * (right - left);
    const len = Math.hypot(wishX, wishZ);
    if (len > 1) {
      wishX /= len;
      wishZ /= len;
    }

    // A shed-dash ignores the keys and carries the body along the look direction.
    let targetX;
    let targetZ;
    let rate;
    if (this.dash > 0) {
      const dashSpeed = sprint * 1.85;
      targetX = sin * dashSpeed;
      targetZ = -cos * dashSpeed;
      rate = 30;
    } else {
      targetX = wishX * speed;
      targetZ = wishZ * speed;
      rate = len > 0.01 ? accel : friction;
    }
    this.vx += (targetX - this.vx) * Math.min(1, rate * dt);
    this.vz += (targetZ - this.vz) * Math.min(1, rate * dt);

    if (input.pressed('Space')) this.jumpBuffer = 0.12;
    this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);
    if (this.onGround && this.jumpBuffer > 0) {
      // A moss top or moss underfoot makes the jump springy.
      const springy = this.topId === MOSS || this.groundBlock() === MOSS;
      this.vy = jump * (springy ? PERKS.mossJump : 1);
      this.jumpBuffer = 0;
      this.onGround = false;
    }

    this.vy -= gravity * dt;
    if (this.vy < -42) this.vy = -42;

    this.moveAxis('x', this.vx * dt);
    this.moveAxis('z', this.vz * dt);
    this.moveAxis('y', this.vy * dt);

    const groundSpeed = Math.hypot(this.vx, this.vz);
    if (this.onGround && groundSpeed > 0.6) {
      this.bobPhase += dt * groundSpeed * 2.2;
      this.bob = Math.min(0.045, groundSpeed * 0.006);
    } else {
      this.bobPhase += dt * 1.4;
      this.bob *= 0.9;
    }

    if (this.y < -8) this.vy = Math.max(this.vy, -40);
    if (blocked(this.world, this.x, this.y, this.z, PLAYER.radius, PLAYER.height)) this.unstuck();
  }

  moveAxis(axis, amount) {
    if (amount === 0) return;
    const r = PLAYER.radius;
    const h = PLAYER.height;
    if (axis === 'y') {
      const ny = this.y + amount;
      if (!blocked(this.world, this.x, ny, this.z, r, h)) {
        this.y = ny;
        this.onGround = false;
        return;
      }
      if (amount < 0) {
        this.y = Math.floor(ny) + 1 + EPS;
        this.onGround = true;
      } else {
        this.y = Math.floor(ny + h) - h - EPS;
        this.onGround = false;
      }
      this.vy = 0;
      return;
    }
    if (axis === 'x') {
      const nx = this.x + amount;
      if (!blocked(this.world, nx, this.y, this.z, r, h)) {
        this.x = nx;
        return;
      }
      this.x = amount > 0 ? Math.floor(nx + r) - r - EPS : Math.floor(nx - r) + 1 + r + EPS;
      this.vx = 0;
      return;
    }
    const nz = this.z + amount;
    if (!blocked(this.world, this.x, this.y, nz, r, h)) {
      this.z = nz;
      return;
    }
    this.z = amount > 0 ? Math.floor(nz + r) - r - EPS : Math.floor(nz - r) + 1 + r + EPS;
    this.vz = 0;
  }

  /** DDA ray march to the first solid block within reach. */
  target(maxDistance) {
    const e = this.eye();
    const d = this.forward();
    const reach = maxDistance ?? PLAYER.reach;
    let x = Math.floor(e.x);
    let y = Math.floor(e.y);
    let z = Math.floor(e.z);
    const stepX = d.x > 0 ? 1 : -1;
    const stepY = d.y > 0 ? 1 : -1;
    const stepZ = d.z > 0 ? 1 : -1;
    const tDeltaX = d.x === 0 ? Infinity : Math.abs(1 / d.x);
    const tDeltaY = d.y === 0 ? Infinity : Math.abs(1 / d.y);
    const tDeltaZ = d.z === 0 ? Infinity : Math.abs(1 / d.z);
    let tMaxX = d.x === 0 ? Infinity : ((d.x > 0 ? x + 1 - e.x : e.x - x) * tDeltaX);
    let tMaxY = d.y === 0 ? Infinity : ((d.y > 0 ? y + 1 - e.y : e.y - y) * tDeltaY);
    let tMaxZ = d.z === 0 ? Infinity : ((d.z > 0 ? z + 1 - e.z : e.z - z) * tDeltaZ);
    let nx = 0;
    let ny = 0;
    let nz = 0;

    for (let i = 0; i < 128; i++) {
      const id = this.world.get(x, y, z);
      if (id !== AIR && isSolid(id)) {
        return { x, y, z, nx, ny, nz, id };
      }
      if (tMaxX < tMaxY && tMaxX < tMaxZ) {
        if (tMaxX > reach) break;
        x += stepX;
        tMaxX += tDeltaX;
        nx = -stepX;
        ny = 0;
        nz = 0;
      } else if (tMaxY < tMaxZ) {
        if (tMaxY > reach) break;
        y += stepY;
        tMaxY += tDeltaY;
        nx = 0;
        ny = -stepY;
        nz = 0;
      } else {
        if (tMaxZ > reach) break;
        z += stepZ;
        tMaxZ += tDeltaZ;
        nx = 0;
        ny = 0;
        nz = -stepZ;
      }
    }
    return null;
  }
}
