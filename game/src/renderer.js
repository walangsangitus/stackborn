// WebGL2 renderer for GRAFT.
//
// One canvas, four passes: the sky gradient (depth writes off), the island as a single
// triangle soup, then the dynamic meshes for the body and its debris, and finally the
// overlays drawn as points or thin lines. The block atlas is painted once at construction
// from a fixed seed, so every run shows the same island.

import { ATLAS_TILES, PALETTE } from './config.js';
import { mulberry32 } from './random.js';

// The distant haze fades through three stops from the horizon upward: the amber of the low
// sun, a rose band above it, then the dusk blue that the sky's own gradient ends in.
const FOG_STOPS = {
  low: [0.94, 0.58, 0.30],
  mid: [0.62, 0.29, 0.34],
  high: [0.15, 0.14, 0.30],
};

// ---------------------------------------------------------------------------
// Shader sources
// ---------------------------------------------------------------------------

const SKY_VERT = `
attribute vec2 aClip;
varying vec2 vUv;
void main() {
  vUv = aClip * 0.5 + 0.5;
  gl_Position = vec4(aClip, 0.999, 1.0);
}`;

const SKY_FRAG = `
precision highp float;
varying vec2 vUv;
uniform vec3 uTop;
uniform vec3 uMid;
uniform vec3 uHorizon;
float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
void main() {
  float t = clamp(vUv.y, 0.0, 1.0);
  vec3 c = t < 0.52 ? mix(uHorizon, uMid, t / 0.52) : mix(uMid, uTop, (t - 0.52) / 0.48);
  vec2 cell = floor(vUv * vec2(190.0, 110.0));
  vec2 f = fract(vUv * vec2(190.0, 110.0)) - 0.5;
  float h = hash(cell);
  float star = smoothstep(0.055, 0.0, length(f)) * step(0.982, h) * smoothstep(0.38, 0.75, t);
  c += star * (0.55 + 0.45 * h);
  float glow = exp(-pow((t - 0.33) * 8.0, 2.0)) * exp(-pow((vUv.x - 0.66) * 4.5, 2.0));
  c += vec3(0.42, 0.24, 0.15) * glow;
  float haze = exp(-pow((t - 0.48) * 11.0, 2.0));
  c += vec3(0.10, 0.14, 0.16) * haze;
  gl_FragColor = vec4(c, 1.0);
}`;

const WORLD_VERT = `
attribute vec3 aPos;
attribute float aShade;
attribute float aGlow;
attribute vec3 aColor;
attribute vec2 aUV;
uniform mat4 uProj;
uniform mat4 uView;
varying float vShade;
varying float vGlow;
varying vec3 vColor;
varying vec2 vUV;
varying float vDist;
varying vec3 vWorld;
varying float vScreenY;
void main() {
  vec4 vp = uView * vec4(aPos, 1.0);
  gl_Position = uProj * vp;
  vDist = length(vp.xyz);
  vWorld = aPos;
  vScreenY = gl_Position.y / max(gl_Position.w, 0.0001);
  vShade = aShade;
  vGlow = aGlow;
  vColor = aColor;
  vUV = aUV;
}`;

const WORLD_FRAG = `
precision highp float;
varying float vShade;
varying float vGlow;
varying vec3 vColor;
varying vec2 vUV;
varying float vDist;
varying vec3 vWorld;
varying float vScreenY;
uniform sampler2D uAtlas;
uniform vec3 uFogColor;
uniform vec3 uFogLow;
uniform vec3 uFogMid;
uniform vec3 uFogHigh;
uniform float uFogNear;
uniform float uFogFar;
uniform vec3 uLightPos;
uniform float uLightOn;
uniform float uTime;
void main() {
  vec4 tex = texture2D(uAtlas, vUV);
  vec3 base = tex.rgb * vColor;
  vec3 lit = base * vShade;
  // Growing things breathe: one slow sine drives every glowing block at once.
  float breath = 0.86 + 0.14 * sin(uTime * 2.1 + vWorld.x * 0.55 + vWorld.z * 0.75 + vWorld.y * 0.3);
  vec3 warm = (base * 1.5 + vec3(0.10, 0.07, 0.03)) * breath;
  lit = mix(lit, warm, clamp(vGlow, 0.0, 1.0));
  float lamp = uLightOn * smoothstep(6.0, 0.0, distance(vWorld, uLightPos));
  lit += vec3(1.0, 0.66, 0.3) * lamp * 0.6;
  // The far haze is a gradient, not a flat wash: amber at the horizon, then rose, then
  // the dusk blue of the sky's upper band.
  float up = clamp(vScreenY * 0.5 + 0.5, 0.0, 1.0);
  vec3 haze = mix(uFogLow, uFogMid, smoothstep(0.0, 0.52, up));
  haze = mix(haze, uFogHigh, smoothstep(0.52, 1.0, up));
  haze = mix(haze, uFogColor, 0.35);
  float fog = smoothstep(uFogNear, uFogFar, vDist);
  lit = mix(lit, haze, fog * 0.92);
  gl_FragColor = vec4(lit, 1.0);
}`;

