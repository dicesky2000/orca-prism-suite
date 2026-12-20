import fs from 'node:fs';
import path from 'node:path';
import {
  ensureDefaultConfigFile,
  getAppSupportDir,
  getConfigPath,
  getIconsDir,
  getLockPath,
  getLogPath,
  getOrcaDevToolsPortPath,
  getThemesDir,
  loadConfig,
  normalizeGlobalFont,
  normalizeHiddenQuotaProviders,
  normalizeWallpaper,
  redactText,
  saveConfigPatch,
} from './config.mjs';
import {
  getOrcaCustomIconState,
  syncExportedThemeIcons,
  syncWindowsShortcutIcons,
  syncWrapperAppIcon,
  writeOrcaCustomIcon,
} from './app-icon-sync.mjs';
import {
  buildApplyThemeScript,
  buildAutoBridgeStateScript,
  buildHiddenQuotaProvidersScript,
  buildIconStateScript,
  buildInjectBundle,
  buildRemoveScript,
  buildStatusScript,
  buildUpdateStateScript,
  buildWallpaperScript,
} from './bundle-builder.mjs';
import { createColdLaunchGuard } from './cold-launch-guard.mjs';
import { loadThemesCatalog, SUBTHEME_ID_RE, THEME_ID_RE } from './theme-resolver.mjs';
import {
  applyUpdate,
  checkForUpdates,
  getInstalledAppVersion,
  readUpdateState,
  triggerDetachedDaemonRestart,
  writeUpdateState,
} from './updater.mjs';
import {
  CdpSession,
  inspectTarget,
  injectIntoTarget,
  listEligibleOrcaPages,
  readDevToolsActivePort,
  removeFromTarget,
} from './cdp-client.mjs';

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

export function acquireDaemonLock(lockPath = getLockPath()) {
  fs.mkdirSync(path.dirname(lockPath), { recursive: true });
  try {
    const fd = fs.openSync(lockPath, 'wx');
    fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }) + '\n', 'utf8');
    fs.closeSync(fd);
  } catch (err) {
    if (err?.code !== 'EEXIST') throw err;
    try {
      const existing = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
      if (isPidAlive(Number(existing?.pid))) {
        throw new Error(`Orca Prism daemon is already running (PID ${existing.pid})`);
      }
    } catch (parseErr) {
      if (parseErr?.message?.includes('already running')) throw parseErr;
    }
    fs.rmSync(lockPath, { force: true });
    const fd = fs.openSync(lockPath, 'wx');
    fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }) + '\n', 'utf8');
    fs.closeSync(fd);
  }

  return () => {
    try {
      if (fs.existsSync(lockPath)) {
        const cur = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
        if (Number(cur?.pid) === process.pid) {
          fs.rmSync(lockPath, { force: true });
        }
      }
    } catch {
      try {
        fs.rmSync(lockPath, { force: true });
      } catch {}
    }
  };
}

export function createLogger(logPath = getLogPath(), { silent = false } = {}) {
  fs.mkdirSync(path.dirname(logPath), { recursive: true });
  const write = (level, msg) => {
    const line = `[${new Date().toISOString()}] [${level}] ${redactText(msg)}\n`;
    try {
      // Simple size cap (~2MB) to prevent unbounded growth
      if (fs.existsSync(logPath) && fs.statSync(logPath).size > 2 * 1024 * 1024) {
        fs.writeFileSync(logPath, line, 'utf8');
      } else {
        fs.appendFileSync(logPath, line, 'utf8');
      }
    } catch {}
    if (!silent) {
      const stream = level === 'ERROR' ? process.stderr : process.stdout;
      stream.write(line);
    }
  };
  return {
    info: (m) => write('INFO', m),
    warn: (m) => write('WARN', m),
    error: (m) => write('ERROR', m),
  };
}

export function resolveCdpPort({ port, portFile } = {}) {
  if (port && Number.isInteger(Number(port)) && Number(port) > 0) {
    return { port: Number(port), source: 'cli-flag' };
  }
  const info = readDevToolsActivePort(portFile || getOrcaDevToolsPortPath());
  if (!info) return null;
  return { port: info.port, source: info.portFilePath };
}

export async function runInjectOnce(opts = {}) {
  const portInfo = resolveCdpPort(opts);
  if (!portInfo) {
    return { ok: false, reason: 'no-devtools-port', targets: [] };
  }
  const config = opts.config || loadConfig(opts.configPath || getConfigPath());
  const bundle = buildInjectBundle(config, {
    rootDir: opts.rootDir,
    themesDir: opts.themesDir,
    iconsDir: opts.iconsDir,
  });
  const pages = await listEligibleOrcaPages(portInfo.port, opts);
  const results = [];
  for (const page of pages) {
    try {
      const r = await injectIntoTarget(page, bundle.script, {
        persistOnReload: opts.persistOnReload !== false,
      });
      results.push({ ok: true, ...r });
    } catch (err) {
      results.push({
        ok: false,
        targetId: page.id,
        url: redactText(page.url || ''),
        error: redactText(err?.message || String(err)),
      });
    }
  }
  return {
    ok: results.every((r) => r.ok),
    port: portInfo.port,
    buildHash: bundle.hash,
    targets: results,
  };
}

export async function runRemoveOnce(opts = {}) {
  const portInfo = resolveCdpPort(opts);
  if (!portInfo) {
    return { ok: false, reason: 'no-devtools-port', targets: [] };
  }
  const removeScript = buildRemoveScript();
  const pages = await listEligibleOrcaPages(portInfo.port, opts);
  const results = [];
  for (const page of pages) {
    try {
      const r = await removeFromTarget(page, removeScript);
      results.push({ ok: true, ...r });
    } catch (err) {
      results.push({
        ok: false,
        targetId: page.id,
        url: redactText(page.url || ''),
        error: redactText(err?.message || String(err)),
      });
    }
  }
  return {
    ok: results.every((r) => r.ok),
    port: portInfo.port,
    targets: results,
  };
}

