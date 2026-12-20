import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const DEFAULT_UPDATE_REPO = 'Fishkiller111/orca-prism-suite';
export const UPDATE_REPO_RE = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;
export const SUBTHEME_TOKEN_RE = /^[a-z0-9][a-z0-9-]{0,47}$/;
const FORBIDDEN_PROTO_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export const DEFAULT_CONFIG = Object.freeze({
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
  updateRepo: DEFAULT_UPDATE_REPO,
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

function resolvePathLib(platform) {
  if (platform === 'win32') return path.win32;
  if (platform === process.platform) return path;
  return path.posix;
}

function normalizePathOpts(arg) {
  if (typeof arg === 'string') {
    return {
      platform: process.platform,
      env: process.env,
      homeDir: arg,
    };
  }
  const opts = arg && typeof arg === 'object' ? arg : {};
  return {
    platform: opts.platform || process.platform,
    env: opts.env || process.env,
    homeDir: opts.homeDir || os.homedir(),
  };
}

export function getAppSupportDir(homeDirOrOpts = {}) {
  const { platform, env, homeDir } = normalizePathOpts(homeDirOrOpts);
  const p = resolvePathLib(platform);
  const explicit =
    (typeof env?.ORCA_PRISM_APP_SUPPORT === 'string' && env.ORCA_PRISM_APP_SUPPORT.trim()) ||
    (typeof env?.ORCA_PRISM_HOME === 'string' && env.ORCA_PRISM_HOME.trim()) ||
    '';
  if (explicit) {
    return p.resolve(explicit);
  }
  if (platform === 'win32') {
    const appData = (typeof env?.APPDATA === 'string' && env.APPDATA.trim()) || p.join(homeDir, 'AppData', 'Roaming');
    return p.join(appData, 'orca-prism');
  }
  if (platform === 'darwin') {
    return p.join(homeDir, 'Library', 'Application Support', 'orca-prism');
  }
  const xdg = (typeof env?.XDG_CONFIG_HOME === 'string' && env.XDG_CONFIG_HOME.trim()) || p.join(homeDir, '.config');
  return p.join(xdg, 'orca-prism');
}

export function getThemesDirDisplay({ platform = process.platform, env = process.env } = {}) {
  if (typeof env?.ORCA_PRISM_THEMES_DIR === 'string' && env.ORCA_PRISM_THEMES_DIR.trim()) {
    return env.ORCA_PRISM_THEMES_DIR.trim();
  }
  if (platform === 'win32') {
    return '%APPDATA%\\orca-prism\\themes\\';
  }
  if (platform === 'darwin') {
    return '~/Library/Application Support/orca-prism/themes/';
  }
  return '~/.config/orca-prism/themes/';
}

export function getThemesDir(homeDirOrOpts = {}) {
  const { platform, env } = normalizePathOpts(homeDirOrOpts);
  const p = resolvePathLib(platform);
  return env?.ORCA_PRISM_THEMES_DIR
    ? p.resolve(env.ORCA_PRISM_THEMES_DIR)
    : p.join(getAppSupportDir(homeDirOrOpts), 'themes');
}

export function getIconsDir(homeDirOrOpts = {}) {
  const { platform, env } = normalizePathOpts(homeDirOrOpts);
  const p = resolvePathLib(platform);
  return env?.ORCA_PRISM_ICONS_DIR
    ? p.resolve(env.ORCA_PRISM_ICONS_DIR)
    : p.join(getAppSupportDir(homeDirOrOpts), 'icons');
}

export function getConfigPath(homeDirOrOpts = {}) {
  const { platform, env } = normalizePathOpts(homeDirOrOpts);
  const p = resolvePathLib(platform);
  return env?.ORCA_PRISM_CONFIG
    ? p.resolve(env.ORCA_PRISM_CONFIG)
    : p.join(getAppSupportDir(homeDirOrOpts), 'config.json');
}

export function getUpdateStatePath(homeDirOrOpts = {}) {
  const { platform, env } = normalizePathOpts(homeDirOrOpts);
  const p = resolvePathLib(platform);
  return env?.ORCA_PRISM_UPDATE_STATE
    ? p.resolve(env.ORCA_PRISM_UPDATE_STATE)
    : p.join(getAppSupportDir(homeDirOrOpts), 'update-state.json');
}

export function getBackupsDir(homeDirOrOpts = {}) {
  const { platform } = normalizePathOpts(homeDirOrOpts);
  const p = resolvePathLib(platform);
  return p.join(getAppSupportDir(homeDirOrOpts), 'backups');
}

export function getLogPath(homeDirOrOpts = {}) {
  const { platform } = normalizePathOpts(homeDirOrOpts);
  const p = resolvePathLib(platform);
  return p.join(getAppSupportDir(homeDirOrOpts), 'daemon.log');
}

export function getLockPath(homeDirOrOpts = {}) {
  const { platform } = normalizePathOpts(homeDirOrOpts);
  const p = resolvePathLib(platform);
  return p.join(getAppSupportDir(homeDirOrOpts), 'daemon.lock');
}

export function getOrcaUserDataCandidates(homeDirOrOpts = {}) {
  const { platform, env, homeDir } = normalizePathOpts(homeDirOrOpts);
  const p = resolvePathLib(platform);
  const out = [];
  const seen = new Set();
  const pushUnique = (cand) => {
    if (cand && !seen.has(cand)) {
      seen.add(cand);
      out.push(cand);
    }
  };

  if (platform === 'win32') {
    const appData = (typeof env?.APPDATA === 'string' && env.APPDATA.trim()) || p.join(homeDir, 'AppData', 'Roaming');
    const localAppData =
      (typeof env?.LOCALAPPDATA === 'string' && env.LOCALAPPDATA.trim()) || p.join(homeDir, 'AppData', 'Local');
    pushUnique(p.join(appData, 'orca', 'DevToolsActivePort'));
    pushUnique(p.join(appData, 'Orca', 'DevToolsActivePort'));
    pushUnique(p.join(localAppData, 'orca', 'DevToolsActivePort'));
    pushUnique(p.join(localAppData, 'Orca', 'DevToolsActivePort'));
    return out;
  }
  if (platform === 'darwin') {
    pushUnique(p.join(homeDir, 'Library', 'Application Support', 'orca', 'DevToolsActivePort'));
    return out;
  }
  const xdg = (typeof env?.XDG_CONFIG_HOME === 'string' && env.XDG_CONFIG_HOME.trim()) || p.join(homeDir, '.config');
  pushUnique(p.join(xdg, 'orca', 'DevToolsActivePort'));
  return out;
}

export function getOrcaDevToolsPortPath(homeDirOrOpts = {}) {
  const { platform, env } = normalizePathOpts(homeDirOrOpts);
  const p = resolvePathLib(platform);
  const explicit =
    (typeof env?.ORCA_DEVTOOLS_PORT_FILE === 'string' && env.ORCA_DEVTOOLS_PORT_FILE.trim()) ||
    (typeof env?.ORCA_PORT_FILE === 'string' && env.ORCA_PORT_FILE.trim()) ||
    '';
  if (explicit) {
    return p.resolve(explicit);
  }
  const candidates = getOrcaUserDataCandidates(homeDirOrOpts);
  for (const cand of candidates) {
    try {
      if (fs.existsSync(cand)) return cand;
    } catch {}
  }
  return candidates[0];
}

export function normalizeUpdateRepo(raw) {
  const s = typeof raw === 'string' ? raw.trim() : '';
  return UPDATE_REPO_RE.test(s) ? s : DEFAULT_UPDATE_REPO;
}

export function normalizeUpdateIntervalHours(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return DEFAULT_CONFIG.updateCheckIntervalHours;
  return Math.max(1, Math.min(168, Math.round(n)));
}

export function normalizeColdLaunchWindowSeconds(raw) {
  if (raw === undefined || raw === null || raw === '') {
    return DEFAULT_CONFIG.coldLaunchWindowSeconds;
  }
  const n = Number(raw);
  if (!Number.isFinite(n)) return DEFAULT_CONFIG.coldLaunchWindowSeconds;
  return Math.max(3, Math.min(60, Math.round(n)));
}

const QUOTA_PROVIDER_ALIASES = Object.freeze({
  anthropic: 'claude',
  'claude-gpt': 'claude',
  'claude-code': 'claude',
  'claude/gpt': 'claude',
  claude_gpt: 'claude',
  'claude and gpt': 'claude',
  '3p': 'claude',
  openai: 'codex',
  gpt: 'codex',
  google: 'gemini',
  'gemini-cli': 'gemini',
  'gemini-4': 'gemini',
  agy: 'antigravity',
  opencode: 'opencode-go',
  opencode_go: 'opencode-go',
  moonshot: 'kimi',
  xai: 'grok',
  'gemini-argon': 'argon',
});

export function normalizeQuotaProviderToken(raw) {
  if (typeof raw !== 'string') return '';
  const s = raw.trim().toLowerCase();
  if (!s) return '';
  return QUOTA_PROVIDER_ALIASES[s] || s;
}

export function normalizeHiddenQuotaProviders(raw) {
  if (raw === null || raw === undefined) return [];
  let items;
  if (Array.isArray(raw)) {
    items = raw;
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed || trimmed === '[]' || trimmed.toLowerCase() === 'none') return [];
    if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
      try {
        const parsed = JSON.parse(trimmed);
        items = Array.isArray(parsed) ? parsed : trimmed.split(',');
      } catch {
        items = trimmed.split(',');
      }
    } else {
      items = trimmed.split(',');
    }
  } else {
    return [];
  }

  const out = [];
  const seen = new Set();
  for (const item of items) {
    if (typeof item !== 'string') continue;
    const token = normalizeQuotaProviderToken(item);
    if (!token || seen.has(token)) continue;
    seen.add(token);
    out.push(token);
  }
  return out;
}

