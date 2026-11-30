// WebGL2: the procedural block atlas, the sky, the island mesh and the spark points.

import { PALETTE, ATLAS_TILES } from './config.js';
import { mulberry32 } from './random.js';

const VS_SKY = `
attribute vec2 aClip;
varying vec2 vUv;
void main() {
  vUv = aClip * 0.5 + 0.5;
  gl_Position = vec4(aClip, 0.999, 1.0);
}`;

const FS_SKY = `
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

const VS_WORLD = `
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
void main() {
  vec4 vp = uView * vec4(aPos, 1.0);
  gl_Position = uProj * vp;
  vDist = length(vp.xyz);
  vWorld = aPos;
  vShade = aShade;
  vGlow = aGlow;
  vColor = aColor;
  vUV = aUV;
}`;

const FS_WORLD = `
precision highp float;
varying float vShade;
varying float vGlow;
varying vec3 vColor;
varying vec2 vUV;
varying float vDist;
varying vec3 vWorld;
uniform sampler2D uAtlas;
uniform vec3 uFogColor;
uniform float uFogNear;
uniform float uFogFar;
uniform vec3 uLightPos;
uniform float uLightOn;
void main() {
  vec4 tex = texture2D(uAtlas, vUV);
  vec3 base = tex.rgb * vColor;
  vec3 lit = base * vShade;
  vec3 warm = base * 1.5 + vec3(0.10, 0.07, 0.03);
  lit = mix(lit, warm, clamp(vGlow, 0.0, 1.0));
  float lamp = uLightOn * smoothstep(6.0, 0.0, distance(vWorld, uLightPos));
  lit += vec3(1.0, 0.66, 0.3) * lamp * 0.6;
  float fog = smoothstep(uFogNear, uFogFar, vDist);
  lit = mix(lit, uFogColor, fog * 0.92);
  gl_FragColor = vec4(lit, 1.0);
}`;

const VS_LINE = `
attribute vec3 aPos;
uniform mat4 uProj;
uniform mat4 uView;
void main() {
  gl_Position = uProj * uView * vec4(aPos, 1.0);
}`;

const FS_LINE = `
precision highp float;
uniform vec3 uColor;
void main() {
  gl_FragColor = vec4(uColor, 1.0);
}`;

const VS_SPARK = `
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

const FS_SPARK = `
precision highp float;
varying vec3 vColor;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.12, d);
  if (a <= 0.01) discard;
  gl_FragColor = vec4(vColor, a);
}`;

