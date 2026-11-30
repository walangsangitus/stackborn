// The walker. Movement intent comes from the keyboard, gravity from the config, and every
// displacement is settled one axis at a time against the voxel grid. The aim is a DDA march.

import { PLAYER, AIR, MOSS, PERKS, isSolid } from './config.js';

const SKIN = 0.0004;
const MAX_STEP = 128;

/** Does the box standing at (x, y, z) overlap any solid voxel? */
function overlapsSolid(world, x, y, z, radius, height) {
  const lo = [Math.floor(x - radius), Math.floor(y), Math.floor(z - radius)];
  const hi = [
    Math.floor(x + radius - 1e-6),
    Math.floor(y + height - 1e-6),
    Math.floor(z + radius - 1e-6),
  ];
  for (let by = lo[1]; by <= hi[1]; by++) {
    for (let bz = lo[2]; bz <= hi[2]; bz++) {
      for (let bx = lo[0]; bx <= hi[0]; bx++) {
        if (isSolid(world.get(bx, by, bz))) return true;
      }
    }
  }
  return false;
}

/** Unit direction from yaw and pitch, matching the camera's convention (-Z forward). */
function heading(yaw, pitch) {
  const flat = Math.cos(pitch);
  return { x: Math.sin(yaw) * flat, y: Math.sin(pitch), z: -Math.cos(yaw) * flat };
}

/** Which axis the next voxel boundary lies on: 0 = x, 1 = y, 2 = z. */
function nearestAxis(t) {
  if (t[0] < t[1] && t[0] < t[2]) return 0;
  if (t[1] < t[2]) return 1;
  return 2;
}

export class Player {
  constructor(world) {
    this.world = world;
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;
    this.yaw = 0;
    this.pitch = -0.1;
    this.fov = 72;
    this.onGround = false;
    this.jumpBuffer = 0;
    this.topId = 0;
    this.stackSize = 0;
    this.dash = 0;
    this.bob = 0;
    this.bobPhase = 0;
    this.spawn();
  }

  /** Feet land on the highest solid block of the spawn column, never in it. */
  spawn() {
    const { x, z } = this.world.spawn;
    this.x = x;
    this.z = z;
    const level = this.world.topAt(Math.floor(x), Math.floor(z));
    this.y = (level >= 0 ? level + 1 : 0) + 0.02;
    this.vx = this.vy = this.vz = 0;
    this.yaw = -0.55;
    this.pitch = -0.12;
    this.onGround = level >= 0;
    this.unstuck();
  }

  /** Failsafe after world edits or growth: climb out of any block the body ended up in. */
  unstuck() {
    const free = () =>
      !overlapsSolid(this.world, this.x, this.y, this.z, PLAYER.radius, PLAYER.height);
    if (free()) return false;

    for (let attempt = 0; attempt < 80; attempt++) {
      this.y += 0.25;
      if (free()) {
        if (this.vy < 0) this.vy = 0;
        this.onGround = false;
        return true;
      }
    }

    const level = this.world.topAt(Math.floor(this.x), Math.floor(this.z));
    this.y = (level >= 0 ? level + 1 : 0) + 0.02;
    this.vy = 0;
    this.onGround = level >= 0;
    return true;
  }

  /** Mouse look, wrapped to a half turn either way; pitch stops just short of vertical. */
  look(dx, dy, sensitivity) {
    const scale = sensitivity ?? 0.0024;
    this.yaw += dx * scale;
    this.pitch -= dy * scale;

    const edge = Math.PI / 2 - 0.02;
    this.pitch = Math.max(-edge, Math.min(edge, this.pitch));
    if (this.yaw > Math.PI) this.yaw -= Math.PI * 2;
    if (this.yaw < -Math.PI) this.yaw += Math.PI * 2;
  }

  eye() {
    const lift = PLAYER.eye + Math.sin(this.bobPhase) * this.bob;
    return { x: this.x, y: this.y + lift, z: this.z };
  }

  forward() {
    return heading(this.yaw, this.pitch);
  }

  /** The camera origin. In third person the rig is pulled in rather than buried in terrain. */
  camera(thirdPerson, stackSize) {
    const eye = this.eye();
    if (!thirdPerson) {
      return { x: eye.x, y: eye.y, z: eye.z, yaw: this.yaw, pitch: this.pitch, fov: this.fov };
    }

    const dir = heading(this.yaw, this.pitch);
    const stack = Math.max(0, stackSize || 0);
    const figureHeight =
      1.28 + 0.105 * Math.min(stack, 20) + Math.max(0, stack - 20) * 0.03;
    const target = { x: this.x, y: this.y + figureHeight * 0.55, z: this.z };
    const wanted = 3.4 + figureHeight * 1.25;

    let distance = wanted;
    for (let d = 0.6; d <= wanted; d += 0.2) {
      const px = target.x - dir.x * d;
      const py = target.y - dir.y * d;
      const pz = target.z - dir.z * d;
      if (overlapsSolid(this.world, px, py - 0.25, pz, 0.12, 0.5)) {
        distance = Math.max(0.9, d - 0.35);
        break;
      }
    }

    const x = target.x - dir.x * distance;
    const y = target.y - dir.y * distance;
    const z = target.z - dir.z * distance;
    const dx = target.x - x;
    const dy = target.y - y;
    const dz = target.z - z;
    return {
      x,
      y,
      z,
      yaw: Math.atan2(dx, -dz),
      pitch: Math.atan2(dy, Math.hypot(dx, dz)),
      fov: this.fov,
    };
  }

  /** Each carried block slows the walk a little: a heavy body moves carefully. */
  speedScale() {
    return 1 - Math.min(this.stackSize || 0, 24) * 0.012;
  }