const WALLPAPER_ALIASES = Object.freeze({
  'obsidian-facets': 'obsidian-caustics',
  'monolith-meridian': 'liquid-mica',
});
const WALLPAPERS = new Set(['off', 'obsidian-caustics', 'daylight-blinds', 'liquid-mica']);

export function normalizeWallpaper(raw) {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  const canon = WALLPAPER_ALIASES[s] || s;
  return WALLPAPERS.has(canon) ? canon : 'daylight-blinds';
}

const GLOBAL_FONTS = new Set(['default', 'source-han-sans', 'source-han-serif']);

export function normalizeGlobalFont(raw) {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return GLOBAL_FONTS.has(s) ? s : 'default';
}

export function normalizeThemeSubthemes(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    if (FORBIDDEN_PROTO_KEYS.has(k)) continue;
    if (typeof k !== 'string' || typeof v !== 'string') continue;
    const cleanKey = k.trim();
    const cleanVal = v.trim();
    if (FORBIDDEN_PROTO_KEYS.has(cleanKey) || FORBIDDEN_PROTO_KEYS.has(cleanVal)) continue;
    if (!SUBTHEME_TOKEN_RE.test(cleanKey) || !SUBTHEME_TOKEN_RE.test(cleanVal)) continue;
    out[cleanKey] = cleanVal;
  }
  return out;
}

