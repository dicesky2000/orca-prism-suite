import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getThemesDirDisplay, mergeConfig } from './config.mjs';
import { buildThemeCssVars, resolveActiveTheme } from './theme-resolver.mjs';
import { getRepoAppVersion } from './updater.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, '..');

export const VENDOR_MODULES = Object.freeze([
  'vendor/obsidian-prism/runtime/reduced-motion-guard.js',
  'vendor/obsidian-prism/runtime/dom-bus.js',
  'vendor/obsidian-prism/runtime/ripple-worker.js',
  'vendor/obsidian-prism/ripple-core.js',
  'vendor/obsidian-prism/conv-aura.js',
  'vendor/obsidian-prism/prism-rim-canvas.js',
  'vendor/obsidian-prism/smooth-caret.js',
  'vendor/obsidian-prism/motion-engine.js',
  'vendor/obsidian-prism/dual-mascot-rig.js',
  'vendor/obsidian-prism/vial-core.js',
  'vendor/obsidian-prism/effort-visuals.js',
  'vendor/obsidian-prism/usage-forecast.js',
  'vendor/obsidian-prism/wallpaper/master-shaders.js',
]);

export const RUNTIME_MODULES = Object.freeze([
  'src/orca-stream-telemetry.js',
  'src/orca-context-vial.js',
  'src/orca-effort-slider.js',
  'src/orca-usage-panel.js',
  'src/orca-mascot-adapter.js',
  'src/orca-composer-altar.js',
  'src/orca-blood-chat-tentacles.js',
  'src/orca-blood-click-fx.js',
  'src/orca-cyberpunk-hud.js',
  'src/orca-cyberpunk-click-fx.js',
  'src/orca-chaos-warp-altar.js',
  'src/orca-chaos-click-fx.js',
  'src/orca-wallpaper.js',
  'src/orca-settings-themes.js',
  'src/orca-icon-picker.js',
  'src/orca-message-delete.js',
  'src/orca-font-aliases.js',
  'src/orca-turn-notify.js',
  'src/orca-button-fx.js',
  'src/orca-prism-runtime.js',
]);

export function readSourceFiles(rootDir = REPO_ROOT) {
  const vendorSources = VENDOR_MODULES.map((relPath) => ({
    relPath,
    code: fs.readFileSync(path.join(rootDir, relPath), 'utf8'),
  }));
  const runtimeSources = RUNTIME_MODULES.map((relPath) => ({
    relPath,
    code: fs.readFileSync(path.join(rootDir, relPath), 'utf8'),
  }));
  const css = fs.readFileSync(path.join(rootDir, 'src', 'orca-prism.css'), 'utf8');
  return { vendorSources, runtimeSources, css };
}