  /** The block under the feet, or AIR while airborne. */
  groundBlock() {
    if (!this.onGround) return AIR;
    return this.world.get(
      Math.floor(this.x),
      Math.floor(this.y - 0.05),
      Math.floor(this.z)
    );
  }

  /** Shedding a block hurls the body forward along the look direction for a second. */
  dashBoost() {
    this.dash = 1;
    const burst = PLAYER.sprint * 1.15;
    this.vx = Math.sin(this.yaw) * burst;
    this.vz = -Math.cos(this.yaw) * burst;
  }

  /** Held keys as forward/back and strafe counts (each -1, 0 or 1). */
  wishAxes(input) {
    const held = (codes) => (codes.some((code) => input.down(code)) ? 1 : 0);
    return {
      forward: held(['KeyW', 'ArrowUp']) - held(['KeyS', 'ArrowDown']),
      strafe: held(['KeyD', 'ArrowRight']) - held(['KeyA', 'ArrowLeft']),
    };
  }

  update(dt, input) {
    const { walk, sprint, accel, friction, gravity, jump } = PLAYER;
    this.dash = Math.max(0, this.dash - dt);

    const sprinting = input.down('ShiftLeft') || input.down('ShiftRight');
    const speed = (sprinting ? sprint : walk) * this.speedScale();
    const { forward, strafe } = this.wishAxes(input);

    // Turn the intent into world space: forward is -Z, strafe is +X before the yaw rotation.
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    let wishX = sin * forward + cos * strafe;
    let wishZ = -cos * forward + sin * strafe;
    const wishLength = Math.hypot(wishX, wishZ);
    if (wishLength > 1) {
      wishX /= wishLength;
      wishZ /= wishLength;
    }

    // A shed-dash overrides the keys: it drives along the look direction at a fixed rate.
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
      rate = wishLength > 0.01 ? accel : friction;
    }
    const blend = Math.min(1, rate * dt);
    this.vx += (targetX - this.vx) * blend;
    this.vz += (targetZ - this.vz) * blend;

    if (input.pressed('Space')) this.jumpBuffer = 0.12;
    this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);
    if (this.onGround && this.jumpBuffer > 0) {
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

    const pace = Math.hypot(this.vx, this.vz);
    if (this.onGround && pace > 0.6) {
      this.bobPhase += dt * pace * 2.2;
      this.bob = Math.min(0.045, pace * 0.006);
    } else {
      this.bobPhase += dt * 1.4;
      this.bob *= 0.9;
    }

    if (this.y < -8) this.vy = Math.max(this.vy, -40);
    if (overlapsSolid(this.world, this.x, this.y, this.z, PLAYER.radius, PLAYER.height)) {
      this.unstuck();
    }
  }

  /** Advance one axis by `delta`, then settle the body against the first block in the way. */
  moveAxis(axis, delta) {
    if (delta === 0) return;
    const { radius, height } = PLAYER;
    const next = { x: this.x, y: this.y, z: this.z };
    next[axis] += delta;

    if (!overlapsSolid(this.world, next.x, next.y, next.z, radius, height)) {
      this[axis] = next[axis];
      if (axis === 'y') this.onGround = false;
      return;
    }

    const forward = delta > 0;
    if (axis === 'y') {
      if (forward) {
        this.y = Math.floor(next.y + height) - height - SKIN;
        this.onGround = false;
      } else {
        this.y = Math.floor(next.y) + 1 + SKIN;
        this.onGround = true;
      }
      this.vy = 0;
      return;
    }

    if (forward) {
      this[axis] = Math.floor(next[axis] + radius) - radius - SKIN;
    } else {
      this[axis] = Math.floor(next[axis] - radius) + 1 + radius + SKIN;
    }
    if (axis === 'x') this.vx = 0;
    else this.vz = 0;
  }

  /** Grid raymarch from the eye to the first solid block within reach; null on a miss. */
  target(maxDistance) {
    const origin = this.eye();
    const dir = this.forward();
    const reach = maxDistance ?? PLAYER.reach;

    const cell = [Math.floor(origin.x), Math.floor(origin.y), Math.floor(origin.z)];
    const sign = [dir.x > 0 ? 1 : -1, dir.y > 0 ? 1 : -1, dir.z > 0 ? 1 : -1];
    const delta = [
      dir.x === 0 ? Infinity : Math.abs(1 / dir.x),
      dir.y === 0 ? Infinity : Math.abs(1 / dir.y),
      dir.z === 0 ? Infinity : Math.abs(1 / dir.z),
    ];
    const boundary = [
      dir.x === 0 ? Infinity : (dir.x > 0 ? cell[0] + 1 - origin.x : origin.x - cell[0]) * delta[0],
      dir.y === 0 ? Infinity : (dir.y > 0 ? cell[1] + 1 - origin.y : origin.y - cell[1]) * delta[1],
      dir.z === 0 ? Infinity : (dir.z > 0 ? cell[2] + 1 - origin.z : origin.z - cell[2]) * delta[2],
    ];
    const hit = { x: cell[0], y: cell[1], z: cell[2], nx: 0, ny: 0, nz: 0, id: AIR };

    for (let step = 0; step < MAX_STEP; step++) {
      hit.id = this.world.get(hit.x, hit.y, hit.z);
      if (hit.id !== AIR && isSolid(hit.id)) return hit;

      const axis = nearestAxis(boundary);
      if (boundary[axis] > reach) break;
      cell[axis] += sign[axis];
      boundary[axis] += delta[axis];
      hit.x = cell[0];
      hit.y = cell[1];
      hit.z = cell[2];
      hit.nx = axis === 0 ? -sign[0] : 0;
      hit.ny = axis === 1 ? -sign[1] : 0;
      hit.nz = axis === 2 ? -sign[2] : 0;
    }
    return null;
  }
}