const LINE_VERT = `
attribute vec3 aPos;
uniform mat4 uProj;
uniform mat4 uView;
void main() {
  gl_Position = uProj * uView * vec4(aPos, 1.0);
}`;

const LINE_FRAG = `
precision highp float;
uniform vec3 uColor;
void main() {
  gl_FragColor = vec4(uColor, 1.0);
}`;

const SPRITE_VERT = `
attribute vec3 aPos;
attribute vec3 aColor;
attribute float aSize;
uniform mat4 uProj;
uniform mat4 uView;
varying vec3 vColor;
void main() {
  vec4 vp = uView * vec4(aPos, 1.0);
  gl_Position = uProj * vp;
  gl_PointSize = clamp(aSize * 340.0 / max(-vp.z, 0.35), 1.0, 26.0);
  vColor = aColor;
}`;

const SPRITE_FRAG = `
precision highp float;
varying vec3 vColor;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.12, d);
  if (a <= 0.01) discard;
  gl_FragColor = vec4(vColor, a);
}`;

// ---------------------------------------------------------------------------
// GL plumbing
// ---------------------------------------------------------------------------

const TILE_PIXELS = 16;
// A world vertex is: position(3) shade(1) glow(1) tint(3) uv(2).
const WORLD_FLOATS = 10;
const WORLD_STRIDE = WORLD_FLOATS * 4;
// A sprite is: position(3) colour(3) size(1).
const SPRITE_STRIDE = 7 * 4;
const WORLD_LAYOUT = [
  ['aPos', 3, 0],
  ['aShade', 1, 12],
  ['aGlow', 1, 16],
  ['aColor', 3, 20],
  ['aUV', 2, 32],
];
const SPRITE_LAYOUT = [
  ['aPos', 3, 0],
  ['aColor', 3, 12],
  ['aSize', 1, 24],
];

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error('shader: ' + log);
  }
  return shader;
}

function linkProgram(gl, vertexSource, fragmentSource) {
  const program = gl.createProgram();
  const vertex = compileShader(gl, gl.VERTEX_SHADER, vertexSource);
  const fragment = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error('link: ' + gl.getProgramInfoLog(program));
  }
  return program;
}

/** A VertexArrayObject whose buffer is refilled by the caller, with a running vertex count. */
function makeGeometry(gl, program, layout, stride) {
  const geometry = { vao: gl.createVertexArray(), buffer: gl.createBuffer(), count: 0 };
  gl.bindVertexArray(geometry.vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, geometry.buffer);
  for (const [name, size, offset] of layout) {
    const location = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, size, gl.FLOAT, false, stride, offset);
  }
  return geometry;
}

// ---------------------------------------------------------------------------
// The block atlas
// ---------------------------------------------------------------------------