export function buildInjectBundle(userConfig = {}, opts = {}) {
  const rootDir = opts.rootDir || REPO_ROOT;
  const config = mergeConfig(userConfig);
  const appVersion =
    typeof opts.appVersion === 'string' && opts.appVersion.trim()
      ? opts.appVersion.trim()
      : getRepoAppVersion(rootDir);
  const themesDirDisplay =
    typeof opts.themesDirDisplay === 'string' && opts.themesDirDisplay.trim()
      ? opts.themesDirDisplay.trim()
      : getThemesDirDisplay();
  const initialUpdateState =
    opts.updateState && typeof opts.updateState === 'object'
      ? opts.updateState
      : {
          schemaVersion: 1,
          status: 'idle',
          currentVersion: appVersion,
          latestVersion: null,
          hasUpdate: false,
          notes: '',
          releaseUrl: '',
          publishedAt: null,
          asset: null,
          checkedAt: null,
          lastUpdatedAt: null,
          progress: null,
          error: null,
          autoCheckUpdates: config.autoCheckUpdates !== false,
        };
  const initialIconState =
    opts.iconState && typeof opts.iconState === 'object'
      ? opts.iconState
      : {
          activeIconThemeId: null,
          autoSyncOrcaIcon: config.autoSyncOrcaIcon !== false,
          customIconExists: false,
          lastAppliedAt: null,
          busy: false,
          error: null,
        };
  const { vendorSources, runtimeSources, css } = readSourceFiles(rootDir);
  const resolved = resolveActiveTheme(config, {
    rootDir,
    themesDir: opts.themesDir,
    iconsDir: opts.iconsDir,
  });
  const themeCss = buildThemeCssVars(resolved.theme);
  const themeCssById = {};
  for (const [id, t] of Object.entries(resolved.resolvedThemesMap)) {
    themeCssById[id] = buildThemeCssVars(t);
  }

  const wallpaperAssets = {};
  for (const [key, relPath, mime] of [
    ['beauty', 'vendor/obsidian-prism/wallpaper/masters/daylight-blinds.avif', 'image/avif'],
    ['depth', 'vendor/obsidian-prism/wallpaper/masters/daylight-blinds-depth.png', 'image/png'],
  ]) {
    try {
      wallpaperAssets[key] = `data:${mime};base64,${fs.readFileSync(path.join(rootDir, relPath)).toString('base64')}`;
    } catch {
      wallpaperAssets[key] = '';
    }
  }

  const codeHash = crypto
    .createHash('sha256')
    .update(css)
    .update(runtimeSources.map((r) => r.code).join('\n'))
    .update(vendorSources.map((v) => v.code).join('\n'))
    .update(appVersion)
    .update(wallpaperAssets.beauty)
    .update(wallpaperAssets.depth)
    .digest('hex')
    .slice(0, 16);

  const themeConfigSlice = {
    theme: config.theme,
    themeSubthemes: config.themeSubthemes,
    themeOverrides: config.themeOverrides,
    palette: config.palette,
    accentTone: config.accentTone,
    mascot: config.mascot,
  };
  const themeHash = crypto
    .createHash('sha256')
    .update(resolved.themeHash)
    .update(themeCss)
    .update(JSON.stringify(themeConfigSlice))
    .digest('hex')
    .slice(0, 16);

  const hash = crypto
    .createHash('sha256')
    .update(codeHash)
    .update(themeHash)
    .update(JSON.stringify(config))
    .digest('hex')
    .slice(0, 16);

  const parts = [
    '/* Orca Prism Suite — Self-Contained CDP Optical Bundle */',
    `/* Build Hash: ${hash} (code=${codeHash} theme=${themeHash} app=${appVersion}) */`,
    '(function (globalRoot) {',
    '  "use strict";',
    '  if (typeof window === "undefined" || typeof document === "undefined") return { skipped: "no-dom" };',
    `  const __ORCA_PRISM_BUILD_HASH__ = ${JSON.stringify(hash)};`,
    `  const __ORCA_PRISM_CODE_HASH__ = ${JSON.stringify(codeHash)};`,
    `  const __ORCA_PRISM_THEME_HASH__ = ${JSON.stringify(themeHash)};`,
    `  const __ORCA_PRISM_APP_VERSION__ = ${JSON.stringify(appVersion)};`,
    `  const __ORCA_PRISM_THEMES_DIR_DISPLAY__ = ${JSON.stringify(themesDirDisplay)};`,
    `  const __ORCA_PRISM_UPDATE_STATE__ = ${JSON.stringify(initialUpdateState)};`,
    `  const __ORCA_PRISM_ICON_STATE__ = ${JSON.stringify(initialIconState)};`,
    `  const __ORCA_PRISM_WALLPAPER_ASSETS__ = ${JSON.stringify(wallpaperAssets)};`,
    `  const __ORCA_PRISM_CONFIG__ = ${JSON.stringify(config)};`,
    `  const __ORCA_PRISM_CSS__ = ${JSON.stringify(css)};`,
    `  const __ORCA_PRISM_THEME__ = ${JSON.stringify(resolved.theme)};`,
    `  const __ORCA_PRISM_THEME_CSS__ = ${JSON.stringify(themeCss)};`,
    `  const __ORCA_PRISM_THEMES__ = ${JSON.stringify(resolved.resolvedThemesMap)};`,
    `  const __ORCA_PRISM_MOTHER_THEMES__ = ${JSON.stringify(resolved.motherThemesMap || {})};`,
    `  const __ORCA_PRISM_SUBTHEMES_BY_MOTHER__ = ${JSON.stringify(resolved.subthemesByMother || {})};`,
    `  const __ORCA_PRISM_THEME_CATALOG__ = ${JSON.stringify(resolved.catalogSummaries)};`,
    `  const __ORCA_PRISM_THEME_CSS_MAP__ = ${JSON.stringify(themeCssById)};`,
    '  function __orcaPrismRun() {',
    '    if (window.__orcaPrism && window.__orcaPrism.__buildHash === __ORCA_PRISM_BUILD_HASH__ && document.documentElement?.getAttribute("data-orca-prism") === "on") {',
    '      window.__orcaPrism.refresh?.();',
    '      return { status: "already-active", buildHash: __ORCA_PRISM_BUILD_HASH__, codeHash: __ORCA_PRISM_CODE_HASH__, themeHash: __ORCA_PRISM_THEME_HASH__, state: window.__orcaPrism.state };',
    '    }',
    '    // Ensure CommonJS module/exports from host Electron preloads do not hijack UMD vendor globals',
    '    (function (module, exports, define) {',
  ];

  for (const mod of vendorSources) {
    parts.push(`      /* --- ${mod.relPath} --- */`);
    parts.push(mod.code);
  }

  for (const mod of runtimeSources) {
    parts.push(`      /* --- ${mod.relPath} --- */`);
    parts.push(mod.code);
  }
  parts.push('    })(undefined, undefined, undefined);');
  parts.push('    if (typeof window.__orcaPrismMount !== "function") {');
  parts.push('      throw new Error("Orca Prism mount function missing after bundle evaluation");');
  parts.push('    }');
  parts.push('    const api = window.__orcaPrismMount(__ORCA_PRISM_CONFIG__, __ORCA_PRISM_CSS__, {');
  parts.push('      activeTheme: __ORCA_PRISM_THEME__,');
  parts.push('      themeCss: __ORCA_PRISM_THEME_CSS__,');
  parts.push('      themesMap: __ORCA_PRISM_THEMES__,');
  parts.push('      motherThemesMap: __ORCA_PRISM_MOTHER_THEMES__,');
  parts.push('      subthemesByMother: __ORCA_PRISM_SUBTHEMES_BY_MOTHER__,');
  parts.push('      catalog: __ORCA_PRISM_THEME_CATALOG__,');
  parts.push('      themeCssById: __ORCA_PRISM_THEME_CSS_MAP__,');
  parts.push('      codeHash: __ORCA_PRISM_CODE_HASH__,');
  parts.push('      themeHash: __ORCA_PRISM_THEME_HASH__,');
  parts.push('      appVersion: __ORCA_PRISM_APP_VERSION__,');
  parts.push('      themesDirDisplay: __ORCA_PRISM_THEMES_DIR_DISPLAY__,');
  parts.push('      updateState: __ORCA_PRISM_UPDATE_STATE__,');
  parts.push('      iconState: __ORCA_PRISM_ICON_STATE__,');
  parts.push('      wallpaperAssets: __ORCA_PRISM_WALLPAPER_ASSETS__,');
  parts.push('    });');
  parts.push('    if (api) {');
  parts.push('      api.__buildHash = __ORCA_PRISM_BUILD_HASH__;');
  parts.push('      api.__codeHash = __ORCA_PRISM_CODE_HASH__;');
  parts.push('      api.__themeHash = __ORCA_PRISM_THEME_HASH__;');
  parts.push('    }');
  parts.push('    return { status: "injected", buildHash: __ORCA_PRISM_BUILD_HASH__, codeHash: __ORCA_PRISM_CODE_HASH__, themeHash: __ORCA_PRISM_THEME_HASH__, state: api?.state || null };');
  parts.push('  }');
  parts.push('  if (document.readyState === "loading") {');
  parts.push('    document.addEventListener("DOMContentLoaded", () => { try { __orcaPrismRun(); } catch {} }, { once: true });');
  parts.push('    return { status: "deferred", buildHash: __ORCA_PRISM_BUILD_HASH__, codeHash: __ORCA_PRISM_CODE_HASH__, themeHash: __ORCA_PRISM_THEME_HASH__ };');
  parts.push('  }');
  parts.push('  return __orcaPrismRun();');
  parts.push('})(typeof globalThis !== "undefined" ? globalThis : window);');

  const themePayload = {
    theme: resolved.theme,
    themeCss,
    themesMap: resolved.resolvedThemesMap,
    motherThemesMap: resolved.motherThemesMap || {},
    subthemesByMother: resolved.subthemesByMother || {},
    catalog: resolved.catalogSummaries,
    themeCssById,
    codeHash,
    themeHash,
    buildHash: hash,
    themesDirDisplay,
    config: themeConfigSlice,
  };

  return {
    hash,
    codeHash,
    themeHash,
    appVersion,
    config,
    theme: resolved.theme,
    themeCss,
    themeCssById,
    themesMap: resolved.resolvedThemesMap,
    motherThemesMap: resolved.motherThemesMap || {},
    subthemesByMother: resolved.subthemesByMother || {},
    catalog: resolved.catalogSummaries,
    catalogEntries: resolved.catalogEntries,
    themePayload,
    warnings: resolved.warnings,
    script: parts.join('\n'),
  };
}

