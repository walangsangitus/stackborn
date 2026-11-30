// The overlay: the body column, the hint line, toasts and the three screens.

import { BLOCKS } from './config.js';

const $ = (id) => document.getElementById(id);

function clock(seconds) {
  const s = Math.max(0, Math.floor(seconds || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// The active effect of whatever block sits on top of the body stack.
const PERKS = {
  moss: 'jump ×1.5',
  shimmer: 'warm light 6m',
  flint: 'hard falls break 1 block',
  slate: 'hard falls break 1 block',
};

export class Hud {
  constructor() {
    this.bodyStack = $('body-stack');
    this.bodyCount = $('body-count');
    this.bodyReach = $('body-reach');
    this.bodyTop = $('body-top');
    this.bodyPerk = $('body-perk');
    this.lowStack = $('lowstack');
    this.compass = $('compass');
    this.compassNeedle = $('compass-needle');
    this.compassDistance = $('compass-distance');
    this.compassRise = $('compass-rise');
    this.compassTarget = $('compass-target');
    this.shardCount = $('shard-count');
    this.timerValue = $('timer-value');
    this.lastClock = '';
    this.hint = $('hint');
    this.toastEl = $('toast');
    this.knockFlash = $('knock-flash');
    this.crosshair = $('crosshair');
    this.targetPill = $('target-pill');
    this.lastTarget = null;
    this.hud = $('hud');
    this.title = $('screen-title');
    this.win = $('screen-win');
    this.lose = $('screen-lose');
    this.winStats = $('win-stats');
    this.loseStats = $('lose-stats');
    this.toastTimer = 0;
    this.lastHint = '';
    this.lastBody = '';
  }

  /** Rebuild the body column only when the stack really changed. */
  setBody(stack, reach) {
    const sig = stack.join(',');
    if (this.bodyCount) this.bodyCount.textContent = String(stack.length);
    if (this.bodyReach) this.bodyReach.textContent = reach.toFixed(2);
    if (this.bodyTop) {
      const top = BLOCKS[stack[stack.length - 1]];
      this.bodyTop.textContent = top ? top.name : 'nothing';
      if (this.bodyPerk) {
        const perk = top ? PERKS[top.name] : null;
        this.bodyPerk.textContent = perk ? `perk · ${perk}` : 'perk · none';
        this.bodyPerk.classList.toggle('on', !!perk);
      }
    }
    if (!this.bodyStack || sig === this.lastBody) return;
    this.lastBody = sig;
    const rows = [];
    for (let i = stack.length - 1; i >= 0; i--) {
      const block = BLOCKS[stack[i]];
      const isTop = i === stack.length - 1;
      rows.push(
        `<div class="body-block${isTop ? ' top' : ''}">` +
          `<i style="background:${block ? block.ink : '#333'}"></i>` +
          `<span>${block ? block.name : 'air'}</span>` +
          `${isTop ? '<b>top</b>' : ''}` +
          `</div>`
      );
    }
    if (rows.length === 0) rows.push('<div class="body-empty">crumbling</div>');
    this.bodyStack.innerHTML = rows.join('');
  }

  /** A red vignette while the body is down to its last block. */
  setLowStack(active) {
    if (this.lowStack) this.lowStack.classList.toggle('on', active);
  }

  setCompass(bearing, distance, active, rise, label) {
    if (!this.compass) return;
    this.compass.classList.toggle('hidden', !active);
    if (this.compassNeedle) this.compassNeedle.style.transform = `rotate(${bearing.toFixed(1)}deg)`;
    if (this.compassDistance) this.compassDistance.textContent = Math.round(distance) + 'm';
    if (this.compassRise) this.compassRise.textContent = rise || '';
    if (this.compassTarget) this.compassTarget.textContent = label || 'crystal';
  }

  setShards(found, total) {
    if (this.shardCount) this.shardCount.textContent = `shards ${found}/${total}`;
  }

  setTimer(seconds) {
    if (!this.timerValue) return;
    const text = clock(seconds);
    if (text === this.lastClock) return;
    this.lastClock = text;
    this.timerValue.textContent = text;
  }

  /** The aimed block's pill and the crosshair tint; null hides both. */
  setTarget(label, mode) {
    const key = label ? `${label}|${mode}` : '';
    if (key === this.lastTarget) return;
    this.lastTarget = key;
    if (!this.targetPill) return;
    if (!label) {
      this.targetPill.classList.add('hidden');
      if (this.crosshair) this.crosshair.classList.remove('mineable', 'gated');
      return;
    }
    this.targetPill.classList.remove('hidden');
    this.targetPill.textContent = label;
    this.targetPill.classList.toggle('mineable', mode === 'mineable');
    this.targetPill.classList.toggle('gated', mode === 'gated');
    if (this.crosshair) {
      this.crosshair.classList.toggle('mineable', mode === 'mineable');
      this.crosshair.classList.toggle('gated', mode === 'gated');
    }
  }

  setHint(text) {
    if (!this.hint || text === this.lastHint) return;
    this.lastHint = text;
    this.hint.textContent = text;
  }

  toast(text, seconds) {
    if (!this.toastEl) return;
    this.toastEl.textContent = text;
    this.toastEl.classList.add('show');
    this.toastTimer = seconds ?? 2.2;
  }

  /** A heavy-landing banner: -N KNOCKED OFF, retriggered on each fall. */
  flashKnock(count) {
    if (!this.knockFlash || !(count > 0)) return;
    this.knockFlash.textContent = `-${Math.round(count)} KNOCKED OFF`;
    this.knockFlash.classList.remove('show');
    void this.knockFlash.offsetWidth;
    this.knockFlash.classList.add('show');
  }

  update(dt) {
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0 && this.toastEl) this.toastEl.classList.remove('show');
    }
  }

  setPlaying(playing) {
    if (this.hud) this.hud.classList.toggle('hidden', !playing);
    if (this.crosshair) this.crosshair.classList.toggle('hidden', !playing);
  }

  showTitle() {
    this.title.classList.remove('hidden');
    this.win.classList.add('hidden');
    this.lose.classList.add('hidden');
  }

  showWin(absorbed, shed, maxBody, seconds, shards, shardTotal, best) {
    this.title.classList.add('hidden');
    this.lose.classList.add('hidden');
    this.win.classList.remove('hidden');
    if (this.winStats) {
      const absorbedLabel = absorbed === 1 ? 'block' : 'blocks';
      this.winStats.textContent =
        `this run ${clock(seconds)} · best ${clock(best ?? seconds)} · ` +
        `${absorbed} ${absorbedLabel} absorbed · ${shed} shed · ` +
        `tallest body ${maxBody} · shards ${shards ?? 0}/${shardTotal ?? 3}`;
    }
  }

  showLose(why, blocks) {
    this.title.classList.add('hidden');
    this.win.classList.add('hidden');
    this.lose.classList.remove('hidden');
    if (this.loseStats) this.loseStats.textContent = `${why} · ${blocks} blocks left in the body`;
  }

  hideScreens() {
    this.title.classList.add('hidden');
    this.win.classList.add('hidden');
    this.lose.classList.add('hidden');
  }
}