/** Paint every atlas tile once into one wide canvas: 17 tiles of 16x16 pixels. */
function paintAtlas() {
  const size = TILE_PIXELS;
  const canvas = document.createElement('canvas');
  canvas.width = size * ATLAS_TILES;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const rand = mulberry32(0x10a3f);
  const pick = (colors) => colors[Math.floor(rand() * colors.length)];
  const tileX = (tile) => tile * size;
  const fill = (tile, x, y, w, h, color) => {
    ctx.fillStyle = color;
    ctx.fillRect(tileX(tile) + x, y, w, h);
  };

  /** A flat base colour with a scattering of grit on top. */
  const speckled = (tile, base, specks, count = 46) => {
    fill(tile, 0, 0, size, size, base);
    for (let i = 0; i < count; i++) {
      const x = Math.floor(rand() * size);
      const y = Math.floor(rand() * size);
      const dot = rand() < 0.22 ? 2 : 1;
      fill(tile, x, y, dot, dot, pick(specks));
    }
  };

  /** Concentric growth rings in the middle of a tile. */
  const rings = (tile, color) => {
    ctx.strokeStyle = color;
    for (let radius = 2; radius < 8; radius += 2) {
      ctx.beginPath();
      ctx.arc(tileX(tile) + 8.5, 8.5, radius, 0, Math.PI * 2);
      ctx.stroke();
    }
  };

  /** A short fringe of grass hanging down the top edge of a soil tile. */
  const fringe = (tile, height, colors) => {
    for (let x = 0; x < size; x++) {
      fill(tile, x, 0, 1, height(x), colors(x));
    }
  };

  /** A faceted gem shape, drawn as a filled quad. */
  const gem = (tile, color, points) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(tileX(tile) + points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i++) ctx.lineTo(tileX(tile) + points[i][0], points[i][1]);
    ctx.closePath();
    ctx.fill();
  };

  // 0 loam: dark turned soil with grit
  speckled(0, '#4b3a2e', ['#413227', '#55402f', '#372a20', '#5c4636'], 54);
  // 1 sedge top: sun-bleached sage crust
  speckled(1, '#83945a', ['#8fa363', '#73834d', '#9aad6e', '#64773f'], 60);
  // 2 sedge side: soil under a short fringe of sedge
  speckled(2, '#4b3a2e', ['#413227', '#55402f', '#372a20'], 40);
  fringe(
    2,
    (x) => 3 + (x % 5 === 0 ? 1 : 0) + (x % 7 === 0 ? 1 : 0),
    (x) => (x % 3 === 0 ? '#8fa363' : '#73834d')
  );
  // 3 flint: cool blue-grey living rock with veins
  speckled(3, '#5e6b76', ['#6d7a85', '#525e68', '#798793', '#48525b'], 58);
  for (let i = 0; i < 4; i++) fill(3, 2 + i * 4, 6 + i, 4, 1, '#3f4952');
  fill(3, 1, 12, 7, 1, '#414b55');
  // 4 pith side: pale living fibre, vertical grain
  speckled(4, '#c2d3a0', ['#d2e2b2', '#aec08c', '#dcebbd', '#a2b47f'], 44);
  for (let x = 0; x < size; x += 3) fill(4, x, 0, 1, size, '#a7bb84');
  fill(4, 0, 0, size, 1, '#d7e7b8');
  // 5 pith top: growth rings
  speckled(5, '#cfe0ae', ['#c0d29f', '#dceabf', '#b6c995'], 30);
  rings(5, '#adc289');
  // 6 lantern: a grown amber bud in a woody frame
  speckled(6, '#6b4f30', ['#5c4228', '#7a5c38'], 34);
  fill(6, 4, 4, 8, 8, '#ffd27a');
  fill(6, 6, 6, 4, 4, '#fff0bd');
  fill(6, 4, 4, 8, 1, '#e08a3c');
  fill(6, 4, 11, 8, 1, '#e08a3c');
  fill(6, 4, 4, 1, 8, '#e08a3c');
  fill(6, 11, 4, 1, 8, '#e08a3c');
  // 7 ember: the far heart, cracked and hot
  speckled(7, '#f2703f', ['#ff9a63', '#d95a30', '#ffbe8a'], 46);
  fill(7, 3, 5, 10, 1, '#8f3a22');
  fill(7, 6, 6, 1, 8, '#8f3a22');
  fill(7, 11, 3, 1, 6, '#8f3a22');
  fill(7, 7, 7, 2, 2, '#ffe6bc');
  // 8 moss top: shaded deeper green
  speckled(8, '#66784a', ['#708452', '#5b6b41', '#7b8f5c', '#526139'], 62);
  // 9 moss side: soil with a deep-green fringe
  speckled(9, '#4b3a2e', ['#413227', '#55402f', '#372a20'], 40);
  fringe(
    9,
    (x) => 3 + (x % 4 === 0 ? 1 : 0),
    (x) => (x % 3 === 0 ? '#708452' : '#5b6b41')
  );
  // 10 crystal: pale blue facets around a hot core
  speckled(10, '#6f9fb8', ['#8dc3da', '#5b87a0', '#a5d7ea', '#4c7288'], 38);
  gem(10, '#d9f4ff', [
    [8, 1],
    [13, 8],
    [8, 14],
    [3, 8],
  ]);
  fill(10, 7, 5, 2, 5, '#ffffff');
  fill(10, 5, 7, 1, 3, '#bfe9ff');
  fill(10, 10, 6, 1, 4, '#bfe9ff');
  fill(10, 0, 0, size, 1, '#3d5f74');
  fill(10, 0, size - 1, size, 1, '#3d5f74');
  // 11 limb: neutral pale weave, meant to be multiplied by a stack-colour tint
  speckled(11, '#e6dfcf', ['#d8d0bd', '#f1ebdc', '#cfc6b1', '#f7f2e4'], 52);
  fill(11, 0, 0, size, 1, '#c9c0ab');
  fill(11, 0, size - 1, size, 1, '#c9c0ab');
  // 12 slate: long dark strata for the ridge silhouette
  speckled(12, '#4a5663', ['#3f4a56', '#55616e', '#37414c', '#5d6a77'], 58);
  for (let i = 0; i < 3; i++) fill(12, 0, 3 + i * 4, size, 1, '#2f3842');
  fill(12, 2, 9, 8, 1, '#6b7885');
  // 13 shimmer: an opal vein, pale and lit
  speckled(13, '#b9e6da', ['#a4d8cb', '#d3f5ea', '#8ec9bb', '#e8fff7'], 50);
  fill(13, 2, 6, 1, 6, '#ffffff');
  fill(13, 3, 7, 1, 4, '#d9fff4');
  fill(13, 10, 3, 1, 7, '#ffffff');
  fill(13, 11, 4, 1, 5, '#d9fff4');
  // 14 heartbark side: warm bark with vertical grain
  speckled(14, '#7a4a42', ['#6b3f38', '#8c5a50', '#5f3732', '#96655a'], 54);
  for (let x = 1; x < size; x += 4) fill(14, x, 0, 1, size, '#5a352f');
  // 15 heartbark rings: cut wood around a pale heart
  speckled(15, '#a06a5c', ['#b07a6a', '#8d5a4e', '#c08a78'], 26);
  rings(15, '#7a4a40');
  fill(15, 7, 7, 2, 2, '#e7b8a4');
  // 16 shard: a hot orange splinter of ember crystal
  speckled(16, '#e07a3a', ['#ff9a5c', '#c65f2a', '#ffb87a', '#a94d22'], 42);
  gem(16, '#ffd9a8', [
    [8, 1],
    [13, 9],
    [7, 14],
    [3, 8],
  ]);
  fill(16, 8, 5, 2, 6, '#fff1d2');
  fill(16, 0, 0, size, 1, '#7a3518');
  fill(16, 0, size - 1, size, 1, '#7a3518');

  return canvas;
}