export function buildUpdateStateScript(updateState) {
  return `(function () {
  "use strict";
  if (typeof window === "undefined" || typeof document === "undefined") {
    return { updated: false, reason: "no-dom" };
  }
  const api = window.__orcaPrism;
  if (!api || typeof api.setUpdateState !== "function" || document.documentElement?.getAttribute("data-orca-prism") !== "on") {
    return { updated: false, reason: "not-mounted" };
  }
  return api.setUpdateState(${JSON.stringify(updateState || null)});
})();`;
}

export function buildAutoBridgeStateScript(enabled) {
  return `(function () {
  "use strict";
  if (typeof window === "undefined" || typeof document === "undefined") {
    return { updated: false, reason: "no-dom" };
  }
  const api = window.__orcaPrism;
  if (!api || typeof api.setAutoBridgeState !== "function" || document.documentElement?.getAttribute("data-orca-prism") !== "on") {
    return { updated: false, reason: "not-mounted" };
  }
  return api.setAutoBridgeState(${JSON.stringify(Boolean(enabled))});
})();`;
}

export function buildIconStateScript(iconStateOrResult) {
  return `(function () {
  "use strict";
  if (typeof window === "undefined" || typeof document === "undefined") {
    return { updated: false, reason: "no-dom" };
  }
  const api = window.__orcaPrism;
  if (!api || typeof api.setIconSyncState !== "function" || document.documentElement?.getAttribute("data-orca-prism") !== "on") {
    return { updated: false, reason: "not-mounted" };
  }
  return api.setIconSyncState(${JSON.stringify(iconStateOrResult || null)});
})();`;
}

