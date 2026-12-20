/*
 * Orca Prism Suite — Dynamic Wallpaper Controller
 * Ports Obsidian Prism's Golden Trio optical worlds (daylight-blinds depth stage,
 * obsidian-caustics & liquid-mica shaders) onto Orca's shell as a fixed backdrop layer.
 */
(function (G) {
  'use strict';
  if (!G) return;

  const HOST_ID = 'orca-prism-wallpaper';
  const WORLD_IDS = ['off', 'daylight-blinds', 'obsidian-caustics', 'liquid-mica'];
  const ALIASES = { 'obsidian-facets': 'obsidian-caustics', 'monolith-meridian': 'liquid-mica' };
  const ACCENTS = {
    'obsidian-caustics': [91, 137, 214],
    'liquid-mica': [122, 167, 248],
    'daylight-blinds': [204, 162, 108],
  };

  function normalizeWallpaper(raw) {
    const s = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
    const canon = ALIASES[s] || s;
    return WORLD_IDS.includes(canon) ? canon : 'daylight-blinds';
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function safe(fn) {
    try {
      return fn();
    } catch {
      return undefined;
    }
  }

  function createWallpaperController(options) {
    const opts = options || {};
    const doc = opts.doc || G.document;
    const win = opts.win || G.window || G;
    const getConfig = typeof opts.getConfig === 'function' ? opts.getConfig : () => null;
    const getAssets = typeof opts.getAssets === 'function' ? opts.getAssets : () => null;
    const isMotionReduced =
      typeof opts.isMotionReduced === 'function'
        ? opts.isMotionReduced
        : () => Boolean(safe(() => win.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches));
    const isDarkTheme = typeof opts.isDarkTheme === 'function' ? opts.isDarkTheme : () => true;
    const runGuardedMut = typeof opts.runGuardedMut === 'function' ? opts.runGuardedMut : (fn) => fn();

    let disposed = false;
    let activeId = 'off';
    let paused = false;
    let hostEl = null;
    let canvasEl = null;
    let masterRenderer = null;
    let daylight = null;
    let fallbackCanvas = null;
    let fallbackCtx = null;
    let mode = 'none';
    let rafId = 0;
    let lastFrameMs = 0;
    let lastTimeSec = 0;
    let elapsedSec = 0;
    let pointerTarget = { x: 0, y: 0 };
    let pointerSmooth = { x: 0, y: 0 };
    let pointerBound = false;
    let rippleStartMs = 0;
    let lastW = 0;
    let lastH = 0;

    function configuredId() {
      const cfg = safe(getConfig);
      const raw = typeof cfg === 'string' ? cfg : cfg && typeof cfg === 'object' ? cfg.wallpaper : '';
      return normalizeWallpaper(raw);
    }

    function reduced() {
      if (paused) return false;
      const cfg = safe(getConfig);
      if (cfg && typeof cfg === 'object' && cfg.motionLevel === 'off') return true;
      return Boolean(safe(isMotionReduced));
    }

    function buildProfile(worldId) {
      const dark = Boolean(safe(isDarkTheme));
      return {
        isLight: !dark,
        key: dark ? 'obsidian-dark' : 'crystal-light',
        accentRgb: ACCENTS[worldId] || ACCENTS['obsidian-caustics'],
        baseBg: dark ? '#090a0f' : '#edf2f8',
      };
    }

    function ensureHost() {
      if (!doc || typeof doc.createElement !== 'function') return null;
      if (hostEl && hostEl.isConnected !== false) return hostEl;
      let existing = typeof doc.getElementById === 'function' ? doc.getElementById(HOST_ID) : null;
      if (!existing) {
        existing = doc.createElement('div');
        existing.id = HOST_ID;
        existing.className = 'orca-prism-wallpaper';
        existing.setAttribute('aria-hidden', 'true');
        existing.setAttribute('data-prism-ignore', '1');
        const root = doc.getElementById ? doc.getElementById('root') : null;
        const parent = doc.body;
        if (parent) {
          if (root && typeof parent.insertBefore === 'function') parent.insertBefore(existing, root);
          else if (typeof parent.appendChild === 'function') parent.appendChild(existing);
        }
      }
      hostEl = existing;
      if (typeof hostEl.style?.setProperty === 'function' || hostEl.style) hostEl.style.display = '';
      return hostEl;
    }

    function clearHostArtifacts() {
      if (masterRenderer) {
        safe(() => masterRenderer.destroy?.());
        masterRenderer = null;
      }
      if (daylight) {
        safe(() => daylight.destroy?.());
        daylight = null;
      }
      fallbackCanvas = null;
      fallbackCtx = null;
      canvasEl = null;
      if (hostEl) {
        while (hostEl.firstChild && typeof hostEl.removeChild === 'function') {
          safe(() => hostEl.removeChild(hostEl.firstChild));
        }
        if (!hostEl.firstChild) safe(() => { hostEl.innerHTML = ''; });
      }
      if (hostEl) hostEl.style.display = activeId === 'off' ? 'none' : '';
    }

    function hideHost() {
      clearHostArtifacts();
      if (hostEl) hostEl.style.display = 'none';
      mode = 'none';
      stopLoop();
    }

    function makeCanvas() {
      if (!hostEl || typeof doc.createElement !== 'function') return null;
      const c = doc.createElement('canvas');
      c.className = 'orca-wp-canvas';
      c.setAttribute('aria-hidden', 'true');
      if (typeof hostEl.appendChild === 'function') hostEl.appendChild(c);
      return c;
    }

    function viewport() {
      const w = Math.max(1, Number(win.innerWidth) || Number(win.innerHeight && win.innerWidth) || 1280);
      const h = Math.max(1, Number(win.innerHeight) || 720);
      const dpr = clamp(Number(win.devicePixelRatio) || 1, 0.5, 1.25);
      return { w, h, dpr };
    }

    function isEco() {
      const cfg = safe(getConfig);
      const perf = cfg && typeof cfg === 'object' ? cfg.performanceMode : '';
      return perf === 'performance' || perf === 'eco';
    }

    // ---- Daylight Blinds WebGL2 depth-parallax stage ----
    const DAYLIGHT_VERT = `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

    const DAYLIGHT_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uBeauty, uDepth;
uniform vec2 uRes, uPointer;
uniform float uTime, uMediaAspect, uRipple;
in vec2 vUv;
out vec4 fragColor;
float depth16(vec2 uv) {
  vec2 rg = texture(uDepth, clamp(uv, 0.002, 0.998)).rg;
  return dot(rg, vec2(1.0, 1.0 / 255.0));
}
vec2 mapCoverUv(vec2 uv) {
  float asp = uRes.x / max(1.0, uRes.y);
  vec2 s = asp > uMediaAspect ? vec2(1.0, uMediaAspect / asp) : vec2(asp / uMediaAspect, 1.0);
  return uv * s + (1.0 - s) * 0.5;
}
void main() {
  vec2 uv = mapCoverUv(vUv);
  vec2 safe = mix(vec2(0.035), vec2(0.965), uv);
  float ps = 0.04;
  vec2 ptr = vec2(uPointer.x, -uPointer.y);
  float d0 = depth16(safe);
  vec2 midUv = safe - ptr * ((d0 - 0.42) * ps * 0.5);
  float d1 = depth16(midUv);
  vec2 finalUv = safe - ptr * ((d1 - 0.42) * ps);
  vec3 col = texture(uBeauty, clamp(finalUv, 0.002, 0.998)).rgb;
  float shimmer = 0.024 * sin(uTime * 0.42 + uv.y * 3.2 + uv.x * 1.7);
  col += vec3(1.0, 0.87, 0.70) * shimmer;
  if (uRipple > 0.001 && uRipple < 0.999) {
    float asp = uRes.x / max(1.0, uRes.y);
    float r = length((vUv - 0.5) * vec2(asp, 1.0));
    float band = exp(-pow((r - uRipple * 0.95) / 0.06, 2.0)) * sin(uRipple * 3.14159265);
    col += vec3(1.0, 0.93, 0.80) * band * 0.11;
  }
  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

    function compileGl(gl, type, src) {
      const sh = gl.createShader(type);
      if (!sh) return null;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        safe(() => gl.deleteShader(sh));
        return null;
      }
      return sh;
    }

    function setupDaylightGL() {
      const assets = safe(getAssets) || {};
      const beautyUrl = typeof assets.beauty === 'string' ? assets.beauty : '';
      const depthUrl = typeof assets.depth === 'string' ? assets.depth : '';
      if (!beautyUrl || !depthUrl) return false;
      const c = makeCanvas();
      if (!c || typeof c.getContext !== 'function') return false;
      let gl = null;
      try {
        gl = c.getContext('webgl2', {
          alpha: true,
          antialias: false,
          depth: false,
          stencil: false,
          premultipliedAlpha: false,
          preserveDrawingBuffer: false,
          powerPreference: 'low-power',
        });
      } catch {
        gl = null;
      }
      if (!gl) {
        safe(() => c.remove?.());
        return false;
      }
      const vs = compileGl(gl, gl.VERTEX_SHADER, DAYLIGHT_VERT);
      const fs = compileGl(gl, gl.FRAGMENT_SHADER, DAYLIGHT_FRAG);
      const prog = vs && fs && gl.createProgram();
      if (!prog) {
        safe(() => { if (vs) gl.deleteShader(vs); if (fs) gl.deleteShader(fs); });
        safe(() => gl.getExtension('WEBGL_lose_context')?.loseContext());
        safe(() => c.remove?.());
        return false;
      }
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        safe(() => { gl.deleteProgram(prog); gl.deleteShader(vs); gl.deleteShader(fs); });
        safe(() => gl.getExtension('WEBGL_lose_context')?.loseContext());
        safe(() => c.remove?.());
        return false;
      }
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      const uni = {
        uBeauty: gl.getUniformLocation(prog, 'uBeauty'),
        uDepth: gl.getUniformLocation(prog, 'uDepth'),
        uRes: gl.getUniformLocation(prog, 'uRes'),
        uPointer: gl.getUniformLocation(prog, 'uPointer'),
        uTime: gl.getUniformLocation(prog, 'uTime'),
        uMediaAspect: gl.getUniformLocation(prog, 'uMediaAspect'),
        uRipple: gl.getUniformLocation(prog, 'uRipple'),
      };
      const texBeauty = gl.createTexture();
      const texDepth = gl.createTexture();
      let loaded = 0;
      let beautyW = 16;
      let beautyH = 9;
      let ready = false;
      let dead = false;
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);

      const upload = (tex, img) => {
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      };

      const onLoaded = () => {
        if (dead || disposed) return;
        loaded += 1;
        if (loaded < 2) return;
        ready = true;
        resetFrameClock();
        renderOnce();
        schedule();
      };

      const loadTexture = (url, tex, isBeauty) => {
        let img = null;
        try {
          img = typeof win.Image === 'function' ? new win.Image() : doc.createElement('img');
        } catch {
          img = null;
        }
        if (!img) {
          safe(() => gl.getExtension('WEBGL_lose_context')?.loseContext());
          switchToFallback2D();
          return;
        }
        img.onload = () => {
          if (dead || disposed) return;
          if (isBeauty) {
            beautyW = Number(img.naturalWidth || img.width) || 16;
            beautyH = Number(img.naturalHeight || img.height) || 9;
          }
          safe(() => upload(tex, img));
          onLoaded();
        };
        img.onerror = () => {
          if (dead || disposed) return;
          if (activeId === 'daylight-blinds' && mode === 'daylight') {
            clearHostArtifacts();
            setupFallback2D('daylight-blinds');
            startLoop();
          }
        };
        img.src = url;
        img.decode?.().catch?.(() => {});
      };
      loadTexture(beautyUrl, texBeauty, true);
      loadTexture(depthUrl, texDepth, false);

      const render = (pointer, timeSec, ripple) => {
        if (dead || disposed) return false;
        const { w, h, dpr } = viewport();
        const cw = clamp(Math.round(w * dpr * 0.82), 240, 1600);
        const ch = clamp(Math.round(h * dpr * 0.82), 160, 960);
        if (c.width !== cw || c.height !== ch) {
          c.width = cw;
          c.height = ch;
        }
        if (!ready) {
          gl.clearColor(0, 0, 0, 0);
          gl.clear(gl.COLOR_BUFFER_BIT);
          return true;
        }
        gl.viewport(0, 0, cw, ch);
        gl.useProgram(prog);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, texBeauty);
        gl.uniform1i(uni.uBeauty, 0);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, texDepth);
        gl.uniform1i(uni.uDepth, 1);
        gl.uniform2f(uni.uRes, cw, ch);
        gl.uniform2f(uni.uPointer, clamp(pointer.x, -1, 1), clamp(pointer.y, -1, 1));
        gl.uniform1f(uni.uTime, timeSec);
        gl.uniform1f(uni.uMediaAspect, beautyW / Math.max(1, beautyH));
        gl.uniform1f(uni.uRipple, clamp(ripple, 0, 1));
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        return true;
      };

      daylight = {
        kind: 'daylight-gl',
        render,
        destroy() {
          dead = true;
          safe(() => gl.deleteTexture(texBeauty));
          safe(() => gl.deleteTexture(texDepth));
          safe(() => gl.deleteProgram(prog));
          safe(() => gl.getExtension('WEBGL_lose_context')?.loseContext());
        },
      };
      canvasEl = c;
      return true;
    }

    function setupFallback2D(worldId) {
      const masterApi = G.__agPrismWpMasterShaders || null;
      const c = makeCanvas();
      if (!c || typeof c.getContext !== 'function') return false;
      let ctx = null;
      try {
        ctx = c.getContext('2d');
      } catch {
        ctx = null;
      }
      if (!ctx) {
        safe(() => c.remove?.());
        return false;
      }
      fallbackCanvas = c;
      fallbackCtx = ctx;
      canvasEl = c;
      daylight = {
        kind: 'fallback-2d',
        render(pointer, timeSec, ripple) {
          if (disposed || !fallbackCtx || !fallbackCanvas) return false;
          const { w, h, dpr } = viewport();
          const cw = clamp(Math.round(w * dpr * 0.75), 240, 1600);
          const ch = clamp(Math.round(h * dpr * 0.75), 160, 960);
          if (fallbackCanvas.width !== cw || fallbackCanvas.height !== ch) {
            fallbackCanvas.width = cw;
            fallbackCanvas.height = ch;
          }
          if (masterApi && typeof masterApi.renderMasterWorld2D === 'function') {
            masterApi.renderMasterWorld2D(fallbackCtx, worldId, cw, ch, timeSec, pointer, buildProfile(worldId), ripple);
            return true;
          }
          return false;
        },
        destroy() {
          fallbackCanvas = null;
          fallbackCtx = null;
          safe(() => c.remove?.());
        },
      };
      return true;
    }

    function switchToFallback2D() {
      const id = activeId;
      clearHostArtifacts();
      if (id === 'off') return;
      mode = 'fallback-2d';
      setupFallback2D(id);
      startLoop();
    }

    function setupWorld(id) {
      clearHostArtifacts();
      if (id === 'off') {
        mode = 'none';
        if (hostEl) hostEl.style.display = 'none';
        stopLoop();
        return;
      }
      ensureHost();
      if (!hostEl) return;
      hostEl.style.display = '';
      if (id === 'daylight-blinds') {
        if (setupDaylightGL()) {
          mode = 'daylight';
          return;
        }
        if (setupFallback2D(id)) {
          mode = 'fallback-2d';
          return;
        }
        mode = 'none';
        return;
      }
      const masterApi = G.__agPrismWpMasterShaders || null;
      const c = makeCanvas();
      if (!c) return;
      canvasEl = c;
      let created = null;
      if (masterApi && typeof masterApi.createMasterShaderRenderer === 'function') {
        created = safe(() =>
          masterApi.createMasterShaderRenderer(c, {
            window: win,
            maxDpr: 1.25,
            reducedMotion: reduced(),
            prefer2D: isEco(),
            ecoMode: isEco(),
          })
        );
      }
      if (created) {
        masterRenderer = created;
        mode = created.mode === 'webgl2' ? 'webgl2' : '2d';
      } else if (setupFallback2D(id)) {
        mode = 'fallback-2d';
      } else {
        mode = 'none';
      }
    }

    function rippleAt(ms) {
      if (!rippleStartMs) return 0;
      const el = ms - rippleStartMs;
      if (el < 0 || el >= 600) {
        rippleStartMs = 0;
        return 0;
      }
      return clamp(el / 600, 0, 1);
    }

    function renderFrame(pointer, timeSec, ripple) {
      if (activeId === 'off') return false;
      if (daylight && typeof daylight.render === 'function') return daylight.render(pointer, timeSec, ripple);
      if (masterRenderer && typeof masterRenderer.render === 'function') {
        const { w, h, dpr } = viewport();
        return masterRenderer.render({
          worldId: activeId,
          profile: buildProfile(activeId),
          width: w,
          height: h,
          dpr,
          timeSec,
          pointer,
          ripple,
        });
      }
      return false;
    }

    function resetFrameClock() {
      lastFrameMs = 0;
      lastTimeSec = 0;
      elapsedSec = 0;
    }

    function renderOnce(ms) {
      if (disposed || activeId === 'off') return false;
      const isReduced = reduced();
      const t = isReduced ? 0 : elapsedSec;
      const ptr = isReduced ? { x: 0, y: 0 } : pointerDrift(pointerSmooth, elapsedSec);
      const rip = isReduced ? 0 : rippleAt(Number.isFinite(ms) ? ms : safe(() => win.performance?.now?.()) || Date.now());
      return renderFrame(ptr, t, rip);
    }

    function pointerDrift(p, t) {
      return {
        x: clamp(p.x + Math.sin(t * 0.17) * 0.08, -1, 1),
        y: clamp(p.y + Math.cos(t * 0.13) * 0.06, -1, 1),
      };
    }

    function frame(ts) {
      rafId = 0;
      if (disposed || paused || activeId === 'off') return;
      const now = Number.isFinite(ts) ? ts : safe(() => win.performance?.now?.()) || Date.now();
      const isReduced = reduced();
      if (isReduced) {
        renderOnce(now);
        return;
      }
      if (lastFrameMs && now - lastFrameMs < 32) {
        rafId = requestFrame();
        return;
      }
      const dt = lastFrameMs ? clamp((now - lastFrameMs) / 1000, 0.001, 0.1) : 0.016;
      lastFrameMs = now;
      elapsedSec += dt;
      pointerSmooth.x += (pointerTarget.x - pointerSmooth.x) * Math.min(1, dt * 5);
      pointerSmooth.y += (pointerTarget.y - pointerSmooth.y) * Math.min(1, dt * 5);
      renderOnce(now);
      rafId = requestFrame();
    }

    function requestFrame() {
      if (disposed || paused || activeId === 'off') return 0;
      const raf = win.requestAnimationFrame ? win.requestAnimationFrame.bind(win) : null;
      if (!raf) return 0;
      return safe(() => raf(frame)) || 0;
    }

    function stopLoop() {
      if (rafId) {
        const caf = win.cancelAnimationFrame ? win.cancelAnimationFrame.bind(win) : null;
        if (caf) safe(() => caf(rafId));
        rafId = 0;
      }
    }

    function startLoop() {
      if (disposed || paused || activeId === 'off') return;
      resetFrameClock();
      pointerSmooth.x = pointerDrift(pointerTarget, 0).x;
      pointerSmooth.y = pointerDrift(pointerTarget, 0).y;
      if (reduced()) {
        renderOnce();
        return;
      }
      if (!rafId) rafId = requestFrame();
    }

    function bindPointer() {
      if (pointerBound || !win || typeof win.addEventListener !== 'function') return;
      pointerBound = true;
      safe(() =>
        win.addEventListener(
          'pointermove',
          (ev) => {
            if (disposed || !ev) return;
            const w = Number(win.innerWidth) || 1;
            const h = Number(win.innerHeight) || 1;
            pointerTarget.x = clamp((Number(ev.clientX) || 0) / w * 2 - 1, -1, 1);
            pointerTarget.y = clamp((Number(ev.clientY) || 0) / h * 2 - 1, -1, 1);
          },
          { passive: true }
        )
      );
      safe(() =>
        win.addEventListener(
          'pointerdown',
          (ev) => {
            if (disposed || !activeId || activeId === 'off') return;
            if (ev && (ev.button === 1 || ev.button === 2)) return;
            rippleStartMs = safe(() => win.performance?.now?.()) || Date.now();
            if (reduced()) renderOnce(rippleStartMs);
            else if (!rafId) rafId = requestFrame();
          },
          { passive: true }
        )
      );
    }

    function setWallpaper(next, opts2) {
      if (disposed) return { updated: false, wallpaper: activeId, reason: 'disposed' };
      const id = normalizeWallpaper(typeof next === 'string' ? next : configuredId());
      activeId = id;
      if (id === 'off') {
        hideHost();
        return { updated: true, wallpaper: 'off', active: false, mode: 'none' };
      }
      ensureHost();
      bindPointer();
      setupWorld(id);
      if (!opts2 || opts2.restart !== false) startLoop();
      if (reduced()) renderOnce();
      return { updated: true, wallpaper: id, active: true, mode, reduced: reduced() };
    }

    function sync() {
      if (disposed) return getState();
      const desired = configuredId();
      if (desired !== activeId) {
        setWallpaper(desired);
        return getState();
      }
      if (activeId === 'off') return getState();
      ensureHost();
      bindPointer();
      if (hostEl && hostEl.isConnected === false && doc?.body) {
        const root = doc.getElementById ? doc.getElementById('root') : null;
        safe(() => {
          if (root && doc.body.insertBefore) doc.body.insertBefore(hostEl, root);
          else doc.body.appendChild?.(hostEl);
        });
      }
      if (masterRenderer && typeof masterRenderer.setReducedMotion === 'function') {
        masterRenderer.setReducedMotion(reduced());
      }
      if (reduced()) {
        stopLoop();
        renderOnce();
      } else if (!paused && !rafId) {
        rafId = requestFrame();
      }
      return getState();
    }

    function refreshTheme() {
      if (disposed || activeId === 'off') return;
      resetFrameClock();
      if (masterRenderer && typeof masterRenderer.setReducedMotion === 'function') {
        masterRenderer.setReducedMotion(reduced());
      }
      if (reduced()) {
        stopLoop();
        renderOnce();
      } else if (!rafId) {
        rafId = requestFrame();
      }
    }

    function pause() {
      if (paused) return;
      paused = true;
      stopLoop();
    }

    function resume() {
      if (!paused) return;
      paused = false;
      if (disposed || activeId === 'off') return;
      if (reduced()) renderOnce();
      else if (!rafId) rafId = requestFrame();
    }

    function getState() {
      const { w, h } = viewport();
      return {
        wallpaper: activeId,
        active: activeId !== 'off' && !!hostEl && mode !== 'none',
        mode,
        paused,
        reduced: reduced(),
        width: w,
        height: h,
        hostId: HOST_ID,
      };
    }

    function dispose() {
      if (disposed) return;
      disposed = true;
      stopLoop();
      clearHostArtifacts();
      if (hostEl) safe(() => hostEl.remove?.());
      if (hostEl && hostEl.parentNode && typeof hostEl.parentNode.removeChild === 'function') {
        safe(() => hostEl.parentNode.removeChild(hostEl));
      }
      hostEl = null;
      canvasEl = null;
      mode = 'none';
      activeId = 'off';
    }

    // Initialize from config without forcing default wallpaper if already disposed context.
    const initialId = configuredId();
    if (initialId !== 'off') setWallpaper(initialId);

    return {
      HOST_ID,
      setWallpaper,
      getState,
      getDebugState: getState,
      refreshTheme,
      sync,
      pause,
      resume,
      dispose,
    };
  }

  G.__orcaPrismWallpaper = {
    HOST_ID,
    WORLD_IDS,
    normalizeWallpaper,
    createWallpaperController,
  };
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