export async function runStatusOnce(opts = {}) {
  const portInfo = resolveCdpPort(opts);
  const configPath = opts.configPath || getConfigPath();
  const lockPath = opts.lockPath || getLockPath();
  const appSupportDir = opts.appSupportDir
    ? path.resolve(opts.appSupportDir)
    : opts.configPath
      ? path.dirname(path.resolve(opts.configPath))
      : getAppSupportDir();
  const cfg = loadConfig(configPath);
  const appVersion = getInstalledAppVersion(appSupportDir);
  const updateState = readUpdateState(appSupportDir, {
    currentVersion: appVersion,
    autoCheckUpdates: cfg.autoCheckUpdates,
  });
  const updateSummary = {
    status: updateState.status,
    currentVersion: updateState.currentVersion,
    latestVersion: updateState.latestVersion,
    hasUpdate: updateState.hasUpdate,
    checkedAt: updateState.checkedAt,
    lastUpdatedAt: updateState.lastUpdatedAt,
    autoCheckUpdates: updateState.autoCheckUpdates,
    error: updateState.error,
  };

  let daemonPid = null;
  let daemonRunning = false;
  try {
    if (fs.existsSync(lockPath)) {
      const data = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
      daemonPid = Number(data?.pid) || null;
      daemonRunning = isPidAlive(daemonPid);
    }
  } catch {}

  if (!portInfo) {
    return {
      cdpConnected: false,
      port: null,
      daemonRunning,
      daemonPid: daemonRunning ? daemonPid : null,
      configPath,
      appVersion,
      autoBridgeColdLaunch: cfg.autoBridgeColdLaunch === true,
      coldLaunchWindowSeconds: cfg.coldLaunchWindowSeconds,
      hiddenQuotaProviders: cfg.hiddenQuotaProviders,
      wallpaper: cfg.wallpaper,
      update: updateSummary,
      targets: [],
    };
  }

  const statusScript = buildStatusScript();
  let pages = [];
  try {
    pages = await listEligibleOrcaPages(portInfo.port, opts);
  } catch (err) {
    return {
      cdpConnected: false,
      port: portInfo.port,
      error: redactText(err?.message || String(err)),
      daemonRunning,
      daemonPid: daemonRunning ? daemonPid : null,
      configPath,
      appVersion,
      autoBridgeColdLaunch: cfg.autoBridgeColdLaunch === true,
      coldLaunchWindowSeconds: cfg.coldLaunchWindowSeconds,
      hiddenQuotaProviders: cfg.hiddenQuotaProviders,
      wallpaper: cfg.wallpaper,
      update: updateSummary,
      targets: [],
    };
  }

  const targets = [];
  for (const page of pages) {
    try {
      targets.push(await inspectTarget(page, statusScript));
    } catch (err) {
      targets.push({
        targetId: page.id,
        url: redactText(page.url || ''),
        error: redactText(err?.message || String(err)),
      });
    }
  }

  return {
    cdpConnected: true,
    port: portInfo.port,
    daemonRunning,
    daemonPid: daemonRunning ? daemonPid : null,
    configPath,
    appVersion,
    autoBridgeColdLaunch: cfg.autoBridgeColdLaunch === true,
    coldLaunchWindowSeconds: cfg.coldLaunchWindowSeconds,
    hiddenQuotaProviders: cfg.hiddenQuotaProviders,
    wallpaper: cfg.wallpaper,
    update: updateSummary,
    targets,
  };
}