export function buildHiddenQuotaProvidersScript(hiddenQuotaProviders) {
  return `(function () {
  "use strict";
  if (typeof window === "undefined" || typeof document === "undefined") {
    return { updated: false, reason: "no-dom" };
  }
  const api = window.__orcaPrism;
  if (!api || typeof api.setHiddenQuotaProviders !== "function" || document.documentElement?.getAttribute("data-orca-prism") !== "on") {
    return { updated: false, reason: "not-mounted" };
  }
  return api.setHiddenQuotaProviders(${JSON.stringify(Array.isArray(hiddenQuotaProviders) ? hiddenQuotaProviders : [])});
})();`;
}

export function buildWallpaperScript(wallpaper) {
  return `(function () {
  "use strict";
  if (typeof window === "undefined" || typeof document === "undefined") {
    return { updated: false, reason: "no-dom" };
  }
  const api = window.__orcaPrism;
  if (!api || typeof api.setWallpaper !== "function" || document.documentElement?.getAttribute("data-orca-prism") !== "on") {
    return { updated: false, reason: "not-mounted" };
  }
  return api.setWallpaper(${JSON.stringify(String(wallpaper || 'daylight-blinds'))});
})();`;
}

export function buildApplyThemeScript(payload) {
  return `(function () {
  "use strict";
  if (typeof window === "undefined" || typeof document === "undefined") {
    return { applied: false, reason: "no-dom" };
  }
  const api = window.__orcaPrism;
  if (!api || typeof api.applyTheme !== "function" || document.documentElement?.getAttribute("data-orca-prism") !== "on") {
    return { applied: false, reason: "not-mounted" };
  }
  const payload = ${JSON.stringify(payload || {})};
  if (payload.codeHash && api.__codeHash && api.__codeHash !== payload.codeHash) {
    return { applied: false, reason: "code-hash-mismatch" };
  }
  return api.applyTheme(payload);
})();`;
}