export function mergeConfig(userConfig = {}) {
  const src = userConfig && typeof userConfig === 'object' ? userConfig : {};
  const themeOverrides =
    src.themeOverrides && typeof src.themeOverrides === 'object' && !Array.isArray(src.themeOverrides)
      ? { ...src.themeOverrides }
      : {};
  const themeSubthemes = normalizeThemeSubthemes(src.themeSubthemes);
  const merged = {
    ...DEFAULT_CONFIG,
    ...src,
    themeSubthemes,
    themeOverrides,
    autoCheckUpdates: src.autoCheckUpdates !== false,
    updateCheckIntervalHours: normalizeUpdateIntervalHours(src.updateCheckIntervalHours),
    updateRepo: normalizeUpdateRepo(src.updateRepo),
    updateFeedUrl: typeof src.updateFeedUrl === 'string' ? src.updateFeedUrl.trim() : '',
    includePrereleases: src.includePrereleases === true,
    orcaExePath: typeof src.orcaExePath === 'string' ? src.orcaExePath.trim() : '',
    autoBridgeColdLaunch: src.autoBridgeColdLaunch === true,
    coldLaunchWindowSeconds: normalizeColdLaunchWindowSeconds(src.coldLaunchWindowSeconds),
    autoSyncOrcaIcon: src.autoSyncOrcaIcon !== false,
    hiddenQuotaProviders: normalizeHiddenQuotaProviders(src.hiddenQuotaProviders),
    wallpaper: normalizeWallpaper(src.wallpaper),
    globalFont: normalizeGlobalFont(src.globalFont),
  };
  return merged;
}

