/**
 * Custom WebGL2 GPU Batched Isometric Sprite Renderer
 *
 * Features built for 60 FPS on iPhone:
 *  - Single-pass GPU Team Color Recoloring for all 8 AoE1 players using the exact
 *    50500.bina 8x8 palette ramp texture (zero extra sprite memory!)
 *  - Authentic AoE1 soft shadows decoded in fragment shader (A ≈ 120)
 *  - Zero-GC Float32Array vertex batching (up to 16,384 quads per flush)
 *  - Crisp NEAREST pixel-art filtering with hit-flash, tint, alpha & X-mirroring
 */

const VERT_SRC = `#version 300 es
precision highp float;

layout(location = 0) in vec2 a_pos;
layout(location = 1) in vec2 a_uv;
layout(location = 2) in float a_team;
layout(location = 3) in vec4 a_tint;

uniform vec2 u_resolution;
uniform vec2 u_camPos;
uniform float u_camZoom;

out vec2 v_uv;
out float v_team;
out vec4 v_tint;

void main() {
  // World isometric pixel -> Screen pixel -> NDC
  vec2 screen = (a_pos - u_camPos) * u_camZoom + u_resolution * 0.5;
  vec2 ndc = (screen / u_resolution) * 2.0 - 1.0;
  gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
  v_uv = a_uv;
  v_team = a_team;
  v_tint = a_tint;
}
`;

const FRAG_SRC = `#version 300 es
precision highp float;

uniform sampler2D u_atlas;
uniform sampler2D u_palTex;
uniform float u_isPaletteMode; // 1.0 = sprite with player-color alpha encoding, 0.0 = terrain/plain RGBA

in vec2 v_uv;
in float v_team;
in vec4 v_tint;

out vec4 outColor;

void main() {
  vec4 tex = texture(u_atlas, v_uv);
  if (tex.a < 0.04) discard;

  if (u_isPaletteMode < 0.5) {
    outColor = vec4(tex.rgb * v_tint.rgb, tex.a * v_tint.a);
    return;
  }

  float a255 = tex.a * 255.0;

  // Shadow pixel (encoded at A = 120)
  if (a255 < 155.0) {
    outColor = vec4(0.0, 0.0, 0.0, 0.44 * v_tint.a);
    return;
  }

  vec3 rgb;
  // Player color pixel (encoded at A = 180 + shade*8 -> 180..236)
  if (a255 < 246.0) {
    float shade = clamp(floor((a255 - 180.0) / 8.0 + 0.5), 0.0, 7.0);
    float team = clamp(floor(v_team + 0.5), 0.0, 7.0);
    rgb = texture(u_palTex, vec2((shade + 0.5) / 8.0, (team + 0.5) / 8.0)).rgb;
  } else {
    rgb = tex.rgb;
  }

  // Apply tint / hit flash (v_tint.rgb > 1.0 brightens white on hit!)
  outColor = vec4(rgb * v_tint.rgb, v_tint.a);
}
`;

const MAX_QUADS = 12000;
const FLOATS_PER_VERT = 9; // x, y, u, v, team, r, g, b, a
const FLOATS_PER_QUAD = FLOATS_PER_VERT * 4;