function compile(gl, type, source) {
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

function program(gl, vsSource, fsSource) {
  const p = gl.createProgram();
  const vs = compile(gl, gl.VERTEX_SHADER, vsSource);
  const fs = compile(gl, gl.FRAGMENT_SHADER, fsSource);
  gl.attachShader(p, vs);
  gl.attachShader(p, fs);
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link: ' + gl.getProgramInfoLog(p));
  return p;
}

/** The block atlas: ten 16x16 tiles painted once into one 160x16 canvas. */
function buildAtlas() {
  const T = 16;
  const canvas = document.createElement('canvas');
  canvas.width = T * ATLAS_TILES;
  canvas.height = T;
  const ctx = canvas.getContext('2d');
  const rnd = mulberry32(0x10a3f);
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const ox = (tile) => tile * T;
  const px = (tile, x, y, w, h, color) => {
    ctx.fillStyle = color;
    ctx.fillRect(ox(tile) + x, y, w, h);
  };

  const speckle = (tile, base, specks, count = 46) => {
    px(tile, 0, 0, T, T, base);
    for (let i = 0; i < count; i++) {
      const x = Math.floor(rnd() * T);
      const y = Math.floor(rnd() * T);
      const s = rnd() < 0.22 ? 2 : 1;
      px(tile, x, y, s, s, pick(specks));
    }
  };

  // 0 loam: dark turned soil with grit
  speckle(0, '#4b3a2e', ['#413227', '#55402f', '#372a20', '#5c4636'], 54);
  // 1 sedge top: sun-bleached sage crust
  speckle(1, '#83945a', ['#8fa363', '#73834d', '#9aad6e', '#64773f'], 60);
  // 2 sedge side: soil under a short fringe of sedge
  speckle(2, '#4b3a2e', ['#413227', '#55402f', '#372a20'], 40);
  for (let x = 0; x < T; x++) {
    const h = 3 + (x % 5 === 0 ? 1 : 0) + (x % 7 === 0 ? 1 : 0);
    px(2, x, 0, 1, h, x % 3 === 0 ? '#8fa363' : '#73834d');
  }
  // 3 flint: cool blue-grey living rock with veins
  speckle(3, '#5e6b76', ['#6d7a85', '#525e68', '#798793', '#48525b'], 58);
  for (let i = 0; i < 4; i++) px(3, 2 + i * 4, 6 + i, 4, 1, '#3f4952');
  px(3, 1, 12, 7, 1, '#414b55');
  // 4 pith side: pale living fibre, vertical grain
  speckle(4, '#c2d3a0', ['#d2e2b2', '#aec08c', '#dcebbd', '#a2b47f'], 44);
  for (let x = 0; x < T; x += 3) px(4, x, 0, 1, T, '#a7bb84');
  px(4, 0, 0, T, 1, '#d7e7b8');
  // 5 pith top: growth rings
  speckle(5, '#cfe0ae', ['#c0d29f', '#dceabf', '#b6c995'], 30);
  ctx.strokeStyle = '#adc289';
  for (let r = 2; r < 8; r += 2) {
    ctx.beginPath();
    ctx.arc(ox(5) + 8.5, 8.5, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  // 6 lantern: a grown amber bud in a woody frame
  speckle(6, '#6b4f30', ['#5c4228', '#7a5c38'], 34);
  px(6, 4, 4, 8, 8, '#ffd27a');
  px(6, 6, 6, 4, 4, '#fff0bd');
  px(6, 4, 4, 8, 1, '#e08a3c');
  px(6, 4, 11, 8, 1, '#e08a3c');
  px(6, 4, 4, 1, 8, '#e08a3c');
  px(6, 11, 4, 1, 8, '#e08a3c');
  // 7 ember: the far heart, cracked and hot
  speckle(7, '#f2703f', ['#ff9a63', '#d95a30', '#ffbe8a'], 46);
  px(7, 3, 5, 10, 1, '#8f3a22');
  px(7, 6, 6, 1, 8, '#8f3a22');
  px(7, 11, 3, 1, 6, '#8f3a22');
  px(7, 7, 7, 2, 2, '#ffe6bc');
  // 8 moss top: shaded deeper green
  speckle(8, '#66784a', ['#708452', '#5b6b41', '#7b8f5c', '#526139'], 62);
  // 9 moss side: soil with a deep-green fringe
  speckle(9, '#4b3a2e', ['#413227', '#55402f', '#372a20'], 40);
  for (let x = 0; x < T; x++) {
    const h = 3 + (x % 4 === 0 ? 1 : 0);
    px(9, x, 0, 1, h, x % 3 === 0 ? '#708452' : '#5b6b41');
  }
  // 10 crystal: pale blue facets around a hot core
  speckle(10, '#6f9fb8', ['#8dc3da', '#5b87a0', '#a5d7ea', '#4c7288'], 38);
  ctx.fillStyle = '#d9f4ff';
  ctx.beginPath();
  ctx.moveTo(ox(10) + 8, 1);
  ctx.lineTo(ox(10) + 13, 8);
  ctx.lineTo(ox(10) + 8, 14);
  ctx.lineTo(ox(10) + 3, 8);
  ctx.closePath();
  ctx.fill();
  px(10, 7, 5, 2, 5, '#ffffff');
  px(10, 5, 7, 1, 3, '#bfe9ff');
  px(10, 10, 6, 1, 4, '#bfe9ff');
  px(10, 0, 0, T, 1, '#3d5f74');
  px(10, 0, T - 1, T, 1, '#3d5f74');
  // 11 limb: neutral pale weave, meant to be multiplied by a stack-colour tint
  speckle(11, '#e6dfcf', ['#d8d0bd', '#f1ebdc', '#cfc6b1', '#f7f2e4'], 52);
  px(11, 0, 0, T, 1, '#c9c0ab');
  px(11, 0, T - 1, T, 1, '#c9c0ab');
  // 12 slate: long dark strata for the ridge silhouette
  speckle(12, '#4a5663', ['#3f4a56', '#55616e', '#37414c', '#5d6a77'], 58);
  for (let i = 0; i < 3; i++) px(12, 0, 3 + i * 4, T, 1, '#2f3842');
  px(12, 2, 9, 8, 1, '#6b7885');
  // 13 shimmer: an opal vein, pale and lit
  speckle(13, '#b9e6da', ['#a4d8cb', '#d3f5ea', '#8ec9bb', '#e8fff7'], 50);
  px(13, 2, 6, 1, 6, '#ffffff');
  px(13, 3, 7, 1, 4, '#d9fff4');
  px(13, 10, 3, 1, 7, '#ffffff');
  px(13, 11, 4, 1, 5, '#d9fff4');
  // 14 heartbark side: warm bark with vertical grain
  speckle(14, '#7a4a42', ['#6b3f38', '#8c5a50', '#5f3732', '#96655a'], 54);
  for (let x = 1; x < T; x += 4) px(14, x, 0, 1, T, '#5a352f');
  // 15 heartbark rings: cut wood around a pale heart
  speckle(15, '#a06a5c', ['#b07a6a', '#8d5a4e', '#c08a78'], 26);
  ctx.strokeStyle = '#7a4a40';
  for (let r = 2; r < 8; r += 2) {
    ctx.beginPath();
    ctx.arc(ox(15) + 8.5, 8.5, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  px(15, 7, 7, 2, 2, '#e7b8a4');
  // 16 shard: a hot orange splinter of ember crystal
  speckle(16, '#e07a3a', ['#ff9a5c', '#c65f2a', '#ffb87a', '#a94d22'], 42);
  ctx.fillStyle = '#ffd9a8';
  ctx.beginPath();
  ctx.moveTo(ox(16) + 8, 1);
  ctx.lineTo(ox(16) + 13, 9);
  ctx.lineTo(ox(16) + 7, 14);
  ctx.lineTo(ox(16) + 3, 8);
  ctx.closePath();
  ctx.fill();
  px(16, 8, 5, 2, 6, '#fff1d2');
  px(16, 0, 0, T, 1, '#7a3518');
  px(16, 0, T - 1, T, 1, '#7a3518');

  return canvas;
}

function perspective(out, fovY, aspect, near, far) {
  const f = 1 / Math.tan(fovY / 2);
  out.fill(0);
  out[0] = f / aspect;
  out[5] = f;
  out[10] = (far + near) / (near - far);
  out[11] = -1;
  out[14] = (2 * far * near) / (near - far);
  return out;
}

function lookAt(out, eye, target, up) {
  let zx = eye[0] - target[0];
  let zy = eye[1] - target[1];
  let zz = eye[2] - target[2];
  let len = Math.hypot(zx, zy, zz) || 1;
  zx /= len;
  zy /= len;
  zz /= len;
  let xx = up[1] * zz - up[2] * zy;
  let xy = up[2] * zx - up[0] * zz;
  let xz = up[0] * zy - up[1] * zx;
  len = Math.hypot(xx, xy, xz) || 1;
  xx /= len;
  xy /= len;
  xz /= len;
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

export class Renderer {
  constructor(canvas) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL2 is not available in this browser');
    this.canvas = canvas;
    this.gl = gl;
    this.proj = new Float32Array(16);
    this.view = new Float32Array(16);
    this.skyProgram = program(gl, VS_SKY, FS_SKY);
    this.worldProgram = program(gl, VS_WORLD, FS_WORLD);
    this.sparkProgram = program(gl, VS_SPARK, FS_SPARK);
    this.lineProgram = program(gl, VS_LINE, FS_LINE);
    this.skyLoc = {
      top: gl.getUniformLocation(this.skyProgram, 'uTop'),
      mid: gl.getUniformLocation(this.skyProgram, 'uMid'),
      horizon: gl.getUniformLocation(this.skyProgram, 'uHorizon'),
    };
    this.worldLoc = {
      proj: gl.getUniformLocation(this.worldProgram, 'uProj'),
      view: gl.getUniformLocation(this.worldProgram, 'uView'),
      atlas: gl.getUniformLocation(this.worldProgram, 'uAtlas'),
      fogColor: gl.getUniformLocation(this.worldProgram, 'uFogColor'),
      fogNear: gl.getUniformLocation(this.worldProgram, 'uFogNear'),
      fogFar: gl.getUniformLocation(this.worldProgram, 'uFogFar'),
      lightPos: gl.getUniformLocation(this.worldProgram, 'uLightPos'),
      lightOn: gl.getUniformLocation(this.worldProgram, 'uLightOn'),
    };
    this.lamp = { x: 0, y: -999, z: 0, on: false };
    this.sparkLoc = {
      proj: gl.getUniformLocation(this.sparkProgram, 'uProj'),
      view: gl.getUniformLocation(this.sparkProgram, 'uView'),
    };
    this.lineLoc = {
      proj: gl.getUniformLocation(this.lineProgram, 'uProj'),
      view: gl.getUniformLocation(this.lineProgram, 'uView'),
      color: gl.getUniformLocation(this.lineProgram, 'uColor'),
    };
    this.targetBox = null;
    this.beacon = null;

    this.skyVao = gl.createVertexArray();
    gl.bindVertexArray(this.skyVao);
    const skyBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, skyBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const skyClip = gl.getAttribLocation(this.skyProgram, 'aClip');
    gl.enableVertexAttribArray(skyClip);
    gl.vertexAttribPointer(skyClip, 2, gl.FLOAT, false, 0, 0);

    this.worldVao = gl.createVertexArray();
    gl.bindVertexArray(this.worldVao);
    this.worldBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.worldBuffer);
    const stride = 10 * 4;
    const attribs = [
      ['aPos', 3, 0],
      ['aShade', 1, 12],
      ['aGlow', 1, 16],
      ['aColor', 3, 20],
      ['aUV', 2, 32],
    ];
    for (const [name, size, offset] of attribs) {
      const loc = gl.getAttribLocation(this.worldProgram, name);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, offset);
    }
    this.vertexCount = 0;

    this.sparkVao = gl.createVertexArray();
    gl.bindVertexArray(this.sparkVao);
    this.sparkBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.sparkBuffer);
    const sparkAttribs = [
      ['aPos', 3, 0],
      ['aColor', 3, 12],
      ['aSize', 1, 24],
    ];
    for (const [name, size, offset] of sparkAttribs) {
      const loc = gl.getAttribLocation(this.sparkProgram, name);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 28, offset);
    }
    this.sparkCapacity = 0;

    // The target box: a thin line cube around the block under the crosshair.
    this.lineVao = gl.createVertexArray();
    gl.bindVertexArray(this.lineVao);
    this.lineBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(72), gl.DYNAMIC_DRAW);
    const linePos = gl.getAttribLocation(this.lineProgram, 'aPos');
    gl.enableVertexAttribArray(linePos);
    gl.vertexAttribPointer(linePos, 3, gl.FLOAT, false, 0, 0);
    this.lineData = new Float32Array(72);

    // The golem: the body stack drawn as real blocks, a second dynamic mesh.
    this.golemVao = gl.createVertexArray();
    gl.bindVertexArray(this.golemVao);
    this.golemBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.golemBuffer);
    for (const [name, size, offset] of attribs) {
      const loc = gl.getAttribLocation(this.worldProgram, name);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, offset);
    }
    this.golemCount = 0;

    // Debris: loose knocked-off blocks, their own dynamic mesh so the body mesh stays put.
    this.debrisVao = gl.createVertexArray();
    gl.bindVertexArray(this.debrisVao);
    this.debrisBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.debrisBuffer);
    for (const [name, size, offset] of attribs) {
      const loc = gl.getAttribLocation(this.worldProgram, name);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, offset);
    }
    this.debrisCount = 0;

    gl.bindVertexArray(null);

    this.texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, buildAtlas());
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

  uploadMesh(vertices) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.worldBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.DYNAMIC_DRAW);
    this.vertexCount = vertices.length / 10;
  }

  /** The visible body: the humanoid figure built from the stack, or null to hide it. */
  setGolem(vertices) {
    const gl = this.gl;
    if (!vertices || vertices.length === 0) {
      this.golemCount = 0;
      return;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.golemBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.DYNAMIC_DRAW);
    this.golemCount = vertices.length / 10;
  }

  /** The tumbling knocked-off blocks, or null to clear them. */
  setDebris(vertices) {
    const gl = this.gl;
    if (!vertices || vertices.length === 0) {
      this.debrisCount = 0;
      return;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.debrisBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.DYNAMIC_DRAW);
    this.debrisCount = vertices.length / 10;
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

  draw(camera, sparks) {
    const gl = this.gl;
    this.resize();
    gl.clearColor(0.05, 0.07, 0.12, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    gl.depthMask(false);
    gl.useProgram(this.skyProgram);
    gl.uniform3fv(this.skyLoc.top, PALETTE.skyTop);
    gl.uniform3fv(this.skyLoc.mid, PALETTE.skyMid);
    gl.uniform3fv(this.skyLoc.horizon, PALETTE.skyHorizon);
    gl.bindVertexArray(this.skyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.depthMask(true);

    const aspect = this.canvas.width / Math.max(1, this.canvas.height);
    perspective(this.proj, (camera.fov * Math.PI) / 180, aspect, 0.08, 260);
    const cp = Math.cos(camera.pitch);
    const fx = Math.sin(camera.yaw) * cp;
    const fy = Math.sin(camera.pitch);
    const fz = -Math.cos(camera.yaw) * cp;
    lookAt(this.view, [camera.x, camera.y, camera.z], [camera.x + fx, camera.y + fy, camera.z + fz], [0, 1, 0]);

    gl.useProgram(this.worldProgram);
    gl.uniformMatrix4fv(this.worldLoc.proj, false, this.proj);
    gl.uniformMatrix4fv(this.worldLoc.view, false, this.view);
    gl.uniform3fv(this.worldLoc.fogColor, PALETTE.fog);
    gl.uniform1f(this.worldLoc.fogNear, PALETTE.fogNear);
    gl.uniform1f(this.worldLoc.fogFar, PALETTE.fogFar);
    gl.uniform3f(this.worldLoc.lightPos, this.lamp.x, this.lamp.y, this.lamp.z);
    gl.uniform1f(this.worldLoc.lightOn, this.lamp.on ? 1 : 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.uniform1i(this.worldLoc.atlas, 0);
    gl.bindVertexArray(this.worldVao);
    gl.drawArrays(gl.TRIANGLES, 0, this.vertexCount);

    if (this.golemCount > 0) {
      gl.bindVertexArray(this.golemVao);
      gl.drawArrays(gl.TRIANGLES, 0, this.golemCount);
    }

    if (this.debrisCount > 0) {
      gl.bindVertexArray(this.debrisVao);
      gl.drawArrays(gl.TRIANGLES, 0, this.debrisCount);
    }

    if (this.targetBox) this.drawTargetBox();
    if (this.beacon) this.drawBeacon();
    if (sparks && sparks.length > 0) this.drawSparks(sparks);
    if (this.eyes) this.drawEyes(this.eyes);
    gl.bindVertexArray(null);
  }

  drawTargetBox() {
    const b = this.targetBox;
    const e = 0.012;
    const x0 = b.x - e;
    const y0 = b.y - e;
    const z0 = b.z - e;
    const x1 = b.x + 1 + e;
    const y1 = b.y + 1 + e;
    const z1 = b.z + 1 + e;
    const corners = [
      [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1],
      [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1],
    ];
    const edges = [0, 1, 1, 2, 2, 3, 3, 0, 4, 5, 5, 6, 6, 7, 7, 4, 0, 4, 1, 5, 2, 6, 3, 7];
    const data = this.lineData;
    for (let i = 0; i < edges.length; i++) {
      const c = corners[edges[i]];
      data[i * 3] = c[0];
      data[i * 3 + 1] = c[1];
      data[i * 3 + 2] = c[2];
    }
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    gl.useProgram(this.lineProgram);
    gl.uniformMatrix4fv(this.lineLoc.proj, false, this.proj);
    gl.uniformMatrix4fv(this.lineLoc.view, false, this.view);
    gl.uniform3fv(this.lineLoc.color, b.color);
    gl.bindVertexArray(this.lineVao);
    gl.drawArrays(gl.LINES, 0, 24);
  }

  drawEyes(eyes) {
    const data = new Float32Array(eyes.length * 7);
    for (let i = 0; i < eyes.length; i++) {
      const e = eyes[i];
      data[i * 7 + 0] = e.x;
      data[i * 7 + 1] = e.y;
      data[i * 7 + 2] = e.z;
      data[i * 7 + 3] = e.color[0];
      data[i * 7 + 4] = e.color[1];
      data[i * 7 + 5] = e.color[2];
      data[i * 7 + 6] = e.size;
    }
    this.blitPoints(data, eyes.length);
  }

  /** A tall additive beam over the crystal plus a halo whose bright arc turns. */
  drawBeacon() {
    const b = this.beacon;
    const t = (performance.now() * 0.001) % 1000;
    const pts = [];
    const push = (x, y, z, r, g, bl, size) => pts.push({ x, y, z, color: [r, g, bl], size });

    // Beam: wide soft glow plus a brighter core, climbing into the sky.
    const segments = 46;
    const base = b.y + 0.7;
    for (let i = 0; i < segments; i++) {
      const k = i / (segments - 1);
      const flicker = 0.9 + 0.1 * Math.sin(t * 2.2 + i * 0.7);
      const fade = Math.pow(1 - k, 0.6);
      const x = b.x + Math.sin(i * 1.7 + t * 0.35) * 0.07;
      const z = b.z + Math.cos(i * 2.1 + t * 0.3) * 0.07;
      // Broad cyan envelope.
      push(x, base + k * 30, z, 0.16 * flicker, 0.46 * flicker, 0.78 * flicker, 8.4 - k * 3.4);
      // White-hot filament down the middle.
      push(x, base + k * 30, z, 0.5 * fade, 0.82 * fade, 1.0 * fade, 2.2 - k * 0.9);
    }

    // Halo: a ring of points with a bright arc that rotates around the spire.
    const ring = 48;
    const radius = 2.1;
    for (let i = 0; i < ring; i++) {
      const a = (i / ring) * Math.PI * 2;
      const hot = Math.pow(Math.max(0, Math.cos(a - t * 1.9)), 6);
      push(
        b.x + Math.cos(a) * radius,
        b.y + 0.95 + Math.sin(a * 3 + t * 1.2) * 0.08,
        b.z + Math.sin(a) * radius,
        0.22 + 0.62 * hot,
        0.5 + 0.42 * hot,
        0.8 + 0.3 * hot,
        1.2 + 1.4 * hot
      );
    }

    // A hot core so the crystal itself reads as the source.
    push(b.x, b.y + 0.6, b.z, 0.7, 0.98, 1.2, 4.2);

    const data = new Float32Array(pts.length * 7);
    for (let i = 0; i < pts.length; i++) {
      const s = pts[i];
      data[i * 7 + 0] = s.x;
      data[i * 7 + 1] = s.y;
      data[i * 7 + 2] = s.z;
      data[i * 7 + 3] = s.color[0];
      data[i * 7 + 4] = s.color[1];
      data[i * 7 + 5] = s.color[2];
      data[i * 7 + 6] = s.size;
    }
    this.blitPoints(data, pts.length);
  }

  drawSparks(sparks) {
    const data = new Float32Array(sparks.length * 7);
    for (let i = 0; i < sparks.length; i++) {
      const s = sparks[i];
      data[i * 7 + 0] = s.x;
      data[i * 7 + 1] = s.y;
      data[i * 7 + 2] = s.z;
      data[i * 7 + 3] = s.color[0];
      data[i * 7 + 4] = s.color[1];
      data[i * 7 + 5] = s.color[2];
      data[i * 7 + 6] = s.size;
    }
    this.blitPoints(data, sparks.length);
  }

  blitPoints(data, count) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.sparkBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.depthMask(false);
    gl.useProgram(this.sparkProgram);
    gl.uniformMatrix4fv(this.sparkLoc.proj, false, this.proj);
    gl.uniformMatrix4fv(this.sparkLoc.view, false, this.view);
    gl.bindVertexArray(this.sparkVao);
    gl.drawArrays(gl.POINTS, 0, count);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }
}