// ---------------------------------------------------------------------------
// Matrices (column-major Float32Array, as WebGL expects)
// ---------------------------------------------------------------------------

function perspectiveMatrix(out, fovY, aspect, near, far) {
  const f = 1 / Math.tan(fovY / 2);
  out.fill(0);
  out[0] = f / aspect;
  out[5] = f;
  out[10] = (far + near) / (near - far);
  out[11] = -1;
  out[14] = (2 * far * near) / (near - far);
  return out;
}

function viewMatrix(out, eye, target, up) {
  let zx = eye[0] - target[0];
  let zy = eye[1] - target[1];
  let zz = eye[2] - target[2];
  let length = Math.hypot(zx, zy, zz) || 1;
  zx /= length;
  zy /= length;
  zz /= length;

  let xx = up[1] * zz - up[2] * zy;
  let xy = up[2] * zx - up[0] * zz;
  let xz = up[0] * zy - up[1] * zx;
  length = Math.hypot(xx, xy, xz) || 1;
  xx /= length;
  xy /= length;
  xz /= length;

  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;

  out[0] = xx;
  out[1] = yx;
  out[2] = zx;
  out[3] = 0;
  out[4] = xy;
  out[5] = yy;
  out[6] = zy;
  out[7] = 0;
  out[8] = xz;
  out[9] = yz;
  out[10] = zz;
  out[11] = 0;
  out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
  out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
  out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
  out[15] = 1;
  return out;
}

// ---------------------------------------------------------------------------
// Renderer
// ---------------------------------------------------------------------------

export class Renderer {
  constructor(canvas) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL2 is not available in this browser');

