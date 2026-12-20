/*
 * Orca Prism Suite — Lossless CDP Runtime Adapter for Orca Renderer
 * Orchestrates vendored Obsidian Prism optical & motion engines onto Orca's DOM.
 * Licensed under GPL-3.0-only (see LICENSE and NOTICE).
 */
(function (G) {
  'use strict';

  if (!G || typeof document === 'undefined' || typeof window === 'undefined') return;

  const STYLE_ID = 'orca-prism-style';
  const THEME_STYLE_ID = 'orca-prism-theme-vars';
  const BACKDROP_ID = 'orca-prism-backdrop';
  const CLICK_RIPPLE_ID = 'orca-prism-click-ripples';
  const RUNTIME_VERSION = '2.0.0';

  const DEFAULT_CONFIG = Object.freeze({
    theme: 'obsidian',
    themeSubthemes: Object.freeze({}),
    themeOverrides: Object.freeze({}),
    palette: 'obsidian',
    motionLevel: 'ultra',
    performanceMode: 'balanced',
    ambientIntensity: 1,
    accentTone: 'follow',
    homeRipple: true,
    prismRim: true,
    convAura: true,
    mascot: 'crab',
    smoothCaret: true,
    streamFade: true,
    glassmorphism: true,
    hideVideoWallpaper: true,
    contextVial: true,
    effortSlider: true,
    streamTelemetry: true,
    clickRipple: true,
    usageComponent: true,
    autoCheckUpdates: true,
    updateCheckIntervalHours: 6,
    updateRepo: 'Fishkiller111/orca-prism-suite',
    updateFeedUrl: '',
    includePrereleases: false,
    orcaExePath: '',
    autoBridgeColdLaunch: false,
    coldLaunchWindowSeconds: 15,
    autoSyncOrcaIcon: true,
    hiddenQuotaProviders: Object.freeze([]),
    wallpaper: 'daylight-blinds',
    globalFont: 'default',
  });

  const PRISM_BOX_SELECTORS = [
    '.native-chat-composer-card',
    '[role="dialog"]',
    '[data-worktree-card-active="true"]',
    '[data-worktree-card-active]:not([data-worktree-card-active="false"])',
    '[data-worktree-card-selected="true"]',
    '[data-worktree-card-selected]:not([data-worktree-card-selected="false"])',
    '[data-right-sidebar-panel-card]',
  ].join(', ');

  const ORCA_EDITOR_SELECTOR = [
    '.native-chat-composer-card [contenteditable="true"]',
    '[data-native-chat-composer-scope] [contenteditable="true"]',
    '[data-composer-field] [contenteditable="true"]',
  ].join(', ');

  const ORCA_RUNNING_SELECTOR = [
    '[data-native-chat-critical-action="stop"]',
    '[data-native-chat-loading-cue]',
    '[data-native-chat-turn-activity]',
    '[data-testid="input-cancel-button"]',
    '[data-testid="stop-button"]',
  ].join(', ');

  const ORCA_AWAITING_SELECTOR = [
    '[data-native-chat-question-card]',
    '[data-native-chat-approval-card]',
    '[data-native-chat-worker-approval]',
  ].join(', ');

  const HIGHLIGHT_NAMES = ['ag-stream-f0', 'ag-stream-f1', 'ag-stream-f2', 'ag-stream-f3', 'ag-stream-f4'];
  const VALID_INTERACTION_FX = new Set([
    'prism-refraction',
    'blood-moon',
    'forge-ember',
    'sakura-shimmer',
    'cyber-scan',
    'aurum-gild',
    'cyber-glitch',
    'paleblood-hunt',
    'chaos-warp-forge',
  ]);
  const DEFAULT_INTERACTION_FX = 'prism-refraction';
  const VALID_CLICK_EFFECTS = new Set(['default', 'blood-rune-slash', 'sandevistan-glitch', 'chaos-warp-rift']);
  const VALID_COMPOSER_FRAMES = new Set(['default', 'yharnam-altar', 'nightcity-hud', 'chaos-warp-altar']);

  const isFn = (v) => typeof v === 'function';
  const nowMs = () => (typeof performance !== 'undefined' && isFn(performance.now) ? performance.now() : Date.now());
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const safe = (fn) => {
    try {
      return fn();
    } catch {
      return undefined;
    }
  };

  const SUBTHEME_TOKEN_RE = /^[a-z0-9][a-z0-9-]{0,47}$/;
  const FORBIDDEN_PROTO_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
  const ALLOWED_ACCENT_OVERRIDE_KEYS = new Set([
    'accent',
    'accent2',
    'accentGlow',
    'accentBorder',
    'accentSoft',
    'rim',
    'glow',
  ]);
  const ALLOWED_TEXT_PALETTE_KEYS = new Set([
    'accent',
    'accentBright',
    'caret',
    'selectionBg',
    'selectionText',
    'placeholder',
    'activeTabText',
    'activeNavText',
    'badgeText',
  ]);
  const ALLOWED_GRADIENT_PALETTE_KEYS = new Set([
    'globalGradient',
    'textGradient',
    'borderGradient',
    'subtleBorderGradient',
    'quotaGradient',
    'effortGradient',
    'quadrantTL',
    'quadrantBL',
    'quadrantTR',
    'quadrantBR',
    'hoverWash',
    'beamBg',
  ]);
  const ALLOWED_BACKDROP_PALETTE_KEYS = new Set([
    'spectrumStops',
    'horizonStops',
    'rippleInk',
    'rippleWave',
    'backdropRadial',
  ]);
  const ALLOWED_CHAT_KEYS = new Set([
    'foreground',
    'foregroundStrong',
    'foregroundFaint',
    'boldForeground',
    'italicForeground',
    'link',
    'linkHover',
    'heading',
    'headingAccent',
    'userBg',
    'userBorder',
    'userBorderHover',
    'userTopRim',
    'userGlow',
    'userSpine',
    'cardBg',
    'cardBgHover',
    'cardBorder',
    'cardBorderHover',
    'cardTopRim',
    'codeBg',
    'codeBorder',
    'codeHeaderBg',
    'codeForeground',
    'inlineCodeBg',
    'inlineCodeBorder',
    'inlineCodeForeground',
    'blockquoteBg',
    'blockquoteBorder',
    'marker',
    'rail',
    'railActive',
    'tableHeaderBg',
    'tableBorder',
    'selectionBg',
    'selectionFg',
    'sheet',
    'focusRing',
    'textShadow',
  ]);

  function normalizeThemeSubthemes(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const out = {};
    for (const [k, v] of Object.entries(raw)) {
      if (FORBIDDEN_PROTO_KEYS.has(k) || typeof k !== 'string' || typeof v !== 'string') continue;
      const ck = k.trim();
      const cv = v.trim();
      if (FORBIDDEN_PROTO_KEYS.has(ck) || FORBIDDEN_PROTO_KEYS.has(cv)) continue;
      if (!SUBTHEME_TOKEN_RE.test(ck) || !SUBTHEME_TOKEN_RE.test(cv)) continue;
      out[ck] = cv;
    }
    return out;
  }

  function normalizeWallpaper(raw) {
    const s = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
    const canon = s === 'obsidian-facets' ? 'obsidian-caustics' : s === 'monolith-meridian' ? 'liquid-mica' : s;
    return ['off', 'obsidian-caustics', 'daylight-blinds', 'liquid-mica'].includes(canon) ? canon : 'daylight-blinds';
  }

  function normalizeGlobalFont(raw) {
    const s = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
    return ['default', 'source-han-sans', 'source-han-serif'].includes(s) ? s : 'default';
  }

  function normalizeConfig(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const theme = typeof src.theme === 'string' && src.theme.trim() ? src.theme.trim() : DEFAULT_CONFIG.theme;
    const themeSubthemes = normalizeThemeSubthemes(src.themeSubthemes);
    const themeOverrides = src.themeOverrides && typeof src.themeOverrides === 'object' && !Array.isArray(src.themeOverrides)
      ? src.themeOverrides
      : {};
    const palette = src.palette === 'warm' || src.palette === 'claude' ? 'warm' : 'obsidian';
    const motionLevel = ['off', 'subtle', 'standard', 'ultra'].includes(src.motionLevel)
      ? src.motionLevel
      : DEFAULT_CONFIG.motionLevel;
    const performanceMode = ['performance', 'eco', 'balanced', 'quality'].includes(src.performanceMode)
      ? src.performanceMode
      : DEFAULT_CONFIG.performanceMode;
    const ambientRaw = Number(src.ambientIntensity);
    const ambientIntensity = Number.isFinite(ambientRaw)
      ? clamp(ambientRaw > 1 ? ambientRaw / 100 : ambientRaw, 0, 1)
      : DEFAULT_CONFIG.ambientIntensity;
    const accentTone = ['follow', 'default', 'mono', 'cobalt', 'iris', 'amber'].includes(src.accentTone)
      ? src.accentTone
      : DEFAULT_CONFIG.accentTone;

    return {
      theme,
      themeSubthemes,
      themeOverrides,
      palette,
      motionLevel,
      performanceMode,
      ambientIntensity,
      accentTone,
      homeRipple: src.homeRipple !== false,
      prismRim: src.prismRim !== false,
      convAura: src.convAura !== false,
      mascot: src.mascot === false || src.mascot === 'off' ? 'off' : String(src.mascot || 'crab'),
      smoothCaret: src.smoothCaret !== false,
      streamFade: src.streamFade !== false,
      glassmorphism: src.glassmorphism !== false,
      hideVideoWallpaper: src.hideVideoWallpaper !== false,
      contextVial: src.contextVial !== false,
      effortSlider: src.effortSlider !== false,
      streamTelemetry: src.streamTelemetry !== false,
      clickRipple: src.clickRipple !== false,
      usageComponent: src.usageComponent !== false,
      autoCheckUpdates: src.autoCheckUpdates !== false,
      updateCheckIntervalHours: Number.isFinite(Number(src.updateCheckIntervalHours))
        ? clamp(Math.round(Number(src.updateCheckIntervalHours)), 1, 168)
        : DEFAULT_CONFIG.updateCheckIntervalHours,
      updateRepo:
        typeof src.updateRepo === 'string' && src.updateRepo.trim()
          ? src.updateRepo.trim()
          : DEFAULT_CONFIG.updateRepo,
      updateFeedUrl: typeof src.updateFeedUrl === 'string' ? src.updateFeedUrl.trim() : '',
      includePrereleases: src.includePrereleases === true,
      orcaExePath: typeof src.orcaExePath === 'string' ? src.orcaExePath.trim() : '',
      autoBridgeColdLaunch: src.autoBridgeColdLaunch === true,
      coldLaunchWindowSeconds:
        src.coldLaunchWindowSeconds !== undefined &&
        src.coldLaunchWindowSeconds !== null &&
        src.coldLaunchWindowSeconds !== '' &&
        Number.isFinite(Number(src.coldLaunchWindowSeconds))
          ? clamp(Math.round(Number(src.coldLaunchWindowSeconds)), 3, 60)
          : DEFAULT_CONFIG.coldLaunchWindowSeconds,
      autoSyncOrcaIcon: src.autoSyncOrcaIcon !== false,
      hiddenQuotaProviders: normalizeHiddenQuotaProviders(src.hiddenQuotaProviders),
      wallpaper: normalizeWallpaper(src.wallpaper),
      globalFont: normalizeGlobalFont(src.globalFont),
    };
  }

  function normalizeHiddenQuotaProviders(raw) {
    const tel = G.__orcaPrismStreamTelemetry;
    if (tel && typeof tel.normalizeHiddenQuotaProviders === 'function') {
      return tel.normalizeHiddenQuotaProviders(raw);
    }
    if (!Array.isArray(raw)) return [];
    const aliases = {
      anthropic: 'claude',
      'claude-gpt': 'claude',
      'claude-code': 'claude',
      'claude/gpt': 'claude',
      openai: 'codex',
      gpt: 'codex',
      google: 'gemini',
      'gemini-cli': 'gemini',
      agy: 'antigravity',
    };
    const out = [];
    const seen = new Set();
    for (const item of raw) {
      if (typeof item !== 'string') continue;
      const low = item.trim().toLowerCase();
      if (!low) continue;
      const tok = aliases[low] || low;
      if (!seen.has(tok)) {
        seen.add(tok);
        out.push(tok);
      }
    }
    return out;
  }

  function configsEqual(a, b) {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    if (Array.isArray(a)) {
      if (a.length !== b.length) return false;
      for (let i = 0; i < a.length; i += 1) {
        if (!configsEqual(a[i], b[i])) return false;
      }
      return true;
    }
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) return false;
    for (const k of keysA) {
      if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
      if (!configsEqual(a[k], b[k])) return false;
    }
    return true;
  }

  function isElementVisible(el) {
    if (!el || !el.isConnected) return false;
    if (el.hidden || el.getAttribute?.('aria-hidden') === 'true') return false;
    const st = el.style;
    if (st && (st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0')) return false;
    if (el.closest?.('[hidden], [aria-hidden="true"]')) return false;
    const r = el.getBoundingClientRect?.();
    return Boolean(r && r.width >= 20 && r.height >= 16);
  }

  function detectDarkTheme() {
    const de = document.documentElement;
    if (!de) return true;
    if (de.classList?.contains('dark')) return true;
    const scheme = de.getAttribute('data-native-chat-scheme') || de.getAttribute('data-theme');
    if (scheme === 'light') return false;
    if (scheme === 'dark') return true;
    try {
      const bg = getComputedStyle(document.body || de).backgroundColor;
      const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(bg || '');
      if (m) {
        const lum = 0.2126 * Number(m[1]) + 0.7152 * Number(m[2]) + 0.0722 * Number(m[3]);
        return lum < 145;
      }
    } catch {}
    return true;
  }

  function detectOrcaCamp() {
    const scope = document.querySelector('[data-native-chat-composer-scope], .native-chat-composer-card');
    const txt = String(scope?.textContent || '').toLowerCase();
    if (/\bclaude\b|sonnet|opus|haiku/.test(txt)) return 'claude';
    if (/\bgpt\b|codex|openai|\bo[134]\b/.test(txt)) return 'gpt';
    if (/deepseek/.test(txt)) return 'deepseek';
    return 'gemini';
  }

  function mountOrcaPrism(initialConfig, cssText, themePayload = null) {
    if (G.__orcaPrism && isFn(G.__orcaPrism.destroy)) {
      safe(() => G.__orcaPrism.destroy());
    }

    let config = normalizeConfig(initialConfig);
    let activeTheme = themePayload?.activeTheme && typeof themePayload.activeTheme === 'object' ? themePayload.activeTheme : null;
    let activeThemeCss = typeof themePayload?.themeCss === 'string' ? themePayload.themeCss : '';
    let themesMap = themePayload?.themesMap && typeof themePayload.themesMap === 'object' ? { ...themePayload.themesMap } : null;
    let motherThemesMap = themePayload?.motherThemesMap && typeof themePayload.motherThemesMap === 'object' ? { ...themePayload.motherThemesMap } : null;
    let subthemesByMother = themePayload?.subthemesByMother && typeof themePayload.subthemesByMother === 'object' ? { ...themePayload.subthemesByMother } : null;
    let themeCatalog = Array.isArray(themePayload?.catalog) ? themePayload.catalog.slice() : [];
    let themeCssById = themePayload?.themeCssById && typeof themePayload.themeCssById === 'object' ? { ...themePayload.themeCssById } : null;
    let currentCodeHash = typeof themePayload?.codeHash === 'string' ? themePayload.codeHash : null;
    let currentThemeHash = typeof themePayload?.themeHash === 'string' ? themePayload.themeHash : null;
    let wallpaperAssets = themePayload?.wallpaperAssets && typeof themePayload.wallpaperAssets === 'object' ? themePayload.wallpaperAssets : null;
    const appVersion =
      typeof themePayload?.appVersion === 'string' && themePayload.appVersion.trim()
        ? themePayload.appVersion.trim()
        : '1.7.1';
    const themesDirDisplay =
      typeof themePayload?.themesDirDisplay === 'string' && themePayload.themesDirDisplay.trim()
        ? themePayload.themesDirDisplay.trim()
        : '';
    function normalizeUpdateState(raw) {
      const s = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
      return {
        schemaVersion: 1,
        status: typeof s.status === 'string' && s.status ? s.status : 'idle',
        currentVersion:
          typeof s.currentVersion === 'string' && s.currentVersion.trim()
            ? s.currentVersion.trim()
            : appVersion,
        latestVersion:
          typeof s.latestVersion === 'string' && s.latestVersion.trim()
            ? s.latestVersion.trim()
            : null,
        hasUpdate: s.hasUpdate === true,
        notes: typeof s.notes === 'string' ? s.notes : '',
        releaseUrl: typeof s.releaseUrl === 'string' ? s.releaseUrl : '',
        publishedAt: typeof s.publishedAt === 'string' ? s.publishedAt : null,
        asset: s.asset && typeof s.asset === 'object' ? { ...s.asset } : null,
        checkedAt: typeof s.checkedAt === 'string' ? s.checkedAt : null,
        lastUpdatedAt: typeof s.lastUpdatedAt === 'string' ? s.lastUpdatedAt : null,
        progress: s.progress && typeof s.progress === 'object' ? { ...s.progress } : null,
        error: typeof s.error === 'string' && s.error ? s.error : null,
        autoCheckUpdates:
          s.autoCheckUpdates !== undefined ? s.autoCheckUpdates !== false : config.autoCheckUpdates !== false,
      };
    }
    let updateState = normalizeUpdateState(themePayload?.updateState);
    function normalizeIconSyncState(raw) {
      const s = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
      return {
        activeIconThemeId: typeof s.activeIconThemeId === 'string' && s.activeIconThemeId ? s.activeIconThemeId : null,
        autoSyncOrcaIcon:
          s.autoSyncOrcaIcon !== undefined ? s.autoSyncOrcaIcon !== false : config.autoSyncOrcaIcon !== false,
        customIconExists: Boolean(s.customIconExists),
        lastAppliedAt: typeof s.lastAppliedAt === 'string' ? s.lastAppliedAt : null,
        busy: Boolean(s.busy),
        error: typeof s.error === 'string' && s.error ? s.error : null,
        orcaAppIcon: typeof s.orcaAppIcon === 'string' && s.orcaAppIcon ? s.orcaAppIcon : null,
      };
    }
    let iconSyncState = normalizeIconSyncState(themePayload?.iconState);
    let destroyed = false;
    let guardedDepth = 0;
    let windowBlurred = false;

    const cleanups = [];
    const taggedPrismBoxes = new Set();

    const doc = document;
    const win = window;
    const html = doc.documentElement;

    const rmGuard = G.__agPrismReducedMotionGuard || null;
    const domBus = G.__agPrismDomBus || null;
    const rippleCore = G.__agCsRippleCore || null;
    const convAuraApi = G.__agPrismConvAura || null;
    const prismRimApi = G.__agPrismRimCanvas || null;
    const smoothCaretApi = G.__agPrismSmoothCaret || null;
    const motionEngine = G.__agMotionEngine || null;
    const dualRig = G.__agDualMascotRig || null;
    const mascotAdapter = G.__orcaPrismMascotAdapter || null;
    const composerAltarApi = G.__orcaPrismComposerAltar || null;
    const bloodChatTentaclesApi = G.__orcaPrismBloodChatTentacles || null;
    const bloodClickFxApi = G.__orcaPrismBloodClickFx || null;
    const cyberpunkHudApi = G.__orcaPrismCyberpunkHud || null;
    const cyberpunkClickFxApi = G.__orcaPrismCyberpunkClickFx || null;
    const chaosWarpAltarApi = G.__orcaPrismChaosWarpAltar || null;
    const chaosClickFxApi = G.__orcaPrismChaosClickFx || null;
    const vialCoreApi = G.__agVialCore || null;
    const effortVisualsApi = G.__agEffortVisuals || null;
    const streamTelemetryApi = G.__orcaPrismStreamTelemetry || null;
    const contextVialApi = G.__orcaPrismContextVial || null;
    const effortSliderApi = G.__orcaPrismEffortSlider || null;
    const usagePanelApi = G.__orcaPrismUsagePanel || null;
    const settingsThemesApi = G.__orcaPrismSettingsThemes || null;
    const iconPickerApi = G.__orcaPrismIconPicker || null;
    const buttonFxApi = G.__orcaPrismButtonFx || null;
    const wallpaperApi = G.__orcaPrismWallpaper || null;

    const setAttrIfChanged = (el, key, val) => {
      if (!el || !isFn(el.setAttribute)) return;
      if (val === null || val === undefined) {
        if (el.hasAttribute?.(key)) el.removeAttribute(key);
        return;
      }
      const str = String(val);
      if (el.getAttribute?.(key) !== str) el.setAttribute(key, str);
    };

    const runGuardedMut = (fn) => {
      guardedDepth += 1;
      try {
        return fn();
      } finally {
        guardedDepth -= 1;
      }
    };

    const isMotionReduced = () => {
      if (config.motionLevel === 'off') return true;
      if (rmGuard && isFn(rmGuard.isReducedMotion)) return Boolean(rmGuard.isReducedMotion(doc, win));
      try {
        return Boolean(win.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
      } catch {
        return false;
      }
    };

    const isDarkTheme = () => detectDarkTheme();

    const isCustomThemeActive = () =>
      Boolean(
        activeTheme &&
          (activeTheme.id !== 'obsidian' ||
            (config.themeOverrides && typeof config.themeOverrides === 'object' && Object.keys(config.themeOverrides).length > 0))
      );

    function resolveEffectiveMascotConfig() {
      if (config.mascot === 'off') return { mode: 'off' };
      if (activeTheme?.mascot && typeof activeTheme.mascot === 'object') {
        return activeTheme.mascot;
      }
      return { mode: 'pixel-rig', spec: config.mascot || 'crab', habitat: 'auto' };
    }

    function parseStops4Rgb(stops) {
      if (!rippleCore || !isFn(rippleCore.parseCssColorToRgb)) return null;
      if (!Array.isArray(stops) || stops.length < 4) return null;
      const out = [];
      for (let i = 0; i < 4; i++) {
        const rgb = rippleCore.parseCssColorToRgb(stops[i]);
        if (!rgb) return null;
        out.push(rgb);
      }
      return out;
    }

    function getCustomSpectrumRgb() {
      if (!isCustomThemeActive()) return null;
      if (config.accentTone && config.accentTone !== 'follow') return null;
      return parseStops4Rgb(activeTheme?.backdropPalette?.spectrumStops || activeTheme?.spectrum?.stops);
    }

    function getCustomHorizonRgb() {
      if (!isCustomThemeActive()) return null;
      if (config.accentTone && config.accentTone !== 'follow') return null;
      return parseStops4Rgb(activeTheme?.backdropPalette?.horizonStops || activeTheme?.spectrum?.horizon);
    }

    function getCustomRimStops() {
      if (!isCustomThemeActive()) return null;
      if (config.accentTone && config.accentTone !== 'follow') return null;
      const stops = activeTheme?.spectrum?.rimStops;
      return Array.isArray(stops) && stops.length >= 2 ? stops : null;
    }

    function resolveInteractionFx() {
      const fx = activeTheme?.interactionFx;
      return typeof fx === 'string' && VALID_INTERACTION_FX.has(fx) ? fx : DEFAULT_INTERACTION_FX;
    }

    function resolveClickEffect() {
      const ce = activeTheme?.clickEffect;
      return typeof ce === 'string' && VALID_CLICK_EFFECTS.has(ce) ? ce : 'default';
    }

    function resolveComposerFrame() {
      const cf = activeTheme?.composerFrame;
      return typeof cf === 'string' && VALID_COMPOSER_FRAMES.has(cf) ? cf : 'default';
    }

    function computeViewportMascotScale() {
      const vh = Number(win?.innerHeight) || Number(doc?.documentElement?.clientHeight) || 960;
      let paneH = vh;
      const chatRoot = doc?.querySelector?.('[data-native-chat-root]');
      if (chatRoot && isFn(chatRoot.getBoundingClientRect)) {
        const r = safe(() => chatRoot.getBoundingClientRect());
        if (r && r.height >= 200) paneH = Math.min(vh, r.height);
      }
      if (vh < 680 || paneH < 540) return 0.68;
      if (vh < 920 || paneH < 760) return 0.80;
      return 1;
    }

    function computeComposerClearance(effMascot, composerFrame) {
      const mascotObj = effMascot && typeof effMascot === 'object' ? effMascot : { mode: 'off' };
      const mode = String(mascotObj.mode || 'off');
      let frameTopOverhang = 0;
      if (composerFrame === 'chaos-warp-altar') frameTopOverhang = 20;
      else if (composerFrame === 'yharnam-altar') frameTopOverhang = 18;
      else if (composerFrame === 'nightcity-hud') frameTopOverhang = 14;

      let baseMascotTopOverhang = 0;
      if (mode === 'sprite-pack') {
        const rawList = Array.isArray(mascotObj.actors)
          ? mascotObj.actors
          : Array.isArray(mascotObj.species)
            ? mascotObj.species
            : [mascotObj];
        for (const actor of rawList) {
          if (!actor || typeof actor !== 'object') continue;
          const idle = actor.states?.idle && typeof actor.states.idle === 'object' ? actor.states.idle : null;
          const h = clamp(
            Number(idle?.height || idle?.displayHeight || actor.height || actor.displayHeight || actor.frameHeight || 48) || 48,
            16,
            96
          );
          const bobPad = actor.bobMode === 'levitate' || actor.id === 'great-one' ? 7 : 3;
          baseMascotTopOverhang = Math.max(baseMascotTopOverhang, Math.max(0, h - 3 + bobPad));
        }
        if (baseMascotTopOverhang === 0) baseMascotTopOverhang = 48;
      } else if (mode === 'pixel-custom') {
        const speciesList = Array.isArray(mascotObj.species) ? mascotObj.species : [];
        let maxTopFromBottom = 42;
        for (const sp of speciesList) {
          const rows = Array.isArray(sp?.frames?.idle?.[0]) ? sp.frames.idle[0] : [];
          if (!rows.length) continue;
          const px = clamp(Number(sp.px || 3) || 3, 1, 8);
          const gridH = rows.length * px;
          const oy = Math.max(2, 84 - gridH - 6);
          let topRow = rows.length - 1;
          for (let ry = 0; ry < rows.length; ry += 1) {
            const row = String(rows[ry] || '');
            let hasPx = false;
            for (let rx = 0; rx < row.length; rx += 1) {
              const ch = row[rx];
              if (ch !== '.' && ch !== ' ' && sp.palette?.[ch]) {
                hasPx = true;
                break;
              }
            }
            if (hasPx) {
              topRow = ry;
              break;
            }
          }
          const topFromBottom = Math.max(12, 84 - (oy + topRow * px));
          if (topFromBottom > maxTopFromBottom) maxTopFromBottom = topFromBottom;
        }
        baseMascotTopOverhang = Math.max(40, maxTopFromBottom - 9 + 5);
      } else if (mode !== 'off') {
        // Tier L1 pixel-rig (crab/cat + habitat props + bounce)
        baseMascotTopOverhang = 48;
      }

      const mascotScale = baseMascotTopOverhang > 0 ? computeViewportMascotScale() : 1;
      const mascotTopOverhang = baseMascotTopOverhang > 0 ? Math.ceil(baseMascotTopOverhang * mascotScale) : 0;
      const safeTopOverhang = Math.round(Math.max(mascotTopOverhang, frameTopOverhang));
      if (safeTopOverhang <= 0) {
        return {
          active: false,
          clearancePx: 8,
          transcriptBottomPad: 0,
          safeTopOverhang: 0,
          frameTopOverhang: 0,
          mascotTopOverhang: 0,
          baseMascotTopOverhang: 0,
          mascotScale: 1,
        };
      }
      // Pillar 1: razor-tight dock bezel clearance (10..20px, NEVER steals 86px from scroll viewport!)
      const clearancePx = frameTopOverhang > 0 ? frameTopOverhang : 10;
      // Pillar 2: place scaled mascot + breathing room INSIDE scrollable .native-chat-transcript-inset padding-bottom
      // Total bottom clearance above comp.top when scrolled to bottom = clearancePx + 32px(native) + transcriptBottomPad = safeTopOverhang + 20px
      const transcriptBottomPad = Math.max(14, Math.ceil(safeTopOverhang - clearancePx - 12));
      return {
        active: true,
        clearancePx,
        transcriptBottomPad,
        safeTopOverhang,
        frameTopOverhang,
        mascotTopOverhang,
        baseMascotTopOverhang: Math.round(baseMascotTopOverhang),
        mascotScale,
      };
    }

    function applyRootAttributes() {
      if (!html) return;
      const effMascot = resolveEffectiveMascotConfig();
      const composerFrame = resolveComposerFrame();
      const clearance = computeComposerClearance(effMascot, composerFrame);
      runGuardedMut(() => {
        const themeId = activeTheme?.id || config.theme || 'obsidian';
        const subthemeId = activeTheme?.activeSubthemeId || null;
        const interactionFx = resolveInteractionFx();
        const clickEffect = resolveClickEffect();
        const frameVariant = composerFrame !== 'default' ? (activeTheme?.composerFrameVariant || subthemeId || null) : null;
        const bp = activeTheme?.buttonPalette && typeof activeTheme.buttonPalette === 'object' ? activeTheme.buttonPalette : null;
        const hasBtnPal = Boolean(bp && Object.keys(bp).length > 0);
        const tp = activeTheme?.textPalette && typeof activeTheme.textPalette === 'object' ? activeTheme.textPalette : null;
        const hasTextPal = Boolean(tp && Object.keys(tp).length > 0);
        const gp = activeTheme?.gradientPalette && typeof activeTheme.gradientPalette === 'object' ? activeTheme.gradientPalette : null;
        const hasGradPal = Boolean(gp && Object.keys(gp).length > 0);
        setAttrIfChanged(html, 'data-orca-prism', 'on');
        setAttrIfChanged(html, 'data-orca-theme', themeId);
        setAttrIfChanged(html, 'data-orca-prism-theme', themeId);
        setAttrIfChanged(html, 'data-orca-prism-subtheme', subthemeId);
        setAttrIfChanged(html, 'data-orca-prism-fx', interactionFx);
        setAttrIfChanged(html, 'data-orca-prism-click-fx', clickEffect);
        setAttrIfChanged(html, 'data-orca-prism-composer-frame', composerFrame);
        setAttrIfChanged(html, 'data-orca-prism-frame', composerFrame);
        setAttrIfChanged(html, 'data-orca-prism-frame-variant', frameVariant);
        setAttrIfChanged(html, 'data-orca-sub-btn', hasBtnPal ? '1' : null);
        setAttrIfChanged(html, 'data-orca-sub-btn-bg', bp?.bg ? '1' : null);
        setAttrIfChanged(html, 'data-orca-sub-btn-border', bp?.border ? '1' : null);
        setAttrIfChanged(html, 'data-orca-sub-btn-text', bp?.text ? '1' : null);
        setAttrIfChanged(html, 'data-orca-sub-text', hasTextPal ? '1' : null);
        setAttrIfChanged(html, 'data-orca-sub-gradient', hasGradPal ? '1' : null);
        setAttrIfChanged(html, 'data-orca-prism-glass', config.glassmorphism ? 'on' : 'off');
        setAttrIfChanged(
          html,
          'data-orca-prism-hide-video',
          config.homeRipple && config.hideVideoWallpaper ? '1' : '0'
        );
        setAttrIfChanged(html, 'data-ag-cs-style', '1');
        setAttrIfChanged(html, 'data-ag-cs-palette', config.palette);
        setAttrIfChanged(html, 'data-ag-cs-theme', isDarkTheme() ? 'dark' : 'light');
        setAttrIfChanged(html, 'data-ag-cs-motion', config.motionLevel);
        setAttrIfChanged(html, 'data-ag-cs-perf-mode', config.performanceMode);
        setAttrIfChanged(html, 'data-ag-cs-ambient', String(config.ambientIntensity));
        setAttrIfChanged(html, 'data-ag-cs-accent', config.accentTone);
        setAttrIfChanged(html, 'data-ag-cs-win-blur', windowBlurred ? '1' : '0');
        setAttrIfChanged(html, 'data-ag-cs-has-crab', effMascot.mode !== 'off' ? '1' : '0');
        setAttrIfChanged(html, 'data-orca-composer-clearance', clearance.active ? 'on' : null);
        setAttrIfChanged(html, 'data-orca-prism-wallpaper', normalizeWallpaper(config.wallpaper));
        if (html.style) {
          if (clearance.active) {
            html.style.setProperty('--orca-composer-top-clearance', `${clearance.clearancePx}px`);
            html.style.setProperty('--orca-transcript-bottom-pad', `${clearance.transcriptBottomPad}px`);
            html.style.setProperty('--orca-composer-safe-top-overhang', `${clearance.safeTopOverhang}px`);
            html.style.setProperty('--orca-composer-frame-top-overhang', `${clearance.frameTopOverhang}px`);
            html.style.setProperty('--orca-mascot-scale', String(clearance.mascotScale));
          } else {
            html.style.removeProperty('--orca-composer-top-clearance');
            html.style.removeProperty('--orca-transcript-bottom-pad');
            html.style.removeProperty('--orca-composer-safe-top-overhang');
            html.style.removeProperty('--orca-composer-frame-top-overhang');
            html.style.removeProperty('--orca-mascot-scale');
          }
        }
        if (domBus?.applyPerformanceMode) {
          safe(() => domBus.applyPerformanceMode(config.performanceMode, doc, win));
        }
      });
    }

    // 1. Inject Stylesheet + Active Theme Variables Layer
    let styleEl = doc.getElementById(STYLE_ID);
    if (!styleEl) {
      styleEl = doc.createElement('style');
      styleEl.id = STYLE_ID;
      styleEl.setAttribute('data-orca-prism-owned', '1');
      (doc.head || html).appendChild(styleEl);
    }
    styleEl.textContent = String(cssText || '');

    let themeStyleEl = doc.getElementById(THEME_STYLE_ID);
    if (!themeStyleEl) {
      themeStyleEl = doc.createElement('style');
      themeStyleEl.id = THEME_STYLE_ID;
      themeStyleEl.setAttribute('data-orca-prism-owned', '1');
      if (styleEl.parentNode) {
        styleEl.parentNode.insertBefore(themeStyleEl, styleEl.nextSibling);
      } else {
        (doc.head || html).appendChild(themeStyleEl);
      }
    }
    themeStyleEl.textContent = String(activeThemeCss || '');
    applyRootAttributes();

    // Runtime telemetry state
    const runtimeState = {
      version: RUNTIME_VERSION,
      appVersion,
      mountedAt: Date.now(),
      activeThemeId: activeTheme?.id || config.theme || 'obsidian',
      activeSubthemeId: activeTheme?.activeSubthemeId || null,
      activeSubthemeName: activeTheme?.activeSubthemeName || null,
      availableSubthemes: Array.isArray(activeTheme?.subthemes) ? activeTheme.subthemes.slice() : [],
      interactionFx: resolveInteractionFx(),
      clickEffect: resolveClickEffect(),
      composerFrame: resolveComposerFrame(),
      composerClearance: computeComposerClearance(resolveEffectiveMascotConfig(), resolveComposerFrame()),
      mascotAutoYield: { active: false, yieldedCount: 0, totalActors: 0, yieldedIds: [] },
      composerAltar: null,
      bloodChatTentacles: null,
      bloodClickFx: null,
      cyberpunkHud: null,
      cyberpunkClickFx: null,
      chaosWarpAltar: null,
      chaosClickFx: null,
      buttonFxActive: false,
      mascotMode: 'off',
      webgl2Ripple: false,
      rippleMode: 'none',
      horizonMode: 'none',
      streaming: false,
      awaitingDecision: false,
      mascotMounted: false,
      mascotHostFound: false,
      mascotDebug: null,
      prismBoxCount: 0,
      caretActive: false,
      streamFadeActive: false,
      microInteractionsBound: false,
      clickRipplesBound: false,
      lastClickRippleAt: 0,
      wavesActive: false,
      streamTelemetry: null,
      contextVial: null,
      effortSlider: null,
      usagePanel: null,
      settingsThemes: null,
      iconPicker: null,
      wallpaper: null,
      iconState: { ...iconSyncState },
      updateState,
    };

    // 2. Orca Activity / Streaming Detection
    function readOrcaStatus() {
      let running = Boolean(doc.querySelector('[data-native-chat-root][data-native-chat-working="true"]'));
      if (!running) {
        for (const el of doc.querySelectorAll(ORCA_RUNNING_SELECTOR)) {
          if (isElementVisible(el)) {
            running = true;
            break;
          }
        }
      }
      let awaiting = false;
      for (const el of doc.querySelectorAll(ORCA_AWAITING_SELECTOR)) {
        if (isElementVisible(el)) {
          awaiting = true;
          break;
        }
      }
      runtimeState.streaming = running;
      runtimeState.awaitingDecision = awaiting;
      return { running, awaiting };
    }

    // 3. Fullscreen WebGL2 ASCII Ripple Matrix + Horizon Aurora
    let backdropCtl = null;
    let wallpaperCtl = null;

    function createBackdropController() {
      if (!rippleCore || (!config.homeRipple && !config.convAura)) return null;

      const host = doc.createElement('div');
      host.id = BACKDROP_ID;
      host.setAttribute('aria-hidden', 'true');
      host.setAttribute('data-orca-prism-owned', '1');

      const horizonCanvas = doc.createElement('canvas');
      horizonCanvas.className = 'ag-cs-brand-glow orca-prism-horizon-canvas';
      horizonCanvas.setAttribute('aria-hidden', 'true');

      const rippleCanvas = doc.createElement('canvas');
      rippleCanvas.className = 'ag-cs-ripple-canvas orca-prism-ripple-canvas';
      rippleCanvas.setAttribute('aria-hidden', 'true');

      if (config.convAura || config.homeRipple) host.appendChild(horizonCanvas);
      if (config.homeRipple) host.appendChild(rippleCanvas);

      const mountTarget = doc.body || html;
      mountTarget.insertBefore(host, mountTarget.firstChild);

      const { cellWidth: CW, cellHeight: CH } = rippleCore.RIPPLE;
      let width = 0;
      let height = 0;
      let dpr = 1;
      let waves = null;
      let field = null;
      let glow = null;
      let rafId = 0;
      let sleepTimer = 0;
      let lastDrawAt = 0;
      let prevTime = nowMs();
      let animTime = prevTime;
      let drawnOnce = false;
      let forceFrame = true;
      let sleeping = false;

      let auraPhase = 'idle';
      let auraPhaseAt = prevTime;
      let wasRunning = false;
      const opticsBuf = {};

      const pointerAura = { x: 0, y: 0, radius: 240, strength: 0, active: false };
      let lastPointerAt = 0;
      let lastX = null;
      let lastY = null;
      let moveCarry = 0;

      const isPaused = () => destroyed || doc.hidden || windowBlurred;

      function samplePaletteTokens() {
        const dark = isDarkTheme();
        const cs = safe(() => getComputedStyle(html));
        const ink = rippleCore.parseCssColorToRgb(cs?.getPropertyValue('--ag-cs-ripple-ink')) || (dark ? [146, 148, 156] : [85, 102, 130]);
        const wave = rippleCore.parseCssColorToRgb(cs?.getPropertyValue('--ag-cs-ripple-wave')) || (dark ? [214, 218, 228] : [37, 99, 235]);
        return {
          dark,
          ink,
          wave,
          fontFamily: cs?.getPropertyValue('--font-mono')?.trim() || 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
        };
      }

      let tokens = samplePaletteTokens();

      function resolveSpectrumCode() {
        if (config.accentTone && config.accentTone !== 'follow') return config.accentTone;
        return config.palette === 'warm' ? 'warm' : 'default';
      }

      function layout() {
        if (destroyed || doc.hidden) return;
        const nextW = Math.max(320, Math.round(win.innerWidth || html.clientWidth || 1280));
        const nextH = Math.max(240, Math.round(win.innerHeight || html.clientHeight || 800));
        const maxDpr = config.performanceMode === 'performance' ? 1 : config.performanceMode === 'quality' ? 2 : 1.5;
        const nextDpr = Math.min(win.devicePixelRatio || 1, maxDpr);

        if (nextW === width && nextH === height && nextDpr === dpr && field && glow) return;
        width = nextW;
        height = nextH;
        dpr = nextDpr;

        if (config.convAura || config.homeRipple) {
          if (!glow) {
            glow = rippleCore.mountBrandHorizonGlow(horizonCanvas, {
              width,
              height,
              dpr: Math.max(0.5, Math.min(1.25, dpr * 0.7)),
            });
            if (glow?.mode === 'none') {
              safe(() => glow.dispose?.());
              glow = rippleCore.mountBrandHorizonGlow(horizonCanvas, {
                prefer2D: true,
                width,
                height,
                dpr: 0.7,
              });
            }
          }
          glow?.resize?.(width, height, Math.max(0.5, Math.min(1.25, dpr * 0.7)));
          runtimeState.horizonMode = glow?.mode || 'none';
        }

        if (config.homeRipple) {
          const cols = Math.ceil(width / CW);
          const rows = Math.ceil(height / CH);
          const pw = Math.round(cols * CW * dpr);
          const ph = Math.round(rows * CH * dpr);
          rippleCanvas.width = pw;
          rippleCanvas.height = ph;
          rippleCanvas.style.width = `${cols * CW}px`;
          rippleCanvas.style.height = `${rows * CH}px`;
          waves = rippleCore.createWaveField(cols, rows);
          if (field && field.mode !== 'none' && isFn(field.resize)) {
            field.resize(cols, rows, waves, dpr);
          } else {
            safe(() => field?.dispose?.());
            field = rippleCore.createGlyphField(rippleCanvas, cols, rows, waves, {});
            if (!field || field.mode === 'none') {
              safe(() => field?.dispose?.());
              field = rippleCore.createGlyphField(rippleCanvas, cols, rows, waves, { prefer2D: true });
            }
          }
          runtimeState.rippleMode = field?.mode || 'none';
          runtimeState.webgl2Ripple = field?.mode === 'webgl2' || field?.mode === 'worker-webgl2';
        }

        tokens = samplePaletteTokens();
        forceFrame = true;
      }

      function updateAuraPhase(now) {
        const { running, awaiting } = readOrcaStatus();
        if (awaiting) {
          if (auraPhase !== 'awaiting-decision') {
            auraPhase = 'awaiting-decision';
            auraPhaseAt = now;
          }
          wasRunning = running;
        } else if (running && !wasRunning) {
          wasRunning = true;
          auraPhase = 'start';
          auraPhaseAt = now;
        } else if (!running && wasRunning) {
          wasRunning = false;
          auraPhase = 'complete';
          auraPhaseAt = now;
        } else if (auraPhase === 'start' && now - auraPhaseAt >= 1150) {
          auraPhase = wasRunning ? 'running' : 'idle';
          auraPhaseAt = now;
        } else if (auraPhase === 'complete' && now - auraPhaseAt >= 1400) {
          auraPhase = 'idle';
          auraPhaseAt = now;
        } else if (auraPhase === 'awaiting-decision' && !awaiting) {
          auraPhase = running ? 'running' : 'idle';
          auraPhaseAt = now;
        }
        setAttrIfChanged(host, 'data-aura-phase', auraPhase);
        return auraPhase;
      }

      function enterSleep() {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        if (sleepTimer) {
          clearTimeout(sleepTimer);
          sleepTimer = 0;
        }
        sleeping = true;
        setAttrIfChanged(host, 'data-ripple-sleep', '1');
      }

      function wake(immediate = false) {
        if (destroyed) return;
        if (isPaused()) {
          if (!drawnOnce) drawFrame(nowMs());
          enterSleep();
          return;
        }
        if (sleeping) {
          sleeping = false;
          prevTime = nowMs();
          setAttrIfChanged(host, 'data-ripple-sleep', null);
        }
        if (immediate) {
          if (rafId) {
            cancelAnimationFrame(rafId);
            rafId = 0;
          }
          forceFrame = true;
          drawFrame(nowMs());
          return;
        }
        if (!rafId) {
          rafId = requestAnimationFrame(drawFrame);
        }
      }

      function drawFrame(now) {
        rafId = 0;
        if (destroyed) return;
        const ts = typeof now === 'number' && Number.isFinite(now) ? now : nowMs();
        const reduced = isMotionReduced();
        const paused = isPaused();

        const activeMotion = Boolean(
          waves?.active?.() ||
            (pointerAura.active && ts - lastPointerAt < 1200) ||
            auraPhase === 'start' ||
            auraPhase === 'running' ||
            auraPhase === 'complete' ||
            auraPhase === 'awaiting-decision'
        );

        const minGap =
          config.performanceMode === 'performance'
            ? 16.6
            : activeMotion
            ? 16
            : 45;

        if (!forceFrame && drawnOnce && !reduced && !paused && ts - lastDrawAt < minGap) {
          rafId = requestAnimationFrame(drawFrame);
          return;
        }

        const dt = reduced || paused ? 0 : clamp(ts - prevTime, 0, 50);
        prevTime = ts;
        animTime += dt;
        lastDrawAt = ts;

        const phase = updateAuraPhase(ts);
        const dark = tokens.dark;
        const amb = config.ambientIntensity;
        const spec = resolveSpectrumCode();

        // Fade pointer aura smoothly after cursor rests
        if (pointerAura.active && lastPointerAt > 0) {
          const age = ts - lastPointerAt;
          if (age >= 1200) {
            pointerAura.active = false;
            pointerAura.strength = 0;
          } else {
            const u = age <= 750 ? 1 : (1200 - age) / 450;
            pointerAura.strength = amb * (u * u * (3 - 2 * u));
          }
        }

        if (waves) {
          waves.advance(reduced || paused ? 0 : dt / 1000, 12);
        }

        // Paint Horizon Aurora
        if (glow && glow.mode !== 'none' && width > 0 && height > 0) {
          let strength = 0.72;
          let reach = 0.44;
          let prism = 0.24;
          let surge = 0;
          let speed = 0.85;
          let semantic = 'none';

          if (config.convAura && convAuraApi?.computeConvAuraOptics) {
            const opt = convAuraApi.computeConvAuraOptics(phase, auraPhaseAt, ts, dark, wasRunning, opticsBuf, 'vivid');
            strength = clamp(Math.max(0.58, opt.strength * 1.1), 0, 1);
            reach = phase === 'running' || phase === 'start' ? clamp(Math.max(0.54, opt.reach * 0.78), 0.28, 0.82) : clamp(Math.max(0.42, opt.reach * 0.62), 0.24, 0.68);
            prism = opt.prism;
            surge = opt.surge;
            speed = opt.speed;
            semantic = opt.semantic || 'none';
          }

          glow.draw(animTime, {
            dark,
            still: reduced || paused,
            strength,
            reach,
            prism,
            surge,
            speed,
            semantic,
            ambientIntensity: amb,
            spectrum: spec,
            customHorizon: getCustomHorizonRgb(),
          });
        }

        // Paint Interactive ASCII Ripple Field
        if (field && field.mode !== 'none' && width > 0 && height > 0) {
          field.draw(
            animTime,
            {
              ink: tokens.ink,
              wave: tokens.wave,
              dark,
              fontFamily: tokens.fontFamily,
              ambientIntensity: amb,
              prismStrength: amb * (spec === 'mono' ? 0.48 : 1),
              spectrum: spec,
              customSpectrum: getCustomSpectrumRgb(),
              alphaScale: 0.92,
              nebulaLiftScale: phase === 'running' || phase === 'start' ? 1.15 : 0.88,
              auraLiftScale: 0.95,
              aura: pointerAura,
              auraPhase: animTime * 0.00055,
            },
            reduced || paused
          );
        }

        drawnOnce = true;
        forceFrame = false;

        if (reduced || paused) {
          enterSleep();
          return;
        }

        const stillMoving = Boolean(
          waves?.active?.() ||
            pointerAura.active ||
            phase === 'start' ||
            phase === 'running' ||
            phase === 'complete' ||
            phase === 'awaiting-decision' ||
            field?.busy?.()
        );

        if (stillMoving) {
          rafId = requestAnimationFrame(drawFrame);
        } else if (config.motionLevel === 'ultra' || config.motionLevel === 'standard') {
          // Gentle low-frequency ambient nebula breath (approx 16fps) while focused
          sleepTimer = setTimeout(() => {
            sleepTimer = 0;
            if (!destroyed && !isPaused() && !isMotionReduced()) {
              rafId = requestAnimationFrame(drawFrame);
            }
          }, 64);
        } else {
          enterSleep();
        }
      }

      let lastMoveThrottle = 0;
      const onPointerMove = (ev) => {
        if (destroyed || isPaused() || isMotionReduced() || !waves) return;
        const ts = nowMs();
        if (ts - lastMoveThrottle < 16) return;
        lastMoveThrottle = ts;
        const x = Number(ev.clientX);
        const y = Number(ev.clientY);
        if (!Number.isFinite(x) || !Number.isFinite(y)) return;

        if (lastX !== null && lastY !== null) {
          const dist = Math.hypot(x - lastX, y - lastY);
          const dtSec = Math.max(0.008, (ts - (lastPointerAt || ts - 16)) / 1000);
          const spd = dist / dtSec;
          if (spd >= 220) {
            moveCarry += dist;
            if (moveCarry >= 42) {
              moveCarry = Math.min(20, moveCarry - 42);
              waves.skimmer?.(Math.floor(x / CW), Math.floor(y / CH), clamp((spd - 220) / 1800, 0.08, 1));
            }
          } else {
            moveCarry *= 0.85;
          }
        }
        lastX = x;
        lastY = y;
        lastPointerAt = ts;
        pointerAura.x = x;
        pointerAura.y = y;
        pointerAura.active = true;
        pointerAura.strength = config.ambientIntensity;
        wake(false);
      };

      const onPointerDown = (ev) => {
        if (destroyed || ev.button !== 0 || isPaused() || isMotionReduced() || !waves) return;
        const x = Number(ev.clientX);
        const y = Number(ev.clientY);
        if (!Number.isFinite(x) || !Number.isFinite(y)) return;
        const col = Math.floor(x / CW);
        const row = Math.floor(y / CH);
        // Primary crest + secondary harmonic echo for visible ASCII matrix shockwave
        waves.disturb(col, row, {
          radiusScale: 1.55,
          amplitudeScale: 1.85,
          frequency: 7.4,
          duration: 0.45,
        });
        waves.disturb(col, row, {
          delay: 0.065,
          radiusScale: 2.05,
          amplitudeScale: 1.05,
          frequency: 6.2,
          duration: 0.48,
        });
        runtimeState.wavesActive = Boolean(waves.active?.());
        field?.invalidate?.();
        lastPointerAt = nowMs();
        pointerAura.x = x;
        pointerAura.y = y;
        pointerAura.active = true;
        pointerAura.strength = config.ambientIntensity;
        wake(true);
      };

      let lastKeyPulseAt = 0;
      const onKeyDown = (ev) => {
        if (destroyed || isPaused() || isMotionReduced() || !waves) return;
        if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
        const ts = nowMs();
        if (ts - lastKeyPulseAt < 90) return;
        lastKeyPulseAt = ts;
        const composer = doc.querySelector('.native-chat-composer-card');
        const r = composer?.getBoundingClientRect?.();
        const cx = r && r.width > 0 ? r.left + r.width * (0.2 + Math.random() * 0.6) : width * 0.5;
        const cy = r && r.height > 0 ? r.top + r.height * 0.5 : height * 0.82;
        waves.skimmer?.(Math.floor(cx / CW), Math.floor(cy / CH), 0.35);
        wake(false);
      };

      const onResize = () => {
        layout();
        wake(true);
      };

      const onVis = () => {
        if (doc.hidden) enterSleep();
        else {
          layout();
          wake(true);
        }
      };

      win.addEventListener('pointermove', onPointerMove, { passive: true, capture: true });
      win.addEventListener('pointerdown', onPointerDown, { passive: true, capture: true });
      win.addEventListener('keydown', onKeyDown, { passive: true, capture: true });
      win.addEventListener('resize', onResize, { passive: true });
      doc.addEventListener('visibilitychange', onVis);

      layout();
      wake(true);

      return {
        refreshTheme() {
          tokens = samplePaletteTokens();
          field?.invalidate?.();
          glow?.invalidate?.();
          wake(true);
        },
        syncStatus() {
          const prev = auraPhase;
          const next = updateAuraPhase(nowMs());
          runtimeState.wavesActive = Boolean(waves?.active?.());
          if (next !== prev) wake(true);
        },
        isWavesActive() {
          return Boolean(waves?.active?.());
        },
        pause() {
          enterSleep();
        },
        resume() {
          layout();
          wake(true);
        },
        dispose() {
          enterSleep();
          win.removeEventListener('pointermove', onPointerMove, { capture: true });
          win.removeEventListener('pointerdown', onPointerDown, { capture: true });
          win.removeEventListener('keydown', onKeyDown, { capture: true });
          win.removeEventListener('resize', onResize);
          doc.removeEventListener('visibilitychange', onVis);
          safe(() => field?.dispose?.());
          safe(() => glow?.dispose?.());
          host.remove();
          runtimeState.webgl2Ripple = false;
          runtimeState.rippleMode = 'none';
          runtimeState.horizonMode = 'none';
        },
      };
    }

    // 4. Unified 3-Tier Mascots on Active Visible Composer Card
    let mascotStageEl = null;
    let mascotHostEl = null;
    let mascotCtl = null;
    let mountedMascotSig = '';

    function findPrimaryComposerCard() {
      const cards = Array.from(doc.querySelectorAll('.native-chat-composer-card'));
      if (!cards.length) return null;
      const ae = doc.activeElement;
      if (ae) {
        const focusedCard = ae.closest?.('.native-chat-composer-card');
        if (focusedCard && isElementVisible(focusedCard)) return focusedCard;
      }
      const visible = cards.filter(isElementVisible);
      if (!visible.length) return null;
      // Prefer the widest / bottom-most active composer card
      visible.sort((a, b) => {
        const ra = a.getBoundingClientRect();
        const rb = b.getBoundingClientRect();
        return rb.width * rb.height - ra.width * ra.height;
      });
      return visible[0];
    }

    function unmountMascot() {
      if (mascotCtl) {
        safe(() => mascotCtl.dispose?.());
        mascotCtl = null;
      }
      if (mascotStageEl) {
        mascotStageEl.remove();
        mascotStageEl = null;
      }
      // Clean any stray stages
      doc.querySelectorAll('.ag-cs-crab.ag-cs-dual-stage[data-orca-prism-owned="1"]').forEach((n) => n.remove());
      mascotHostEl = null;
      mountedMascotSig = '';
      runtimeState.mascotMounted = false;
      runtimeState.mascotMode = 'off';
    }

    function syncMascot(forceRemount = false) {
      const effMascot = resolveEffectiveMascotConfig();
      if (destroyed || effMascot.mode === 'off' || (!mascotAdapter && !dualRig)) {
        unmountMascot();
        return;
      }
      const targetCard = findPrimaryComposerCard();
      runtimeState.mascotHostFound = Boolean(targetCard);
      if (!targetCard) {
        unmountMascot();
        return;
      }

      const { running } = readOrcaStatus();
      const camp = detectOrcaCamp();
      const subId = activeTheme?.activeSubthemeId || '';
      const actorSig = Array.isArray(effMascot.actors)
        ? effMascot.actors.map((a) => a?.id || '').join(',')
        : Array.isArray(effMascot.species)
          ? effMascot.species.map((s) => s?.id || '').join(',')
          : '';
      const nextSig = effMascot.mode === 'pixel-rig'
        ? `pixel-rig:${subId}:${effMascot.spec || config.mascot || 'crab'}`
        : `${effMascot.mode}:${activeTheme?.id || 'custom'}:${subId}:${actorSig}`;

      const canUpdateInPlace =
        mascotCtl &&
        mascotHostEl === targetCard &&
        mascotStageEl?.isConnected &&
        mountedMascotSig === nextSig &&
        (!forceRemount || effMascot.mode === 'pixel-rig');

      if (canUpdateInPlace) {
        const stateUpdate = {
          camp,
          streaming: running,
          reducedMotion: isMotionReduced(),
        };
        if (effMascot.mode === 'pixel-rig') {
          stateUpdate.mascot = effMascot.spec || config.mascot || 'crab';
          stateUpdate.paletteOverrides = effMascot.paletteOverrides || null;
          stateUpdate.habitat = effMascot.habitat || 'auto';
        }
        safe(() => mascotCtl.setState(stateUpdate));
        return;
      }

      unmountMascot();

      runGuardedMut(() => {
        const stage = doc.createElement('div');
        stage.className = 'ag-cs-crab ag-cs-dual-stage';
        stage.setAttribute('data-orca-prism-owned', '1');
        stage.setAttribute('data-ready', '1');
        stage.setAttribute('aria-hidden', 'true');
        targetCard.appendChild(stage);

        mascotStageEl = stage;
        mascotHostEl = targetCard;
        mountedMascotSig = nextSig;

        if (mascotAdapter && isFn(mascotAdapter.mountMascotStage)) {
          mascotCtl = mascotAdapter.mountMascotStage(stage, effMascot, {
            dualRig,
            doc,
            win,
            camp,
            streaming: running,
            reducedMotion: isMotionReduced(),
          });
        } else if (dualRig && effMascot.mode === 'pixel-rig') {
          mascotCtl = dualRig.mountDualMascotStage(stage, {
            mascot: effMascot.spec || config.mascot || 'crab',
            camp,
            streaming: running,
            reducedMotion: isMotionReduced(),
            paletteOverrides: effMascot.paletteOverrides || null,
            habitat: effMascot.habitat || 'auto',
          });
        }

        runtimeState.mascotMounted = Boolean(mascotCtl);
        runtimeState.mascotMode = mascotCtl?.mode || (mascotCtl ? 'pixel-rig' : 'off');
      });
      safe(() => mascotAutoYieldCtl?.sync?.(true));
    }

    // 4b. Smart Per-Actor Mascot Auto-Yield Controller (zero idle CPU, strictly geometry-driven)
    let mascotAutoYieldCtl = null;
    function createMascotAutoYieldController() {
      let boundScroller = null;
      let boundRoot = null;
      let boundDock = null;
      let resizeObs = null;
      let pendingRaf = 0;
      let yieldState = { active: true, yieldedCount: 0, totalActors: 0, yieldedIds: [] };

      const isVisibleBox = (el, minW = 8, minH = 8, allowAncestorAriaHidden = false) => {
        if (!el || !el.isConnected) return false;
        if (el.hidden || el.hasAttribute?.('inert')) return false;
        if (!allowAncestorAriaHidden && el.getAttribute?.('aria-hidden') === 'true') return false;
        const st = el.style;
        if (st && (st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0')) return false;
        if (!allowAncestorAriaHidden && el.closest?.('[hidden], [aria-hidden="true"]')) return false;
        if (allowAncestorAriaHidden && el.closest?.('[hidden]')) return false;
        const cs = safe(() => win.getComputedStyle?.(el));
        if (cs) {
          if (cs.display === 'none' || cs.visibility === 'hidden') return false;
          const op = parseFloat(cs.opacity);
          if (Number.isFinite(op) && op <= 0.02) return false;
        }
        const r = safe(() => el.getBoundingClientRect?.());
        if (!r || !Number.isFinite(r.width) || !Number.isFinite(r.height)) return false;
        return r.width >= minW && r.height >= minH;
      };

      const rectsOverlap = (a, b, padX = 4, padY = 4) =>
        a.left < b.right + padX &&
        a.right > b.left - padX &&
        a.top < b.bottom + padY &&
        a.bottom > b.top - padY;

      const measureActorVisualRect = (actorEl) => {
        const sprite = actorEl.querySelector?.('.orca-custom-mascot-sprite');
        if (sprite && sprite.style?.display !== 'none' && isVisibleBox(sprite, 8, 8, true)) {
          const r = safe(() => sprite.getBoundingClientRect?.());
          if (r && r.width >= 8 && r.height >= 8) {
            return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
          }
        }
        const sheet = actorEl.querySelector?.('.orca-custom-mascot-sheet');
        if (sheet && sheet.style?.display !== 'none' && isVisibleBox(sheet, 8, 8, true)) {
          const r = safe(() => sheet.getBoundingClientRect?.());
          if (r && r.width >= 8 && r.height >= 8) {
            return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
          }
        }
        const cv = actorEl.querySelector?.('.orca-custom-mascot-canvas, .ag-v2-mascot-canvas') || actorEl;
        if (!isVisibleBox(cv, 8, 8, true)) return null;
        const r = safe(() => cv.getBoundingClientRect?.());
        if (!r || r.width < 8 || r.height < 8) return null;
        const effMascotH = Math.max(24, (runtimeState.composerClearance?.mascotTopOverhang || 48) + 4);
        const trimX = Math.min(10, r.width * 0.12);
        return {
          left: r.left + trimX,
          right: r.right - trimX,
          top: Math.max(r.top, r.bottom - Math.min(r.height, effMascotH)),
          bottom: r.bottom,
        };
      };

      function evaluateNow() {
        if (destroyed) return yieldState;
        const actorNodes = safe(() => doc.querySelectorAll?.('.orca-custom-mascot-actor, .ag-v2-mascot-actor')) || [];
        const totalActors = actorNodes.length;
        if (!totalActors) {
          yieldState = { active: true, yieldedCount: 0, totalActors: 0, yieldedIds: [] };
          runtimeState.mascotAutoYield = { ...yieldState };
          return yieldState;
        }

        const actorMeasurements = [];
        let minMascotTop = Infinity;
        for (let i = 0; i < totalActors; i += 1) {
          const el = actorNodes[i];
          if (!el) continue;
          const dragging = el.getAttribute?.('data-dragging') === '1' || el.getAttribute?.('data-direct') === '1';
          const mr = dragging ? null : measureActorVisualRect(el);
          if (mr && mr.top < minMascotTop) minMascotTop = mr.top;
          actorMeasurements.push({ el, dragging, mr });
        }

        // 1. Collect visible Orca UI bars & floating pills (`任务 5/5 >`, worker chip, status badge, jump-latest)
        const uiRects = [];
        const uiNodes =
          safe(() =>
            doc.querySelectorAll?.(
              '[data-composer-tray-row], [data-native-chat-composer-tray-stack], [data-worker-dock-chip], [data-native-chat-background-tasks] [role="status"], [data-native-chat-jump-latest][data-shown="true"]'
            )
          ) || [];
        for (let i = 0; i < uiNodes.length; i += 1) {
          const uEl = uiNodes[i];
          if (!uEl) continue;
          if (uEl.hasAttribute?.('data-native-chat-jump-latest') && uEl.getAttribute?.('data-shown') !== 'true') continue;
          if (!isVisibleBox(uEl, 12, 12, false)) continue;
          const r = safe(() => uEl.getBoundingClientRect?.());
          if (!r) continue;
          if (
            uEl.hasAttribute?.('data-native-chat-composer-tray-stack') &&
            !uEl.querySelector?.('[data-composer-tray-row]') &&
            r.height < 16
          ) {
            continue;
          }
          uiRects.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
        }

        // 2. Collect visible chat content rects inside `[data-native-chat-scroll]` near the mascot vertical lane
        const contentRects = [];
        const scroller = doc.querySelector?.('[data-native-chat-scroll]');
        let scrollRect = null;
        if (scroller && isVisibleBox(scroller, 40, 40, false)) {
          const sr = safe(() => scroller.getBoundingClientRect?.());
          if (sr && sr.height >= 40) {
            scrollRect = { left: sr.left, right: sr.right, top: sr.top, bottom: sr.bottom };
            if (Number.isFinite(minMascotTop) && minMascotTop < sr.bottom + 4) {
              const seen = new Set();
              let items =
                safe(() =>
                  scroller.querySelectorAll?.(
                    '[data-native-chat-transcript-column] > *, [data-native-chat-message-author], .group\\/chat-card, [data-native-chat-code-block], .assistant-reply'
                  )
                ) || [];
              if (!items.length) {
                items = safe(() => scroller.querySelectorAll?.('.native-chat-transcript-inset > *')) || [];
              }
              for (let i = 0; i < items.length; i += 1) {
                const cEl = items[i];
                if (!cEl || seen.has(cEl)) continue;
                seen.add(cEl);
                if (!isVisibleBox(cEl, 16, 8, false)) continue;
                const cr = safe(() => cEl.getBoundingClientRect?.());
                if (!cr) continue;
                const visTop = Math.max(cr.top, sr.top);
                const visBottom = Math.min(cr.bottom, sr.bottom);
                if (visBottom <= visTop + 2) continue;
                if (visBottom < minMascotTop - 8) continue;
                contentRects.push({ left: cr.left, right: cr.right, top: visTop, bottom: visBottom });
              }
            }
          }
        }

        let anyChanged = false;
        const yieldedIds = [];
        runGuardedMut(() => {
          for (let i = 0; i < actorMeasurements.length; i += 1) {
            const { el, dragging, mr } = actorMeasurements[i];
            let shouldYield = false;
            if (!dragging && mr) {
              for (let u = 0; u < uiRects.length; u += 1) {
                if (rectsOverlap(mr, uiRects[u], 4, 4)) {
                  shouldYield = true;
                  break;
                }
              }
              if (!shouldYield && scrollRect && mr.top < scrollRect.bottom + 2) {
                for (let c = 0; c < contentRects.length; c += 1) {
                  if (rectsOverlap(mr, contentRects[c], 4, 4)) {
                    shouldYield = true;
                    break;
                  }
                }
              }
            }
            const wasYielded = el.getAttribute?.('data-orca-mascot-yield') === '1';
            if (shouldYield !== wasYielded) {
              anyChanged = true;
              if (shouldYield) el.setAttribute?.('data-orca-mascot-yield', '1');
              else el.removeAttribute?.('data-orca-mascot-yield');
            }
            if (shouldYield) {
              yieldedIds.push(el.getAttribute?.('data-mascot-id') || el.getAttribute?.('data-mascot-actor') || `actor-${i}`);
            }
          }
        });

        yieldState = {
          active: true,
          yieldedCount: yieldedIds.length,
          totalActors,
          yieldedIds,
        };
        runtimeState.mascotAutoYield = { ...yieldState };

        if (anyChanged) {
          safe(() => bloodChatTentaclesCtl?.sync?.());
          safe(() => chaosWarpAltarCtl?.sync?.());
        }
        return yieldState;
      }

      const scheduleEval = () => {
        if (destroyed || pendingRaf) return;
        if (isFn(win?.requestAnimationFrame)) {
          pendingRaf = win.requestAnimationFrame(() => {
            pendingRaf = 0;
            if (!destroyed) evaluateNow();
          });
        } else {
          evaluateNow();
        }
      };

      const onScroll = () => scheduleEval();
      const onResize = () => {
        if (destroyed) return;
        applyRootAttributes();
        runtimeState.composerClearance = computeComposerClearance(resolveEffectiveMascotConfig(), resolveComposerFrame());
        scheduleEval();
      };
      const onPointerEnd = () => scheduleEval();

      const bindTargets = () => {
        const scroller = doc.querySelector?.('[data-native-chat-scroll]') || null;
        if (scroller !== boundScroller) {
          if (boundScroller) safe(() => boundScroller.removeEventListener?.('scroll', onScroll));
          boundScroller = scroller;
          if (boundScroller) safe(() => boundScroller.addEventListener?.('scroll', onScroll, { passive: true }));
        }
        if (typeof win?.ResizeObserver === 'function') {
          if (!resizeObs) {
            resizeObs = new win.ResizeObserver(() => onResize());
          }
          const rootEl = doc.querySelector?.('[data-native-chat-root]') || null;
          if (rootEl !== boundRoot) {
            if (boundRoot) safe(() => resizeObs.unobserve?.(boundRoot));
            boundRoot = rootEl;
            if (boundRoot) safe(() => resizeObs.observe?.(boundRoot));
          }
          const dockEl = doc.querySelector?.('[data-native-chat-dock]') || null;
          if (dockEl !== boundDock) {
            if (boundDock) safe(() => resizeObs.unobserve?.(dockEl));
            boundDock = dockEl;
            if (boundDock) safe(() => resizeObs.observe?.(boundDock));
          }
        }
      };

      win.addEventListener('resize', onResize, { passive: true });
      win.addEventListener('pointerup', onPointerEnd, { passive: true });
      win.addEventListener('pointercancel', onPointerEnd, { passive: true });
      bindTargets();
      evaluateNow();

      return {
        sync(immediate = false) {
          if (destroyed) return yieldState;
          bindTargets();
          if (immediate) return evaluateNow();
          scheduleEval();
          return yieldState;
        },
        evaluateNow,
        getState() {
          return { ...yieldState, yieldedIds: yieldState.yieldedIds.slice() };
        },
        dispose() {
          if (pendingRaf && isFn(win?.cancelAnimationFrame)) {
            safe(() => win.cancelAnimationFrame(pendingRaf));
          }
          pendingRaf = 0;
          win.removeEventListener('resize', onResize);
          win.removeEventListener('pointerup', onPointerEnd);
          win.removeEventListener('pointercancel', onPointerEnd);
          if (boundScroller) safe(() => boundScroller.removeEventListener?.('scroll', onScroll));
          boundScroller = null;
          if (resizeObs) safe(() => resizeObs.disconnect?.());
          resizeObs = null;
          boundRoot = null;
          boundDock = null;
          runGuardedMut(() => {
            doc.querySelectorAll?.('[data-orca-mascot-yield]').forEach((el) => {
              el.removeAttribute?.('data-orca-mascot-yield');
            });
          });
          yieldState = { active: false, yieldedCount: 0, totalActors: 0, yieldedIds: [] };
          runtimeState.mascotAutoYield = { ...yieldState };
        },
      };
    }

    // 5. Prism 300Hz Rim Canvas Controller + Flagship Composer Frames (Yharnam Altar / Night City HUD)
    let rimCtl = null;
    let composerAltarCtl = null;
    let bloodChatTentaclesCtl = null;
    let cyberpunkHudCtl = null;
    let chaosWarpAltarCtl = null;

    function isComposerCardEl(el) {
      return Boolean(el && el.classList && el.classList.contains('native-chat-composer-card'));
    }

    function syncComposerAltar() {
      if (destroyed) return;
      const frameMode = resolveComposerFrame();
      if (frameMode !== 'yharnam-altar' || !composerAltarApi || !isFn(composerAltarApi.createComposerAltarController)) {
        if (bloodChatTentaclesCtl) {
          safe(() => bloodChatTentaclesCtl.dispose?.());
          bloodChatTentaclesCtl = null;
        }
        if (composerAltarCtl) {
          safe(() => composerAltarCtl.dispose?.());
          composerAltarCtl = null;
        }
        safe(() => composerAltarApi?.clearChatOrnamentVars?.(doc, runGuardedMut));
        runGuardedMut(() => html?.removeAttribute?.('data-orca-bb-live-chat-tentacles'));
        if (G.__orcaBloodChatTentacles) {
          safe(() => delete G.__orcaBloodChatTentacles);
        }
        if (win && win !== G && win.__orcaBloodChatTentacles) {
          safe(() => delete win.__orcaBloodChatTentacles);
        }
        if (G.__orcaComposerAltar) {
          safe(() => delete G.__orcaComposerAltar);
        }
        if (win && win !== G && win.__orcaComposerAltar) {
          safe(() => delete win.__orcaComposerAltar);
        }
        runtimeState.bloodChatTentacles = null;
        runtimeState.composerAltar = null;
        return;
      }
      const { running } = readOrcaStatus();
      const rm = isMotionReduced();
      const frameStyle = activeTheme?.frameStyle && typeof activeTheme.frameStyle === 'object' ? activeTheme.frameStyle : null;
      const composerFrameVariant = activeTheme?.composerFrameVariant || activeTheme?.activeSubthemeId || null;
      if (bloodChatTentaclesApi && isFn(bloodChatTentaclesApi.createBloodChatTentaclesController)) {
        if (!bloodChatTentaclesCtl) {
          bloodChatTentaclesCtl = bloodChatTentaclesApi.createBloodChatTentaclesController({
            doc,
            win,
            streaming: running,
            reducedMotion: rm,
            performanceMode: config.performanceMode,
            motionLevel: config.motionLevel,
            frameStyle,
            composerFrameVariant,
            isMotionReduced,
            isDestroyed: () => destroyed,
            runGuardedMut,
            primitives: composerAltarApi.BLOOD_PRIMITIVES,
          });
          G.__orcaBloodChatTentacles = bloodChatTentaclesCtl;
          if (win && win !== G) win.__orcaBloodChatTentacles = bloodChatTentaclesCtl;
        } else {
          safe(() =>
            bloodChatTentaclesCtl.sync?.({
              streaming: running,
              reducedMotion: rm,
              performanceMode: config.performanceMode,
              motionLevel: config.motionLevel,
              frameStyle,
              composerFrameVariant,
            })
          );
        }
      }
      const getChatTentaclesState = () =>
        safe(() => bloodChatTentaclesCtl?.getState?.() || bloodChatTentaclesCtl?.getDebugState?.()) || null;
      if (!composerAltarCtl) {
        composerAltarCtl = composerAltarApi.createComposerAltarController({
          doc,
          win,
          streaming: running,
          reducedMotion: rm,
          performanceMode: config.performanceMode,
          motionLevel: config.motionLevel,
          frameStyle,
          composerFrameVariant,
          isMotionReduced,
          isDestroyed: () => destroyed,
          runGuardedMut,
          getChatTentaclesState,
        });
        G.__orcaComposerAltar = composerAltarCtl;
        if (win && win !== G) win.__orcaComposerAltar = composerAltarCtl;
      } else {
        safe(() =>
          composerAltarCtl.sync?.({
            streaming: running,
            reducedMotion: rm,
            performanceMode: config.performanceMode,
            motionLevel: config.motionLevel,
            frameStyle,
            composerFrameVariant,
          })
        );
      }
      runtimeState.bloodChatTentacles = getChatTentaclesState();
      runtimeState.composerAltar = safe(() => composerAltarCtl?.getState?.() || composerAltarCtl?.getDebugState?.()) || null;
    }

    function syncCyberpunkHud() {
      if (destroyed) return;
      const frameMode = resolveComposerFrame();
      if (frameMode !== 'nightcity-hud' || !cyberpunkHudApi || !isFn(cyberpunkHudApi.createCyberpunkHudController)) {
        if (cyberpunkHudCtl) {
          safe(() => cyberpunkHudCtl.dispose?.());
          cyberpunkHudCtl = null;
        }
        safe(() => cyberpunkHudApi?.clearChatOrnamentVars?.(doc, runGuardedMut));
        if (G.__orcaCyberpunkHud) {
          safe(() => delete G.__orcaCyberpunkHud);
        }
        if (win && win !== G && win.__orcaCyberpunkHud) {
          safe(() => delete win.__orcaCyberpunkHud);
        }
        runtimeState.cyberpunkHud = null;
        return;
      }
      const { running } = readOrcaStatus();
      const rm = isMotionReduced();
      const frameStyle = activeTheme?.frameStyle && typeof activeTheme.frameStyle === 'object' ? activeTheme.frameStyle : null;
      const composerFrameVariant = activeTheme?.composerFrameVariant || activeTheme?.activeSubthemeId || null;
      if (!cyberpunkHudCtl) {
        cyberpunkHudCtl = cyberpunkHudApi.createCyberpunkHudController({
          doc,
          win,
          streaming: running,
          reducedMotion: rm,
          frameStyle,
          composerFrameVariant,
          isMotionReduced,
          isDestroyed: () => destroyed,
          runGuardedMut,
        });
        G.__orcaCyberpunkHud = cyberpunkHudCtl;
        if (win && win !== G) win.__orcaCyberpunkHud = cyberpunkHudCtl;
      } else {
        safe(() => cyberpunkHudCtl.sync?.({ streaming: running, reducedMotion: rm, frameStyle, composerFrameVariant }));
      }
      runtimeState.cyberpunkHud = safe(() => cyberpunkHudCtl?.getState?.() || cyberpunkHudCtl?.getDebugState?.()) || null;
    }

    function syncChaosWarpAltar() {
      if (destroyed) return;
      const frameMode = resolveComposerFrame();
      if (frameMode !== 'chaos-warp-altar' || !chaosWarpAltarApi || !isFn(chaosWarpAltarApi.createChaosWarpAltarController)) {
        if (chaosWarpAltarCtl) {
          safe(() => chaosWarpAltarCtl.dispose?.());
          chaosWarpAltarCtl = null;
        }
        if (G.__orcaChaosWarpAltar) {
          safe(() => delete G.__orcaChaosWarpAltar);
        }
        if (win && win !== G && win.__orcaChaosWarpAltar) {
          safe(() => delete win.__orcaChaosWarpAltar);
        }
        runtimeState.chaosWarpAltar = null;
        return;
      }
      const { running } = readOrcaStatus();
      const rm = isMotionReduced();
      const frameStyle = activeTheme?.frameStyle && typeof activeTheme.frameStyle === 'object' ? activeTheme.frameStyle : null;
      const composerFrameVariant = activeTheme?.composerFrameVariant || activeTheme?.activeSubthemeId || null;
      if (!chaosWarpAltarCtl) {
        chaosWarpAltarCtl = chaosWarpAltarApi.createChaosWarpAltarController({
          doc,
          win,
          streaming: running,
          reducedMotion: rm,
          performanceMode: config.performanceMode,
          motionLevel: config.motionLevel,
          frameStyle,
          composerFrameVariant,
          isMotionReduced,
          isDestroyed: () => destroyed,
          runGuardedMut,
        });
        G.__orcaChaosWarpAltar = chaosWarpAltarCtl;
        if (win && win !== G) win.__orcaChaosWarpAltar = chaosWarpAltarCtl;
      } else {
        safe(() =>
          chaosWarpAltarCtl.sync?.({
            streaming: running,
            reducedMotion: rm,
            performanceMode: config.performanceMode,
            motionLevel: config.motionLevel,
            frameStyle,
            composerFrameVariant,
          })
        );
      }
      runtimeState.chaosWarpAltar = safe(() => chaosWarpAltarCtl?.getState?.() || chaosWarpAltarCtl?.getDebugState?.()) || null;
    }

    function syncComposerFrames() {
      syncComposerAltar();
      syncCyberpunkHud();
      syncChaosWarpAltar();
    }

    function tagPrismBoxes() {
      if (destroyed || !config.prismRim) return;
      const suppressComposerRim = resolveComposerFrame() !== 'default';
      const desired = new Set();
      for (const el of doc.querySelectorAll(PRISM_BOX_SELECTORS)) {
        if (suppressComposerRim && isComposerCardEl(el)) continue;
        if (isElementVisible(el)) desired.add(el);
      }

      runGuardedMut(() => {
        for (const oldEl of [...taggedPrismBoxes]) {
          if (!oldEl.isConnected || !desired.has(oldEl)) {
            if (oldEl.getAttribute?.('data-ag-cs-prism-box') === '1') {
              oldEl.removeAttribute('data-ag-cs-prism-box');
            }
            taggedPrismBoxes.delete(oldEl);
          }
        }
        for (const el of desired) {
          if (!taggedPrismBoxes.has(el)) {
            setAttrIfChanged(el, 'data-ag-cs-prism-box', '1');
            taggedPrismBoxes.add(el);
          }
        }
      });
      runtimeState.prismBoxCount = taggedPrismBoxes.size;
      rimCtl?.mountNewBoxes?.();
    }

    function createRimController() {
      if (!prismRimApi || !config.prismRim) return null;
      const ctl = prismRimApi.createPrismRimCanvasController({
        isDestroyed: () => destroyed,
        isDarkTheme,
        motionReduced: isMotionReduced,
        getMinFrameGapMs: () => (config.performanceMode === 'performance' ? 16 : 0),
        getAmbientIntensity: () => config.ambientIntensity,
        getAccentTone: () => config.accentTone,
        getCustomRimStops,
        canMountRealCanvas: (el) =>
          Boolean(el && el.isConnected && !(resolveComposerFrame() !== 'default' && isComposerCardEl(el))),
        setAttrIfChanged,
        runGuardedMut,
        onComposerRimUpdate: (info) => {
          safe(() => mascotCtl?.setRimLight?.(info));
        },
      });
      const onPtrMove = (ev) => ctl.onPointerMove(ev);
      win.addEventListener('pointermove', onPtrMove, { passive: true, capture: true });
      cleanups.push(() => win.removeEventListener('pointermove', onPtrMove, { capture: true }));
      return ctl;
    }

    // 6. Smooth Caret Controller (adapted to Orca contenteditable composer)
    let caretCtl = null;
    if (smoothCaretApi && config.smoothCaret) {
      caretCtl = smoothCaretApi.createSmoothCaretController({
        isDestroyed: () => destroyed,
        isEnabled: () => !destroyed && config.smoothCaret && !isMotionReduced(),
        setAttrIfChanged,
        runGuardedMut,
        editorSelector: ORCA_EDITOR_SELECTOR,
      });

      const onSelChange = () => caretCtl?.queue(false, false, false, false);
      const onInput = (ev) => {
        caretCtl?.invalidateSelection();
        caretCtl?.queue(true, false, false, false);
        const t = ev?.target;
        if (t?.closest?.('.native-chat-composer-card, [data-native-chat-composer-scope]')) {
          safe(() => mascotCtl?.onUserType?.(String(t.textContent || t.value || '')));
        }
      };
      const onKey = () => caretCtl?.queue(true, false, false, false);
      const onPtrUp = () => caretCtl?.queue(false, false, false, false);
      const onFocusChange = () => {
        caretCtl?.bumpMetricsEpoch();
        caretCtl?.queue(false, false, true, false);
        syncMascot();
      };

      doc.addEventListener('selectionchange', onSelChange, { passive: true });
      doc.addEventListener('input', onInput, { passive: true, capture: true });
      doc.addEventListener('keyup', onKey, { passive: true, capture: true });
      doc.addEventListener('pointerup', onPtrUp, { passive: true, capture: true });
      doc.addEventListener('focusin', onFocusChange, { passive: true, capture: true });
      doc.addEventListener('focusout', onFocusChange, { passive: true, capture: true });
      cleanups.push(() => {
        doc.removeEventListener('selectionchange', onSelChange);
        doc.removeEventListener('input', onInput, { capture: true });
        doc.removeEventListener('keyup', onKey, { capture: true });
        doc.removeEventListener('pointerup', onPtrUp, { capture: true });
        doc.removeEventListener('focusin', onFocusChange, { capture: true });
        doc.removeEventListener('focusout', onFocusChange, { capture: true });
      });
      runtimeState.caretActive = true;
    }

    // 7. Velvet Stream Text Feathering (CSS Custom Highlight API)
    const fadeItems = [];
    let fadeBuckets = null;
    let fadeRaf = 0;
    const textLenMap = new WeakMap();

    function getFadeBuckets() {
      if (typeof CSS === 'undefined' || !CSS.highlights || typeof Highlight !== 'function') return null;
      if (!fadeBuckets) {
        fadeBuckets = HIGHLIGHT_NAMES.map((name) => {
          const h = CSS.highlights.get(name) || new Highlight();
          CSS.highlights.set(name, h);
          return h;
        });
      }
      return fadeBuckets;
    }

    function clearStreamFade(removeRegistry = false) {
      if (fadeRaf) {
        cancelAnimationFrame(fadeRaf);
        fadeRaf = 0;
      }
      for (const item of fadeItems) {
        if (fadeBuckets && item.b >= 0 && item.b < fadeBuckets.length) {
          safe(() => fadeBuckets[item.b].delete(item.range));
        }
      }
      fadeItems.length = 0;
      if (removeRegistry && typeof CSS !== 'undefined' && CSS.highlights) {
        for (const name of HIGHLIGHT_NAMES) safe(() => CSS.highlights.delete(name));
        fadeBuckets = null;
      }
    }

    function stepStreamFade() {
      fadeRaf = 0;
      if (destroyed || !config.streamFade || isMotionReduced() || doc.hidden) {
        clearStreamFade(false);
        return;
      }
      const buckets = getFadeBuckets();
      if (!buckets) return;
      const now = nowMs();
      let writeIdx = 0;
      for (let i = 0; i < fadeItems.length; i++) {
        const it = fadeItems[i];
        const age = now - it.t;
        if (!it.node?.isConnected || (it.node.data?.length || 0) < it.end || age >= 300) {
          if (it.b >= 0 && it.b < buckets.length) safe(() => buckets[it.b].delete(it.range));
          continue;
        }
        const nextBucket = Math.min(4, (age / 60) | 0);
        if (nextBucket !== it.b) {
          if (it.b >= 0 && it.b < buckets.length) safe(() => buckets[it.b].delete(it.range));
          safe(() => buckets[nextBucket].add(it.range));
          it.b = nextBucket;
        }
        fadeItems[writeIdx++] = it;
      }
      fadeItems.length = writeIdx;
      if (fadeItems.length > 0) {
        fadeRaf = requestAnimationFrame(stepStreamFade);
      }
    }

    function enqueueStreamFade(textNode, startOff, endOff) {
      if (!config.streamFade || isMotionReduced() || doc.hidden) return;
      if (!textNode || textNode.nodeType !== 3 || endOff <= startOff) return;
      const parent = textNode.parentElement;
      if (!parent || !parent.closest?.('[data-native-chat-root]')) return;
      if (parent.closest?.('.native-chat-composer-card, [contenteditable="true"], pre, code')) return;
      const str = textNode.data || '';
      if (endOff > str.length || !/\S/.test(str.slice(startOff, endOff))) return;
      const buckets = getFadeBuckets();
      if (!buckets) return;

      if (fadeItems.length >= 48) {
        const old = fadeItems.shift();
        if (old && old.b >= 0) safe(() => buckets[old.b].delete(old.range));
      }
      safe(() => {
        const range = doc.createRange();
        range.setStart(textNode, startOff);
        range.setEnd(textNode, endOff);
        buckets[0].add(range);
        fadeItems.push({ node: textNode, end: endOff, range, b: 0, t: nowMs() });
        if (!fadeRaf) fadeRaf = requestAnimationFrame(stepStreamFade);
      });
    }

    runtimeState.streamFadeActive = Boolean(config.streamFade && typeof CSS !== 'undefined' && CSS.highlights);

    // 8. Spring Micro-Interactions (motion-engine.js)
    let microBinding = null;
    if (motionEngine && isFn(motionEngine.bindMicroInteractions) && config.motionLevel !== 'off') {
      microBinding = motionEngine.bindMicroInteractions(doc, {
        motionTier: config.motionLevel,
      });
      runtimeState.microInteractionsBound = Boolean(microBinding);
    }

    // 9. Foreground Optical Click-Ripple Overlay (#orca-prism-click-ripples) & Flagship Click VFX Canvases
    let clickRippleCtl = null;
    let bloodClickFxCtl = null;
    let cyberpunkClickFxCtl = null;
    let chaosClickFxCtl = null;

    function syncBloodClickFx() {
      if (destroyed) return;
      const clickMode = resolveClickEffect();
      if (
        !config.clickRipple ||
        clickMode !== 'blood-rune-slash' ||
        !bloodClickFxApi ||
        !isFn(bloodClickFxApi.createBloodClickFxController)
      ) {
        if (bloodClickFxCtl) {
          safe(() => bloodClickFxCtl.dispose?.());
          bloodClickFxCtl = null;
        }
        runtimeState.bloodClickFx = null;
        return;
      }
      const clickPalette = activeTheme?.clickPalette && typeof activeTheme.clickPalette === 'object' ? activeTheme.clickPalette : null;
      const clickVariant =
        (typeof clickPalette?.clickVariant === 'string' && clickPalette.clickVariant) ||
        (typeof clickPalette?.variant === 'string' && clickPalette.variant) ||
        (typeof clickPalette?.sigil === 'string' && clickPalette.sigil) ||
        activeTheme?.composerFrameVariant ||
        activeTheme?.activeSubthemeId ||
        null;
      if (!bloodClickFxCtl) {
        bloodClickFxCtl = bloodClickFxApi.createBloodClickFxController({
          doc,
          win,
          clickPalette,
          clickVariant,
          isMotionReduced,
          isDestroyed: () => destroyed,
          runGuardedMut,
          onBurstSpawn: () => {
            runtimeState.lastClickRippleAt = Date.now();
          },
          onStateChange: () => {
            runtimeState.bloodClickFx = safe(() => bloodClickFxCtl?.getState?.()) || null;
          },
        });
      } else {
        safe(() => bloodClickFxCtl.sync?.({ clickPalette, clickVariant }));
      }
      runtimeState.bloodClickFx = safe(() => bloodClickFxCtl?.getState?.()) || null;
    }

    function syncCyberpunkClickFx() {
      if (destroyed) return;
      const clickMode = resolveClickEffect();
      if (
        !config.clickRipple ||
        clickMode !== 'sandevistan-glitch' ||
        !cyberpunkClickFxApi ||
        !isFn(cyberpunkClickFxApi.createCyberpunkClickFxController)
      ) {
        if (cyberpunkClickFxCtl) {
          safe(() => cyberpunkClickFxCtl.dispose?.());
          cyberpunkClickFxCtl = null;
        }
        runtimeState.cyberpunkClickFx = null;
        return;
      }
      const clickPalette = activeTheme?.clickPalette && typeof activeTheme.clickPalette === 'object' ? activeTheme.clickPalette : null;
      const clickVariant =
        (typeof clickPalette?.clickVariant === 'string' && clickPalette.clickVariant) ||
        (typeof clickPalette?.variant === 'string' && clickPalette.variant) ||
        (typeof clickPalette?.sigil === 'string' && clickPalette.sigil) ||
        activeTheme?.composerFrameVariant ||
        activeTheme?.activeSubthemeId ||
        null;
      if (!cyberpunkClickFxCtl) {
        cyberpunkClickFxCtl = cyberpunkClickFxApi.createCyberpunkClickFxController({
          doc,
          win,
          clickPalette,
          clickVariant,
          isMotionReduced,
          isDestroyed: () => destroyed,
          runGuardedMut,
          onBurstSpawn: () => {
            runtimeState.lastClickRippleAt = Date.now();
          },
          onStateChange: () => {
            runtimeState.cyberpunkClickFx = safe(() => cyberpunkClickFxCtl?.getState?.()) || null;
          },
        });
      } else {
        safe(() => cyberpunkClickFxCtl.sync?.({ clickPalette, clickVariant }));
      }
      runtimeState.cyberpunkClickFx = safe(() => cyberpunkClickFxCtl?.getState?.()) || null;
    }

    function syncChaosClickFx() {
      if (destroyed) return;
      const clickMode = resolveClickEffect();
      if (
        !config.clickRipple ||
        clickMode !== 'chaos-warp-rift' ||
        !chaosClickFxApi ||
        !isFn(chaosClickFxApi.createChaosClickFxController)
      ) {
        if (chaosClickFxCtl) {
          safe(() => chaosClickFxCtl.dispose?.());
          chaosClickFxCtl = null;
        }
        runtimeState.chaosClickFx = null;
        return;
      }
      const clickPalette = activeTheme?.clickPalette && typeof activeTheme.clickPalette === 'object' ? activeTheme.clickPalette : null;
      if (!chaosClickFxCtl) {
        chaosClickFxCtl = chaosClickFxApi.createChaosClickFxController({
          doc,
          win,
          clickPalette,
          isMotionReduced,
          isDestroyed: () => destroyed,
          runGuardedMut,
          onBurstSpawn: () => {
            runtimeState.lastClickRippleAt = Date.now();
          },
          onStateChange: () => {
            runtimeState.chaosClickFx = safe(() => chaosClickFxCtl?.getState?.()) || null;
          },
        });
      } else {
        safe(() => chaosClickFxCtl.sync?.({ clickPalette }));
      }
      runtimeState.chaosClickFx = safe(() => chaosClickFxCtl?.getState?.()) || null;
    }

    function syncClickEffects() {
      syncBloodClickFx();
      syncCyberpunkClickFx();
      syncChaosClickFx();
    }

    function createClickRippleController() {
      if (!config.clickRipple) return null;
      const overlay = doc.createElement('div');
      overlay.id = CLICK_RIPPLE_ID;
      overlay.setAttribute('data-orca-prism-owned', '1');
      overlay.setAttribute('aria-hidden', 'true');
      (doc.body || html).appendChild(overlay);

      const activeRings = [];
      const MAX_RINGS = 10;

      function removeRing(entry) {
        if (!entry || entry.removed) return;
        entry.removed = true;
        if (entry.timer) {
          clearTimeout(entry.timer);
          entry.timer = 0;
        }
        entry.el?.remove?.();
        const idx = activeRings.indexOf(entry);
        if (idx >= 0) activeRings.splice(idx, 1);
      }

      function spawnAt(x, y) {
        if (destroyed || !overlay.isConnected || isMotionReduced()) return;
        if (resolveClickEffect() !== 'default') {
          return;
        }
        while (activeRings.length >= MAX_RINGS) {
          removeRing(activeRings[0]);
        }
        const wrap = doc.createElement('span');
        wrap.className = 'orca-click-ripple';
        wrap.style.left = `${Math.round(x)}px`;
        wrap.style.top = `${Math.round(y)}px`;

        const flash = doc.createElement('span');
        flash.className = 'orca-click-ripple__flash';
        const ring = doc.createElement('span');
        ring.className = 'orca-click-ripple__ring';
        const echo = doc.createElement('span');
        echo.className = 'orca-click-ripple__echo';

        wrap.appendChild(flash);
        wrap.appendChild(ring);
        wrap.appendChild(echo);
        overlay.appendChild(wrap);

        const entry = { el: wrap, timer: 0, removed: false };
        activeRings.push(entry);

        echo.addEventListener('animationend', () => removeRing(entry), { once: true });
        entry.timer = setTimeout(() => removeRing(entry), 760);
        runtimeState.lastClickRippleAt = Date.now();
      }

      const onPointerDownRipple = (ev) => {
        if (destroyed || ev.button !== 0 || isMotionReduced() || doc.hidden) return;
        if (ev.target?.closest?.('.ag-v2-mascot-actor, .orca-custom-mascot-actor, .ag-v2-mini-crab-canvas')) return;
        const x = Number(ev.clientX);
        const y = Number(ev.clientY);
        if (!Number.isFinite(x) || !Number.isFinite(y)) return;
        runGuardedMut(() => spawnAt(x, y));
      };

      win.addEventListener('pointerdown', onPointerDownRipple, { passive: true, capture: true });
      runtimeState.clickRipplesBound = true;

      return {
        activeCount: () => activeRings.length,
        dispose() {
          win.removeEventListener('pointerdown', onPointerDownRipple, { capture: true });
          while (activeRings.length) removeRing(activeRings[0]);
          overlay.remove();
          runtimeState.clickRipplesBound = false;
        },
      };
    }

    // 10. Phase 2 & 3 Controllers: Stream Telemetry, Context Window Water Vial, Reasoning Effort Slider, Usage Panel
    let streamTelemetryCtl = null;
    let contextVialCtl = null;
    let effortSliderCtl = null;
    let usagePanelCtl = null;
    let settingsThemesCtl = null;
    let iconPickerCtl = null;
    let messageDeleteCtl = null;
    let fontAliasCtl = null;
    let turnNotifyCtl = null;
    let buttonFxCtl = null;

    function syncPhase2State() {
      runtimeState.wavesActive = Boolean(backdropCtl?.isWavesActive?.());
      runtimeState.interactionFx = resolveInteractionFx();
      runtimeState.clickEffect = resolveClickEffect();
      runtimeState.composerFrame = resolveComposerFrame();
      runtimeState.composerClearance = computeComposerClearance(resolveEffectiveMascotConfig(), runtimeState.composerFrame);
      runtimeState.mascotAutoYield = safe(() => mascotAutoYieldCtl?.getState?.()) || { active: false, yieldedCount: 0, totalActors: 0, yieldedIds: [] };
      runtimeState.bloodChatTentacles = safe(() => bloodChatTentaclesCtl?.getState?.() || bloodChatTentaclesCtl?.getDebugState?.()) || null;
      runtimeState.composerAltar = safe(() => composerAltarCtl?.getState?.() || composerAltarCtl?.getDebugState?.()) || null;
      runtimeState.bloodClickFx = safe(() => bloodClickFxCtl?.getState?.()) || null;
      runtimeState.cyberpunkHud = safe(() => cyberpunkHudCtl?.getState?.() || cyberpunkHudCtl?.getDebugState?.()) || null;
      runtimeState.cyberpunkClickFx = safe(() => cyberpunkClickFxCtl?.getState?.()) || null;
      runtimeState.chaosWarpAltar = safe(() => chaosWarpAltarCtl?.getState?.() || chaosWarpAltarCtl?.getDebugState?.()) || null;
      runtimeState.chaosClickFx = safe(() => chaosClickFxCtl?.getState?.()) || null;
      runtimeState.buttonFxActive = Boolean(buttonFxCtl?.getDebugState?.()?.active);
      runtimeState.streamTelemetry = streamTelemetryCtl?.getSnapshot?.() || null;
      runtimeState.contextVial = contextVialCtl?.getDebugState?.() || null;
      runtimeState.effortSlider = effortSliderCtl?.getDebugState?.() || null;
      runtimeState.usagePanel = usagePanelCtl?.getState?.() || null;
      runtimeState.settingsThemes = settingsThemesCtl?.getDebugState?.() || null;
      runtimeState.iconPicker = iconPickerCtl?.getDebugState?.() || null;
      runtimeState.messageDelete = messageDeleteCtl?.getDebugState?.() || null;
      runtimeState.fontAliases = fontAliasCtl?.getDebugState?.() || null;
      runtimeState.turnNotify = turnNotifyCtl?.getDebugState?.() || null;
      runtimeState.wallpaper = safe(() => wallpaperCtl?.getState?.() || wallpaperCtl?.getDebugState?.()) || null;
      runtimeState.iconState = { ...iconSyncState };
      runtimeState.mascotDebug = safe(() => mascotCtl?.getDebugState?.()) || null;
      runtimeState.appVersion = appVersion;
      runtimeState.updateState = { ...updateState };
    }

    // Boot optical controllers
    backdropCtl = createBackdropController();
    if (wallpaperApi && isFn(wallpaperApi.createWallpaperController)) {
      wallpaperCtl = wallpaperApi.createWallpaperController({
        doc,
        win,
        getConfig: () => config,
        getAssets: () => wallpaperAssets,
        getTheme: () => activeTheme,
        isDarkTheme,
        isMotionReduced,
        runGuardedMut,
      });
    }
    rimCtl = createRimController();
    clickRippleCtl = createClickRippleController();
    syncClickEffects();

    if (streamTelemetryApi && config.streamTelemetry) {
      streamTelemetryCtl = streamTelemetryApi.createStreamTelemetryTracker({
        doc,
        win,
        onUpdate: () => {
          contextVialCtl?.sync?.();
          syncPhase2State();
        },
        onTokenBurst: (gain, tps) => {
          contextVialCtl?.onTokenBurst?.(gain, tps);
        },
      });
    }

    function isSafeThemeCssVal(val) {
      if (typeof val !== 'string') return false;
      const s = val.trim();
      if (!s || s.length > 320) return false;
      return !/[;{}<>]|url\s*\(|expression\s*\(|@import/i.test(s);
    }

    function deriveChatPaletteFallback(theme) {
      const c = theme && typeof theme.colors === 'object' ? theme.colors : {};
      const raw = theme && typeof theme.chat === 'object' ? theme.chat : {};
      const pick = (v, fb) => (isSafeThemeCssVal(v) ? v.trim() : fb);
      const accent = pick(c.accent, '#669DF6');
      const accent2 = pick(c.accent2, '#9B72CB');
      const tok0 = pick(c.tok0, accent);
      const tok1 = pick(c.tok1, accent2);
      const text = pick(c.text, '#F2F2F5');
      const textStrong = pick(c.textStrong, '#F8FAFC');
      const textMuted = pick(c.textMuted, '#8A8A98');
      const glass = pick(c.glass, 'rgba(18, 19, 24, 0.78)');
      const panel = pick(c.panel, 'rgba(20, 21, 26, 0.72)');
      const well = pick(c.well, 'rgba(7, 9, 14, 0.92)');
      const popover = pick(c.popover, 'rgba(16, 18, 26, 0.94)');
      const bg3 = pick(c.bg3, '#141418');
      const bg4 = pick(c.bg4, '#1C1C22');
      const hairlineStrong = pick(c.hairlineStrong, 'rgba(218, 228, 255, 0.14)');
      const derived = {
        foreground: text,
        foregroundStrong: textStrong,
        foregroundFaint: textMuted,
        boldForeground: `color-mix(in srgb, ${tok0} 58%, ${textStrong} 42%)`,
        italicForeground: `color-mix(in srgb, ${text} 84%, ${accent} 16%)`,
        link: `color-mix(in srgb, ${accent} 78%, ${textStrong} 22%)`,
        linkHover: `color-mix(in srgb, ${accent} 52%, ${textStrong} 48%)`,
        heading: `color-mix(in srgb, ${accent} 34%, ${textStrong} 66%)`,
        headingAccent: `color-mix(in srgb, ${accent} 52%, transparent)`,
        userBg: `color-mix(in srgb, ${glass} 84%, ${accent} 16%)`,
        userBorder: `color-mix(in srgb, ${accent} 30%, ${hairlineStrong})`,
        userBorderHover: `color-mix(in srgb, ${accent} 54%, ${textStrong} 16%)`,
        userTopRim: `color-mix(in srgb, ${accent} 42%, rgba(255, 255, 255, 0.24))`,
        userGlow: `color-mix(in srgb, ${accent} 30%, transparent)`,
        userSpine: accent,
        cardBg: `color-mix(in srgb, ${panel} 90%, ${bg3} 10%)`,
        cardBgHover: `color-mix(in srgb, ${glass} 86%, ${accent} 14%)`,
        cardBorder: `color-mix(in srgb, ${accent} 24%, ${hairlineStrong})`,
        cardBorderHover: `color-mix(in srgb, ${accent} 46%, ${hairlineStrong})`,
        cardTopRim: `color-mix(in srgb, ${accent} 26%, rgba(255, 255, 255, 0.14))`,
        codeBg: well,
        codeBorder: `color-mix(in srgb, ${accent} 22%, ${hairlineStrong})`,
        codeHeaderBg: `color-mix(in srgb, ${bg4} 84%, ${accent} 16%)`,
        codeForeground: text,
        inlineCodeBg: `color-mix(in srgb, ${accent} 20%, ${well})`,
        inlineCodeBorder: `color-mix(in srgb, ${accent} 34%, ${hairlineStrong})`,
        inlineCodeForeground: `color-mix(in srgb, ${tok0} 52%, ${textStrong} 48%)`,
        blockquoteBg: `color-mix(in srgb, ${accent} 12%, transparent)`,
        blockquoteBorder: accent,
        marker: tok1,
        rail: `color-mix(in srgb, ${accent} 28%, ${hairlineStrong})`,
        railActive: accent,
        tableHeaderBg: `color-mix(in srgb, ${bg4} 78%, ${accent} 22%)`,
        tableBorder: `color-mix(in srgb, ${accent} 22%, ${hairlineStrong})`,
        selectionBg: `color-mix(in srgb, ${accent} 34%, transparent)`,
        selectionFg: textStrong,
        sheet: popover,
        focusRing: pick(c.accentGlow, `color-mix(in srgb, ${accent} 48%, transparent)`),
        textShadow: '0 1px 2px rgba(0, 0, 0, 0.72)',
      };
      const out = {};
      for (const [k, fb] of Object.entries(derived)) {
        out[k] = pick(raw[k], fb);
      }
      return out;
    }

    function buildThemeCssVarsFallback(theme) {
      if (!theme || typeof theme !== 'object' || !theme.colors) return '';
      const c = theme.colors;
      const chat = deriveChatPaletteFallback(theme);
      const vs = Array.isArray(theme.vial?.stops) ? theme.vial.stops : [];
      const es = Array.isArray(theme.effort?.barStops) ? theme.effort.barStops : [];
      const bpSub = theme.backdropPalette && typeof theme.backdropPalette === 'object' ? theme.backdropPalette : null;
      const effBackdropRadial = bpSub && isSafeThemeCssVal(bpSub.backdropRadial) ? bpSub.backdropRadial.trim() : c.backdropRadial;
      const effRippleInk = bpSub && isSafeThemeCssVal(bpSub.rippleInk) ? bpSub.rippleInk.trim() : c.rippleInk;
      const effRippleWave = bpSub && isSafeThemeCssVal(bpSub.rippleWave) ? bpSub.rippleWave.trim() : c.rippleWave;
      const pairs = [
        ['--op-bg-0', c.bg0], ['--op-bg-1', c.bg1], ['--op-bg-2', c.bg2], ['--op-bg-3', c.bg3], ['--op-bg-4', c.bg4],
        ['--op-glass', c.glass], ['--op-glass-hover', c.glassHover], ['--op-sidebar', c.sidebar],
        ['--op-panel', c.panel], ['--op-popover', c.popover], ['--op-popover-deep', c.popoverDeep],
        ['--op-well', c.well], ['--op-status-bg-0', c.statusBg0], ['--op-status-bg-1', c.statusBg1],
        ['--op-hairline', c.hairline], ['--op-hairline-strong', c.hairlineStrong],
        ['--op-text', c.text], ['--op-text-strong', c.textStrong], ['--op-text-muted', c.textMuted],
        ['--op-accent', c.accent], ['--op-accent-2', c.accent2], ['--op-accent-glow', c.accentGlow],
        ['--op-accent-border', c.accentBorder], ['--op-accent-soft', c.accentSoft],
        ['--op-rim', c.rim], ['--op-glow', c.glow || c.accentGlow],
        ['--op-backdrop-radial', effBackdropRadial],
        ['--op-tok-0', c.tok0], ['--op-tok-1', c.tok1], ['--op-tok-2', c.tok2],
        ['--op-vial-0', c.vial0 || vs[0]], ['--op-vial-1', c.vial1 || vs[1]], ['--op-vial-2', c.vial2 || vs[2]], ['--op-vial-3', c.vial3 || vs[3]],
        ['--op-effort-0', c.effort0 || es[0]], ['--op-effort-1', c.effort1 || es[1]], ['--op-effort-2', c.effort2 || es[2]], ['--op-effort-3', c.effort3 || es[3]],
        ['--op-effort-star', theme.effort?.starColor],
        ['--op-click-primary', c.clickPrimary || c.tok0 || c.accent], ['--op-click-secondary', c.clickSecondary || c.accent2],
        ['--ag-cs-accent', c.accent], ['--ag-cs-ripple-ink', effRippleInk], ['--ag-cs-ripple-wave', effRippleWave],
        ['--orca-chat-fg', chat.foreground], ['--orca-chat-fg-strong', chat.foregroundStrong], ['--orca-chat-fg-faint', chat.foregroundFaint],
        ['--orca-chat-bold-color', chat.boldForeground], ['--orca-chat-italic', chat.italicForeground], ['--orca-chat-link-color', chat.link], ['--orca-chat-link-hover', chat.linkHover],
        ['--orca-chat-heading-color', chat.heading], ['--orca-chat-heading-accent', chat.headingAccent],
        ['--orca-chat-user-bg', chat.userBg], ['--orca-chat-user-border', chat.userBorder], ['--orca-chat-user-border-hover', chat.userBorderHover],
        ['--orca-chat-user-rim', chat.userTopRim], ['--orca-chat-user-glow', chat.userGlow], ['--orca-chat-user-spine', chat.userSpine],
        ['--orca-chat-card-bg', chat.cardBg], ['--orca-chat-card-bg-hover', chat.cardBgHover],
        ['--orca-chat-card-border', chat.cardBorder], ['--orca-chat-card-border-hover', chat.cardBorderHover], ['--orca-chat-card-rim', chat.cardTopRim],
        ['--orca-chat-code-bg', chat.codeBg], ['--orca-chat-code-border', chat.codeBorder], ['--orca-chat-code-header-bg', chat.codeHeaderBg], ['--orca-chat-code-fg', chat.codeForeground],
        ['--orca-chat-inline-code-bg', chat.inlineCodeBg], ['--orca-chat-inline-code-border', chat.inlineCodeBorder], ['--orca-chat-inline-code-fg', chat.inlineCodeForeground],
        ['--orca-chat-blockquote-bg', chat.blockquoteBg], ['--orca-chat-blockquote-border', chat.blockquoteBorder],
        ['--orca-chat-marker', chat.marker], ['--orca-chat-rail', chat.rail], ['--orca-chat-rail-active', chat.railActive],
        ['--orca-chat-table-header-bg', chat.tableHeaderBg], ['--orca-chat-table-border', chat.tableBorder],
        ['--orca-chat-selection-bg', chat.selectionBg], ['--orca-chat-selection-fg', chat.selectionFg],
        ['--orca-chat-text-shadow', chat.textShadow],
      ];
      if (theme.buttonPalette && typeof theme.buttonPalette === 'object') {
        const bp = theme.buttonPalette;
        const asGrad = (val) => (/gradient\s*\(/i.test(String(val || '').trim()) ? String(val).trim() : `linear-gradient(180deg, ${String(val).trim()}, ${String(val).trim()})`);
        const asShadow = (glowVal, fallbackSpread) => {
          const s = String(glowVal || '').trim();
          return /^-?\d/.test(s) ? s : `${fallbackSpread} ${s}`;
        };
        pairs.push(
          ['--orca-sub-btn-bg', bp.bg],
          ['--orca-sub-btn-hover-bg', bp.hoverBg],
          ['--orca-sub-btn-hover-bg-grad', bp.hoverBg ? asGrad(bp.hoverBg) : undefined],
          ['--orca-sub-btn-active-bg', bp.activeBg],
          ['--orca-sub-btn-active-bg-grad', bp.activeBg ? asGrad(bp.activeBg) : undefined],
          ['--orca-sub-btn-border', bp.border],
          ['--orca-sub-btn-hover-border', bp.hoverBorder],
          ['--orca-sub-btn-active-border', bp.activeBorder],
          ['--orca-sub-btn-glow', bp.glow],
          ['--orca-sub-btn-hover-shadow', bp.glow ? `inset 0 0 0 1px ${bp.hoverBorder || bp.border || bp.glow}, ${asShadow(bp.glow, '0 0 18px -4px')}` : undefined],
          ['--orca-sub-btn-active-shadow', bp.glow ? `inset 0 0 0 1px ${bp.activeBorder || bp.hoverBorder || bp.glow}, ${asShadow(bp.glow, '0 0 20px -3px')}` : undefined],
          ['--orca-sub-btn-sheen', bp.sheen],
          ['--orca-sub-btn-text', bp.text],
          ['--orca-sub-btn-accent', bp.accent],
          ['--orca-sub-btn-primary-bg', bp.primaryBg],
          ['--orca-sub-btn-primary-fg', bp.primaryFg],
          ['--orca-sub-btn-primary-border', bp.primaryBorder],
          ['--orca-sub-btn-primary-shadow', bp.primaryShadow]
        );
      }
      if (theme.textPalette && typeof theme.textPalette === 'object') {
        const tp = theme.textPalette;
        pairs.push(
          ['--orca-sub-text-accent', tp.accent],
          ['--orca-sub-text-accent-bright', tp.accentBright],
          ['--orca-sub-caret', tp.caret],
          ['--orca-sub-selection-bg', tp.selectionBg],
          ['--orca-sub-selection-text', tp.selectionText],
          ['--orca-sub-placeholder', tp.placeholder],
          ['--orca-sub-active-tab-text', tp.activeTabText],
          ['--orca-sub-active-nav-text', tp.activeNavText],
          ['--orca-sub-badge-text', tp.badgeText]
        );
      }
      if (theme.gradientPalette && typeof theme.gradientPalette === 'object') {
        const gp = theme.gradientPalette;
        pairs.push(
          ['--orca-sub-gradient-global', gp.globalGradient],
          ['--orca-sub-gradient-text', gp.textGradient],
          ['--orca-sub-gradient-border', gp.borderGradient],
          ['--orca-sub-gradient-subtle-border', gp.subtleBorderGradient],
          ['--orca-sub-gradient-quota', gp.quotaGradient],
          ['--orca-sub-gradient-effort', gp.effortGradient],
          ['--orca-sub-quadrant-tl', gp.quadrantTL],
          ['--orca-sub-quadrant-bl', gp.quadrantBL],
          ['--orca-sub-quadrant-tr', gp.quadrantTR],
          ['--orca-sub-quadrant-br', gp.quadrantBR],
          ['--orca-sub-gradient-hover-wash', gp.hoverWash],
          ['--orca-sub-gradient-beam', gp.beamBg]
        );
      }
      const orcaOverridePairs = [
        ['--background', c.bg1], ['--app-canvas', c.bg1], ['--shell-frame', c.bg0],
        ['--sidebar', c.sidebar], ['--worktree-sidebar', c.sidebar], ['--color-worktree-sidebar', c.sidebar],
        ['--activity-bar-surface', c.sidebar], ['--card', c.panel], ['--popover', c.popover],
        ['--dialog-surface', c.popover], ['--floating-surface', c.popover],
        ['--secondary', c.bg4], ['--muted', c.bg3],
        ['--border', c.hairline], ['--floating-border', c.hairlineStrong],
        ['--sidebar-border', c.hairline], ['--worktree-sidebar-border', c.hairline],
        ['--foreground', c.text], ['--card-foreground', c.text], ['--popover-foreground', c.text],
        ['--muted-foreground', c.textMuted], ['--primary', c.accent], ['--ring', c.accentGlow],
        ['--chat-canvas', 'transparent'], ['--chat-pane', 'transparent'],
        ['--chat-composer-surface', c.glass], ['--chat-composer-border', c.hairlineStrong],
        ['--chat-user-surface', chat.userBg], ['--chat-user-border', chat.userBorder],
        ['--chat-foreground', chat.foreground], ['--chat-foreground-strong', chat.foregroundStrong],
        ['--chat-foreground-faint', chat.foregroundFaint], ['--chat-muted', chat.foregroundFaint],
        ['--chat-bold-foreground', chat.boldForeground], ['--chat-strong', chat.boldForeground],
        ['--chat-italic', chat.italicForeground], ['--chat-heading', chat.heading],
        ['--chat-link', chat.link], ['--chat-code-surface', chat.codeBg], ['--chat-code-bg', chat.inlineCodeBg], ['--chat-code-border', chat.codeBorder],
        ['--chat-code-foreground', chat.codeForeground], ['--chat-code-text', chat.inlineCodeForeground], ['--chat-inline-code-surface', chat.inlineCodeBg],
        ['--chat-inline-code-border-color', chat.inlineCodeBorder], ['--chat-inline-code-foreground', chat.inlineCodeForeground],
        ['--chat-quote-bg', chat.blockquoteBg], ['--chat-quote-border', chat.blockquoteBorder],
        ['--chat-selection-surface', chat.selectionBg], ['--chat-selection-foreground', chat.selectionFg],
        ['--chat-sheet', chat.sheet], ['--chat-focus-ring', chat.focusRing],
      ];
      const lines = [
        ...pairs.filter(([, v]) => isSafeThemeCssVal(v)).map(([k, v]) => `  ${k}: ${v.trim()};`),
        ...orcaOverridePairs.filter(([, v]) => isSafeThemeCssVal(v)).map(([k, v]) => `  ${k}: ${v.trim()} !important;`),
      ];
      return `/* Orca Prism Active Theme Variables: ${theme.id || 'obsidian'} */\nhtml[data-orca-prism="on"] {\n${lines.join('\n')}\n}\n`;
    }

    function cloneJsonSafe(val) {
      if (val === null || typeof val !== 'object') return val;
      if (Array.isArray(val)) return val.map(cloneJsonSafe);
      const out = {};
      for (const [k, v] of Object.entries(val)) {
        if (FORBIDDEN_PROTO_KEYS.has(k)) continue;
        out[k] = cloneJsonSafe(v);
      }
      return out;
    }

    function applySubthemeToMotherRuntime(motherBase, subDelta) {
      const out = cloneJsonSafe(motherBase);
      if (!subDelta || typeof subDelta !== 'object') return out;
      if (subDelta.mascot && typeof subDelta.mascot === 'object') {
        out.mascot = cloneJsonSafe(subDelta.mascot);
      }
      if (typeof subDelta.composerFrame === 'string' && VALID_COMPOSER_FRAMES.has(subDelta.composerFrame)) {
        out.composerFrame = subDelta.composerFrame;
      }
      if (typeof subDelta.composerFrameVariant === 'string' && subDelta.composerFrameVariant.trim()) {
        out.composerFrameVariant = subDelta.composerFrameVariant.trim();
      } else {
        out.composerFrameVariant = subDelta.id;
      }
      if (subDelta.frameStyle && typeof subDelta.frameStyle === 'object') {
        out.frameStyle = cloneJsonSafe(subDelta.frameStyle);
      }
      if (typeof subDelta.interactionFx === 'string' && VALID_INTERACTION_FX.has(subDelta.interactionFx)) {
        out.interactionFx = subDelta.interactionFx;
      }
      if (subDelta.buttonPalette && typeof subDelta.buttonPalette === 'object') {
        out.buttonPalette = cloneJsonSafe(subDelta.buttonPalette);
      }
      if (typeof subDelta.clickEffect === 'string' && VALID_CLICK_EFFECTS.has(subDelta.clickEffect)) {
        out.clickEffect = subDelta.clickEffect;
      }
      if (subDelta.clickPalette && typeof subDelta.clickPalette === 'object') {
        out.clickPalette = cloneJsonSafe(subDelta.clickPalette);
      }
      if (subDelta.accentOverrides && typeof subDelta.accentOverrides === 'object') {
        if (!out.colors || typeof out.colors !== 'object') out.colors = {};
        for (const [k, v] of Object.entries(subDelta.accentOverrides)) {
          if (!ALLOWED_ACCENT_OVERRIDE_KEYS.has(k) || !isSafeThemeCssVal(v)) continue;
          if (k === 'glow') {
            out.colors.accentGlow = v.trim();
            out.colors.glow = v.trim();
          } else {
            out.colors[k] = v.trim();
          }
        }
      }
      if (subDelta.chat && typeof subDelta.chat === 'object') {
        const baseChat = out.chat && typeof out.chat === 'object' ? cloneJsonSafe(out.chat) : {};
        for (const [k, v] of Object.entries(subDelta.chat)) {
          if (FORBIDDEN_PROTO_KEYS.has(k) || !ALLOWED_CHAT_KEYS.has(k) || !isSafeThemeCssVal(v)) continue;
          baseChat[k] = v.trim();
        }
        out.chat = baseChat;
      }
      if (subDelta.textPalette && typeof subDelta.textPalette === 'object') {
        const nextTp = {};
        for (const [k, v] of Object.entries(subDelta.textPalette)) {
          if (FORBIDDEN_PROTO_KEYS.has(k) || !ALLOWED_TEXT_PALETTE_KEYS.has(k) || !isSafeThemeCssVal(v)) continue;
          nextTp[k] = v.trim();
        }
        if (Object.keys(nextTp).length > 0) {
          out.textPalette = nextTp;
          if (!out.chat || typeof out.chat !== 'object') out.chat = {};
          if (nextTp.selectionBg && (!subDelta.chat || subDelta.chat.selectionBg === undefined)) {
            out.chat.selectionBg = nextTp.selectionBg;
          }
          if (nextTp.selectionText && (!subDelta.chat || subDelta.chat.selectionFg === undefined)) {
            out.chat.selectionFg = nextTp.selectionText;
          }
        }
      }
      if (subDelta.gradientPalette && typeof subDelta.gradientPalette === 'object') {
        const nextGp = {};
        for (const [k, v] of Object.entries(subDelta.gradientPalette)) {
          if (FORBIDDEN_PROTO_KEYS.has(k) || !ALLOWED_GRADIENT_PALETTE_KEYS.has(k) || !isSafeThemeCssVal(v)) continue;
          nextGp[k] = v.trim();
        }
        if (Object.keys(nextGp).length > 0) {
          out.gradientPalette = nextGp;
        }
      }
      if (subDelta.backdropPalette && typeof subDelta.backdropPalette === 'object') {
        const nextBp = {};
        for (const [k, v] of Object.entries(subDelta.backdropPalette)) {
          if (FORBIDDEN_PROTO_KEYS.has(k) || !ALLOWED_BACKDROP_PALETTE_KEYS.has(k)) continue;
          if (k === 'spectrumStops' || k === 'horizonStops') {
            if (Array.isArray(v) && v.length === 4 && v.every((c) => isSafeThemeCssVal(c))) {
              nextBp[k] = v.map((c) => String(c).trim());
            }
          } else if (isSafeThemeCssVal(v)) {
            nextBp[k] = v.trim();
          }
        }
        if (Object.keys(nextBp).length > 0) {
          out.backdropPalette = nextBp;
        }
      }
      out.chat = deriveChatPaletteFallback(out);
      if (subDelta.appIcon) out.appIcon = subDelta.appIcon;
      if (subDelta.appIconPath) out.appIconPath = subDelta.appIconPath;
      if (subDelta.appIconPreview) out.appIconPreview = subDelta.appIconPreview;
      out.activeSubthemeId = subDelta.id;
      out.activeSubthemeName = subDelta.name || subDelta.id;
      out.activeSubthemeNameEn = subDelta.nameEn || subDelta.name || subDelta.id;
      out.activeSubthemeBadge = subDelta.badge || '';
      out.activeSubthemeBadgeEn = subDelta.badgeEn || subDelta.badge || '';
      return out;
    }

    function applyTheme(themeIdOrPayload) {
      if (destroyed) return { applied: false, reason: 'destroyed' };

      let nextTheme = null;
      let nextCss = null;
      let nextThemeHash = currentThemeHash;

      if (typeof themeIdOrPayload === 'string') {
        const rawStr = themeIdOrPayload.trim();
        const colonIdx = rawStr.indexOf(':');
        const id = colonIdx > 0 ? rawStr.slice(0, colonIdx).trim() : rawStr;
        const explicitSub = colonIdx > 0 ? rawStr.slice(colonIdx + 1).trim() : '';
        if (!id || !themesMap || !themesMap[id]) {
          return { applied: false, reason: 'unknown-theme', themeId: id };
        }
        const desiredSub = explicitSub || config.themeSubthemes?.[id] || '';
        const motherBase = motherThemesMap?.[id];
        const subList = subthemesByMother?.[id];
        if (motherBase && Array.isArray(subList) && subList.length > 0) {
          const fallbackSubId = motherBase.defaultSubtheme || subList[0]?.id || '';
          const matchedSub =
            (desiredSub && subList.find((s) => s && s.id === desiredSub)) ||
            (desiredSub ? subList.find((s) => s && s.id === fallbackSubId) || subList[0] : null);
          if (matchedSub) {
            nextTheme = applySubthemeToMotherRuntime(motherBase, matchedSub);
            nextTheme.subthemes = Array.isArray(themesMap[id].subthemes) ? themesMap[id].subthemes.slice() : motherBase.subthemes || [];
            themesMap[id] = nextTheme;
            nextCss = buildThemeCssVarsFallback(nextTheme);
            config = {
              ...config,
              themeSubthemes: { ...(config.themeSubthemes || {}), [id]: matchedSub.id },
            };
          }
        }
        if (!nextTheme) {
          nextTheme = themesMap[id];
          nextCss = (themeCssById && themeCssById[id]) || buildThemeCssVarsFallback(nextTheme);
        }
        config = {
          ...config,
          theme: nextTheme.id,
          themeOverrides: {},
          palette: nextTheme.id === 'ember' ? 'warm' : 'obsidian',
        };
      } else if (themeIdOrPayload && typeof themeIdOrPayload === 'object') {
        const p = themeIdOrPayload;
        if (p.codeHash && currentCodeHash && p.codeHash !== currentCodeHash) {
          return { applied: false, reason: 'code-hash-mismatch' };
        }
        if (p.themesMap && typeof p.themesMap === 'object') {
          themesMap = { ...p.themesMap };
        }
        if (p.motherThemesMap && typeof p.motherThemesMap === 'object') {
          motherThemesMap = { ...p.motherThemesMap };
        }
        if (p.subthemesByMother && typeof p.subthemesByMother === 'object') {
          subthemesByMother = { ...p.subthemesByMother };
        }
        if (Array.isArray(p.catalog)) {
          themeCatalog = p.catalog.slice();
        }
        if (p.themeCssById && typeof p.themeCssById === 'object') {
          themeCssById = { ...p.themeCssById };
        }
        if (p.config && typeof p.config === 'object') {
          config = normalizeConfig({ ...config, ...p.config });
        }
        nextTheme =
          (p.theme && typeof p.theme === 'object' && p.theme) ||
          (p.activeTheme && typeof p.activeTheme === 'object' && p.activeTheme) ||
          (typeof p.themeId === 'string' && themesMap?.[p.themeId]) ||
          null;
        if (!nextTheme) {
          return { applied: false, reason: 'missing-theme' };
        }
        if (typeof p.subthemeId === 'string' && p.subthemeId.trim() && !p.theme && !p.activeTheme) {
          const targetSubId = p.subthemeId.trim();
          const mBase = motherThemesMap?.[nextTheme.id] || nextTheme;
          const sList = subthemesByMother?.[nextTheme.id] || [];
          const foundSub = sList.find((s) => s && s.id === targetSubId);
          if (!foundSub) {
            return { applied: false, reason: 'unknown-subtheme', themeId: nextTheme.id, subthemeId: targetSubId };
          }
          nextTheme = applySubthemeToMotherRuntime(mBase, foundSub);
          nextTheme.subthemes = Array.isArray(themesMap?.[nextTheme.id]?.subthemes)
            ? themesMap[nextTheme.id].subthemes.slice()
            : mBase.subthemes || [];
          if (themesMap) themesMap[nextTheme.id] = nextTheme;
        }
        const nextSubMap = nextTheme.activeSubthemeId
          ? { ...(config.themeSubthemes || {}), [nextTheme.id]: nextTheme.activeSubthemeId }
          : config.themeSubthemes;
        config = { ...config, theme: nextTheme.id, themeSubthemes: normalizeThemeSubthemes(nextSubMap) };
        nextCss =
          typeof p.themeCss === 'string'
            ? p.themeCss
            : (themeCssById && !p.subthemeId && themeCssById[nextTheme.id]) || buildThemeCssVarsFallback(nextTheme);
        if (typeof p.themeHash === 'string') {
          nextThemeHash = p.themeHash;
        }
        if (typeof p.buildHash === 'string' && api) {
          api.__buildHash = p.buildHash;
        }
      } else {
        return { applied: false, reason: 'invalid-argument' };
      }

      activeTheme = nextTheme;
      activeThemeCss = String(nextCss || '');
      currentThemeHash = nextThemeHash;
      if (api) api.__themeHash = currentThemeHash;

      // Sync catalog summary activeSubthemeId for the active mother theme
      if (Array.isArray(themeCatalog)) {
        themeCatalog = themeCatalog.map((item) =>
          item && item.id === activeTheme.id
            ? {
                ...item,
                activeSubthemeId: activeTheme.activeSubthemeId || null,
                activeSubthemeName: activeTheme.activeSubthemeName || null,
                activeSubthemeNameEn: activeTheme.activeSubthemeNameEn || null,
                ...(activeTheme.appIconPreview ? { appIconPreview: activeTheme.appIconPreview } : {}),
              }
            : item
        );
      }

      // 1. Update #orca-prism-theme-vars textContent in place (zero-flash: never touch #orca-prism-style)
      runGuardedMut(() => {
        if (!themeStyleEl || !themeStyleEl.isConnected) {
          themeStyleEl = doc.getElementById(THEME_STYLE_ID);
          if (!themeStyleEl) {
            themeStyleEl = doc.createElement('style');
            themeStyleEl.id = THEME_STYLE_ID;
            themeStyleEl.setAttribute('data-orca-prism-owned', '1');
            if (styleEl && styleEl.parentNode) {
              styleEl.parentNode.insertBefore(themeStyleEl, styleEl.nextSibling);
            } else {
              (doc.head || html).appendChild(themeStyleEl);
            }
          }
        }
        themeStyleEl.textContent = activeThemeCss;
      });

      // 2. Update root attributes
      applyRootAttributes();

      // 3. Refresh WebGL2 backdrop, rim canvas, composer altar, vial/popovers, effort slider, and usage panel in place
      const themeArg = isCustomThemeActive() ? activeTheme : null;
      tagPrismBoxes();
      syncComposerFrames();
      syncClickEffects();
      safe(() => buttonFxCtl?.syncTheme?.(activeTheme?.buttonPalette || null));
      safe(() => backdropCtl?.refreshTheme?.(themeArg));
      safe(() => wallpaperCtl?.refreshTheme?.());
      safe(() => rimCtl?.refreshTheme?.());
      safe(() => contextVialCtl?.refreshTheme?.(themeArg));
      safe(() => effortSliderCtl?.refreshTheme?.(themeArg));
      safe(() => usagePanelCtl?.refreshTheme?.(themeArg));
      safe(() => settingsThemesCtl?.refreshTheme?.(themeArg));
      safe(() => iconPickerCtl?.refreshTheme?.(themeArg));

      // 4. Smoothly update mascot (never touches streamTelemetryCtl!)
      syncMascot(true);
      safe(() => mascotAutoYieldCtl?.sync?.(true));

      // 5. Update runtime state
      runtimeState.activeThemeId = activeTheme.id;
      runtimeState.activeSubthemeId = activeTheme.activeSubthemeId || null;
      runtimeState.activeSubthemeName = activeTheme.activeSubthemeName || null;
      runtimeState.availableSubthemes = Array.isArray(activeTheme.subthemes) ? activeTheme.subthemes.slice() : [];
      runtimeState.interactionFx = resolveInteractionFx();
      runtimeState.clickEffect = resolveClickEffect();
      runtimeState.composerFrame = resolveComposerFrame();
      runtimeState.composerClearance = computeComposerClearance(resolveEffectiveMascotConfig(), runtimeState.composerFrame);
      runtimeState.mascotMode = mascotCtl?.mode || (mascotCtl ? 'pixel-rig' : 'off');
      syncPhase2State();

      return {
        applied: true,
        activeThemeId: activeTheme.id,
        activeSubthemeId: activeTheme.activeSubthemeId || null,
        activeSubthemeName: activeTheme.activeSubthemeName || null,
        interactionFx: runtimeState.interactionFx,
        mascotMode: runtimeState.mascotMode,
        themeHash: currentThemeHash,
      };
    }

    function applySubtheme(subthemeId, targetThemeId = null) {
      if (destroyed) return { applied: false, reason: 'destroyed' };
      const subId = typeof subthemeId === 'string' ? subthemeId.trim() : '';
      const motherId =
        typeof targetThemeId === 'string' && targetThemeId.trim()
          ? targetThemeId.trim()
          : activeTheme?.id || config.theme || 'obsidian';
      if (!subId) return { applied: false, reason: 'missing-subtheme', themeId: motherId };
      const motherBase = motherThemesMap?.[motherId] || themesMap?.[motherId];
      const subList = subthemesByMother?.[motherId] || [];
      if (!motherBase || !Array.isArray(subList) || subList.length === 0) {
        return { applied: false, reason: 'no-subthemes', themeId: motherId, subthemeId: subId };
      }
      const subDelta = subList.find((s) => s && s.id === subId);
      if (!subDelta) {
        return { applied: false, reason: 'unknown-subtheme', themeId: motherId, subthemeId: subId };
      }
      const nextTheme = applySubthemeToMotherRuntime(motherBase, subDelta);
      nextTheme.subthemes = Array.isArray(themesMap?.[motherId]?.subthemes)
        ? themesMap[motherId].subthemes.slice()
        : motherBase.subthemes || [];
      if (themesMap) themesMap[motherId] = nextTheme;
      const nextCss = buildThemeCssVarsFallback(nextTheme);
      if (themeCssById) themeCssById[motherId] = nextCss;
      const nextSubMap = { ...(config.themeSubthemes || {}), [motherId]: subDelta.id };
      return applyTheme({
        theme: nextTheme,
        themeCss: nextCss,
        config: {
          theme: motherId,
          themeSubthemes: nextSubMap,
          palette: motherId === 'ember' ? 'warm' : 'obsidian',
        },
      });
    }

    function getThemesCatalogInfo() {
      return {
        activeThemeId: activeTheme?.id || config.theme || 'obsidian',
        activeSubthemeId: activeTheme?.activeSubthemeId || null,
        catalog: themeCatalog.slice(),
      };
    }

    let iconApplyMutex = Promise.resolve();
    let iconRequestSeq = 0;
    const pendingIconApplies = new Map();

    function getIconSyncState() {
      return { ...iconSyncState };
    }

    function setIconSyncState(payload) {
      if (destroyed) return { updated: false, reason: 'destroyed' };
      if (payload && typeof payload === 'object' && payload.type === 'icon-apply-result') {
        if (payload.iconState && typeof payload.iconState === 'object') {
          iconSyncState = normalizeIconSyncState({
            ...iconSyncState,
            ...payload.iconState,
            orcaAppIcon: payload.ok ? 'custom' : iconSyncState.orcaAppIcon,
          });
          config = { ...config, autoSyncOrcaIcon: iconSyncState.autoSyncOrcaIcon !== false };
        }
        const reqId = typeof payload.requestId === 'string' ? payload.requestId : '';
        const pending = reqId ? pendingIconApplies.get(reqId) : null;
        if (pending) {
          pendingIconApplies.delete(reqId);
          clearTimeout(pending.timer);
          pending.resolve(payload);
        }
        safe(() => iconPickerCtl?.refreshIconState?.(getIconSyncState()));
        syncPhase2State();
        return { updated: true, resolvedRequest: Boolean(pending), state: getIconSyncState() };
      }

      iconSyncState = normalizeIconSyncState({ ...iconSyncState, ...(payload || {}) });
      config = { ...config, autoSyncOrcaIcon: iconSyncState.autoSyncOrcaIcon !== false };
      safe(() => iconPickerCtl?.refreshIconState?.(getIconSyncState()));
      syncPhase2State();
      return { updated: true, state: getIconSyncState() };
    }

    async function runApplyOrcaIcon(themeId) {
      if (destroyed) return { ok: false, error: 'destroyed' };
      const cleanId = typeof themeId === 'string' ? themeId.trim() : '';
      if (!cleanId) return { ok: false, error: 'missing-theme-id' };
      if (typeof win.__orcaPrismBridge !== 'function') {
        return { ok: false, error: 'no-bridge' };
      }
      const settingsApi = win?.api?.settings;
      if (!settingsApi || typeof settingsApi.set !== 'function') {
        return { ok: false, error: 'no-settings-api' };
      }

      iconSyncState = { ...iconSyncState, busy: true, error: null };
      safe(() => iconPickerCtl?.refreshIconState?.(getIconSyncState()));
      syncPhase2State();

      try {
        // Step A: Read previous appIcon setting & delete cached custom.png (dt++) FIRST
        let prevSettings = null;
        if (typeof settingsApi.get === 'function') {
          prevSettings = await Promise.resolve(settingsApi.get()).catch(() => null);
        }
        const wasCustom =
          prevSettings && typeof prevSettings.appIcon === 'string'
            ? prevSettings.appIcon === 'custom'
            : Boolean(iconPickerCtl?.isNativeCustomActive?.());

        const removeCustomFn = win?.api?.appIcon?.removeCustom;
        if (typeof removeCustomFn === 'function') {
          await Promise.resolve(removeCustomFn());
        }

        // Step B: Ask daemon via __orcaPrismBridge to write custom.png and wait for confirmation
        const requestId = `icon_${Date.now()}_${++iconRequestSeq}`;
        const bridgeRes = await new Promise((resolve) => {
          const timer = setTimeout(() => {
            pendingIconApplies.delete(requestId);
            resolve({
              type: 'icon-apply-result',
              requestId,
              ok: false,
              themeId: cleanId,
              error: 'daemon-timeout',
            });
          }, 8000);
          if (typeof timer.unref === 'function') timer.unref();
          pendingIconApplies.set(requestId, { resolve, timer });
          const sent = sendBridgeMessage({ type: 'apply-orca-icon', themeId: cleanId, requestId });
          if (!sent) {
            clearTimeout(timer);
            pendingIconApplies.delete(requestId);
            resolve({
              type: 'icon-apply-result',
              requestId,
              ok: false,
              themeId: cleanId,
              error: 'bridge-send-failed',
            });
          }
        });

        if (destroyed) return { ok: false, error: 'destroyed' };
        if (!bridgeRes || !bridgeRes.ok) {
          const errMsg = (bridgeRes && bridgeRes.error) || 'Failed to apply Orca icon';
          iconSyncState = { ...iconSyncState, busy: false, error: errMsg };
          safe(() => iconPickerCtl?.refreshIconState?.(getIconSyncState()));
          syncPhase2State();
          return { ok: false, themeId: cleanId, error: errMsg };
        }

        // Step D: Force Orca main process to reload custom.png (after dt++ above)
        if (wasCustom) {
          await Promise.resolve(settingsApi.set({ appIcon: 'classic' }));
          await Promise.resolve(settingsApi.set({ appIcon: 'custom' }));
        } else {
          await Promise.resolve(settingsApi.set({ appIcon: 'custom' }));
        }

        let customPreviewRes = null;
        const readPreviewFn = win?.api?.appIcon?.readCustomPreview;
        if (typeof readPreviewFn === 'function') {
          customPreviewRes = await Promise.resolve(readPreviewFn()).catch(() => null);
        }

        const catItem = themeCatalog.find((t) => t && t.id === cleanId) || null;
        const previewUrl =
          bridgeRes.previewDataUrl ||
          (catItem && catItem.appIconPreview) ||
          (customPreviewRes && customPreviewRes.dataUrl) ||
          null;

        iconSyncState = normalizeIconSyncState({
          ...iconSyncState,
          ...(bridgeRes.iconState || {}),
          activeIconThemeId: cleanId,
          customIconExists: true,
          orcaAppIcon: 'custom',
          busy: false,
          error: null,
        });

        if (previewUrl) {
          safe(() => iconPickerCtl?.applyPreviewOverride?.(previewUrl));
        }
        safe(() => iconPickerCtl?.refreshIconState?.(getIconSyncState()));
        syncPhase2State();

        return { ok: true, themeId: cleanId, previewDataUrl: previewUrl, iconState: getIconSyncState() };
      } catch (err) {
        const errMsg = err?.message || String(err);
        iconSyncState = { ...iconSyncState, busy: false, error: errMsg };
        safe(() => iconPickerCtl?.refreshIconState?.(getIconSyncState()));
        syncPhase2State();
        return { ok: false, themeId: cleanId, error: errMsg };
      }
    }

    function applyOrcaIcon(themeId) {
      if (destroyed) return Promise.resolve({ ok: false, error: 'destroyed' });
      const run = () => runApplyOrcaIcon(themeId);
      const next = iconApplyMutex.then(run, run);
      iconApplyMutex = next.catch(() => {});
      return next;
    }

    function setAutoSyncOrcaIcon(enabled) {
      if (destroyed) return { ok: false, reason: 'destroyed' };
      const nextEnabled = Boolean(enabled);
      config = { ...config, autoSyncOrcaIcon: nextEnabled };
      iconSyncState = { ...iconSyncState, autoSyncOrcaIcon: nextEnabled };
      safe(() => iconPickerCtl?.refreshIconState?.(getIconSyncState()));
      syncPhase2State();
      const sent = sendBridgeMessage({ type: 'set-auto-sync-orca-icon', enabled: nextEnabled });
      return { ok: true, enabled: nextEnabled, dispatched: sent, iconState: getIconSyncState() };
    }

    function handleNativeAppIconChanged(appIcon, meta = {}) {
      if (destroyed) return;
      const nextIcon = typeof appIcon === 'string' && appIcon ? appIcon : null;
      if (meta && meta.removedCustom) {
        iconSyncState = {
          ...iconSyncState,
          orcaAppIcon: nextIcon || 'classic',
          activeIconThemeId: null,
          customIconExists: false,
          error: null,
        };
        sendBridgeMessage({ type: 'refresh-orca-icon-state' });
      } else {
        iconSyncState = {
          ...iconSyncState,
          orcaAppIcon: nextIcon,
          error: null,
        };
      }
      safe(() => iconPickerCtl?.refreshIconState?.(getIconSyncState()));
      syncPhase2State();
    }

    function handleUiSelectTheme(themeId) {
      const res = applyTheme(themeId);
      if (res && res.applied) {
        safe(() => {
          if (typeof win.__orcaPrismBridge === 'function') {
            win.__orcaPrismBridge(
              JSON.stringify({
                type: 'set-theme',
                themeId: res.activeThemeId,
                subthemeId: res.activeSubthemeId || undefined,
              })
            );
          }
        });
        if (
          config.autoSyncOrcaIcon !== false &&
          typeof win.__orcaPrismBridge === 'function' &&
          typeof win?.api?.settings?.set === 'function'
        ) {
          const item = themeCatalog.find((t) => t && t.id === res.activeThemeId);
          if (item && (item.appIconPreview || item.exportedIconPath)) {
            applyOrcaIcon(res.activeThemeId).catch(() => {});
          }
        }
      }
      return res;
    }

    function handleUiSelectSubtheme(subthemeId, themeId = null) {
      const res = applySubtheme(subthemeId, themeId);
      if (res && res.applied) {
        safe(() => {
          if (typeof win.__orcaPrismBridge === 'function') {
            win.__orcaPrismBridge(
              JSON.stringify({
                type: 'set-theme-subtheme',
                themeId: res.activeThemeId,
                subthemeId: res.activeSubthemeId,
              })
            );
          }
        });
        if (
          config.autoSyncOrcaIcon !== false &&
          typeof win.__orcaPrismBridge === 'function' &&
          typeof win?.api?.settings?.set === 'function'
        ) {
          const subSummary = (activeTheme?.subthemes || []).find((s) => s && s.id === res.activeSubthemeId);
          if (subSummary && subSummary.hasCustomIcon) {
            applyOrcaIcon(res.activeThemeId).catch(() => {});
          }
        }
      }
      return res;
    }

    function getUpdateState() {
      return { ...updateState };
    }

    function setUpdateState(nextState) {
      if (destroyed) return { updated: false, reason: 'destroyed' };
      updateState = normalizeUpdateState(nextState);
      config = { ...config, autoCheckUpdates: updateState.autoCheckUpdates !== false };
      safe(() => settingsThemesCtl?.refreshUpdateState?.(getUpdateState()));
      syncPhase2State();
      return { updated: true, state: getUpdateState() };
    }

    function sendBridgeMessage(payload) {
      if (destroyed) return false;
      if (typeof win.__orcaPrismBridge !== 'function') return false;
      safe(() => {
        win.__orcaPrismBridge(JSON.stringify(payload));
      });
      return true;
    }

    function checkForUpdates() {
      if (destroyed) return { ok: false, reason: 'destroyed' };
      const sent = sendBridgeMessage({ type: 'update-check' });
      if (sent) {
        setUpdateState({ ...updateState, status: 'checking', error: null });
      }
      return { ok: sent, reason: sent ? 'dispatched' : 'no-bridge', state: getUpdateState() };
    }

    function installUpdate() {
      if (destroyed) return { ok: false, reason: 'destroyed' };
      const sent = sendBridgeMessage({ type: 'update-install' });
      if (sent) {
        setUpdateState({ ...updateState, status: 'downloading', error: null });
      }
      return { ok: sent, reason: sent ? 'dispatched' : 'no-bridge', state: getUpdateState() };
    }

    function setAutoCheckUpdates(enabled) {
      if (destroyed) return { ok: false, reason: 'destroyed' };
      const nextEnabled = Boolean(enabled);
      config = { ...config, autoCheckUpdates: nextEnabled };
      setUpdateState({ ...updateState, autoCheckUpdates: nextEnabled });
      const sent = sendBridgeMessage({ type: 'update-set-auto', enabled: nextEnabled });
      return { ok: true, enabled: nextEnabled, dispatched: sent, state: getUpdateState() };
    }

    function setAutoBridgeState(enabled) {
      if (destroyed) return { updated: false, reason: 'destroyed' };
      const nextEnabled = Boolean(enabled);
      config = { ...config, autoBridgeColdLaunch: nextEnabled };
      safe(() => settingsThemesCtl?.refreshAutoBridgeState?.(nextEnabled));
      syncPhase2State();
      return { updated: true, autoBridgeColdLaunch: nextEnabled };
    }

    function setAutoBridgeColdLaunch(enabled) {
      if (destroyed) return { ok: false, reason: 'destroyed' };
      const nextEnabled = Boolean(enabled);
      config = { ...config, autoBridgeColdLaunch: nextEnabled };
      safe(() => settingsThemesCtl?.refreshAutoBridgeState?.(nextEnabled));
      syncPhase2State();
      const sent = sendBridgeMessage({ type: 'cold-launch-set', enabled: nextEnabled });
      return { ok: true, enabled: nextEnabled, dispatched: sent, autoBridgeColdLaunch: nextEnabled };
    }

    function getHiddenQuotaProviders() {
      return Array.isArray(config.hiddenQuotaProviders) ? config.hiddenQuotaProviders.slice() : [];
    }

    function getKnownQuotaProviders() {
      const out = [];
      const seen = new Set();
      const add = (tok) => {
        if (typeof tok !== 'string') return;
        const norm = normalizeHiddenQuotaProviders([tok])[0] || '';
        if (!norm || seen.has(norm)) return;
        seen.add(norm);
        out.push(norm);
      };
      const vialKeys = contextVialCtl?.getDebugState?.()?.availableQuotaKeys || [];
      for (const k of vialKeys) add(k);
      doc.querySelectorAll?.('[data-orca-prism-provider]').forEach((el) => {
        add(el.getAttribute('data-orca-prism-provider'));
      });
      for (const h of getHiddenQuotaProviders()) add(h);
      return out;
    }

    function setHiddenQuotaProviders(nextList) {
      if (destroyed) return { updated: false, reason: 'destroyed' };
      const normalized = normalizeHiddenQuotaProviders(nextList);
      config = { ...config, hiddenQuotaProviders: normalized };
      safe(() => contextVialCtl?.updateConfig?.({ hiddenQuotaProviders: normalized }));
      safe(() => usagePanelCtl?.updateConfig?.({ hiddenQuotaProviders: normalized }));
      safe(() => settingsThemesCtl?.refreshHiddenQuotaProviders?.(normalized));
      syncPhase2State();
      return { updated: true, hiddenQuotaProviders: normalized.slice() };
    }

    function handleUiChangeHiddenQuotaProviders(nextList) {
      if (destroyed) return { ok: false, reason: 'destroyed' };
      const res = setHiddenQuotaProviders(nextList);
      const nextHidden = res.hiddenQuotaProviders || [];
      const sent = sendBridgeMessage({ type: 'set-hidden-quota-providers', hiddenQuotaProviders: nextHidden });
      return { ok: true, dispatched: sent, hiddenQuotaProviders: nextHidden };
    }

    function getWallpaper() {
      return normalizeWallpaper(config.wallpaper);
    }

    function setWallpaper(next) {
      if (destroyed) return { updated: false, reason: 'destroyed' };
      const wp = normalizeWallpaper(next);
      config = { ...config, wallpaper: wp };
      applyRootAttributes();
      safe(() => wallpaperCtl?.setWallpaper?.(wp));
      safe(() => settingsThemesCtl?.refreshWallpaper?.(wp));
      syncPhase2State();
      return { updated: true, wallpaper: wp };
    }

    function handleUiChangeWallpaper(next) {
      if (destroyed) return { ok: false, reason: 'destroyed' };
      const res = setWallpaper(next);
      const wp = res.wallpaper || 'daylight-blinds';
      const sent = sendBridgeMessage({ type: 'set-wallpaper', wallpaper: wp });
      return { ok: true, dispatched: sent, wallpaper: wp };
    }

    const GLOBAL_FONT_MAP = {
      default: { app: 'Geist', chat: '', terminal: 'Cascadia Mono' },
      'source-han-sans': { app: '思源黑体', chat: '思源黑体', terminal: '思源黑体' },
      'source-han-serif': { app: '思源宋体', chat: '思源宋体', terminal: '思源宋体' },
    };

    function buildFontStack(family) {
      const base = '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      return family ? '"' + family + '", "Geist", ' + base : '"Geist", ' + base;
    }

    function findReactSettingsUpdater() {
      try {
        const sec = doc.querySelector('[data-settings-section="appearance"]') || doc.querySelector('[data-settings-section]');
        if (!sec) return null;
        const nodes = sec.querySelectorAll('input[role="combobox"], button[role="combobox"], input, button');
        for (let i = 0; i < nodes.length; i++) {
          const el = nodes[i];
          const fk = Object.keys(el).find((k) => k.indexOf('__reactFiber$') === 0);
          if (!fk) continue;
          let fiber = el[fk];
          for (let d = 0; fiber && d < 120; d++, fiber = fiber.return) {
            const p = fiber.memoizedProps;
            if (p && typeof p.updateSettings === 'function' && p.settings && typeof p.settings === 'object') {
              return { updateSettings: p.updateSettings, settings: p.settings };
            }
          }
        }
      } catch (e) {}
      return null;
    }

    function applyGlobalFontDom(fontId, persistToOrca) {
      const id = normalizeGlobalFont(fontId);
      const def = GLOBAL_FONT_MAP[id] || GLOBAL_FONT_MAP.default;
      const rootStyle = doc.documentElement && doc.documentElement.style;
      if (rootStyle) {
        const appStack = buildFontStack(def.app === 'Geist' ? '' : def.app);
        rootStyle.setProperty('--app-font-family', appStack);
        rootStyle.setProperty('--font-sans', appStack);
        const chatRoot = doc.querySelector('[data-native-chat-root]');
        if (chatRoot && chatRoot.style) chatRoot.style.setProperty('--chat-font-family', buildFontStack(def.chat));
      }
      if (persistToOrca) {
        const react = findReactSettingsUpdater();
        if (react && react.settings) {
          const prev = react.settings.nativeChatAppearance || {};
          const patch = {
            appFontFamily: def.app,
            terminalFontFamily: def.terminal,
            nativeChatAppearance: Object.assign({}, prev, { fontFamily: def.chat }),
          };
          try {
            const ret = react.updateSettings(patch);
            if (ret && typeof ret.catch === 'function') ret.catch(function () {});
          } catch (e) {}
        } else if (win.api && win.api.settings && typeof win.api.settings.set === 'function') {
          safe(function () {
            Promise.resolve(win.api.settings.get ? win.api.settings.get() : null)
              .then(function (current) {
                const prev = current && current.nativeChatAppearance ? current.nativeChatAppearance : {};
                return win.api.settings.set({
                  appFontFamily: def.app,
                  terminalFontFamily: def.terminal,
                  nativeChatAppearance: Object.assign({}, prev, { fontFamily: def.chat }),
                });
              })
              .catch(function () {});
          });
        }
      }
      return id;
    }

    function getGlobalFont() {
      return normalizeGlobalFont(config.globalFont);
    }

    function setGlobalFont(next) {
      if (destroyed) return { updated: false, reason: 'destroyed' };
      const id = applyGlobalFontDom(next, true);
      config = { ...config, globalFont: id };
      safe(() => settingsThemesCtl?.refreshGlobalFont?.(id));
      syncPhase2State();
      return { updated: true, globalFont: id };
    }

    function handleUiChangeGlobalFont(next) {
      if (destroyed) return { ok: false, reason: 'destroyed' };
      const res = setGlobalFont(next);
      const id = res.globalFont || 'default';
      const sent = sendBridgeMessage({ type: 'set-global-font', globalFont: id });
      return { ok: true, dispatched: sent, globalFont: id };
    }

    if (contextVialApi && config.contextVial) {
      contextVialCtl = contextVialApi.createContextVialController({
        doc,
        win,
        telemetryApi: streamTelemetryApi,
        vialCore: vialCoreApi,
        forecastApi: G.__ORCA_PRISM_USAGE_FORECAST__ || null,
        prismRim: rimCtl,
        onStateChange: syncPhase2State,
        getTelemetry: () => streamTelemetryCtl?.getSnapshot?.() || {},
        clearTelemetryHistory: () => streamTelemetryCtl?.clearHistory?.(),
        getConfig: () => config,
        getTheme: () => (isCustomThemeActive() ? activeTheme : null),
        isDarkTheme,
        isMotionReduced,
        runGuardedMut,
      });
    }

    if (effortSliderApi && config.effortSlider) {
      effortSliderCtl = effortSliderApi.createEffortSliderController({
        doc,
        win,
        effortVisuals: effortVisualsApi,
        getConfig: () => config,
        getTheme: () => (isCustomThemeActive() ? activeTheme : null),
        isDarkTheme,
        isMotionReduced,
        runGuardedMut,
      });
    }

    if (usagePanelApi && config.usageComponent) {
      usagePanelCtl = usagePanelApi.mountUsagePanel({
        config,
        prismRim: rimCtl,
        telemetryApi: streamTelemetryApi,
        doc,
        win,
        getConfig: () => config,
        getTheme: () => (isCustomThemeActive() ? activeTheme : null),
        isDarkTheme,
        isMotionReduced,
        runGuardedMut,
      });
    }

    if (settingsThemesApi) {
      settingsThemesCtl = settingsThemesApi.createSettingsThemesController({
        doc,
        win,
        themesDirDisplay,
        getThemeCatalog: getThemesCatalogInfo,
        getUpdateState,
        getAutoBridgeColdLaunch: () => config.autoBridgeColdLaunch === true,
        getHiddenQuotaProviders,
        getKnownQuotaProviders,
        onSelectTheme: handleUiSelectTheme,
        onSelectSubtheme: handleUiSelectSubtheme,
        onApplyThemeIcon: applyOrcaIcon,
        onCheckUpdates: checkForUpdates,
        onInstallUpdate: installUpdate,
        onToggleAutoCheckUpdates: setAutoCheckUpdates,
        onToggleAutoBridgeColdLaunch: setAutoBridgeColdLaunch,
        onChangeHiddenQuotaProviders: handleUiChangeHiddenQuotaProviders,
        getWallpaper,
        onChangeWallpaper: handleUiChangeWallpaper,
        getGlobalFont,
        onChangeGlobalFont: handleUiChangeGlobalFont,
        onStateChange: syncPhase2State,
        runGuardedMut,
      });
    }

    if (config.globalFont && config.globalFont !== 'default') {
      safe(() => applyGlobalFontDom(config.globalFont, true));
    }

    if (G.__orcaPrismMessageDelete && isFn(G.__orcaPrismMessageDelete.createMessageDeleteController)) {
      messageDeleteCtl = G.__orcaPrismMessageDelete.createMessageDeleteController({ doc, win });
    }

    if (G.__orcaPrismFontAliases && isFn(G.__orcaPrismFontAliases.createFontAliasController)) {
      fontAliasCtl = G.__orcaPrismFontAliases.createFontAliasController({ win });
    }

    if (G.__orcaPrismTurnNotify && isFn(G.__orcaPrismTurnNotify.createTurnNotifyController)) {
      turnNotifyCtl = G.__orcaPrismTurnNotify.createTurnNotifyController({ doc, win });
    }

    if (iconPickerApi) {
      iconPickerCtl = iconPickerApi.createIconPickerController({
        doc,
        win,
        getThemeCatalog: getThemesCatalogInfo,
        getIconState: getIconSyncState,
        onSelectIcon: applyOrcaIcon,
        onToggleAutoSync: setAutoSyncOrcaIcon,
        onNativeAppIconChanged: handleNativeAppIconChanged,
        onStateChange: syncPhase2State,
        runGuardedMut,
      });
    }

    if (buttonFxApi && isFn(buttonFxApi.createButtonFxController)) {
      buttonFxCtl = buttonFxApi.createButtonFxController({
        doc,
        win,
        buttonPalette: activeTheme?.buttonPalette || null,
        isMotionReduced,
        isDestroyed: () => destroyed,
        runGuardedMut,
      });
      runtimeState.buttonFxActive = Boolean(buttonFxCtl?.getDebugState?.()?.active);
    }

    tagPrismBoxes();
    syncComposerFrames();
    syncMascot();
    mascotAutoYieldCtl = createMascotAutoYieldController();
    caretCtl?.queue(false, true, true, false);
    syncPhase2State();

    // Window blur / focus power management
    const onWinBlur = () => {
      windowBlurred = true;
      setAttrIfChanged(html, 'data-ag-cs-win-blur', '1');
      backdropCtl?.pause?.();
      wallpaperCtl?.pause?.();
    };
    const onWinFocus = () => {
      windowBlurred = false;
      setAttrIfChanged(html, 'data-ag-cs-win-blur', '0');
      backdropCtl?.resume?.();
      wallpaperCtl?.resume?.();
    };
    win.addEventListener('blur', onWinBlur);
    win.addEventListener('focus', onWinFocus);
    cleanups.push(() => {
      win.removeEventListener('blur', onWinBlur);
      win.removeEventListener('focus', onWinFocus);
    });

    // Debounced DOM observer for Orca tab switches, composer mounts, dialogs, and streaming replies
    let syncTimer = 0;
    const scheduleDomSync = () => {
      if (destroyed || syncTimer) return;
      syncTimer = setTimeout(() => {
        syncTimer = 0;
        if (destroyed) return;
        tagPrismBoxes();
        syncComposerFrames();
        syncMascot();
        safe(() => mascotAutoYieldCtl?.sync?.(true));
        backdropCtl?.syncStatus?.();
        wallpaperCtl?.sync?.();
        streamTelemetryCtl?.sync?.();
        contextVialCtl?.sync?.();
        effortSliderCtl?.sync?.();
        usagePanelCtl?.sync?.();
        settingsThemesCtl?.sync?.();
        iconPickerCtl?.sync?.();
        messageDeleteCtl?.sync?.();
        turnNotifyCtl?.sync?.();
        syncPhase2State();
      }, 65);
    };

    const domObserver = new MutationObserver((records) => {
      if (destroyed || guardedDepth > 0) return;
      let needsSync = false;
      for (const m of records) {
        if (m.type === 'characterData' && m.target?.nodeType === 3) {
          const prevLen = textLenMap.get(m.target) || 0;
          const nextLen = m.target.data?.length || 0;
          textLenMap.set(m.target, nextLen);
          if (nextLen > prevLen) enqueueStreamFade(m.target, prevLen, nextLen);
          if (m.target.parentElement?.closest?.('[data-composer-control="model"], [data-composer-control="context"]')) {
            needsSync = true;
          }
          continue;
        }
        if (m.type === 'childList') {
          for (const added of m.addedNodes) {
            if (added.nodeType === 3) {
              const len = added.data?.length || 0;
              textLenMap.set(added, len);
              if (len > 0) enqueueStreamFade(added, 0, len);
              if (m.target?.closest?.('[data-composer-control="model"], [data-composer-control="context"]')) {
                needsSync = true;
              }
            } else if (added.nodeType === 1) {
              if (added.getAttribute?.('data-orca-prism-owned') === '1') continue;
              needsSync = true;
              if (config.streamFade && added.closest?.('[data-native-chat-root]')) {
                const walker = doc.createTreeWalker(added, NodeFilter.SHOW_TEXT);
                let tn = walker.nextNode();
                let count = 0;
                while (tn && count < 8) {
                  const len = tn.data?.length || 0;
                  textLenMap.set(tn, len);
                  if (len > 0) enqueueStreamFade(tn, 0, len);
                  tn = walker.nextNode();
                  count += 1;
                }
              }
            }
          }
          if (m.removedNodes.length > 0) needsSync = true;
        } else if (m.type === 'attributes') {
          if (m.target === html) {
            const nextTheme = isDarkTheme() ? 'dark' : 'light';
            if (html.getAttribute('data-ag-cs-theme') !== nextTheme) {
              setAttrIfChanged(html, 'data-ag-cs-theme', nextTheme);
              backdropCtl?.refreshTheme?.();
              wallpaperCtl?.refreshTheme?.();
            }
          } else {
            needsSync = true;
          }
        }
      }
      if (needsSync) scheduleDomSync();
    });

    if (doc.body) {
      domObserver.observe(doc.body, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: [
          'data-worktree-card-active',
          'data-worktree-card-selected',
          'data-native-chat-critical-action',
          'data-native-chat-turn-activity',
          'data-native-chat-working',
          'data-native-chat-context-usage',
          'data-native-chat-context-usage-estimated',
          'data-usage-display-toggle',
          'data-usage-mode',
          'data-usage-tone',
          'data-state',
          'data-selected',
          'data-highlighted',
          'data-dragging',
          'data-shown',
          'aria-expanded',
          'aria-selected',
          'aria-checked',
          'aria-label',
          'aria-valuenow',
          'aria-valuetext',
          'hidden',
          'aria-hidden',
        ],
      });
    }
    domObserver.observe(html, {
      attributes: true,
      attributeFilter: ['class', 'data-theme', 'data-native-chat-scheme', 'data-modal-overlay-open'],
    });

    function destroy() {
      if (destroyed) return;
      destroyed = true;

      if (syncTimer) {
        clearTimeout(syncTimer);
        syncTimer = 0;
      }

      safe(() => domObserver.disconnect());

      while (cleanups.length) {
        const fn = cleanups.pop();
        safe(fn);
      }

      for (const pending of pendingIconApplies.values()) {
        clearTimeout(pending.timer);
        safe(() => pending.resolve({ ok: false, error: 'destroyed' }));
      }
      pendingIconApplies.clear();

      safe(() => iconPickerCtl?.dispose?.());
      iconPickerCtl = null;

      safe(() => messageDeleteCtl?.dispose?.());
      messageDeleteCtl = null;

      safe(() => fontAliasCtl?.dispose?.());
      fontAliasCtl = null;

      safe(() => turnNotifyCtl?.dispose?.());
      turnNotifyCtl = null;

      safe(() => settingsThemesCtl?.dispose?.());
      settingsThemesCtl = null;

      safe(() => buttonFxCtl?.dispose?.());
      buttonFxCtl = null;
      runtimeState.buttonFxActive = false;

      safe(() => usagePanelCtl?.destroy?.());
      usagePanelCtl = null;

      safe(() => effortSliderCtl?.dispose?.());
      effortSliderCtl = null;

      safe(() => contextVialCtl?.dispose?.());
      contextVialCtl = null;

      safe(() => streamTelemetryCtl?.dispose?.());
      streamTelemetryCtl = null;

      safe(() => clickRippleCtl?.dispose?.());
      clickRippleCtl = null;
      doc.getElementById(CLICK_RIPPLE_ID)?.remove();

      safe(() => bloodClickFxCtl?.dispose?.());
      bloodClickFxCtl = null;
      runtimeState.bloodClickFx = null;
      doc.getElementById('orca-prism-blood-click-canvas')?.remove();
      if (G.__orcaBloodClickFx) {
        safe(() => delete G.__orcaBloodClickFx);
      }

      safe(() => cyberpunkClickFxCtl?.dispose?.());
      cyberpunkClickFxCtl = null;
      runtimeState.cyberpunkClickFx = null;
      doc.getElementById('orca-prism-cyberpunk-click-canvas')?.remove();
      if (G.__orcaCyberpunkClickFx) {
        safe(() => delete G.__orcaCyberpunkClickFx);
      }

      safe(() => chaosClickFxCtl?.dispose?.());
      chaosClickFxCtl = null;
      runtimeState.chaosClickFx = null;
      doc.getElementById('orca-prism-chaos-click-canvas')?.remove();
      if (G.__orcaChaosClickFx) {
        safe(() => delete G.__orcaChaosClickFx);
      }

      clearStreamFade(true);
      safe(() => microBinding?.unbind?.());
      microBinding = null;

      safe(() => caretCtl?.teardown?.());
      caretCtl = null;
      runtimeState.caretActive = false;

      safe(() => mascotAutoYieldCtl?.dispose?.());
      mascotAutoYieldCtl = null;
      unmountMascot();
      safe(() => dualRig?.dispose?.(doc));

      safe(() => rimCtl?.teardown?.());
      rimCtl = null;

      safe(() => bloodChatTentaclesCtl?.dispose?.());
      bloodChatTentaclesCtl = null;
      doc.getElementById('orca-prism-blood-chat-canvas')?.remove();
      if (G.__orcaBloodChatTentacles) {
        safe(() => delete G.__orcaBloodChatTentacles);
      }
      if (win && win !== G && win.__orcaBloodChatTentacles) {
        safe(() => delete win.__orcaBloodChatTentacles);
      }
      runtimeState.bloodChatTentacles = null;

      safe(() => composerAltarCtl?.dispose?.());
      composerAltarCtl = null;
      safe(() => composerAltarApi?.clearChatOrnamentVars?.(doc, runGuardedMut));
      if (G.__orcaComposerAltar) {
        safe(() => delete G.__orcaComposerAltar);
      }
      if (win && win !== G && win.__orcaComposerAltar) {
        safe(() => delete win.__orcaComposerAltar);
      }
      runtimeState.composerAltar = null;

      safe(() => cyberpunkHudCtl?.dispose?.());
      cyberpunkHudCtl = null;
      safe(() => cyberpunkHudApi?.clearChatOrnamentVars?.(doc, runGuardedMut));
      if (G.__orcaCyberpunkHud) {
        safe(() => delete G.__orcaCyberpunkHud);
      }
      if (win && win !== G && win.__orcaCyberpunkHud) {
        safe(() => delete win.__orcaCyberpunkHud);
      }
      runtimeState.cyberpunkHud = null;

      safe(() => chaosWarpAltarCtl?.dispose?.());
      chaosWarpAltarCtl = null;
      doc.getElementById('orca-prism-chaos-altar')?.remove();
      doc.getElementById('orca-prism-chaos-chat-canvas')?.remove();
      if (G.__orcaChaosWarpAltar) {
        safe(() => delete G.__orcaChaosWarpAltar);
      }
      if (win && win !== G && win.__orcaChaosWarpAltar) {
        safe(() => delete win.__orcaChaosWarpAltar);
      }
      runtimeState.chaosWarpAltar = null;

      for (const el of taggedPrismBoxes) {
        safe(() => el.removeAttribute?.('data-ag-cs-prism-box'));
      }
      taggedPrismBoxes.clear();
      doc.querySelectorAll('[data-ag-cs-prism-box]').forEach((el) => el.removeAttribute('data-ag-cs-prism-box'));
      doc.querySelectorAll('[data-ag-cs-prism-cv]').forEach((el) => el.removeAttribute('data-ag-cs-prism-cv'));
      doc.querySelectorAll('.ag-cs-prism-rim-cv').forEach((el) => el.remove());

      safe(() => backdropCtl?.dispose?.());
      backdropCtl = null;
      doc.getElementById(BACKDROP_ID)?.remove();
      safe(() => wallpaperCtl?.dispose?.());
      wallpaperCtl = null;
      doc.getElementById('orca-prism-wallpaper')?.remove();

      safe(() => domBus?.dispose?.(doc, win));
      safe(() => rmGuard?.dispose?.(doc, win));

      doc.getElementById(STYLE_ID)?.remove();
      doc.getElementById(THEME_STYLE_ID)?.remove();
      doc.querySelectorAll('[data-orca-prism-owned="1"]').forEach((el) => el.remove());

      if (html) {
        for (const attr of [
          'data-orca-prism',
          'data-orca-theme',
          'data-orca-prism-theme',
          'data-orca-prism-subtheme',
          'data-orca-prism-fx',
          'data-orca-prism-click-fx',
          'data-orca-prism-composer-frame',
          'data-orca-prism-frame',
          'data-orca-prism-frame-variant',
          'data-orca-sub-btn',
          'data-orca-sub-btn-bg',
          'data-orca-sub-btn-border',
          'data-orca-sub-btn-text',
          'data-orca-sub-text',
          'data-orca-sub-gradient',
          'data-orca-bb-live-chat-tentacles',
          'data-orca-prism-glass',
          'data-orca-prism-hide-video',
          'data-orca-prism-wallpaper',
          'data-ag-cs-style',
          'data-ag-cs-palette',
          'data-ag-cs-theme',
          'data-ag-cs-motion',
          'data-ag-cs-perf-mode',
          'data-ag-cs-ambient',
          'data-ag-cs-accent',
          'data-ag-cs-win-blur',
          'data-ag-cs-has-crab',
          'data-ag-cs-mascot-drag',
          'data-orca-composer-clearance',
        ]) {
          html.removeAttribute(attr);
        }
        if (html.style) {
          html.style.removeProperty('--orca-composer-top-clearance');
          html.style.removeProperty('--orca-transcript-bottom-pad');
          html.style.removeProperty('--orca-composer-safe-top-overhang');
          html.style.removeProperty('--orca-composer-frame-top-overhang');
          html.style.removeProperty('--orca-mascot-scale');
        }
      }

      if (G.__orcaPrism && G.__orcaPrism.destroy === destroy) {
        delete G.__orcaPrism;
      }
      if (G.__orcaPrismRuntime && G.__orcaPrismRuntime.destroy === destroy) {
        delete G.__orcaPrismRuntime;
      }
    }

    const api = {
      version: RUNTIME_VERSION,
      appVersion,
      get config() {
        return { ...config };
      },
      get state() {
        syncPhase2State();
        return { ...runtimeState };
      },
      getState() {
        syncPhase2State();
        return { ...runtimeState };
      },
      getStatus() {
        syncPhase2State();
        return {
          active: !destroyed,
          version: RUNTIME_VERSION,
          appVersion,
          config: { ...config },
          state: { ...runtimeState },
          updateState: getUpdateState(),
          iconState: getIconSyncState(),
        };
      },
      getUpdateState,
      setUpdateState,
      checkForUpdates,
      installUpdate,
      setAutoCheckUpdates,
      setAutoBridgeState,
      setAutoBridgeColdLaunch,
      getHiddenQuotaProviders,
      setHiddenQuotaProviders,
      getWallpaper,
      setWallpaper,
      getGlobalFont,
      setGlobalFont,
      getIconSyncState,
      setIconSyncState,
      applyOrcaIcon,
      setAutoSyncOrcaIcon,
      refresh() {
        if (destroyed) return;
        applyRootAttributes();
        tagPrismBoxes();
        syncComposerFrames();
        syncClickEffects();
        syncMascot();
        safe(() => mascotAutoYieldCtl?.sync?.(true));
        backdropCtl?.refreshTheme?.();
        wallpaperCtl?.sync?.();
        streamTelemetryCtl?.sync?.();
        contextVialCtl?.sync?.();
        effortSliderCtl?.sync?.();
        usagePanelCtl?.refresh?.();
        settingsThemesCtl?.sync?.();
        iconPickerCtl?.sync?.();
        messageDeleteCtl?.sync?.();
        turnNotifyCtl?.sync?.();
        caretCtl?.queue(false, true, true, false);
        syncPhase2State();
      },
      applyTheme,
      applySubtheme,
      get activeSubthemeId() {
        return activeTheme?.activeSubthemeId || null;
      },
      get activeSubthemeName() {
        return activeTheme?.activeSubthemeName || null;
      },
      get availableSubthemes() {
        return Array.isArray(activeTheme?.subthemes) ? activeTheme.subthemes.slice() : [];
      },
      getThemesCatalog: getThemesCatalogInfo,
      getActiveTheme() {
        return activeTheme;
      },
      getThemeCatalog() {
        return themeCatalog.slice();
      },
      getThemesMap() {
        return themesMap;
      },
      getThemeCssById() {
        return themeCssById;
      },
      __codeHash: currentCodeHash,
      __themeHash: currentThemeHash,
      updateConfig(nextConfig) {
        if (destroyed) return;
        const patch = nextConfig && typeof nextConfig === 'object' ? nextConfig : {};
        const patchKeys = Object.keys(patch);
        if (patchKeys.length > 0 && patchKeys.every((k) => k === 'hiddenQuotaProviders')) {
          setHiddenQuotaProviders(patch.hiddenQuotaProviders);
          return api;
        }
        if (patchKeys.length > 0 && patchKeys.every((k) => k === 'wallpaper')) {
          setWallpaper(patch.wallpaper);
          return api;
        }
        const mergedNorm = normalizeConfig({ ...config, ...patch });
        if (configsEqual(config, mergedNorm)) {
          syncComposerFrames();
          syncPhase2State();
          return api;
        }
        return mountOrcaPrism(mergedNorm, cssText, themePayload);
      },
      destroy,
    };

    G.__orcaPrism = api;
    G.__orcaPrismRuntime = api;
    return api;
  }

  G.__orcaPrismMount = mountOrcaPrism;
})(typeof globalThis !== 'undefined' ? globalThis : window);