export async function startWatchDaemon(opts = {}) {
  const appDir = opts.appSupportDir
    ? path.resolve(opts.appSupportDir)
    : opts.configPath
      ? path.dirname(path.resolve(opts.configPath))
      : getAppSupportDir();
  fs.mkdirSync(appDir, { recursive: true });
  const configPath = opts.configPath || getConfigPath();
  const themesDir = opts.themesDir !== undefined ? opts.themesDir : getThemesDir();
  const iconsDir = opts.iconsDir !== undefined ? opts.iconsDir : getIconsDir();
  ensureDefaultConfigFile(configPath);

  const releaseLock = acquireDaemonLock(opts.lockPath || getLockPath());
  const logger = createLogger(opts.logPath || getLogPath(), { silent: opts.silent === true });
  const pollIntervalMs = Math.max(500, Number(opts.pollIntervalMs) || 1500);
  const coldLaunchGuard =
    typeof opts.createColdLaunchGuardImpl === 'function'
      ? opts.createColdLaunchGuardImpl({ logger, ...(opts.coldLaunchGuardOpts || {}) })
      : createColdLaunchGuard({ logger, ...(opts.coldLaunchGuardOpts || {}) });

  let stopped = false;
  const appVersion = getInstalledAppVersion(appDir);
  let currentUpdateState = readUpdateState(appDir, {
    currentVersion: appVersion,
    autoCheckUpdates: loadConfig(configPath).autoCheckUpdates,
  });
  let justFinishedRestart = false;
  if (currentUpdateState.status === 'restarting') {
    justFinishedRestart = true;
    currentUpdateState = writeUpdateState(appDir, {
      ...currentUpdateState,
      status: 'updated',
      currentVersion: appVersion,
      latestVersion: appVersion,
      hasUpdate: false,
      progress: null,
      error: null,
    });
  }

  const customIconOpts = {
    portFile: opts.portFile,
    orcaUserDataDir: opts.orcaUserDataDir,
    customIconPath: opts.customIconPath,
    env: opts.env || process.env,
    platform: opts.platform || process.platform,
    homeDir: opts.homeDir,
  };
  let lastIconAppliedAt = null;
  let currentIconState = {
    activeIconThemeId: null,
    autoSyncOrcaIcon: loadConfig(configPath).autoSyncOrcaIcon !== false,
    customIconExists: false,
    lastAppliedAt: null,
    busy: false,
    error: null,
  };

  function refreshCurrentIconState(bundle = currentBundle, extra = {}) {
    const cfgNow = loadConfig(configPath);
    const diskState = getOrcaCustomIconState({
      iconsDir,
      catalogEntries: bundle?.catalogEntries || [],
      ...customIconOpts,
    });
    currentIconState = {
      activeIconThemeId: diskState.activeIconThemeId,
      autoSyncOrcaIcon: cfgNow.autoSyncOrcaIcon !== false,
      customIconExists: diskState.customIconExists,
      lastAppliedAt: lastIconAppliedAt,
      busy: false,
      error: null,
      ...extra,
    };
    return currentIconState;
  }

  const buildCurrentBundle = () => {
    const cfgNow = loadConfig(configPath);
    const bundle = buildInjectBundle(cfgNow, {
      rootDir: opts.rootDir,
      themesDir,
      themesDirDisplay: opts.themesDirDisplay,
      iconsDir,
      appVersion,
      updateState: currentUpdateState,
      iconState: currentIconState,
    });
    return bundle;
  };
  let currentBundle = buildCurrentBundle();
  refreshCurrentIconState(currentBundle);
  currentBundle = buildCurrentBundle();
  let lastPort = null;
  // Map<targetId, { session: CdpSession, scriptId: string | null, buildHash: string, codeHash: string, themeHash: string, needsVerify: boolean, reloadEpoch: number, verifyPromise: Promise<void> | null, cleanupListeners: () => void }>
  const attached = new Map();

  let lastIconSyncKey = '';
  let iconSyncChain = Promise.resolve();

  function enqueuePlatformWrapperIconSync(themeId, activeIconPath, activeIcoPath = null) {
    if (!activeIconPath && !activeIcoPath) return;
    iconSyncChain = iconSyncChain
      .then(async () => {
        if (stopped) return;
        if (process.platform === 'win32') {
          const res = await syncWindowsShortcutIcons({
            iconIcoPath: activeIcoPath,
            iconPngPath: activeIconPath,
            shortcutPaths: opts.shortcutPaths,
            appSupportDir: appDir,
          });
          if (res.updated) {
            logger.info(`Updated Windows shortcut icon(s) (${themeId}) -> ${res.icoPath}`);
          }
        } else if (activeIconPath) {
          const res = await syncWrapperAppIcon({
            iconPngPath: activeIconPath,
            appBundlePath: opts.appBundlePath,
          });
          if (res.updated) {
            logger.info(`Updated wrapper app icon (${themeId}) -> ${res.icnsPath}`);
          }
        }
      })
      .catch((err) => {
        logger.warn(`Wrapper app icon sync skipped: ${err?.message || err}`);
      });
  }

  function scheduleIconSync(bundle) {
    if (stopped || !bundle) return;
    const activeThemeId = bundle.theme?.id || 'obsidian';
    const syncKey = `${activeThemeId}::${bundle.themeHash}`;
    if (syncKey === lastIconSyncKey) return;
    lastIconSyncKey = syncKey;

    let activeIconPath = null;
    let activeIcoPath = null;
    try {
      const exp = syncExportedThemeIcons({
        catalogEntries: bundle.catalogEntries || [],
        activeThemeId,
        iconsDir,
      });
      activeIconPath = exp.activeIconPath;
      activeIcoPath = exp.activeIcoPath || null;
      logger.info(`Synced ${exp.exportedCount} theme icon(s) -> ${exp.iconsDir} (active=${activeThemeId})`);
    } catch (err) {
      logger.warn(`Theme icon export warning: ${err?.message || err}`);
    }

    const cfgNow = loadConfig(configPath);
    if (cfgNow.autoSyncOrcaIcon !== false) {
      enqueuePlatformWrapperIconSync(activeThemeId, activeIconPath, activeIcoPath);
    }
  }

  logger.info(
    `Orca Prism daemon started (PID ${process.pid}, build ${currentBundle.hash}, theme ${currentBundle.theme?.id || 'obsidian'})`
  );
  scheduleIconSync(currentBundle);

  const detachTarget = (targetId) => {
    const entry = attached.get(targetId);
    if (!entry) return;
    attached.delete(targetId);
    try {
      entry.cleanupListeners?.();
    } catch {}
    try {
      entry.session.close();
    } catch {}
  };

  const detachAll = () => {
    for (const id of [...attached.keys()]) detachTarget(id);
  };

  async function pushUpdateStateToAttached(nextState) {
    currentUpdateState = nextState;
    currentBundle = buildCurrentBundle();
    const script = buildUpdateStateScript(nextState);
    const promises = [];
    for (const [targetId, entry] of [...attached.entries()]) {
      if (stopped || !entry || entry.session.closed) continue;
      promises.push(
        entry.session.evaluate(script, { timeoutMs: 2000 }).catch((err) => {
          if (!stopped && !entry.session.closed) {
            logger.warn(`Failed to push update state to ${targetId}: ${err?.message || err}`);
          }
        })
      );
    }
    await Promise.all(promises);
  }

  async function pushAutoBridgeStateToAttached(enabled) {
    currentBundle = buildCurrentBundle();
    const script = buildAutoBridgeStateScript(enabled);
    const promises = [];
    for (const [targetId, entry] of [...attached.entries()]) {
      if (stopped || !entry || entry.session.closed) continue;
      promises.push(
        entry.session.evaluate(script, { timeoutMs: 2000 }).catch((err) => {
          if (!stopped && !entry.session.closed) {
            logger.warn(`Failed to push auto-bridge state to ${targetId}: ${err?.message || err}`);
          }
        })
      );
    }
    await Promise.all(promises);
  }

  async function pushIconStateToAttached(nextIconState, excludeTargetId = null) {
    currentBundle = buildCurrentBundle();
    const script = buildIconStateScript(nextIconState);
    const promises = [];
    for (const [targetId, entry] of [...attached.entries()]) {
      if (stopped || !entry || entry.session.closed || targetId === excludeTargetId) continue;
      promises.push(
        entry.session.evaluate(script, { timeoutMs: 2000 }).catch((err) => {
          if (!stopped && !entry.session.closed) {
            logger.warn(`Failed to push icon state to ${targetId}: ${err?.message || err}`);
          }
        })
      );
    }
    await Promise.all(promises);
  }

  async function pushHiddenQuotaProvidersToAttached(nextHiddenList, excludeTargetId = null) {
    currentBundle = buildCurrentBundle();
    const script = buildHiddenQuotaProvidersScript(nextHiddenList);
    const promises = [];
    for (const [targetId, entry] of [...attached.entries()]) {
      if (stopped || !entry || entry.session.closed || targetId === excludeTargetId) continue;
      promises.push(
        entry.session.evaluate(script, { timeoutMs: 2000 }).catch((err) => {
          if (!stopped && !entry.session.closed) {
            logger.warn(`Failed to push hiddenQuotaProviders to ${targetId}: ${err?.message || err}`);
          }
        })
      );
    }
    await Promise.all(promises);
  }

  async function pushWallpaperToAttached(nextWallpaper, excludeTargetId = null) {
    currentBundle = buildCurrentBundle();
    const script = buildWallpaperScript(nextWallpaper);
    const promises = [];
    for (const [targetId, entry] of [...attached.entries()]) {
      if (stopped || !entry || entry.session.closed || targetId === excludeTargetId) continue;
      promises.push(
        entry.session.evaluate(script, { timeoutMs: 2000 }).catch((err) => {
          if (!stopped && !entry.session.closed) {
            logger.warn(`Failed to push wallpaper to ${targetId}: ${err?.message || err}`);
          }
        })
      );
    }
    await Promise.all(promises);
  }

  let activeUpdateOp = null;

  async function performUpdateCheck({ trigger = 'auto' } = {}) {
    if (stopped) return null;
    if (activeUpdateOp) return activeUpdateOp;
    const checkFn = typeof opts.checkForUpdatesImpl === 'function' ? opts.checkForUpdatesImpl : checkForUpdates;
    const run = (async () => {
      try {
        const res = await checkFn({
          configPath,
          appSupportDir: appDir,
          currentVersion: appVersion,
          fetchImpl: opts.fetchImpl,
          onStateChange: (st) => {
            pushUpdateStateToAttached(st).catch(() => {});
          },
        });
        if (res) {
          currentUpdateState = res;
          await pushUpdateStateToAttached(res);
          if (res.ok) {
            logger.info(
              `Update check (${trigger}): ${res.hasUpdate ? `available v${res.latestVersion}` : `up to date (v${res.currentVersion})`}`
            );
          } else if (res.error) {
            logger.warn(`Update check (${trigger}) failed: ${res.error}`);
          }
        }
        return res;
      } catch (err) {
        logger.warn(`Update check (${trigger}) error: ${err?.message || err}`);
        return null;
      } finally {
        if (activeUpdateOp === run) activeUpdateOp = null;
      }
    })();
    activeUpdateOp = run;
    return run;
  }

  async function performUpdateInstall() {
    if (stopped) return null;
    if (activeUpdateOp) return activeUpdateOp;
    const applyFn = typeof opts.applyUpdateImpl === 'function' ? opts.applyUpdateImpl : applyUpdate;
    const run = (async () => {
      try {
        const res = await applyFn({
          configPath,
          appSupportDir: appDir,
          appBundlePaths: opts.appBundlePaths,
          currentVersion: appVersion,
          fetchImpl: opts.fetchImpl,
          noRestart: opts.noRestart === true,
          onProgress: (st) => {
            pushUpdateStateToAttached(st).catch(() => {});
          },
          restartDaemon: async () => {
            await pushUpdateStateToAttached(currentUpdateState);
            if (typeof opts.restartDaemon === 'function') {
              await opts.restartDaemon();
            } else {
              triggerDetachedDaemonRestart();
            }
          },
        });
        if (res?.state) {
          await pushUpdateStateToAttached(res.state);
        }
        logger.info(`Auto-update completed: v${res?.previousVersion || appVersion} -> v${res?.currentVersion || '?'}`);
        return res;
      } catch (err) {
        const latestErrState = readUpdateState(appDir, {
          currentVersion: appVersion,
          autoCheckUpdates: loadConfig(configPath).autoCheckUpdates,
        });
        await pushUpdateStateToAttached(latestErrState);
        logger.error(`Auto-update install failed: ${err?.message || err}`);
        return null;
      } finally {
        if (activeUpdateOp === run) activeUpdateOp = null;
      }
    })();
    activeUpdateOp = run;
    return run;
  }

  async function syncBundleAcrossAttached(bundle, excludeTargetId = null) {
    for (const [targetId, entry] of [...attached.entries()]) {
      if (stopped || !entry || entry.session.closed) continue;
      if (entry.buildHash === bundle.hash) continue;
      if (entry.codeHash === bundle.codeHash && entry.themeHash === bundle.themeHash) {
        try {
          if (entry.scriptId) {
            await entry.session
              .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.scriptId }, 2000)
              .catch(() => {});
          }
          const added = await entry.session.send(
            'Page.addScriptToEvaluateOnNewDocument',
            { source: bundle.script },
            5000
          );
          entry.scriptId = added?.identifier || null;
          entry.buildHash = bundle.hash;
          await entry.session.evaluate(buildUpdateStateScript(currentUpdateState), { timeoutMs: 2000 }).catch(() => {});
          await entry.session
            .evaluate(buildAutoBridgeStateScript(bundle.config?.autoBridgeColdLaunch === true), { timeoutMs: 2000 })
            .catch(() => {});
          await entry.session.evaluate(buildIconStateScript(currentIconState), { timeoutMs: 2000 }).catch(() => {});
          await entry.session
            .evaluate(buildHiddenQuotaProvidersScript(bundle.config?.hiddenQuotaProviders || []), { timeoutMs: 2000 })
            .catch(() => {});
          await entry.session
            .evaluate(buildWallpaperScript(bundle.config?.wallpaper || 'daylight-blinds'), { timeoutMs: 2000 })
            .catch(() => {});
          continue;
        } catch {}
      }
      if (entry.codeHash === bundle.codeHash && entry.themeHash !== bundle.themeHash) {
        try {
          if (entry.scriptId) {
            await entry.session
              .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.scriptId }, 2000)
              .catch(() => {});
          }
          const added = await entry.session.send(
            'Page.addScriptToEvaluateOnNewDocument',
            { source: bundle.script },
            5000
          );
          entry.scriptId = added?.identifier || null;
          if (targetId !== excludeTargetId) {
            const applyRes = await entry.session.evaluate(buildApplyThemeScript(bundle.themePayload), {
              timeoutMs: 4000,
            });
            if (applyRes?.applied === true) {
              entry.themeHash = bundle.themeHash;
              entry.buildHash = bundle.hash;
              logger.info(`Hot-swapped theme on ${targetId} -> ${applyRes.activeThemeId} [${bundle.themeHash}]`);
              continue;
            }
          } else {
            entry.themeHash = bundle.themeHash;
            entry.buildHash = bundle.hash;
            continue;
          }
        } catch (err) {
          logger.warn(`Theme hot-swap fallback on ${targetId}: ${err?.message || err}`);
        }
      }
    }
  }

  let schedulePeriodicUpdate = () => {};

  function bindRuntimeBridge(pageId, session) {
    const onBindingCalled = async (params) => {
      if (stopped || params?.name !== '__orcaPrismBridge') return;
      let msg;
      try {
        msg = JSON.parse(String(params.payload || ''));
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'set-theme') {
        const themeId = typeof msg.themeId === 'string' ? msg.themeId.trim() : '';
        if (!THEME_ID_RE.test(themeId)) {
          logger.warn(`Ignored invalid set-theme ID from ${pageId}: ${themeId}`);
          return;
        }
        const catalog = loadThemesCatalog({ rootDir: opts.rootDir, themesDir });
        const mother = catalog.byId.get(themeId);
        if (!mother) {
          logger.warn(`Ignored unknown set-theme ID from ${pageId}: ${themeId}`);
          return;
        }
        const rawSub =
          typeof msg.subthemeId === 'string'
            ? msg.subthemeId.trim()
            : typeof msg.subtheme === 'string'
              ? msg.subtheme.trim()
              : '';
        const patch = { theme: themeId, palette: themeId === 'ember' ? 'warm' : 'obsidian' };
        if (rawSub && SUBTHEME_ID_RE.test(rawSub)) {
          const validSub = Array.isArray(mother.subthemes) && mother.subthemes.some((s) => s && s.id === rawSub);
          if (validSub) {
            patch.themeSubthemes = { [themeId]: rawSub };
          } else {
            logger.warn(`Ignored unknown subtheme "${rawSub}" under "${themeId}" from ${pageId}`);
          }
        }
        try {
          saveConfigPatch(patch, configPath);
          const nextBundle = buildCurrentBundle();
          currentBundle = nextBundle;
          logger.info(
            `Persisted UI theme switch from ${pageId}: ${themeId}${nextBundle.theme?.activeSubthemeId ? `:${nextBundle.theme.activeSubthemeId}` : ''} [${nextBundle.themeHash}]`
          );
          scheduleIconSync(nextBundle);
          await syncBundleAcrossAttached(nextBundle, pageId);
        } catch (err) {
          logger.error(`Failed to persist set-theme (${themeId}): ${err?.message || err}`);
        }
      } else if (msg.type === 'set-theme-subtheme') {
        const cfgNow = loadConfig(configPath);
        const themeId =
          typeof msg.themeId === 'string' && msg.themeId.trim() ? msg.themeId.trim() : cfgNow.theme || 'obsidian';
        const subthemeId =
          typeof msg.subthemeId === 'string'
            ? msg.subthemeId.trim()
            : typeof msg.subtheme === 'string'
              ? msg.subtheme.trim()
              : '';
        if (!THEME_ID_RE.test(themeId) || !SUBTHEME_ID_RE.test(subthemeId)) {
          logger.warn(`Ignored invalid set-theme-subtheme from ${pageId}: ${themeId}:${subthemeId}`);
          return;
        }
        const catalog = loadThemesCatalog({ rootDir: opts.rootDir, themesDir });
        const mother = catalog.byId.get(themeId);
        if (!mother) {
          logger.warn(`Ignored set-theme-subtheme for unknown theme "${themeId}" from ${pageId}`);
          return;
        }
        const validSub = Array.isArray(mother.subthemes) && mother.subthemes.some((s) => s && s.id === subthemeId);
        if (!validSub) {
          logger.warn(`Ignored unknown subtheme "${subthemeId}" under "${themeId}" from ${pageId}`);
          return;
        }
        try {
          saveConfigPatch(
            {
              theme: themeId,
              themeSubthemes: { [themeId]: subthemeId },
              palette: themeId === 'ember' ? 'warm' : 'obsidian',
            },
            configPath
          );
          const nextBundle = buildCurrentBundle();
          currentBundle = nextBundle;
          logger.info(
            `Persisted UI sub-theme switch from ${pageId}: ${themeId}:${subthemeId} [${nextBundle.themeHash}]`
          );
          scheduleIconSync(nextBundle);
          await syncBundleAcrossAttached(nextBundle, pageId);
        } catch (err) {
          logger.error(`Failed to persist set-theme-subtheme (${themeId}:${subthemeId}): ${err?.message || err}`);
        }
      } else if (msg.type === 'update-check') {
        performUpdateCheck({ trigger: 'ui' }).catch(() => {});
      } else if (msg.type === 'update-install') {
        performUpdateInstall().catch(() => {});
      } else if (msg.type === 'update-set-auto') {
        const enabled = msg.enabled !== false;
        try {
          saveConfigPatch({ autoCheckUpdates: enabled }, configPath);
          const nextState = writeUpdateState(appDir, {
            ...currentUpdateState,
            autoCheckUpdates: enabled,
          });
          await pushUpdateStateToAttached(nextState);
          currentBundle = buildCurrentBundle();
          await syncBundleAcrossAttached(currentBundle, null);
          schedulePeriodicUpdate();
          logger.info(`Persisted autoCheckUpdates=${enabled} from ${pageId}`);
        } catch (err) {
          logger.error(`Failed to persist update-set-auto: ${err?.message || err}`);
        }
      } else if (msg.type === 'cold-launch-set') {
        const enabled = msg.enabled !== false;
        try {
          saveConfigPatch({ autoBridgeColdLaunch: enabled }, configPath);
          await pushAutoBridgeStateToAttached(enabled);
          await syncBundleAcrossAttached(currentBundle, null);
          logger.info(`Persisted autoBridgeColdLaunch=${enabled} from ${pageId}`);
        } catch (err) {
          logger.error(`Failed to persist cold-launch-set: ${err?.message || err}`);
        }
      } else if (msg.type === 'apply-orca-icon') {
        const themeId = typeof msg.themeId === 'string' ? msg.themeId.trim() : '';
        const requestId = typeof msg.requestId === 'string' ? msg.requestId : '';
        const sendResult = async (resultObj) => {
          const entry = attached.get(pageId);
          if (!stopped && entry && !entry.session.closed) {
            await entry.session.evaluate(buildIconStateScript(resultObj), { timeoutMs: 3000 }).catch((err) => {
              if (!stopped && !entry.session.closed) {
                logger.warn(`Failed to push icon-apply-result to ${pageId}: ${err?.message || err}`);
              }
            });
          }
        };
        if (!THEME_ID_RE.test(themeId)) {
          await sendResult({
            type: 'icon-apply-result',
            requestId,
            ok: false,
            themeId,
            previewDataUrl: null,
            error: `Invalid theme ID: ${themeId}`,
            iconState: currentIconState,
          });
          return;
        }
        const catEntry = (currentBundle?.catalogEntries || []).find((e) => e && e.id === themeId) || null;
        if (!catEntry) {
          await sendResult({
            type: 'icon-apply-result',
            requestId,
            ok: false,
            themeId,
            previewDataUrl: null,
            error: `Unknown theme: ${themeId}`,
            iconState: currentIconState,
          });
          return;
        }
        try {
          const exportedPng = path.join(iconsDir, `${themeId}.png`);
          let sourcePngPath =
            catEntry.appIconPath && fs.existsSync(catEntry.appIconPath)
              ? catEntry.appIconPath
              : fs.existsSync(exportedPng)
                ? exportedPng
                : catEntry.appIconAbsPath || null;
          if (sourcePngPath && fs.existsSync(sourcePngPath) && sourcePngPath !== exportedPng) {
            try {
              syncExportedThemeIcons({
                catalogEntries: currentBundle.catalogEntries || [],
                activeThemeId: themeId,
                iconsDir,
              });
              if (fs.existsSync(exportedPng)) sourcePngPath = exportedPng;
            } catch {}
          }
          if (!sourcePngPath || !fs.existsSync(sourcePngPath)) {
            await sendResult({
              type: 'icon-apply-result',
              requestId,
              ok: false,
              themeId,
              previewDataUrl: null,
              error: `Theme "${themeId}" does not define a PNG app icon`,
              iconState: currentIconState,
            });
            return;
          }
          const writeRes = writeOrcaCustomIcon(sourcePngPath, customIconOpts);
          if (!writeRes.ok) {
            await sendResult({
              type: 'icon-apply-result',
              requestId,
              ok: false,
              themeId,
              previewDataUrl: null,
              error: writeRes.error || 'Failed to write custom.png',
              iconState: refreshCurrentIconState(currentBundle),
            });
            return;
          }
          let previewDataUrl = catEntry.appIconPreview || null;
          try {
            const rawPng = fs.readFileSync(sourcePngPath);
            previewDataUrl = `data:image/png;base64,${rawPng.toString('base64')}`;
          } catch {}
          lastIconAppliedAt = new Date().toISOString();
          refreshCurrentIconState(currentBundle, {
            activeIconThemeId: themeId,
            customIconExists: true,
            lastAppliedAt: lastIconAppliedAt,
            busy: false,
            error: null,
          });
          currentBundle = buildCurrentBundle();
          enqueuePlatformWrapperIconSync(
            themeId,
            sourcePngPath,
            process.platform === 'win32' ? path.join(iconsDir, `${themeId}.ico`) : null
          );
          logger.info(`Applied Orca custom icon (${themeId}) -> ${writeRes.customIconPath}`);
          await sendResult({
            type: 'icon-apply-result',
            requestId,
            ok: true,
            themeId,
            previewDataUrl,
            error: null,
            iconState: currentIconState,
          });
          await pushIconStateToAttached(currentIconState, pageId);
        } catch (err) {
          logger.error(`Failed to apply Orca icon (${themeId}): ${err?.message || err}`);
          await sendResult({
            type: 'icon-apply-result',
            requestId,
            ok: false,
            themeId,
            previewDataUrl: null,
            error: err?.message || String(err),
            iconState: refreshCurrentIconState(currentBundle),
          });
        }
      } else if (msg.type === 'set-auto-sync-orca-icon') {
        const enabled = msg.enabled !== false;
        try {
          saveConfigPatch({ autoSyncOrcaIcon: enabled }, configPath);
          refreshCurrentIconState(currentBundle, { autoSyncOrcaIcon: enabled });
          await pushIconStateToAttached(currentIconState);
          await syncBundleAcrossAttached(currentBundle, null);
          logger.info(`Persisted autoSyncOrcaIcon=${enabled} from ${pageId}`);
        } catch (err) {
          logger.error(`Failed to persist set-auto-sync-orca-icon: ${err?.message || err}`);
        }
      } else if (msg.type === 'refresh-orca-icon-state') {
        try {
          refreshCurrentIconState(currentBundle);
          await pushIconStateToAttached(currentIconState);
        } catch (err) {
          logger.warn(`Failed to refresh icon state: ${err?.message || err}`);
        }
      } else if (msg.type === 'set-hidden-quota-providers') {
        const nextHidden = normalizeHiddenQuotaProviders(msg.hiddenQuotaProviders);
        try {
          const updatedCfg = saveConfigPatch({ hiddenQuotaProviders: nextHidden }, configPath);
          await pushHiddenQuotaProvidersToAttached(updatedCfg.hiddenQuotaProviders, pageId);
          await syncBundleAcrossAttached(currentBundle, pageId);
          logger.info(
            `Persisted hiddenQuotaProviders=[${updatedCfg.hiddenQuotaProviders.join(',')}] from ${pageId}`
          );
        } catch (err) {
          logger.error(`Failed to persist set-hidden-quota-providers: ${err?.message || err}`);
        }
      } else if (msg.type === 'set-wallpaper') {
        const nextWallpaper = normalizeWallpaper(msg.wallpaper);
        try {
          const updatedCfg = saveConfigPatch({ wallpaper: nextWallpaper }, configPath);
          await pushWallpaperToAttached(updatedCfg.wallpaper, pageId);
          await syncBundleAcrossAttached(currentBundle, pageId);
          logger.info(`Persisted wallpaper=${updatedCfg.wallpaper} from ${pageId}`);
        } catch (err) {
          logger.error(`Failed to persist set-wallpaper: ${err?.message || err}`);
        }
      } else if (msg.type === 'set-global-font') {
        const nextFont = normalizeGlobalFont(msg.globalFont);
        try {
          saveConfigPatch({ globalFont: nextFont }, configPath);
          await syncBundleAcrossAttached(currentBundle);
          logger.info(`Persisted globalFont=${nextFont} from ${pageId}`);
        } catch (err) {
          logger.error(`Failed to persist set-global-font: ${err?.message || err}`);
        }
      }
    };
    session.on('Runtime.bindingCalled', onBindingCalled);
    return () => session.off?.('Runtime.bindingCalled', onBindingCalled);
  }

  async function verifyAndReinjectIfNeeded(pageId, entry, bundle = currentBundle) {
    if (stopped || !entry || entry.session.closed) return;
    if (attached.get(pageId) !== entry) return;
    if (entry.verifyPromise) return entry.verifyPromise;

    const run = (async () => {
      const startEpoch = entry.reloadEpoch || 0;
      try {
        const isActive = await entry.session.evaluate(
          `Boolean(window.__orcaPrism && document.documentElement?.getAttribute('data-orca-prism') === 'on')`,
          { timeoutMs: 3000 }
        );
        if (stopped || entry.session.closed || attached.get(pageId) !== entry) return;
        if (isActive && entry.buildHash === bundle.hash) {
          if (entry.reloadEpoch === startEpoch) {
            entry.needsVerify = false;
          }
          return;
        }
        if (entry.buildHash !== bundle.hash) {
          if (entry.scriptId) {
            await entry.session
              .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.scriptId }, 2000)
              .catch(() => {});
          }
          const added = await entry.session.send(
            'Page.addScriptToEvaluateOnNewDocument',
            { source: bundle.script },
            5000
          );
          entry.scriptId = added?.identifier || null;
        }
        const evalRes = await entry.session.evaluate(bundle.script, { timeoutMs: 6000 });
        if (stopped || entry.session.closed || attached.get(pageId) !== entry) return;
        entry.buildHash = bundle.hash;
        entry.codeHash = bundle.codeHash;
        entry.themeHash = bundle.themeHash;
        if (entry.reloadEpoch === startEpoch) {
          entry.needsVerify = false;
        }
        logger.info(`Re-injected ${pageId} after page reload -> ${evalRes?.status || 'ok'} [${bundle.hash}]`);
      } catch (err) {
        entry.needsVerify = true;
        if (!stopped && !entry.session.closed) {
          logger.warn(`Reload verification deferred for ${pageId}: ${err?.message || err}`);
        }
      } finally {
        if (entry.verifyPromise === run) {
          entry.verifyPromise = null;
        }
      }
    })();

    entry.verifyPromise = run;
    return run;
  }

  async function ensureTargetInjected(page, bundle) {
    const existing = attached.get(page.id);
    if (existing && !existing.session.closed && existing.buildHash === bundle.hash) {
      if (existing.needsVerify) {
        await verifyAndReinjectIfNeeded(page.id, existing, bundle);
      }
      return;
    }

    // Lightweight config hot-sync when codeHash and themeHash are both unchanged
    if (existing && !existing.session.closed && existing.codeHash === bundle.codeHash && existing.themeHash === bundle.themeHash) {
      try {
        if (existing.scriptId) {
          await existing.session
            .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: existing.scriptId }, 2000)
            .catch(() => {});
        }
        const added = await existing.session.send(
          'Page.addScriptToEvaluateOnNewDocument',
          { source: bundle.script },
          5000
        );
        existing.scriptId = added?.identifier || null;
        existing.buildHash = bundle.hash;
        await existing.session.evaluate(buildUpdateStateScript(currentUpdateState), { timeoutMs: 2000 }).catch(() => {});
        await existing.session
          .evaluate(buildAutoBridgeStateScript(bundle.config?.autoBridgeColdLaunch === true), { timeoutMs: 2000 })
          .catch(() => {});
        await existing.session.evaluate(buildIconStateScript(currentIconState), { timeoutMs: 2000 }).catch(() => {});
        await existing.session
          .evaluate(buildHiddenQuotaProvidersScript(bundle.config?.hiddenQuotaProviders || []), { timeoutMs: 2000 })
          .catch(() => {});
        await existing.session
          .evaluate(buildWallpaperScript(bundle.config?.wallpaper || 'daylight-blinds'), { timeoutMs: 2000 })
          .catch(() => {});
        return;
      } catch {}
    }

    // Zero-flash theme hot-swap when codeHash matches and only themeHash changed
    if (existing && !existing.session.closed && existing.codeHash === bundle.codeHash && existing.themeHash !== bundle.themeHash) {
      try {
        if (existing.scriptId) {
          await existing.session
            .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: existing.scriptId }, 2000)
            .catch(() => {});
        }
        const added = await existing.session.send(
          'Page.addScriptToEvaluateOnNewDocument',
          { source: bundle.script },
          5000
        );
        existing.scriptId = added?.identifier || null;
        const applyRes = await existing.session.evaluate(buildApplyThemeScript(bundle.themePayload), {
          timeoutMs: 4000,
        });
        if (applyRes?.applied === true) {
          existing.themeHash = bundle.themeHash;
          existing.buildHash = bundle.hash;
          logger.info(
            `Hot-swapped ${page.id} (${redactText(page.url)}) -> theme ${applyRes.activeThemeId} [${bundle.themeHash}]`
          );
          return;
        }
      } catch (err) {
        logger.warn(`Hot-swap failed for ${page.id}, falling back to full inject: ${err?.message || err}`);
      }
    }

    if (existing) {
      if (!existing.session.closed && existing.scriptId) {
        await existing.session
          .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: existing.scriptId }, 2000)
          .catch(() => {});
      }
      detachTarget(page.id);
    }

    const session = await CdpSession.connect(page.webSocketDebuggerUrl, 3000);
    session.onClose = () => {
      if (attached.get(page.id)?.session === session) {
        attached.delete(page.id);
      }
    };

    try {
      await session.send('Page.enable', {}, 3000);
      await session.send('Runtime.enable', {}, 3000);
      await session.send('Runtime.addBinding', { name: '__orcaPrismBridge' }, 3000).catch(() => {});
      const cleanupBridge = bindRuntimeBridge(page.id, session);
      const onLoadEventFired = () => {
        if (stopped || session.closed) return;
        const cur = attached.get(page.id);
        if (!cur || cur.session !== session) return;
        cur.reloadEpoch = (cur.reloadEpoch || 0) + 1;
        cur.needsVerify = true;
        verifyAndReinjectIfNeeded(page.id, cur, currentBundle).catch(() => {});
      };
      const onContextsCleared = () => {
        if (stopped || session.closed) return;
        const cur = attached.get(page.id);
        if (!cur || cur.session !== session) return;
        cur.reloadEpoch = (cur.reloadEpoch || 0) + 1;
        cur.needsVerify = true;
      };
      session.on('Page.loadEventFired', onLoadEventFired);
      session.on('Runtime.executionContextsCleared', onContextsCleared);
      const cleanupListeners = () => {
        cleanupBridge?.();
        session.off?.('Page.loadEventFired', onLoadEventFired);
        session.off?.('Runtime.executionContextsCleared', onContextsCleared);
      };
      const added = await session.send(
        'Page.addScriptToEvaluateOnNewDocument',
        { source: bundle.script },
        5000
      );
      const scriptId = added?.identifier || null;
      const evalRes = await session.evaluate(bundle.script, { timeoutMs: 6000 });
      attached.set(page.id, {
        session,
        scriptId,
        buildHash: bundle.hash,
        codeHash: bundle.codeHash,
        themeHash: bundle.themeHash,
        needsVerify: false,
        reloadEpoch: 0,
        verifyPromise: null,
        cleanupListeners,
      });
      coldLaunchGuard.noteBridgedSuccess();
      logger.info(
        `Injected ${page.id} (${redactText(page.url)}) -> ${evalRes?.status || 'ok'} [${bundle.hash}]`
      );
    } catch (err) {
      session.close();
      throw err;
    }
  }

  let configMtimeMs = 0;
  let lastThemesSig = '';
  function computeThemesDirSig() {
    if (!themesDir || !fs.existsSync(themesDir)) return '';
    try {
      const entries = fs.readdirSync(themesDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
      const parts = [];
      for (const ent of entries) {
        if (ent.name.startsWith('.')) continue;
        const full = path.join(themesDir, ent.name);
        try {
          const st = fs.statSync(full);
          parts.push(`${ent.name}:${st.mtimeMs}`);
          if (ent.isDirectory()) {
            if (ent.name === 'subthemes') {
              try {
                const mothers = fs.readdirSync(full, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
                for (const m of mothers) {
                  if (m.name.startsWith('.') || !m.isDirectory()) continue;
                  const mDir = path.join(full, m.name);
                  const subFiles = fs.readdirSync(mDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
                  for (const sf of subFiles) {
                    if (sf.name.startsWith('.')) continue;
                    const sfPath = path.join(mDir, sf.name);
                    try {
                      parts.push(`subthemes/${m.name}/${sf.name}:${fs.statSync(sfPath).mtimeMs}`);
                    } catch {}
                  }
                }
              } catch {}
              continue;
            }
            const sub = path.join(full, 'theme.json');
            if (fs.existsSync(sub)) {
              parts.push(`${ent.name}/theme.json:${fs.statSync(sub).mtimeMs}`);
            }
          }
        } catch {}
      }
      return parts.join('|');
    } catch {
      return '';
    }
  }

  function maybeReloadConfig(force = false) {
    try {
      const cfgMtime = fs.existsSync(configPath) ? fs.statSync(configPath).mtimeMs : 0;
      const thSig = computeThemesDirSig();
      if (force || cfgMtime !== configMtimeMs || thSig !== lastThemesSig) {
        configMtimeMs = cfgMtime;
        lastThemesSig = thSig;
        const nextBundle = buildCurrentBundle();
        if (nextBundle.hash !== currentBundle.hash) {
          logger.info(
            `Config/theme changed; rebuilding bundle ${currentBundle.hash} -> ${nextBundle.hash} (theme=${nextBundle.theme?.id || 'obsidian'})`
          );
          currentBundle = nextBundle;
          scheduleIconSync(nextBundle);
          return true;
        }
      }
    } catch {}
    return false;
  }

  // Debounced fs.watch on config directory & themesDir for sub-200ms theme hot-swap
  const fsWatchers = [];
  let watchDebounce = null;
  const triggerWatchedReload = () => {
    if (stopped) return;
    if (watchDebounce) clearTimeout(watchDebounce);
    watchDebounce = setTimeout(async () => {
      watchDebounce = null;
      if (stopped) return;
      if (maybeReloadConfig(true)) {
        await tick();
      }
    }, 120);
    watchDebounce.unref?.();
  };
  const subthemesWatchDir = themesDir ? path.join(themesDir, 'subthemes') : null;
  for (const watchPath of [path.dirname(configPath), themesDir, subthemesWatchDir].filter(Boolean)) {
    try {
      if (fs.existsSync(watchPath)) {
        const w = fs.watch(watchPath, { persistent: false }, () => triggerWatchedReload());
        w.on?.('error', () => {});
        fsWatchers.push(w);
      }
    } catch {}
  }

  async function tick() {
    if (stopped) return;
    maybeReloadConfig();
    const cfgNow = loadConfig(configPath);
    const isUpdating =
      Boolean(activeUpdateOp) ||
      ['downloading', 'verifying', 'installing', 'restarting'].includes(currentUpdateState?.status);
    const portInfo = resolveCdpPort(opts);
    if (!portInfo) {
      if (lastPort !== null) {
        logger.info('Orca DevToolsActivePort unavailable; waiting for Orca with CDP enabled...');
        lastPort = null;
        detachAll();
      }
      await coldLaunchGuard.tick({
        enabled: cfgNow.autoBridgeColdLaunch === true,
        hasActiveCdp: false,
        isUpdating,
        windowSeconds: cfgNow.coldLaunchWindowSeconds,
      });
      return;
    }

    if (lastPort !== portInfo.port) {
      logger.info(`Detected Orca CDP on 127.0.0.1:${portInfo.port} (${portInfo.source})`);
      lastPort = portInfo.port;
      detachAll();
    }

    let pages;
    try {
      pages = await listEligibleOrcaPages(portInfo.port, opts);
    } catch {
      if (attached.size > 0) {
        logger.warn(`Lost connection to Orca CDP on port ${portInfo.port}; will reconnect`);
        detachAll();
      }
      await coldLaunchGuard.tick({
        enabled: cfgNow.autoBridgeColdLaunch === true,
        hasActiveCdp: false,
        isUpdating,
        windowSeconds: cfgNow.coldLaunchWindowSeconds,
      });
      return;
    }

    const liveIds = new Set(pages.map((p) => p.id));
    for (const id of [...attached.keys()]) {
      if (!liveIds.has(id)) detachTarget(id);
    }

    for (const page of pages) {
      if (stopped) break;
      try {
        await ensureTargetInjected(page, currentBundle);
      } catch (err) {
        logger.warn(`Failed to inject target ${page.id}: ${err?.message || err}`);
      }
    }

    if (attached.size > 0) {
      coldLaunchGuard.noteBridgedSuccess();
    } else {
      await coldLaunchGuard.tick({
        enabled: cfgNow.autoBridgeColdLaunch === true,
        hasActiveCdp: false,
        isUpdating,
        windowSeconds: cfgNow.coldLaunchWindowSeconds,
      });
    }
  }

  let timer = null;
  let initialUpdateTimer = null;
  let periodicUpdateTimer = null;

  schedulePeriodicUpdate = () => {
    if (periodicUpdateTimer) {
      clearTimeout(periodicUpdateTimer);
      periodicUpdateTimer = null;
    }
    if (stopped || opts.disableAutoUpdateCheck === true) return;
    const cfgNow = loadConfig(configPath);
    if (cfgNow.autoCheckUpdates === false) return;
    const intervalMs = Math.max(1, Number(cfgNow.updateCheckIntervalHours) || 6) * 3600 * 1000;
    periodicUpdateTimer = setTimeout(async () => {
      periodicUpdateTimer = null;
      if (stopped) return;
      const latestCfg = loadConfig(configPath);
      if (latestCfg.autoCheckUpdates !== false) {
        await performUpdateCheck({ trigger: 'periodic' });
      }
      schedulePeriodicUpdate();
    }, intervalMs);
    periodicUpdateTimer.unref?.();
  };

  if (opts.disableAutoUpdateCheck !== true && !justFinishedRestart && loadConfig(configPath).autoCheckUpdates !== false) {
    const initialDelayMs = Number.isFinite(Number(opts.initialUpdateCheckDelayMs))
      ? Math.max(0, Number(opts.initialUpdateCheckDelayMs))
      : 8000;
    initialUpdateTimer = setTimeout(() => {
      initialUpdateTimer = null;
      if (stopped) return;
      if (loadConfig(configPath).autoCheckUpdates !== false) {
        performUpdateCheck({ trigger: 'startup' }).catch(() => {});
      }
    }, initialDelayMs);
    initialUpdateTimer.unref?.();
  }
  schedulePeriodicUpdate();

  const scheduleNext = () => {
    if (stopped) return;
    timer = setTimeout(async () => {
      timer = null;
      await tick();
      scheduleNext();
    }, pollIntervalMs);
  };

  let onSig = null;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (onSig) {
      process.off('SIGINT', onSig);
      process.off('SIGTERM', onSig);
      if (process.platform === 'win32') process.off('SIGBREAK', onSig);
      onSig = null;
    }
    if (watchDebounce) {
      clearTimeout(watchDebounce);
      watchDebounce = null;
    }
    if (initialUpdateTimer) {
      clearTimeout(initialUpdateTimer);
      initialUpdateTimer = null;
    }
    if (periodicUpdateTimer) {
      clearTimeout(periodicUpdateTimer);
      periodicUpdateTimer = null;
    }
    while (fsWatchers.length) {
      try {
        fsWatchers.pop().close();
      } catch {}
    }
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    detachAll();
    releaseLock();
    logger.info('Orca Prism daemon stopped cleanly');
  };

  onSig = () => {
    stop();
    process.exit(0);
  };
  process.on('SIGINT', onSig);
  process.on('SIGTERM', onSig);
  if (process.platform === 'win32') {
    process.on('SIGBREAK', onSig);
  }

  await tick();
  scheduleNext();

  return {
    stop,
    getColdLaunchState: () => coldLaunchGuard.getState(),
  };
}