    this.canvas = canvas;
    this.gl = gl;
    this.proj = new Float32Array(16);
    this.view = new Float32Array(16);
    this.targetBox = null;
    this.beacon = null;
    this.eyes = null;
    this.lamp = { x: 0, y: -999, z: 0, on: false };
    this.motes = null;
    this.shakeMag = 0;
    this.shakeUntil = 0;

    this.skyProgram = linkProgram(gl, SKY_VERT, SKY_FRAG);
    this.worldProgram = linkProgram(gl, WORLD_VERT, WORLD_FRAG);
    this.spriteProgram = linkProgram(gl, SPRITE_VERT, SPRITE_FRAG);
    this.lineProgram = linkProgram(gl, LINE_VERT, LINE_FRAG);

    this.skyUniforms = {
      top: gl.getUniformLocation(this.skyProgram, 'uTop'),
      mid: gl.getUniformLocation(this.skyProgram, 'uMid'),
      horizon: gl.getUniformLocation(this.skyProgram, 'uHorizon'),
    };
    this.worldUniforms = {
      proj: gl.getUniformLocation(this.worldProgram, 'uProj'),
      view: gl.getUniformLocation(this.worldProgram, 'uView'),
      atlas: gl.getUniformLocation(this.worldProgram, 'uAtlas'),
      fogColor: gl.getUniformLocation(this.worldProgram, 'uFogColor'),
      fogLow: gl.getUniformLocation(this.worldProgram, 'uFogLow'),
      fogMid: gl.getUniformLocation(this.worldProgram, 'uFogMid'),
      fogHigh: gl.getUniformLocation(this.worldProgram, 'uFogHigh'),
      fogNear: gl.getUniformLocation(this.worldProgram, 'uFogNear'),
      fogFar: gl.getUniformLocation(this.worldProgram, 'uFogFar'),
      lightPos: gl.getUniformLocation(this.worldProgram, 'uLightPos'),
      lightOn: gl.getUniformLocation(this.worldProgram, 'uLightOn'),
      time: gl.getUniformLocation(this.worldProgram, 'uTime'),
    };
    this.spriteUniforms = {
      proj: gl.getUniformLocation(this.spriteProgram, 'uProj'),
      view: gl.getUniformLocation(this.spriteProgram, 'uView'),
    };
    this.lineUniforms = {
      proj: gl.getUniformLocation(this.lineProgram, 'uProj'),
      view: gl.getUniformLocation(this.lineProgram, 'uView'),
      color: gl.getUniformLocation(this.lineProgram, 'uColor'),
    };

    // One full-screen triangle, drawn with the sky program.
    this.skyVao = gl.createVertexArray();
    gl.bindVertexArray(this.skyVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const skyClip = gl.getAttribLocation(this.skyProgram, 'aClip');
    gl.enableVertexAttribArray(skyClip);
    gl.vertexAttribPointer(skyClip, 2, gl.FLOAT, false, 0, 0);

    // Three meshes share the world layout: island, body figure, loose debris.
    this.world = makeGeometry(gl, this.worldProgram, WORLD_LAYOUT, WORLD_STRIDE);
    this.golem = makeGeometry(gl, this.worldProgram, WORLD_LAYOUT, WORLD_STRIDE);
    this.debris = makeGeometry(gl, this.worldProgram, WORLD_LAYOUT, WORLD_STRIDE);

    // The target box: a 24-vertex line cube, refilled every frame it is shown.
    this.lineVao = gl.createVertexArray();
    gl.bindVertexArray(this.lineVao);
    this.lineBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(72), gl.DYNAMIC_DRAW);
    const linePos = gl.getAttribLocation(this.lineProgram, 'aPos');
    gl.enableVertexAttribArray(linePos);
    gl.vertexAttribPointer(linePos, 3, gl.FLOAT, false, 0, 0);
    this.lineData = new Float32Array(72);

    // Every point sprite (sparks, eyes, the crystal beacon) goes through this buffer.
    this.sprite = makeGeometry(gl, this.spriteProgram, SPRITE_LAYOUT, SPRITE_STRIDE);

    gl.bindVertexArray(null);