export function loadConfig(configPath = getConfigPath()) {
  try {
    if (!fs.existsSync(configPath)) {
      return { ...DEFAULT_CONFIG };
    }
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw);
    return mergeConfig(parsed);
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function ensureDefaultConfigFile(configPath = getConfigPath()) {
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  if (!fs.existsSync(configPath)) {
    fs.writeFileSync(configPath, JSON.stringify(DEFAULT_CONFIG, null, 2) + '\n', 'utf8');
    return true;
  }
  return false;
}

export function saveConfigPatch(patch = {}, configPath = getConfigPath(), opts = {}) {
  const dir = path.dirname(configPath);
  fs.mkdirSync(dir, { recursive: true });
  let existing = {};
  try {
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        existing = parsed;
      }
    }
  } catch {
    existing = {};
  }
  const safePatch = patch && typeof patch === 'object' && !Array.isArray(patch) ? patch : {};
  const nextRaw = { ...existing, ...safePatch };
  if (Object.prototype.hasOwnProperty.call(safePatch, 'themeSubthemes')) {
    if (opts && opts.replaceThemeSubthemes === true) {
      nextRaw.themeSubthemes = normalizeThemeSubthemes(safePatch.themeSubthemes);
    } else {
      const baseMap = normalizeThemeSubthemes(existing.themeSubthemes);
      const patchMap =
        safePatch.themeSubthemes && typeof safePatch.themeSubthemes === 'object' && !Array.isArray(safePatch.themeSubthemes)
          ? safePatch.themeSubthemes
          : {};
      for (const [k, v] of Object.entries(patchMap)) {
        if (FORBIDDEN_PROTO_KEYS.has(k) || typeof k !== 'string') continue;
        const cleanKey = k.trim();
        if (FORBIDDEN_PROTO_KEYS.has(cleanKey) || !SUBTHEME_TOKEN_RE.test(cleanKey)) continue;
        if (v === null || v === '') {
          delete baseMap[cleanKey];
        } else if (typeof v === 'string') {
          const cleanVal = v.trim();
          if (!FORBIDDEN_PROTO_KEYS.has(cleanVal) && SUBTHEME_TOKEN_RE.test(cleanVal)) {
            baseMap[cleanKey] = cleanVal;
          }
        }
      }
      nextRaw.themeSubthemes = baseMap;
    }
  } else if (Object.prototype.hasOwnProperty.call(nextRaw, 'themeSubthemes')) {
    nextRaw.themeSubthemes = normalizeThemeSubthemes(nextRaw.themeSubthemes);
  }
  if (Object.prototype.hasOwnProperty.call(nextRaw, 'hiddenQuotaProviders')) {
    nextRaw.hiddenQuotaProviders = normalizeHiddenQuotaProviders(nextRaw.hiddenQuotaProviders);
  }
  if (Object.prototype.hasOwnProperty.call(nextRaw, 'wallpaper')) {
    nextRaw.wallpaper = normalizeWallpaper(nextRaw.wallpaper);
  }
  if (Object.prototype.hasOwnProperty.call(nextRaw, 'globalFont')) {
    nextRaw.globalFont = normalizeGlobalFont(nextRaw.globalFont);
  }
  const merged = mergeConfig(nextRaw);
  const tmpPath = path.join(dir, `.config.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`);
  try {
    fs.writeFileSync(tmpPath, JSON.stringify(nextRaw, null, 2) + '\n', 'utf8');
    fs.renameSync(tmpPath, configPath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.rmSync(tmpPath, { force: true });
    } catch {}
    throw err;
  }
  return merged;
}

const SENSITIVE_QUERY_RE = /([?&](?:token|auth|signature|key|secret|password)=)[^&\s#"']+/gi;
const SENSITIVE_AUTH_RE = /(https?:\/\/)[^/\s:@]+:[^/\s@]+@/gi;

export function redactText(input) {
  if (input === null || input === undefined) return '';
  return String(input)
    .replace(SENSITIVE_AUTH_RE, '$1***@')
    .replace(SENSITIVE_QUERY_RE, '$1<REDACTED>');
}
