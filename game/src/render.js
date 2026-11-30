// Drawing: the visible tiles in flat colours, the digger, the aimed cell, the HUD (gems, clock,
// the three blocks carried) and the title, pause, win and lost screens over the world.
import { AIR, BLOCKS, GEMS, HOTBAR, PLAYER, TILE, VIEW } from './config.js';
import { MODE_LOST, MODE_PAUSED, MODE_PLAY, MODE_TITLE, MODE_WON } from './game.js';

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

export function formatTime(seconds) {
  const s = Math.floor(seconds);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function createRenderer(canvas) {
  canvas.width = VIEW.width;
  canvas.height = VIEW.height;
  const g = canvas.getContext('2d');

  function drawTiles(game) {
    const { world, camera } = game;
    const x0 = Math.floor(camera.x / TILE);
    const y0 = Math.floor(camera.y / TILE);
    for (let y = y0; y <= y0 + VIEW.height / TILE + 1; y += 1) {
      for (let x = x0; x <= x0 + VIEW.width / TILE + 1; x += 1) {
        const id = world.get(x, y);
        if (id === AIR) continue;
        const sx = Math.round(x * TILE - camera.x);
        const sy = Math.round(y * TILE - camera.y);
        g.fillStyle = BLOCKS[id].color;
        g.fillRect(sx, sy, TILE, TILE);
        g.strokeStyle = "rgba(0,0,0,0.18)";
        g.lineWidth = 1;
        g.strokeRect(sx + 0.5, sy + 0.5, TILE - 1, TILE - 1);
      }
    }
  }

  function drawPlayer(game) {
    const b = game.player.body;
    const px = b.x * TILE - game.camera.x;
    const py = b.y * TILE - game.camera.y;
    g.fillStyle = '#f2d14b';
    g.fillRect(px, py, PLAYER.width * TILE, PLAYER.height * TILE);
    g.fillStyle = '#1d1d1d';
    g.fillRect(px + (b.facing > 0 ? PLAYER.width * TILE - 8 : 4), py + 8, 4, 4);
  }

  function drawAim(game, mouse) {
    const cell = game.cellAt(mouse.x, mouse.y);
    if (!game.player.reaches(cell.x, cell.y)) return;
    g.strokeStyle = '#ffffff';
    g.lineWidth = 2;
    g.strokeRect(cell.x * TILE - game.camera.x + 1, cell.y * TILE - game.camera.y + 1, TILE - 2, TILE - 2);
  }

  function drawHud(game) {
    const { run } = game;
    g.fillStyle = '#ffffff';
    g.font = `bold 22px ${FONT}`;
    g.textAlign = 'left';
    g.fillText(`Gems ${run.gems} / ${GEMS}    Time ${formatTime(run.time)}`, 20, 36);
    g.font = `16px ${FONT}`;
    g.fillText('Sand falls when nothing holds it up', 20, 60);
    HOTBAR.forEach((id, i) => {
      const x = VIEW.width / 2 - 96 + i * 64;
      const y = VIEW.height - 72;
      g.fillStyle = 'rgba(0,0,0,0.5)';
      g.fillRect(x, y, 56, 56);
      g.fillStyle = BLOCKS[id].color;
      g.fillRect(x + 12, y + 8, 32, 32);
      g.strokeStyle = i === run.slot ? '#ffffff' : '#555555';
      g.lineWidth = 3;
      g.strokeRect(x, y, 56, 56);
      g.fillStyle = '#ffffff';
      g.font = `14px ${FONT}`;
      g.textAlign = 'center';
      g.fillText(String(run.carried[id]), x + 28, y + 54);
    });
    if (run.message) {
      g.textAlign = 'center';
      g.font = `bold 20px ${FONT}`;
      g.fillText(run.message, VIEW.width / 2, 110);
    }
  }

  function card(lines) {
    g.fillStyle = 'rgba(0,0,0,0.6)';
    g.fillRect(0, 0, VIEW.width, VIEW.height);
    g.fillStyle = '#ffffff';
    g.textAlign = 'center';
    lines.forEach(([text, size, y]) => {
      g.font = `${size >= 40 ? 'bold ' : ''}${size}px ${FONT}`;
      g.fillText(text, VIEW.width / 2, y);
    });
  }

  /** Paint the whole frame for `game` in its mode, `best` the best time kept (0 for none). */
  function draw(game, mouse, best) {
    g.fillStyle = '#9fd0ee';
    g.fillRect(0, 0, VIEW.width, VIEW.height);
    drawTiles(game);
    drawPlayer(game);
    const { run } = game;
    if (run.mode === MODE_PLAY) {
      drawAim(game, mouse);
      drawHud(game);
    } else if (run.mode === MODE_TITLE) {
      card([
        ['Pocket Quarry', 64, 250],
        ['Dig through the ground and bring up all six gems.', 22, 310],
        ['A / D walk, W or Space jump, left click dig, right click place, 1 to 3 pick a block', 18, 350],
        ['Watch out: sand falls when nothing holds it up, so a shaft under sand caves in. Keep out of the lava.', 18, 380],
        ['Press Space or click to start', 24, 450],
        [best > 0 ? `Best time ${formatTime(best)}` : '', 18, 490],
      ]);
    } else if (run.mode === MODE_PAUSED) {
      drawHud(game);
      card([
        ['Paused', 48, 330],
        ['Press P or Space to go on', 22, 380],
      ]);
    } else if (run.mode === MODE_WON) {
      card([
        ['All six gems dug', 48, 290],
        [`Time ${formatTime(run.time)}`, 30, 350],
        [`${run.dug} blocks dug, ${run.placed} placed${best > 0 ? `, best ${formatTime(best)}` : ''}`, 20, 390],
        ['Press Space to dig a new quarry', 22, 450],
      ]);
    } else if (run.mode === MODE_LOST) {
      card([
        [run.message || 'Run over', 48, 290],
        [`${run.gems} of ${GEMS} gems in ${formatTime(run.time)}`, 26, 350],
        ['Press Space to try a new quarry', 22, 420],
      ]);
    }
  }

  return { draw };
}