    this.texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, paintAtlas());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.floor(this.canvas.clientWidth * dpr));
    const h = Math.max(1, Math.floor(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.gl.viewport(0, 0, w, h);
  }

  /** Replace the island mesh; the buffer is sized by the vertex array handed in. */
  uploadMesh(vertices) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.world.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.DYNAMIC_DRAW);
    this.world.count = vertices.length / WORLD_FLOATS;
  }

  /** The visible body: the humanoid figure built from the stack, or null to hide it. */
  setGolem(vertices) {
    this.uploadInto(this.golem, vertices);
  }

  /** The tumbling knocked-off blocks, or null to clear them. */
  setDebris(vertices) {
    this.uploadInto(this.debris, vertices);
  }

  uploadInto(geometry, vertices) {
    if (!vertices || vertices.length === 0) {
      geometry.count = 0;
      return;
    }
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, geometry.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.DYNAMIC_DRAW);
    geometry.count = vertices.length / WORLD_FLOATS;
  }

  /** Two glowing eye points on the top body block. */
  setEyes(eyes) {
    this.eyes = eyes && eyes.length ? eyes : null;
  }

  /** A warm point light, used by the shimmerstone top perk. */
  setLamp(x, y, z, on) {
    this.lamp.x = x;
    this.lamp.y = y;
    this.lamp.z = z;
    this.lamp.on = !!on;
  }

  /** The line cube around the aimed block; null hides it. */
  setTargetBox(box) {
    this.targetBox = box || null;
  }

  /** The crystal's sky beam and halo; null hides them. */
  setBeacon(at) {
    this.beacon = at || null;
  }

  /**
   * Where the ambient life hangs: a cluster per glowing landmark, plus the emitters over
   * the canyon. Positions are fixed; only the drift is animated.
   */
  setMotes(motes) {
    this.motes = motes && motes.clusters && motes.clusters.length ? motes : null;
  }

  /** Kick the camera for 150ms; strength is in block units at full amplitude. */
  shake(strength = 1) {
    this.shakeMag = Math.max(this.shakeMag, strength);
    this.shakeUntil = performance.now() + 150;
  }

  /** The decaying jolt added to the eye and look-at point while a shake runs. */
  shakeOffset(now) {
    if (this.shakeMag <= 0) return null;
    if (now >= this.shakeUntil) {
      this.shakeMag = 0;
      return null;
    }
    const left = (this.shakeUntil - now) / 150;
    const amp = this.shakeMag * 0.17 * left * left;
    return [
      Math.sin(now * 0.097) * amp,
      Math.sin(now * 0.131 + 1.7) * amp * 0.8,
      Math.cos(now * 0.113) * amp,
    ];
  }

  draw(camera, sparks) {
    const gl = this.gl;
    this.resize();
    gl.clearColor(0.05, 0.07, 0.12, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    this.drawSky();

    const aspect = this.canvas.width / Math.max(1, this.canvas.height);
    perspectiveMatrix(this.proj, (camera.fov * Math.PI) / 180, aspect, 0.08, 260);
    const cosPitch = Math.cos(camera.pitch);
    const forwardX = Math.sin(camera.yaw) * cosPitch;
    const forwardY = Math.sin(camera.pitch);
    const forwardZ = -Math.cos(camera.yaw) * cosPitch;
    // A jolt from a crumble or a hard landing pushes eye and look-at point together.
    const jolt = this.shakeOffset(performance.now()) || [0, 0, 0];
    viewMatrix(
      this.view,
      [camera.x + jolt[0], camera.y + jolt[1], camera.z + jolt[2]],
      [camera.x + forwardX + jolt[0], camera.y + forwardY + jolt[1], camera.z + forwardZ + jolt[2]],
      [0, 1, 0]
    );

    gl.useProgram(this.worldProgram);
    gl.uniformMatrix4fv(this.worldUniforms.proj, false, this.proj);
    gl.uniformMatrix4fv(this.worldUniforms.view, false, this.view);
    gl.uniform3fv(this.worldUniforms.fogColor, PALETTE.fog);
    gl.uniform3fv(this.worldUniforms.fogLow, FOG_STOPS.low);
    gl.uniform3fv(this.worldUniforms.fogMid, FOG_STOPS.mid);
    gl.uniform3fv(this.worldUniforms.fogHigh, FOG_STOPS.high);
    gl.uniform1f(this.worldUniforms.fogNear, PALETTE.fogNear);
    gl.uniform1f(this.worldUniforms.fogFar, PALETTE.fogFar);
    gl.uniform3f(this.worldUniforms.lightPos, this.lamp.x, this.lamp.y, this.lamp.z);
    gl.uniform1f(this.worldUniforms.lightOn, this.lamp.on ? 1 : 0);
    gl.uniform1f(this.worldUniforms.time, performance.now() * 0.001);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.uniform1i(this.worldUniforms.atlas, 0);

    this.drawGeometry(this.world);
    this.drawGeometry(this.golem);
    this.drawGeometry(this.debris);

    if (this.targetBox) this.drawTargetBox();
    if (this.beacon) this.drawBeacon();
    if (this.motes) this.drawMotes();
    if (sparks && sparks.length > 0) this.drawSparks(sparks);
    if (this.eyes) this.drawEyes(this.eyes);

    gl.bindVertexArray(null);
  }

  /** The gradient sky behind everything, with depth writes held off. */
  drawSky() {
    const gl = this.gl;
    gl.depthMask(false);
    gl.useProgram(this.skyProgram);
    gl.uniform3fv(this.skyUniforms.top, PALETTE.skyTop);
    gl.uniform3fv(this.skyUniforms.mid, PALETTE.skyMid);
    gl.uniform3fv(this.skyUniforms.horizon, PALETTE.skyHorizon);
    gl.bindVertexArray(this.skyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.depthMask(true);
  }

  drawGeometry(geometry) {
    if (geometry.count <= 0) return;
    this.gl.bindVertexArray(geometry.vao);
    this.gl.drawArrays(this.gl.TRIANGLES, 0, geometry.count);
  }

  /** A hair-thin cube around the aimed block, drawn as 12 line segments. */
  drawTargetBox() {
    const box = this.targetBox;
    const pad = 0.012;
    const x0 = box.x - pad;
    const y0 = box.y - pad;
    const z0 = box.z - pad;
    const x1 = box.x + 1 + pad;
    const y1 = box.y + 1 + pad;
    const z1 = box.z + 1 + pad;
    const corners = [
      [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1],
      [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1],
    ];
    const edges = [0, 1, 1, 2, 2, 3, 3, 0, 4, 5, 5, 6, 6, 7, 7, 4, 0, 4, 1, 5, 2, 6, 3, 7];
    const data = this.lineData;
    for (let i = 0; i < edges.length; i++) {
      const corner = corners[edges[i]];
      data[i * 3] = corner[0];
      data[i * 3 + 1] = corner[1];
      data[i * 3 + 2] = corner[2];
    }
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    gl.useProgram(this.lineProgram);
    gl.uniformMatrix4fv(this.lineUniforms.proj, false, this.proj);
    gl.uniformMatrix4fv(this.lineUniforms.view, false, this.view);
    gl.uniform3fv(this.lineUniforms.color, box.color);
    gl.bindVertexArray(this.lineVao);
    gl.drawArrays(gl.LINES, 0, 24);
  }

  /** Two glowing eyes, the only part of the figure that is not block geometry. */
  drawEyes(eyes) {
    const data = new Float32Array(eyes.length * 7);
    for (let i = 0; i < eyes.length; i++) {
      writeSprite(data, i, eyes[i]);
    }
    this.blitPoints(data, eyes.length);
  }

  /** A tall additive beam over the crystal plus a halo whose bright arc turns. */
  drawBeacon() {
    const b = this.beacon;
    const t = (performance.now() * 0.001) % 1000;
    const pts = [];
    const push = (x, y, z, r, g, blue, size) => pts.push({ x, y, z, color: [r, g, blue], size });

    // Beam: a wide soft envelope and a white-hot core climbing past the spire.
    const segments = 46;
    const base = b.y + 0.7;
    for (let i = 0; i < segments; i++) {
      const k = i / (segments - 1);
      const flicker = 0.9 + 0.1 * Math.sin(t * 2.2 + i * 0.7);
      const fade = Math.pow(1 - k, 0.6);
      const x = b.x + Math.sin(i * 1.7 + t * 0.35) * 0.07;
      const z = b.z + Math.cos(i * 2.1 + t * 0.3) * 0.07;
      push(x, base + k * 30, z, 0.16 * flicker, 0.46 * flicker, 0.78 * flicker, 8.4 - k * 3.4);
      push(x, base + k * 30, z, 0.5 * fade, 0.82 * fade, 1.0 * fade, 2.2 - k * 0.9);
    }

    // Halo: a dim ring with one bright arc sweeping around the spire.
    const ring = 48;
    const radius = 2.1;
    for (let i = 0; i < ring; i++) {
      const angle = (i / ring) * Math.PI * 2;
      const hot = Math.pow(Math.max(0, Math.cos(angle - t * 1.9)), 6);
      push(
        b.x + Math.cos(angle) * radius,
        b.y + 0.95 + Math.sin(angle * 3 + t * 1.2) * 0.08,
        b.z + Math.sin(angle) * radius,
        0.22 + 0.62 * hot,
        0.5 + 0.42 * hot,
        0.8 + 0.3 * hot,
        1.2 + 1.4 * hot
      );
    }

    // The crystal itself is the source of all that light.
    push(b.x, b.y + 0.6, b.z, 0.7, 0.98, 1.2, 4.2);

    const data = new Float32Array(pts.length * 7);
    for (let i = 0; i < pts.length; i++) writeSprite(data, i, pts[i]);
    this.blitPoints(data, pts.length);
  }

  /**
   * Ambient life: slow motes climbing around each glowing cluster, and a handful of
   * fireflies wandering the canyon. All positions are derived from the clock, so no state
   * is carried between frames — one batch upload and one draw call.
   */
  drawMotes() {
    const m = this.motes;
    const t = performance.now() * 0.001;
    const pts = [];

    // Sparkle motes: a dozen per cluster, each on its own orbit and rise cycle.
    for (let c = 0; c < m.clusters.length; c++) {
      const cluster = m.clusters[c];
      for (let i = 0; i < 12; i++) {
        const phase = i * 2.399963 + c * 1.37;
        const rise = (t * 0.19 + i * 0.137 + c * 0.21) % 1;
        const swell = Math.sin(rise * Math.PI);
        if (swell < 0.06) continue;
        const spread = (0.75 + (i % 5) * 0.38) * (0.7 + rise * 0.7);
        const angle = phase + t * 0.33 + rise * 0.9;
        pts.push({
          x: cluster.x + Math.cos(angle) * spread,
          y: cluster.y + 0.35 + rise * 4.4,
          z: cluster.z + Math.sin(angle) * spread,
          color: [0.58 * swell, 0.86 * swell, 1.0 * swell],
          size: 0.2 + swell * 0.34,
        });
      }
    }

    // Fireflies: a few slow amber lights wandering along the canyon floor.
    const c = m.canyon;
    if (c) {
      for (let i = 0; i < 7; i++) {
        const drift = t * 0.16 + i * 0.9;
        const across = Math.sin(drift * 1.7) * 2.6;
        const z = c.z0 + ((i / 7) * (c.z1 - c.z0) + Math.sin(drift * 0.7) * 5 + ((t * 0.9 + i * 6.1) % 6)) % (c.z1 - c.z0);
        const glow = 0.5 + 0.5 * Math.sin(t * 1.7 + i * 2.1);
        pts.push({
          x: c.x + 1.8 + across,
          y: c.y + 1.2 + Math.sin(t * 0.8 + i) * 0.9,
          z,
          color: [0.95 * glow, 0.72 * glow, 0.26 * glow],
          size: 0.22 + glow * 0.16,
        });
      }
    }

    if (pts.length === 0) return;
    const data = new Float32Array(pts.length * 7);
    for (let i = 0; i < pts.length; i++) writeSprite(data, i, pts[i]);
    this.blitPoints(data, pts.length);
  }

  drawSparks(sparks) {
    const data = new Float32Array(sparks.length * 7);
    for (let i = 0; i < sparks.length; i++) writeSprite(data, i, sparks[i]);
    this.blitPoints(data, sparks.length);
  }

  /** Additive point sprites, packed into one buffer upload per batch. */
  blitPoints(data, count) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.sprite.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.depthMask(false);
    gl.useProgram(this.spriteProgram);
    gl.uniformMatrix4fv(this.spriteUniforms.proj, false, this.proj);
    gl.uniformMatrix4fv(this.spriteUniforms.view, false, this.view);
    gl.bindVertexArray(this.sprite.vao);
    gl.drawArrays(gl.POINTS, 0, count);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }
}

/** Pack one {x, y, z, color, size} sprite into the flat float layout. */
function writeSprite(data, i, sprite) {
  const at = i * 7;
  data[at] = sprite.x;
  data[at + 1] = sprite.y;
  data[at + 2] = sprite.z;
  data[at + 3] = sprite.color[0];
  data[at + 4] = sprite.color[1];
  data[at + 5] = sprite.color[2];
  data[at + 6] = sprite.size;
}
