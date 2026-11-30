// The twist, as a data structure: the player's body is a LIFO stack of mined blocks.
// Mining pushes the block's type on top; placing pops the top type off and sets it in the world.

import { BODY, BLOCKS, LOAM } from './config.js';

export class Body {
  constructor(start = BODY.start) {
    this.stack = [];
    this.bonus = 0;
    for (let i = 0; i < start; i++) this.stack.push(LOAM);
  }

  size() {
    return this.stack.length;
  }

  top() {
    return this.stack.length > 0 ? this.stack[this.stack.length - 1] : 0;
  }

  topName() {
    const b = BLOCKS[this.top()];
    return b ? b.name : 'nothing';
  }

  /** A mined block joins the body exactly where it was cut. */
  push(id) {
    if (!id) return false; // air is never carried, so an empty pop cannot grow the body
    if (this.stack.length >= BODY.maxBlocks + this.bonus) return false;
    this.stack.push(id);
    return true;
  }

  /** Placing takes the top block of the body and puts it in the world. */
  pop() {
    return this.stack.length > 0 ? this.stack.pop() : 0;
  }

  /** Reach grows by a quarter block per carried block. */
  reach() {
    return BODY.reachBase + BODY.reachPerBlock * this.stack.length;
  }

  /** The fall distance the body can absorb before it sheds blocks. */
  fallSafe() {
    return BODY.fallBase + this.stack.length * BODY.fallPerBlock;
  }

  /** Hardness ladder: a block can only be mined with at least its `hard` blocks. */
  canMine(block) {
    return this.stack.length >= (block.hard || 1);
  }

  /** Knock the top `count` blocks off after a hard landing; returns what was lost. */
  knock(count) {
    const lost = [];
    for (let i = 0; i < count && this.stack.length > 0; i++) lost.push(this.stack.pop());
    return lost;
  }

  list() {
    return this.stack;
  }

  /** Cheap identity for the HUD, so it only rebuilds when the body changes. */
  signature() {
    return this.stack.join(',');
  }
}
