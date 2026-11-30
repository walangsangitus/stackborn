// The overlay: counters, hint line, toasts and the three screens.

const $ = (id) => document.getElementById(id);

export class Hud {
  constructor() {
    this.seeds = $('seed-count');
    this.glimmer = $('glimmer-count');
    this.goal = $('goal-count');
    this.hint = $('hint');
    this.toastEl = $('toast');
    this.progress = $('glimmer-fill');
    this.crosshair = $('crosshair');
    this.hud = $('hud');
    this.title = $('screen-title');
    this.win = $('screen-win');
    this.lose = $('screen-lose');
    this.winStats = $('win-stats');
    this.loseStats = $('lose-stats');
    this.toastTimer = 0;
    this.lastHint = '';
  }

  setStats(seeds, glimmer, goal) {
    if (this.seeds) this.seeds.textContent = String(seeds);
    if (this.glimmer) this.glimmer.textContent = String(glimmer);
    if (this.goal) this.goal.textContent = String(goal);
    if (this.progress) this.progress.style.width = Math.min(100, (glimmer / goal) * 100).toFixed(1) + '%';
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

  showWin(seeds, glimmer, seconds) {
    this.title.classList.add('hidden');
    this.lose.classList.add('hidden');
    this.win.classList.remove('hidden');
    if (this.winStats) {
      this.winStats.textContent = `${glimmer} glimmer carried · ${seeds} seeds left · ${seconds.toFixed(0)}s`;
    }
  }

  showLose(seeds, glimmer, why) {
    this.title.classList.add('hidden');
    this.win.classList.add('hidden');
    this.lose.classList.remove('hidden');
    if (this.loseStats) {
      this.loseStats.textContent = `${why} · ${glimmer} glimmer · ${seeds} seeds`;
    }
  }

  hideScreens() {
    this.title.classList.add('hidden');
    this.win.classList.add('hidden');
    this.lose.classList.add('hidden');
  }
}