export class WebGL2Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
      premultipliedAlpha: false,
    });
    if (!gl) throw new Error('WebGL2 is required');
    this.gl = gl;

    this.program = this._createProgram(VERT_SRC, FRAG_SRC);
    this.uRes = gl.getUniformLocation(this.program, 'u_resolution');
    this.uCamPos = gl.getUniformLocation(this.program, 'u_camPos');
    this.uCamZoom = gl.getUniformLocation(this.program, 'u_camZoom');
    this.uAtlas = gl.getUniformLocation(this.program, 'u_atlas');
    this.uPalTex = gl.getUniformLocation(this.program, 'u_palTex');
    this.uPalMode = gl.getUniformLocation(this.program, 'u_isPaletteMode');

    // Allocate static index buffer for MAX_QUADS quads
    const indices = new Uint16Array(MAX_QUADS * 6);
    for (let i = 0, v = 0; i < MAX_QUADS * 6; i += 6, v += 4) {
      indices[i] = v;
      indices[i + 1] = v + 1;
      indices[i + 2] = v + 2;
      indices[i + 3] = v;
      indices[i + 4] = v + 2;
      indices[i + 5] = v + 3;
    }

    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);

    this.vbo = gl.createBuffer();
    this.verts = new Float32Array(MAX_QUADS * FLOATS_PER_QUAD);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.verts.byteLength, gl.DYNAMIC_DRAW);

    const stride = FLOATS_PER_VERT * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, stride, 8);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, stride, 16);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 4, gl.FLOAT, false, stride, 20);

    this.ebo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ebo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);

    gl.bindVertexArray(null);

    this.atlasTextures = [];
    this.palTex = null;
    this.curTex = null;
    this.curPalMode = 1;
    this.quadCount = 0;
    this.drawCalls = 0;
    this.viewW = 1;
    this.viewH = 1;

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  _compile(type, src) {
    const gl = this.gl;
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      throw new Error('Shader error: ' + gl.getShaderInfoLog(sh));
    }
    return sh;
  }

  _createProgram(vs, fs) {
    const gl = this.gl;
    const p = gl.createProgram();
    gl.attachShader(p, this._compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, this._compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      throw new Error('Program link error: ' + gl.getProgramInfoLog(p));
    }
    return p;
  }

  /** Upload the exact 8x8 AoE1 player color ramp texture from sprites.json */
  uploadTeamPalette(teamRamps) {
    const gl = this.gl;
    const data = new Uint8Array(8 * 8 * 4);
    for (let t = 0; t < 8; t++) {
      const ramp = teamRamps[t] || teamRamps[0];
      for (let s = 0; s < 8; s++) {
        const [r, g, b] = ramp[s];
        const o = (t * 8 + s) * 4;
        data[o] = r; data[o + 1] = g; data[o + 2] = b; data[o + 3] = 255;
      }
    }
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 8, 8, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    this.palTex = tex;
  }

  /** Upload an HTMLImageElement or Canvas as a GPU texture */
  createTexture(source, linear = false) {
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    const flt = linear ? gl.LINEAR : gl.NEAREST;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, flt);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, flt);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    return { tex, w: source.width || source.naturalWidth, h: source.height || source.naturalHeight };
  }

  updateTexture(texObj, source) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, texObj.tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  }

  resize(cssW, cssH, dpr) {
    this.viewW = cssW;
    this.viewH = cssH;
    this.canvas.width = Math.floor(cssW * dpr);
    this.canvas.height = Math.floor(cssH * dpr);
    this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
  }

  beginFrame(camX, camY, camZoom) {
    const gl = this.gl;
    gl.clearColor(0.05, 0.06, 0.04, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);
    gl.uniform2f(this.uRes, this.viewW, this.viewH);
    gl.uniform2f(this.uCamPos, camX, camY);
    gl.uniform1f(this.uCamZoom, camZoom);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.palTex);
    gl.uniform1i(this.uPalTex, 1);
    gl.uniform1i(this.uAtlas, 0);

    this.curTex = null;
    this.curPalMode = -1;
    this.quadCount = 0;
    this.drawCalls = 0;
  }

  /** Draw a sprite frame from an atlas texture with AoE1 hotspot alignment */
  drawSprite(texObj, fx, fy, fw, fh, hx, hy, wx, wy, team = 0, flipX = false, r = 1, g = 1, b = 1, a = 1, palMode = 1) {
    if (this.curTex !== texObj.tex || this.curPalMode !== palMode || this.quadCount >= MAX_QUADS) {
      this.flush();
      this.curTex = texObj.tex;
      this.curPalMode = palMode;
    }

    const u0 = fx / texObj.w;
    const v0 = fy / texObj.h;
    const u1 = (fx + fw) / texObj.w;
    const v1 = (fy + fh) / texObj.h;

    let x0, x1;
    if (!flipX) {
      x0 = wx - hx;
      x1 = x0 + fw;
    } else {
      x1 = wx + hx;
      x0 = x1 - fw;
    }
    const y0 = wy - hy;
    const y1 = y0 + fh;

    const lu = flipX ? u1 : u0;
    const ru = flipX ? u0 : u1;

    const v = this.verts;
    let o = this.quadCount * FLOATS_PER_QUAD;

    // Top-left
    v[o++] = x0; v[o++] = y0; v[o++] = lu; v[o++] = v0; v[o++] = team; v[o++] = r; v[o++] = g; v[o++] = b; v[o++] = a;
    // Top-right
    v[o++] = x1; v[o++] = y0; v[o++] = ru; v[o++] = v0; v[o++] = team; v[o++] = r; v[o++] = g; v[o++] = b; v[o++] = a;
    // Bottom-right
    v[o++] = x1; v[o++] = y1; v[o++] = ru; v[o++] = v1; v[o++] = team; v[o++] = r; v[o++] = g; v[o++] = b; v[o++] = a;
    // Bottom-left
    v[o++] = x0; v[o++] = y1; v[o++] = lu; v[o++] = v1; v[o++] = team; v[o++] = r; v[o++] = g; v[o++] = b; v[o++] = a;

    this.quadCount++;
  }

  /** Draw a sprite with scale & rotation around its hotspot (for Dai Viet procedural chop/mine/forage/walk animations!) */
  drawSpriteXform(texObj, fx, fy, fw, fh, hx, hy, wx, wy, team = 0, flipX = false, scaleX = 1, scaleY = 1, rot = 0, r = 1, g = 1, b = 1, a = 1, palMode = 1) {
    if (this.curTex !== texObj.tex || this.curPalMode !== palMode || this.quadCount >= MAX_QUADS) {
      this.flush();
      this.curTex = texObj.tex;
      this.curPalMode = palMode;
    }

    const u0 = fx / texObj.w;
    const v0 = fy / texObj.h;
    const u1 = (fx + fw) / texObj.w;
    const v1 = (fy + fh) / texObj.h;
    const lu = flipX ? u1 : u0;
    const ru = flipX ? u0 : u1;

    // Local corners relative to hotspot (0, 0)
    const lx0 = (flipX ? (hx - fw) : -hx) * scaleX;
    const lx1 = (flipX ? hx : (fw - hx)) * scaleX;
    const ly0 = -hy * scaleY;
    const ly1 = (fh - hy) * scaleY;

    const c = Math.cos(rot), s = Math.sin(rot);
    const v = this.verts;
    let o = this.quadCount * FLOATS_PER_QUAD;

    // Top-left
    v[o++] = wx + lx0 * c - ly0 * s; v[o++] = wy + lx0 * s + ly0 * c; v[o++] = lu; v[o++] = v0; v[o++] = team; v[o++] = r; v[o++] = g; v[o++] = b; v[o++] = a;
    // Top-right
    v[o++] = wx + lx1 * c - ly0 * s; v[o++] = wy + lx1 * s + ly0 * c; v[o++] = ru; v[o++] = v0; v[o++] = team; v[o++] = r; v[o++] = g; v[o++] = b; v[o++] = a;
    // Bottom-right
    v[o++] = wx + lx1 * c - ly1 * s; v[o++] = wy + lx1 * s + ly1 * c; v[o++] = ru; v[o++] = v1; v[o++] = team; v[o++] = r; v[o++] = g; v[o++] = b; v[o++] = a;
    // Bottom-left
    v[o++] = wx + lx0 * c - ly1 * s; v[o++] = wy + lx0 * s + ly1 * c; v[o++] = lu; v[o++] = v1; v[o++] = team; v[o++] = r; v[o++] = g; v[o++] = b; v[o++] = a;

    this.quadCount++;
  }

  /** Draw a full texture quad in isometric world coordinates (used for cached terrain chunks!) */
  drawWorldQuad(texObj, x0, y0, w, h, r = 1, g = 1, b = 1, a = 1) {
    if (this.curTex !== texObj.tex || this.curPalMode !== 0 || this.quadCount >= MAX_QUADS) {
      this.flush();
      this.curTex = texObj.tex;
      this.curPalMode = 0;
    }
    const x1 = x0 + w, y1 = y0 + h;
    const v = this.verts;
    let o = this.quadCount * FLOATS_PER_QUAD;

    v[o++] = x0; v[o++] = y0; v[o++] = 0; v[o++] = 0; v[o++] = 0; v[o++] = r; v[o++] = g; v[o++] = b; v[o++] = a;
    v[o++] = x1; v[o++] = y0; v[o++] = 1; v[o++] = 0; v[o++] = 0; v[o++] = r; v[o++] = g; v[o++] = b; v[o++] = a;
    v[o++] = x1; v[o++] = y1; v[o++] = 1; v[o++] = 1; v[o++] = 0; v[o++] = r; v[o++] = g; v[o++] = b; v[o++] = a;
    v[o++] = x0; v[o++] = y1; v[o++] = 0; v[o++] = 1; v[o++] = 0; v[o++] = r; v[o++] = g; v[o++] = b; v[o++] = a;

    this.quadCount++;
  }

  flush() {
    if (this.quadCount === 0 || !this.curTex) return;
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.curTex);
    gl.uniform1f(this.uPalMode, this.curPalMode);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.verts.subarray(0, this.quadCount * FLOATS_PER_QUAD));
    gl.drawElements(gl.TRIANGLES, this.quadCount * 6, gl.UNSIGNED_SHORT, 0);
    this.quadCount = 0;
    this.drawCalls++;
  }

  endFrame() {
    this.flush();
  }
}