export function buildRemoveScript() {
  return `(function () {
  "use strict";
  if (typeof window === "undefined" || typeof document === "undefined") return { removed: false, reason: "no-dom" };
  let hadInstance = false;
  if (window.__orcaPrism && typeof window.__orcaPrism.destroy === "function") {
    hadInstance = true;
    window.__orcaPrism.destroy();
  }
  const style = document.getElementById("orca-prism-style");
  if (style) style.remove();
  const themeVars = document.getElementById("orca-prism-theme-vars");
  if (themeVars) themeVars.remove();
  const backdrop = document.getElementById("orca-prism-backdrop");
  if (backdrop) backdrop.remove();
  const wallpaper = document.getElementById("orca-prism-wallpaper");
  if (wallpaper) wallpaper.remove();
  const clickRipples = document.getElementById("orca-prism-click-ripples");
  if (clickRipples) clickRipples.remove();
  const bloodClickCanvas = document.getElementById("orca-prism-blood-click-canvas");
  if (bloodClickCanvas) bloodClickCanvas.remove();
  const cyberpunkClickCanvas = document.getElementById("orca-prism-cyberpunk-click-canvas");
  if (cyberpunkClickCanvas) cyberpunkClickCanvas.remove();
  const chaosClickCanvas = document.getElementById("orca-prism-chaos-click-canvas");
  if (chaosClickCanvas) chaosClickCanvas.remove();
  const composerAltar = document.getElementById("orca-prism-composer-altar");
  if (composerAltar) composerAltar.remove();
  document.querySelectorAll('[data-orca-prism-composer-altar]').forEach((n) => n.remove());
  const bloodChatCanvas = document.getElementById("orca-prism-blood-chat-canvas");
  if (bloodChatCanvas) bloodChatCanvas.remove();
  document.querySelectorAll('[data-orca-prism-blood-chat]').forEach((n) => n.remove());
  const cyberpunkHud = document.getElementById("orca-prism-cyberpunk-hud");
  if (cyberpunkHud) cyberpunkHud.remove();
  document.querySelectorAll('[data-orca-prism-cyberpunk-hud]').forEach((n) => n.remove());
  const chaosAltar = document.getElementById("orca-prism-chaos-altar");
  if (chaosAltar) chaosAltar.remove();
  document.querySelectorAll('[data-orca-prism-chaos-altar]').forEach((n) => n.remove());
  const chaosChatCanvas = document.getElementById("orca-prism-chaos-chat-canvas");
  if (chaosChatCanvas) chaosChatCanvas.remove();
  document.querySelectorAll('[data-orca-prism-chaos-chat]').forEach((n) => n.remove());
  try { delete window.__orcaBloodClickFx; } catch {}
  try { delete window.__orcaBloodChatTentacles; } catch {}
  try { delete window.__orcaCyberpunkClickFx; } catch {}
  try { delete window.__orcaChaosClickFx; } catch {}
  try { delete window.__orcaComposerAltar; } catch {}
  try { delete window.__orcaCyberpunkHud; } catch {}
  try { delete window.__orcaChaosWarpAltar; } catch {}
  try { delete window.__orcaPrismRuntime; } catch {}
  if (document.documentElement?.style) {
    document.documentElement.style.removeProperty("--orca-bb-bubble-orn-tl");
    document.documentElement.style.removeProperty("--orca-bb-bubble-orn-br");
    document.documentElement.style.removeProperty("--orca-bb-card-orn-tl");
    document.documentElement.style.removeProperty("--orca-bb-card-orn-br");
    document.documentElement.style.removeProperty("--orca-cp-bubble-orn-tl");
    document.documentElement.style.removeProperty("--orca-cp-bubble-orn-br");
    document.documentElement.style.removeProperty("--orca-cp-card-orn-tl");
    document.documentElement.style.removeProperty("--orca-cp-card-orn-br");
    document.documentElement.style.removeProperty("--orca-composer-top-clearance");
    document.documentElement.style.removeProperty("--orca-transcript-bottom-pad");
    document.documentElement.style.removeProperty("--orca-composer-safe-top-overhang");
    document.documentElement.style.removeProperty("--orca-composer-frame-top-overhang");
    document.documentElement.style.removeProperty("--orca-mascot-scale");
  }
  const pulseBar = document.getElementById("orca-prism-pulse-bar");
  if (pulseBar) pulseBar.remove();
  const quotaVialPopover = document.getElementById("orca-prism-quota-vial-popover");
  if (quotaVialPopover) quotaVialPopover.remove();
  const tokPopover = document.getElementById("orca-prism-tok-popover");
  if (tokPopover) tokPopover.remove();
  const settingsThemes = document.getElementById("orca-prism-settings-themes");
  if (settingsThemes) settingsThemes.remove();
  const iconPicker = document.getElementById("orca-prism-icon-picker");
  if (iconPicker) iconPicker.remove();
  document.querySelectorAll('[data-orca-prism-icon-picker]').forEach((n) => n.remove());
  document.querySelectorAll('[data-orca-prism-icon-tile]').forEach((n) => n.removeAttribute("data-orca-prism-icon-tile"));
  document.querySelectorAll('[data-orca-prism-icon-auto]').forEach((n) => n.removeAttribute("data-orca-prism-icon-auto"));
  document.querySelectorAll('[data-orca-prism-icon-preview-override]').forEach((n) => {
    if (n.hasAttribute("data-orca-prism-icon-orig-src")) {
      const orig = n.getAttribute("data-orca-prism-icon-orig-src");
      if (orig) n.setAttribute("src", orig);
      else n.removeAttribute("src");
      n.removeAttribute("data-orca-prism-icon-orig-src");
    }
    n.removeAttribute("data-orca-prism-icon-preview-override");
  });
  document.querySelectorAll('[data-orca-prism-settings-themes]').forEach((n) => n.removeAttribute("data-orca-prism-settings-themes"));
  document.querySelectorAll('[data-orca-prism-update-check]').forEach((n) => n.removeAttribute("data-orca-prism-update-check"));
  document.querySelectorAll('[data-orca-prism-update-install]').forEach((n) => n.removeAttribute("data-orca-prism-update-install"));
  document.querySelectorAll('[data-orca-prism-update-auto]').forEach((n) => n.removeAttribute("data-orca-prism-update-auto"));
  document.querySelectorAll('[data-orca-prism-auto-bridge]').forEach((n) => n.removeAttribute("data-orca-prism-auto-bridge"));
  document.querySelectorAll('[data-orca-pb-open]').forEach((n) => n.removeAttribute("data-orca-pb-open"));
  document.querySelectorAll('[id^="orca-prism-usage-"]').forEach((n) => n.remove());
  document.querySelectorAll('[data-orca-prism-owned="1"]').forEach((n) => n.remove());
  document.querySelectorAll('[data-orca-prism-native-hidden]').forEach((n) => n.removeAttribute("data-orca-prism-native-hidden"));
  document.querySelectorAll('[data-orca-prism-context-popover]').forEach((n) => {
    n.removeAttribute("data-orca-prism-context-popover");
    n.removeAttribute("data-pv-mode");
    n.removeAttribute("data-pv-critical");
  });
  document.querySelectorAll('[data-orca-prism-model-popover]').forEach((n) => n.removeAttribute("data-orca-prism-model-popover"));
  document.querySelectorAll('[data-orca-prism-effort-shell]').forEach((n) => n.removeAttribute("data-orca-prism-effort-shell"));
  document.querySelectorAll('[data-orca-prism-effort-wrap]').forEach((n) => n.removeAttribute("data-orca-prism-effort-wrap"));
  document.querySelectorAll('[data-orca-prism-effort-enhanced]').forEach((n) => {
    n.removeAttribute("data-orca-prism-effort-enhanced");
    n.removeAttribute("data-ces-max");
    n.classList.remove("ces-ag-effort-row");
  });
  document.querySelectorAll('[data-orca-prism-ctx-styled]').forEach((n) => {
    n.removeAttribute("data-orca-prism-ctx-styled");
    n.removeAttribute("data-orca-ctx-warn");
    n.removeAttribute("data-orca-ctx-empty");
  });
  document.querySelectorAll('[data-orca-prism-effort-tinted]').forEach((n) => n.removeAttribute("data-orca-prism-effort-tinted"));
  const usageAttrs = [
    "data-orca-prism-status-bar",
    "data-orca-prism-usage-area",
    "data-orca-prism-usage-trigger",
    "data-orca-prism-usage-unit",
    "data-orca-prism-usage-chip",
    "data-orca-prism-usage-more",
    "data-orca-prism-usage-refresh",
    "data-orca-prism-provider",
    "data-orca-prism-usage-warn",
    "data-orca-prism-usage-bar",
    "data-orca-prism-usage-fill",
    "data-orca-prism-usage-menu",
    "data-orca-prism-usage-sub",
    "data-orca-prism-usage-tooltip",
    "data-orca-prism-usage-dialog",
    "data-orca-prism-usage-card",
    "data-orca-prism-usage-card-head",
    "data-orca-prism-usage-card-title",
    "data-orca-prism-usage-tabs",
    "data-orca-prism-usage-tab",
    "data-orca-prism-usage-tab-active",
    "data-orca-prism-usage-toggle",
    "data-orca-prism-usage-footer-item",
    "data-orca-prism-pace",
    "data-orca-prism-pace-label",
    "data-orca-usage-hidden",
  ];
  for (const attr of usageAttrs) {
    document.querySelectorAll("[" + attr + "]").forEach((n) => n.removeAttribute(attr));
  }
  document.querySelectorAll('[data-orca-fx-hover]').forEach((n) => {
    n.removeAttribute("data-orca-fx-hover");
    n.style?.removeProperty("--orca-mx");
    n.style?.removeProperty("--orca-my");
  });
  document.querySelectorAll('[style*="--orca-mx"], [style*="--orca-my"]').forEach((n) => {
    n.style?.removeProperty("--orca-mx");
    n.style?.removeProperty("--orca-my");
  });
  document.documentElement?.removeAttribute("data-orca-prism");
  document.documentElement?.removeAttribute("data-orca-theme");
  document.documentElement?.removeAttribute("data-orca-prism-theme");
  document.documentElement?.removeAttribute("data-orca-prism-subtheme");
  document.documentElement?.removeAttribute("data-orca-prism-fx");
  document.documentElement?.removeAttribute("data-orca-prism-click-fx");
  document.documentElement?.removeAttribute("data-orca-prism-composer-frame");
  document.documentElement?.removeAttribute("data-orca-prism-frame");
  document.documentElement?.removeAttribute("data-orca-prism-frame-variant");
  document.documentElement?.removeAttribute("data-orca-sub-btn");
  document.documentElement?.removeAttribute("data-orca-sub-btn-bg");
  document.documentElement?.removeAttribute("data-orca-sub-btn-border");
  document.documentElement?.removeAttribute("data-orca-sub-btn-text");
  document.documentElement?.removeAttribute("data-orca-bb-live-chat-tentacles");
  document.documentElement?.removeAttribute("data-ag-cs-mascot-drag");
  document.querySelectorAll('[data-orca-mascot-yield]').forEach((n) => n.removeAttribute("data-orca-mascot-yield"));
  document.documentElement?.removeAttribute("data-orca-composer-clearance");
  return { removed: true, hadInstance };
})();`;
}

export function buildStatusScript() {
  return `(function () {
  "use strict";
  if (typeof window === "undefined" || typeof document === "undefined") return { active: false };
  const api = window.__orcaPrism || null;
  const active = Boolean(api && document.documentElement?.getAttribute("data-orca-prism") === "on");
  return {
    active,
    version: api?.version || null,
    appVersion: api?.appVersion || null,
    buildHash: api?.__buildHash || null,
    activeSubthemeId: api?.activeSubthemeId || null,
    activeSubthemeName: api?.activeSubthemeName || null,
    config: api?.config || null,
    state: api?.state || null,
    updateState: typeof api?.getUpdateState === "function" ? api.getUpdateState() : null,
  };
})();`;
}
