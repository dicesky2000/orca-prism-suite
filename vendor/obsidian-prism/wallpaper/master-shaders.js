// Obsidian Prism — Channel 7 v5 Golden Trio Master Shaders (Obsidian Caustics + Liquid Mica + Daylight Blinds Fallback)
// Pure WebGL2 GLSL ES 3.00 optical worlds + 2D Canvas fallback, reduced-motion static frame & strict 0fps idle sleep.

(function (root) {
  'use strict';
  const G = root || (typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
  if (!G) return;

  const M = Math, cl = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const rgba = (rgb, a) => `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${cl(a, 0, 1).toFixed(3)})`;

  const MASTER_WORLDS = Object.freeze([
    Object.freeze({ id: 'obsidian-caustics', kind: 'webgl-shader', polarity: 'dark', defaultTone: Object.freeze([91, 137, 214]), supportsDark: true, supportsLight: true }),
    Object.freeze({
      id: 'daylight-blinds', kind: 'master-depth-avif', polarity: 'light', defaultTone: Object.freeze([204, 162, 108]),
      supportsDark: true, supportsLight: true, depthThreshold: 0.48,
      assets: Object.freeze({ beauty: '/masters/daylight-blinds.avif', depth: '/masters/daylight-blinds-depth.png' }),
    }),
    Object.freeze({ id: 'liquid-mica', kind: 'webgl-shader', polarity: 'dual', defaultTone: Object.freeze([122, 167, 248]), supportsDark: true, supportsLight: true }),
  ]);

  const LEGACY_WORLD_ALIASES = Object.freeze({ 'obsidian-facets': 'obsidian-caustics', 'monolith-meridian': 'liquid-mica' });

  function resolveMasterWorldId(id) {
    const k = String(id || '').trim().toLowerCase();
    if (k === 'obsidian-caustics' || k === 'daylight-blinds' || k === 'liquid-mica') return k;
    return LEGACY_WORLD_ALIASES[k] || 'obsidian-caustics';
  }

  function getMasterWorldMeta(id, studioBaseUrl) {
    const canon = resolveMasterWorldId(id);
    const meta = MASTER_WORLDS.find((w) => w.id === canon) || MASTER_WORLDS[0];
    if (!meta.assets) return meta;
    const base = String(studioBaseUrl || '').replace(/\/+$/, '');
    return { ...meta, assets: { beauty: base ? `${base}${meta.assets.beauty}` : meta.assets.beauty, depth: base ? `${base}${meta.assets.depth}` : meta.assets.depth } };
  }

  const MASTER_VERT_SRC = `#version 300 es
precision highp float;
in vec2 aPos;
out vec2 vUv;
void main(){ vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;

  // World 1: Obsidian Caustics (Dark Flagship — Domain-Warped Obsidian Silk + Soft Caustics + Subtle Micro-Dispersion)
  const OBSIDIAN_CAUSTICS_FRAG_SRC = `#version 300 es
precision highp float;
uniform vec2 uRes, uPointer;
uniform vec3 uAccent;
uniform float uTime, uIsDark, uWarmth, uRipple;
in vec2 vUv;
out vec4 fragColor;

float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p){
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), u.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm3(vec2 p){
  const mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  float v = 0.0, a = 0.54;
  for (int i = 0; i < 3; i++) { v += a * vn(p); p = rot * p * 2.03 + vec2(1.7, 9.2); a *= 0.48; }
  return v;
}
float caust(vec2 p, float t){
  vec2 q = vec2(fbm3(p * 1.15 + vec2(0.0, t * 0.08)), fbm3(p * 1.15 + vec2(5.2, -t * 0.06)));
  vec2 r = vec2(fbm3(p * 1.35 + 1.55 * q + vec2(t * 0.05, 1.4)), fbm3(p * 1.35 + 1.55 * q + vec2(-2.1, t * 0.04)));
  float r1 = 1.0 - abs(sin((p.x * 1.6 + r.x * 3.1 - r.y * 1.4) * 1.8));
  float r2 = 1.0 - abs(sin((p.y * 1.4 - r.y * 2.7 + q.x * 2.2) * 1.6));
  return pow(clamp(r1 * 0.58 + r2 * 0.42, 0.0, 1.0), 4.2) * (0.55 + 0.45 * r.x);
}
float bnDither(vec2 fc){ return fract(52.9829189 * fract(dot(fc, vec2(0.06711056, 0.00583715)))); }

void main(){
  float asp = uRes.x / max(1.0, uRes.y);
  vec2 uv = (vUv - 0.5) * vec2(asp, 1.0), p = uv * 1.55 + uPointer * vec2(0.14, -0.10);
  float t = uTime * 0.28, d = 0.0065;
  vec3 cRgb = vec3(caust(p + vec2(d, 0.002), t), caust(p, t), caust(p - vec2(d, 0.002), t));
  float silk = fbm3(p * 0.85 + vec2(t * 0.03, -t * 0.02));
  vec3 bCol = mix(mix(vec3(0.895, 0.916, 0.946), vec3(0.940, 0.922, 0.888), uWarmth), mix(vec3(0.032, 0.037, 0.054), vec3(0.056, 0.050, 0.046), uWarmth), uIsDark);
  vec3 mCol = mix(mix(vec3(0.815, 0.855, 0.915), vec3(0.875, 0.842, 0.790), uWarmth), mix(vec3(0.068, 0.082, 0.118), vec3(0.105, 0.088, 0.076), uWarmth), uIsDark);
  vec3 col = mix(bCol, mCol, smoothstep(0.22, 0.82, silk));
  vec2 fp = (vUv - vec2(0.68, 0.42)) * vec2(1.15, 1.4);
  float glow = exp(-dot(fp, fp));
  vec3 tint = mix(vec3(0.84, 0.89, 0.98), mix(uAccent, vec3(0.76, 0.84, 0.96), 0.32), 0.58);
  col += cRgb * tint * mix(0.18, 0.42, uIsDark) * (0.48 + 0.68 * glow);
  float vig = 1.0 - smoothstep(0.45, 1.38, length(uv * vec2(0.78, 0.96)));
  col = mix(bCol * 0.82, col, 0.65 + 0.35 * vig);
  if (uRipple > 0.001 && uRipple < 0.999) {
    float band = exp(-pow((length(uv) - uRipple * 1.15) / 0.07, 2.0)) * sin(uRipple * 3.14159265) * (1.0 - uRipple * 0.4);
    col += mix(uAccent, vec3(0.95, 0.97, 1.0), 0.45) * band * 0.20;
  }
  col += (bnDither(gl_FragCoord.xy) - 0.5) / 255.0;
  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

  // World 2: Liquid Mica (Dual-Polarity Master — Cosine Light Field Mesh + Smooth SDF Refractive Lenses)
  const LIQUID_MICA_FRAG_SRC = `#version 300 es
precision highp float;
uniform vec2 uRes, uPointer;
uniform vec3 uAccent;
uniform float uTime, uIsDark, uWarmth, uRipple;
in vec2 vUv;
out vec4 fragColor;

float smin(float a, float b, float k){ float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, h) - k * h * (1.0 - h); }
vec3 cosPal(float t, vec3 a, vec3 b, vec3 d){ return a + b * cos(6.2831853 * (t + d)); }
float bnDither(vec2 fc){ return fract(52.9829189 * fract(dot(fc, vec2(0.06711056, 0.00583715)))); }
float micaSdf(vec2 p, vec2 c1, vec2 c2, vec2 c3){
  float d1 = length((p - c1) * vec2(0.86, 1.12)) - 0.34;
  float d2 = length((p - c2) * vec2(1.05, 0.90)) - 0.28;
  float d3 = length((p - c3) * vec2(0.95, 1.08)) - 0.22;
  return smin(smin(d1, d2, 0.26), d3, 0.24);
}

void main(){
  float asp = uRes.x / max(1.0, uRes.y), t = uTime * 0.22;
  vec2 p = (vUv - 0.5) * vec2(asp, 1.0);
  vec2 c1 = vec2(0.32 + sin(t * 0.72) * 0.12, 0.04 + cos(t * 0.58) * 0.10) + uPointer * vec2(0.08, -0.06);
  vec2 c2 = vec2(-0.18 + cos(t * 0.51) * 0.14, -0.14 + sin(t * 0.67) * 0.11) - uPointer * vec2(0.05, -0.04);
  vec2 c3 = vec2(0.14 + sin(t * 0.43 + 1.4) * 0.18, 0.24 + cos(t * 0.49 + 0.8) * 0.09);
  float sdf = micaSdf(p, c1, c2, c3);
  vec2 e = vec2(0.012, 0.0);
  vec2 grad = vec2(micaSdf(p + e.xy, c1, c2, c3) - sdf, micaSdf(p + e.yx, c1, c2, c3) - sdf) / e.x;
  vec2 rp = p + grad * 0.065;
  float fld = 0.5 + 0.26 * sin(rp.x * 2.4 + t * 0.8 + sin(rp.y * 1.9 - t * 0.5)) + 0.24 * cos(rp.y * 2.7 - t * 0.65 + cos(rp.x * 2.1 + t * 0.4));
  vec3 lCol = cosPal(fld, mix(vec3(0.910, 0.928, 0.956), vec3(0.946, 0.928, 0.896), uWarmth), mix(vec3(0.048, 0.045, 0.056), vec3(0.046, 0.042, 0.038), uWarmth), mix(vec3(0.08, 0.16, 0.26), vec3(0.02, 0.12, 0.24), uWarmth));
  vec3 dCol = cosPal(fld, mix(vec3(0.072, 0.086, 0.122), vec3(0.098, 0.088, 0.080), uWarmth), mix(vec3(0.036, 0.044, 0.064), vec3(0.044, 0.036, 0.032), uWarmth), mix(vec3(0.12, 0.22, 0.34), vec3(0.04, 0.14, 0.26), uWarmth));
  vec3 col = mix(lCol, dCol, uIsDark);
  float inside = 1.0 - smoothstep(-0.08, 0.14, sdf);
  float rim = exp(-pow(sdf / 0.055, 2.0)) * clamp(length(grad), 0.2, 1.2);
  vec3 tint = mix(uAccent, vec3(0.95, 0.96, 0.99), uIsDark > 0.5 ? 0.36 : 0.62);
  col = mix(col, mix(col, tint, uIsDark > 0.5 ? 0.14 : 0.10), inside) + tint * rim * (uIsDark > 0.5 ? 0.16 : 0.11);
  if (uRipple > 0.001 && uRipple < 0.999) {
    float band = exp(-pow((length(p) - uRipple * 1.15) / 0.07, 2.0)) * sin(uRipple * 3.14159265) * (1.0 - uRipple * 0.4);
    col += mix(uAccent, vec3(0.96, 0.97, 1.0), 0.5) * band * (uIsDark > 0.5 ? 0.18 : 0.12);
  }
  col += (bnDither(gl_FragCoord.xy) - 0.5) / 255.0;
  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

  function renderObsidianCaustics2D(ctx, w, h, t, pointer, profile, ripple) {
    if (!ctx || w <= 0 || h <= 0) return;
    const L = Boolean(profile && profile.isLight), warm = profile && (profile.key === 'warm-dark' || profile.key === 'alabaster-light');
    const acc = (profile && profile.accentRgb) || [91, 137, 214], px = (pointer && pointer.x) || 0, py = (pointer && pointer.y) || 0;
    const bg = ctx.createLinearGradient(0, 0, w, h);
    const stops = L ? (warm ? ['#f3eee4', '#e8dfd0', '#e0d5c4'] : ['#edf2f8', '#dde6f3', '#d6e1f0']) : (warm ? ['#100e0d', '#171412', '#1d1714'] : ['#080a10', '#0e1320', '#121829']);
    bg.addColorStop(0, stops[0]); bg.addColorStop(0.55, stops[1]); bg.addColorStop(1, stops[2]);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 5; i++) {
      const ph = t * (0.28 + i * 0.06) + i * 1.37;
      const cx = w * (0.58 + M.sin(ph) * 0.16 + px * 0.05), cy = h * (0.22 + i * 0.14 + M.cos(ph * 0.85) * 0.07 + py * 0.04);
      const rad = M.max(w, h) * (0.22 + (i % 3) * 0.09), gr = ctx.createRadialGradient(cx, cy, rad * 0.05, cx, cy, rad);
      const al = L ? 0.11 : 0.17;
      gr.addColorStop(0, rgba(acc, al)); gr.addColorStop(0.48, rgba([206, 222, 248], al * 0.45)); gr.addColorStop(1, rgba(acc, 0));
      ctx.fillStyle = gr; ctx.fillRect(0, 0, w, h);
    }
    if (ripple > 0.001 && ripple < 0.999) {
      ctx.strokeStyle = rgba(acc, M.sin(ripple * M.PI) * 0.25); ctx.lineWidth = Math.max(2, M.min(w, h) * 0.015);
      ctx.beginPath(); ctx.arc(w * 0.5, h * 0.48, M.hypot(w, h) * 0.55 * ripple, 0, M.PI * 2); ctx.stroke();
    }
  }

  function renderLiquidMica2D(ctx, w, h, t, pointer, profile, ripple) {
    if (!ctx || w <= 0 || h <= 0) return;
    const L = Boolean(profile && profile.isLight), warm = profile && (profile.key === 'warm-dark' || profile.key === 'alabaster-light');
    const acc = (profile && profile.accentRgb) || [122, 167, 248], px = (pointer && pointer.x) || 0, py = (pointer && pointer.y) || 0;
    const bg = ctx.createLinearGradient(0, 0, w, h);
    const stops = L ? (warm ? ['#f6f2ea', '#ece6da', '#e5ddd0'] : ['#eff4fa', '#e4ecf7', '#dde7f4']) : (warm ? ['#12100f', '#191614', '#201b18'] : ['#0b0e16', '#111726', '#151c2e']);
    bg.addColorStop(0, stops[0]); bg.addColorStop(0.5, stops[1]); bg.addColorStop(1, stops[2]);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
    const blobs = [
      [0.66 + M.sin(t * 0.35) * 0.05 + px * 0.04, 0.44 + M.cos(t * 0.28) * 0.05 + py * 0.03, 0.32],
      [0.36 + M.cos(t * 0.27) * 0.06 - px * 0.03, 0.62 + M.sin(t * 0.32) * 0.04 - py * 0.02, 0.26],
      [0.54 + M.sin(t * 0.22 + 1.3) * 0.07, 0.24 + M.cos(t * 0.26 + 0.7) * 0.04, 0.22],
    ];
    for (let i = 0; i < blobs.length; i++) {
      const bx = w * blobs[i][0], by = h * blobs[i][1], br = M.min(w, h) * blobs[i][2];
      const gr = ctx.createRadialGradient(bx - br * 0.22, by - br * 0.22, br * 0.08, bx, by, br);
      gr.addColorStop(0, L ? 'rgba(255,255,255,0.42)' : rgba(acc, 0.20));
      gr.addColorStop(0.56, L ? rgba(acc, 0.11) : 'rgba(210,224,252,0.06)');
      gr.addColorStop(1, rgba(acc, 0));
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(bx, by, br, 0, M.PI * 2); ctx.fill();
    }
    if (ripple > 0.001 && ripple < 0.999) {
      ctx.strokeStyle = rgba(acc, M.sin(ripple * M.PI) * (L ? 0.18 : 0.24)); ctx.lineWidth = Math.max(2, M.min(w, h) * 0.012);
      ctx.beginPath(); ctx.arc(w * 0.5, h * 0.48, M.hypot(w, h) * 0.52 * ripple, 0, M.PI * 2); ctx.stroke();
    }
  }

  // Offline 2D fallback for daylight-blinds: Warm Washi Wall + Slanted Blinds Light + Champagne Gold Ring Sculpture
  function renderDaylightBlinds2D(ctx, w, h, t, pointer, profile, ripple) {
    if (!ctx || w <= 0 || h <= 0) return;
    const L = !profile || profile.isLight !== false, px = (pointer && pointer.x) || 0, py = (pointer && pointer.y) || 0;
    const wall = ctx.createLinearGradient(0, 0, w, h);
    const wStops = L ? ['#f7f2e8', '#efe7d8', '#e3d6c2'] : ['#1d1a17', '#151311', '#0f0e0d'];
    wall.addColorStop(0, wStops[0]); wall.addColorStop(0.52, wStops[1]); wall.addColorStop(1, wStops[2]);
    ctx.fillStyle = wall; ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(w * (0.5 + px * 0.025), h * (0.48 + py * 0.02));
    ctx.rotate(-0.34 + M.sin(t * 0.15) * 0.008);
    const span = M.hypot(w, h) * 1.25, pitch = M.max(46, M.round(h * 0.105)), band = pitch * 0.54;
    for (let y = -span * 0.65; y < span * 0.65; y += pitch) {
      const sun = ctx.createLinearGradient(0, y, 0, y + band);
      sun.addColorStop(0, L ? 'rgba(255,248,232,0)' : 'rgba(222,178,118,0)');
      sun.addColorStop(0.26, L ? 'rgba(255,249,236,0.52)' : 'rgba(222,178,118,0.14)');
      sun.addColorStop(0.74, L ? 'rgba(255,245,222,0.44)' : 'rgba(198,154,96,0.10)');
      sun.addColorStop(1, L ? 'rgba(255,248,232,0)' : 'rgba(222,178,118,0)');
      ctx.fillStyle = sun; ctx.fillRect(-span * 0.6, y, span * 1.2, band);
    }
    ctx.restore();

    const cx = w * (0.69 + px * 0.032), cy = h * (0.52 + py * 0.024), r = M.min(w, h) * 0.21, sw = M.max(8, r * 0.145);
    ctx.save();
    ctx.strokeStyle = L ? 'rgba(98,82,62,0.16)' : 'rgba(0,0,0,0.42)'; ctx.lineWidth = sw * 1.15;
    ctx.beginPath(); ctx.arc(cx + r * 0.14, cy + r * 0.12, r, 0, M.PI * 2); ctx.stroke();
    const rg = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    rg.addColorStop(0, L ? '#f4dfb8' : '#e6c894'); rg.addColorStop(0.45, L ? '#cfa76b' : '#b88d4f');
    rg.addColorStop(0.82, L ? '#9f7b47' : '#7f5e32'); rg.addColorStop(1, L ? '#e8cfa0' : '#d5b278');
    ctx.strokeStyle = rg; ctx.lineWidth = sw;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, M.PI * 2); ctx.stroke();
    ctx.strokeStyle = L ? 'rgba(255,253,245,0.68)' : 'rgba(255,244,218,0.34)'; ctx.lineWidth = M.max(1.5, sw * 0.18);
    ctx.beginPath(); ctx.arc(cx, cy, r - sw * 0.26, -M.PI * 0.85, -M.PI * 0.2); ctx.stroke();
    ctx.restore();

    if (ripple > 0.001 && ripple < 0.999) {
      ctx.strokeStyle = `rgba(204,162,108,${(M.sin(ripple * M.PI) * 0.22).toFixed(3)})`; ctx.lineWidth = Math.max(2, M.min(w, h) * 0.012);
      ctx.beginPath(); ctx.arc(cx, cy, M.hypot(w, h) * 0.52 * ripple, 0, M.PI * 2); ctx.stroke();
    }
  }

  function renderMasterWorld2D(ctx, id, w, h, t, pointer, profile, ripple) {
    const c = resolveMasterWorldId(id);
    if (c === 'daylight-blinds') return renderDaylightBlinds2D(ctx, w, h, t, pointer, profile, ripple || 0);
    if (c === 'liquid-mica') return renderLiquidMica2D(ctx, w, h, t, pointer, profile, ripple || 0);
    return renderObsidianCaustics2D(ctx, w, h, t, pointer, profile, ripple || 0);
  }

  function compileProgram(gl, fSrc) {
    const mk = (t, s) => {
      const sh = gl.createShader(t);
      if (!sh) return null;
      gl.shaderSource(sh, s); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) { try { gl.deleteShader(sh); } catch {} return null; }
      return sh;
    };
    const vs = mk(gl.VERTEX_SHADER, MASTER_VERT_SRC), fs = mk(gl.FRAGMENT_SHADER, fSrc);
    if (!vs || !fs) { if (vs) try { gl.deleteShader(vs); } catch {} if (fs) try { gl.deleteShader(fs); } catch {} return null; }
    const p = gl.createProgram();
    if (!p) { try { gl.deleteShader(vs); gl.deleteShader(fs); } catch {} return null; }
    gl.attachShader(p, vs); gl.attachShader(p, fs); gl.linkProgram(p);
    try { gl.deleteShader(vs); gl.deleteShader(fs); } catch {}
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { try { gl.deleteProgram(p); } catch {} return null; }
    return {
      prog: p, aPos: gl.getAttribLocation(p, 'aPos'),
      uRes: gl.getUniformLocation(p, 'uRes'), uTime: gl.getUniformLocation(p, 'uTime'),
      uPointer: gl.getUniformLocation(p, 'uPointer'), uAccent: gl.getUniformLocation(p, 'uAccent'),
      uIsDark: gl.getUniformLocation(p, 'uIsDark'), uWarmth: gl.getUniformLocation(p, 'uWarmth'),
      uRipple: gl.getUniformLocation(p, 'uRipple'),
    };
  }

  function createMasterShaderRenderer(canvas, opts) {
    const o = opts || {}, win = o.window || G;
    let gl = null, ctx2d = null, mode = '2d', vbo = null, destroyed = false, lost = false, lastParams = null;
    let reducedMotion = Boolean(o.reducedMotion), maxDpr = cl(Number(o.maxDpr) || 1.25, 0.5, 1.25);
    const progs = { 'obsidian-caustics': null, 'liquid-mica': null };

    function initGpuResources() {
      if (!gl || (typeof gl.isContextLost === 'function' && gl.isContextLost())) return false;
      const p1 = compileProgram(gl, OBSIDIAN_CAUSTICS_FRAG_SRC), p2 = compileProgram(gl, LIQUID_MICA_FRAG_SRC);
      if (!p1 || !p2) {
        if (p1) try { gl.deleteProgram(p1.prog); } catch {}
        if (p2) try { gl.deleteProgram(p2.prog); } catch {}
        return false;
      }
      progs['obsidian-caustics'] = p1; progs['liquid-mica'] = p2;
      vbo = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
      return true;
    }

    if (canvas && typeof canvas.getContext === 'function' && !o.prefer2D && !o.ecoMode) {
      try {
        gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: 'low-power' });
      } catch { gl = null; }
      if (gl) {
        if (initGpuResources()) mode = 'webgl2';
        else { try { gl.getExtension('WEBGL_lose_context')?.loseContext(); } catch {} gl = null; }
      }
    }
    if (!gl && canvas && typeof canvas.getContext === 'function') { try { ctx2d = canvas.getContext('2d'); } catch { ctx2d = null; } }

    const onLost = (ev) => { if (ev?.preventDefault) ev.preventDefault(); lost = true; };
    const onRestored = () => {
      if (destroyed || !gl) return;
      progs['obsidian-caustics'] = progs['liquid-mica'] = vbo = null;
      if (!initGpuResources()) { lost = true; return; }
      lost = false;
      if (lastParams) render(lastParams);
    };
    if (canvas && typeof canvas.addEventListener === 'function') {
      canvas.addEventListener('webglcontextlost', onLost, false);
      canvas.addEventListener('webglcontextrestored', onRestored, false);
    }

    function ensureSize(w, h, dpr) {
      if (!canvas) return { w: 0, h: 0 };
      const d = cl(Number(dpr) || Number(win.devicePixelRatio) || 1, 0.5, maxDpr);
      const sc = mode === 'webgl2' ? 0.72 : 0.75;
      const cw = cl(M.round((Number(w) || Number(win.innerWidth) || 1280) * d * sc), 240, 1600);
      const ch = cl(M.round((Number(h) || Number(win.innerHeight) || 720) * d * sc), 160, 960);
      if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
      return { w: cw, h: ch };
    }

    function render(params) {
      if (destroyed || !canvas) return false;
      const p = params || lastParams || {}, wid = resolveMasterWorldId(p.worldId);
      lastParams = p;
      const prof = p.profile || { isLight: false, key: 'obsidian-dark', accentRgb: [91, 137, 214] };
      const sz = ensureSize(p.width, p.height, p.dpr);
      if (sz.w <= 0 || sz.h <= 0) return false;
      const t = reducedMotion ? 0 : (Number(p.timeSec) || 0), ptr = p.pointer || { x: 0, y: 0 };
      const rip = reducedMotion ? 0 : cl(Number(p.ripple) || 0, 0, 1);

      if (mode === 'webgl2' && gl && !lost && wid !== 'daylight-blinds' && progs[wid]) {
        const pr = progs[wid], acc = prof.accentRgb || [91, 137, 214];
        gl.viewport(0, 0, sz.w, sz.h); gl.useProgram(pr.prog);
        gl.uniform2f(pr.uRes, sz.w, sz.h); gl.uniform1f(pr.uTime, t);
        gl.uniform2f(pr.uPointer, cl(Number(ptr.x) || 0, -1, 1), cl(Number(ptr.y) || 0, -1, 1));
        gl.uniform3f(pr.uAccent, acc[0] / 255, acc[1] / 255, acc[2] / 255);
        gl.uniform1f(pr.uIsDark, prof.isLight ? 0 : 1);
        gl.uniform1f(pr.uWarmth, prof.key === 'warm-dark' || prof.key === 'alabaster-light' ? 1 : 0);
        gl.uniform1f(pr.uRipple, rip);
        gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
        if (pr.aPos >= 0) { gl.enableVertexAttribArray(pr.aPos); gl.vertexAttribPointer(pr.aPos, 2, gl.FLOAT, false, 0, 0); }
        gl.drawArrays(gl.TRIANGLES, 0, 6);
        return true;
      }
      if (!ctx2d && mode !== 'webgl2' && typeof canvas.getContext === 'function') { try { ctx2d = canvas.getContext('2d'); } catch { ctx2d = null; } }
      if (ctx2d) { renderMasterWorld2D(ctx2d, wid, sz.w, sz.h, t, ptr, prof, rip); return true; }
      return false;
    }

    function releaseBackingStore() { if (canvas) try { canvas.width = canvas.height = 0; } catch {} }
    function destroy() {
      if (destroyed) return;
      destroyed = true;
      if (canvas && typeof canvas.removeEventListener === 'function') {
        try { canvas.removeEventListener('webglcontextlost', onLost, false); } catch {}
        try { canvas.removeEventListener('webglcontextrestored', onRestored, false); } catch {}
      }
      if (gl) {
        try {
          if (progs['obsidian-caustics']) gl.deleteProgram(progs['obsidian-caustics'].prog);
          if (progs['liquid-mica']) gl.deleteProgram(progs['liquid-mica'].prog);
          if (vbo) gl.deleteBuffer(vbo);
          gl.getExtension('WEBGL_lose_context')?.loseContext();
        } catch {}
      }
      progs['obsidian-caustics'] = progs['liquid-mica'] = vbo = gl = ctx2d = lastParams = null;
      releaseBackingStore();
    }

    return {
      mode, canvas, render,
      renderOnce: (p) => render(p || lastParams),
      setReducedMotion: (f) => { reducedMotion = Boolean(f); },
      setMaxDpr: (d) => { if (Number.isFinite(Number(d))) maxDpr = cl(Number(d), 0.5, 1.25); },
      releaseBackingStore, destroy,
    };
  }

  const exported = {
    MASTER_WORLDS, LEGACY_WORLD_ALIASES, MASTER_VERT_SRC, OBSIDIAN_CAUSTICS_FRAG_SRC, LIQUID_MICA_FRAG_SRC,
    resolveMasterWorldId, getMasterWorldMeta, renderObsidianCaustics2D, renderLiquidMica2D,
    renderDaylightBlinds2D, renderMasterWorld2D, createMasterShaderRenderer,
  };
  G.__agPrismWpMasterShaders = exported;
  if (typeof window !== 'undefined') window.__agPrismWpMasterShaders = exported;
  if (typeof module === 'object' && module.exports) module.exports = exported;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
