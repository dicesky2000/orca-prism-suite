import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import vm from 'node:vm';
import zlib from 'node:zlib';

const execFileAsync = promisify(execFile);

function loadUmdModule(relPath) {
  const fullPath = path.join(REPO_ROOT, relPath);
  const code = fs.readFileSync(fullPath, 'utf8');
  const mod = { exports: {} };
  const ctx = {
    module: mod,
    exports: mod.exports,
    console,
    Date,
    Math,
    Number,
    String,
    Array,
    Object,
    Map,
    Set,
    WeakMap,
    Float32Array,
    Uint8Array,
    Promise,
    performance: globalThis.performance,
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
  };
  ctx.globalThis = ctx;
  ctx.window = ctx;
  vm.runInNewContext(code, ctx, { filename: relPath });
  return mod.exports;
}

import {
  buildApplyThemeScript,
  buildHiddenQuotaProvidersScript,
  buildIconStateScript,
  buildInjectBundle,
  buildRemoveScript,
  buildStatusScript,
  buildUpdateStateScript,
  REPO_ROOT,
} from '../src/bundle-builder.mjs';
import {
  applyUpdate,
  checkForUpdates,
  compareSemver,
  detectExtractedWindowsAppLayout,
  fetchManifest,
  getInstalledAppVersion,
  isNewerVersion,
  parseManifestPayload,
  parseScutilProxyOutput,
  parseWindowsRegProxyOutput,
  readUpdateState,
  resolveFeedUrls,
  resolveTargetAppBundles,
  resolveTargetWindowsAppDirs,
  selectPreferredAsset,
  validateArchiveEntryPaths,
  validateFeedUrl,
  writeUpdateState,
} from '../src/updater.mjs';
import {
  CdpSession,
  findDefaultPortFile,
  getDefaultOrcaPortFile,
  isEligibleOrcaTarget,
  readDevToolsActivePort,
} from '../src/cdp-client.mjs';
import {
  buildThemeCssVars,
  deriveChatPalette,
  listBuiltInThemes,
  listThemes,
  loadThemesCatalog,
  MAX_ASSET_BYTES,
  resolveActiveTheme,
  resolveTheme,
  resolveThemeAssets,
  SUBTHEME_ID_RE,
  THEME_ID_RE,
  validateSubthemeFile,
  validateSubthemeObject,
  validateThemeObject,
} from '../src/theme-resolver.mjs';
import {
  DEFAULT_CONFIG,
  ensureDefaultConfigFile,
  getAppSupportDir,
  getIconsDir,
  getOrcaUserDataCandidates,
  loadConfig,
  mergeConfig,
  normalizeColdLaunchWindowSeconds,
  normalizeHiddenQuotaProviders,
  normalizeThemeSubthemes,
  redactText,
  saveConfigPatch,
} from '../src/config.mjs';
import {
  classifyOrcaProcesses,
  createColdLaunchGuard,
  parseMacElapsedTime,
  parseMacPsOutput,
  parseWinCreationDate,
  parseWinProcessListJson,
} from '../src/cold-launch-guard.mjs';
import {
  buildIcoFromPngBuffer,
  detectActiveOrcaIconThemeId,
  encodePngToIcoBuffer,
  getDefaultWindowsShortcutPaths,
  getDefaultWrapperBundlePath,
  getOrcaCustomIconPath,
  getOrcaCustomIconState,
  readPngDimensions,
  syncExportedThemeIcons,
  syncWindowsShortcutIcons,
  syncWrapperAppIcon,
  writeOrcaCustomIcon,
} from '../src/app-icon-sync.mjs';
import { acquireDaemonLock, runStatusOnce, startWatchDaemon } from '../src/daemon.mjs';
import {
  buildWindowsAutostartCommand,
  discoverOrcaExe,
  parseUninstallRegistryForOrca,
  resolveWindowsNodeRuntime,
  syncEmbeddedRuntimeWin,
} from '../src/win-launcher.mjs';
import { buildUnifiedManifest, writeUnifiedReleaseMetadata } from '../scripts/merge-release-manifests.mjs';

const vialCore = loadUmdModule('vendor/obsidian-prism/vial-core.js');
const effortVisuals = loadUmdModule('vendor/obsidian-prism/effort-visuals.js');
const usageForecast = loadUmdModule('vendor/obsidian-prism/usage-forecast.js');
const usagePanel = loadUmdModule('src/orca-usage-panel.js');
const streamTelemetry = loadUmdModule('src/orca-stream-telemetry.js');
const contextVial = loadUmdModule('src/orca-context-vial.js');
const effortSlider = loadUmdModule('src/orca-effort-slider.js');

test('isEligibleOrcaTarget accepts only Orca renderer index/space/popout pages', () => {
  const ws = 'ws://127.0.0.1:9222/devtools/page/ABC';

  assert.equal(
    isEligibleOrcaTarget({
      type: 'page',
      url: 'file:///Applications/Orca.app/Contents/Resources/app.asar.unpacked/out/renderer/index.html',
      webSocketDebuggerUrl: ws,
    }),
    true
  );
  assert.equal(
    isEligibleOrcaTarget({
      type: 'page',
      url: 'file:///Applications/Orca.app/Contents/Resources/app.asar.unpacked/out/renderer/space.html?id=1',
      webSocketDebuggerUrl: ws,
    }),
    true
  );
  assert.equal(
    isEligibleOrcaTarget({
      type: 'page',
      url: 'file:///Applications/Orca.app/Contents/Resources/app.asar.unpacked/out/renderer/popout.html#dashboard',
      webSocketDebuggerUrl: ws,
    }),
    true
  );

  // Excluded targets
  const rejected = [
    { type: 'page', url: 'devtools://devtools/bundled/inspector.html', webSocketDebuggerUrl: ws },
    { type: 'page', url: 'orca-plugin-frame://plugin-1/index.html', webSocketDebuggerUrl: ws },
    { type: 'page', url: 'https://example.com/out/renderer/index.html', webSocketDebuggerUrl: ws },
    { type: 'page', url: 'http://127.0.0.1:3000/out/renderer/index.html', webSocketDebuggerUrl: ws },
    { type: 'page', url: 'file:///Applications/Orca.app/Contents/Resources/app.asar.unpacked/out/renderer/web-index.html', webSocketDebuggerUrl: ws },
    { type: 'page', url: 'about:blank', webSocketDebuggerUrl: ws },
    { type: 'iframe', url: 'file:///Applications/Orca.app/Contents/Resources/app.asar.unpacked/out/renderer/index.html', webSocketDebuggerUrl: ws },
    { type: 'service_worker', url: 'file:///Applications/Orca.app/Contents/Resources/app.asar.unpacked/out/renderer/index.html', webSocketDebuggerUrl: ws },
    { type: 'page', url: 'file:///Applications/Orca.app/Contents/Resources/app.asar.unpacked/out/renderer/index.html', webSocketDebuggerUrl: '' },
    null,
  ];

  for (const target of rejected) {
    assert.equal(isEligibleOrcaTarget(target), false, `expected rejected: ${JSON.stringify(target)}`);
  }
});

test('buildInjectBundle compiles valid JS syntax and reflects config changes in hash', () => {
  const b1 = buildInjectBundle();
  const b2 = buildInjectBundle();
  const b3 = buildInjectBundle({ palette: 'warm', mascot: 'off' });

  assert.equal(b1.hash, b2.hash);
  assert.notEqual(b1.hash, b3.hash);
  assert.ok(b1.script.length > 100_000, 'bundle should include vendored engines + CSS + runtime');

  // Verify JavaScript syntax validity via vm.Script
  assert.doesNotThrow(() => new vm.Script(b1.script));
  assert.doesNotThrow(() => new vm.Script(b3.script));
  assert.doesNotThrow(() => new vm.Script(buildRemoveScript()));
  assert.doesNotThrow(() => new vm.Script(buildStatusScript()));
});

test('config defaults, merging, file persistence, and sensitive URL redaction', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orca-prism-cfg-'));
  try {
    const cfgPath = path.join(tmpDir, 'config.json');
    assert.equal(ensureDefaultConfigFile(cfgPath), true);
    assert.equal(ensureDefaultConfigFile(cfgPath), false);

    const loaded = loadConfig(cfgPath);
    assert.deepEqual(loaded, DEFAULT_CONFIG);

    fs.writeFileSync(cfgPath, JSON.stringify({ palette: 'warm', mascot: 'quad' }), 'utf8');
    const custom = loadConfig(cfgPath);
    assert.equal(custom.palette, 'warm');
    assert.equal(custom.mascot, 'quad');
    assert.equal(custom.homeRipple, true);

    assert.equal(mergeConfig({ glassmorphism: false }).glassmorphism, false);
    assert.equal(
      redactText('https://user:pass@example.com/a?token=secret123&x=1&key=abc'),
      'https://***@example.com/a?token=<REDACTED>&x=1&key=<REDACTED>'
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('readDevToolsActivePort parses Electron DevToolsActivePort format', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orca-prism-port-'));
  try {
    const pf = path.join(tmpDir, 'DevToolsActivePort');
    assert.equal(readDevToolsActivePort(pf), null);

    fs.writeFileSync(pf, '54321\n/devtools/browser/abc-123\n', 'utf8');
    const parsed = readDevToolsActivePort(pf);
    assert.equal(parsed.port, 54321);
    assert.equal(parsed.browserWsUrl, 'ws://127.0.0.1:54321/devtools/browser/abc-123');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('acquireDaemonLock prevents concurrent locks and releases cleanly', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orca-prism-lock-'));
  try {
    const lockPath = path.join(tmpDir, 'daemon.lock');
    const release = acquireDaemonLock(lockPath);
    assert.equal(fs.existsSync(lockPath), true);
    assert.throws(() => acquireDaemonLock(lockPath), /already running/);
    release();
    assert.equal(fs.existsSync(lockPath), false);

    // Stale lock with dead PID is recovered automatically
    fs.writeFileSync(lockPath, JSON.stringify({ pid: 99999999 }), 'utf8');
    const release2 = acquireDaemonLock(lockPath);
    assert.equal(fs.existsSync(lockPath), true);
    release2();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('isolated install.sh and uninstall.sh create valid app bundle, icns, and plist without touching real home', { skip: process.platform !== 'darwin' }, () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orca-prism-install-'));
  try {
    const fakeHome = path.join(tmpDir, 'home');
    fs.mkdirSync(fakeHome, { recursive: true });
    const appSupport = path.join(tmpDir, 'support');
    const appsDir = path.join(tmpDir, 'Applications');
    const launchAgents = path.join(tmpDir, 'LaunchAgents');
    const env = {
      ...process.env,
      HOME: fakeHome,
      ORCA_PRISM_APP_SUPPORT: appSupport,
      ORCA_PRISM_APP_DIR: appsDir,
      ORCA_PRISM_LAUNCH_AGENTS_DIR: launchAgents,
    };

    execFileSync('bash', [path.join(REPO_ROOT, 'scripts', 'install.sh'), '--no-launchctl'], {
      env,
      stdio: 'pipe',
    });

    const appBundle = path.join(appsDir, 'Orca Prism.app');
    const plistPath = path.join(launchAgents, 'io.fishkiller.orca-prism.plist');
    const configPath = path.join(appSupport, 'config.json');

    assert.equal(fs.existsSync(path.join(appBundle, 'Contents', 'MacOS', 'launch')), true);
    assert.equal(fs.existsSync(path.join(appBundle, 'Contents', 'Info.plist')), true);
    assert.equal(fs.existsSync(path.join(appBundle, 'Contents', 'Resources', 'AppIcon.icns')), true);
    const embeddedRuntime = path.join(appBundle, 'Contents', 'Resources', 'runtime');
    for (const rel of [
      'VERSION',
      'bin/orca-prism.mjs',
      'src/themes/vampire.json',
      'src/themes/assets/icons/vampire.png',
      'src/themes/aurum-sovereign.json',
      'src/themes/assets/icons/aurum-sovereign.png',
      'src/themes/cyberpunk-2077.json',
      'src/themes/assets/icons/cyberpunk-2077.png',
      'src/themes/bloodborne.json',
      'src/themes/assets/icons/bloodborne.png',
      'src/themes/warhammer-chaos.json',
      'src/themes/assets/icons/warhammer-chaos.png',
      'vendor/obsidian-prism/vial-core.js',
      'launcher/io.fishkiller.orca-prism.plist',
      'assets/icon.png',
      'package.json',
      'LICENSE',
      'NOTICE',
    ]) {
      assert.equal(fs.existsSync(path.join(embeddedRuntime, rel)), true, `install.sh bundle runtime must include ${rel}`);
    }
    assert.equal(fs.existsSync(plistPath), true);
    assert.ok(fs.readFileSync(plistPath, 'utf8').includes('ORCA_PRISM_APP_BUNDLE'), 'plist must pass ORCA_PRISM_APP_BUNDLE');
    assert.equal(fs.existsSync(configPath), true);
    assert.equal(fs.existsSync(path.join(appSupport, 'src', 'themes', 'vampire.json')), true, 'install.sh must copy built-in vampire.json');
    assert.equal(fs.existsSync(path.join(appSupport, 'src', 'themes', 'aurum-sovereign.json')), true, 'install.sh must copy built-in aurum-sovereign.json');
    assert.equal(fs.existsSync(path.join(appSupport, 'src', 'themes', 'cyberpunk-2077.json')), true, 'install.sh must copy built-in cyberpunk-2077.json');
    assert.equal(fs.existsSync(path.join(appSupport, 'src', 'themes', 'bloodborne.json')), true, 'install.sh must copy built-in bloodborne.json');
    assert.equal(fs.existsSync(path.join(appSupport, 'src', 'themes', 'warhammer-chaos.json')), true, 'install.sh must copy built-in warhammer-chaos.json');
    assert.equal(
      fs.existsSync(path.join(appSupport, 'src', 'themes', 'assets', 'cyber-jade', 'idle-0.svg')),
      true,
      'install.sh must recursively copy built-in theme SVG assets'
    );
    assert.equal(
      fs.existsSync(path.join(appSupport, 'src', 'themes', 'assets', 'bloodborne', 'hunter-idle.png')),
      true,
      'install.sh must recursively copy built-in Bloodborne L3 sprite PNG assets'
    );
    assert.equal(
      fs.existsSync(path.join(appSupport, 'src', 'themes', 'assets', 'bloodborne', 'lantern-idle.png')),
      true,
      'install.sh must recursively copy built-in Bloodborne lantern L3 sprite PNG assets'
    );
    assert.equal(
      fs.existsSync(path.join(appSupport, 'src', 'themes', 'assets', 'warhammer-chaos', 'bloodletter-idle.png')),
      true,
      'install.sh must recursively copy built-in Warhammer Chaos Daemons L3 sprite PNG assets'
    );
    assert.equal(fs.existsSync(path.join(appSupport, 'themes')), true, 'install.sh must create user themes directory');
    for (const iconName of ['obsidian', 'vampire', 'ember', 'sakura-noir', 'cyber-jade', 'aurum-sovereign', 'cyberpunk-2077', 'bloodborne', 'warhammer-chaos', 'current']) {
      assert.equal(
        fs.existsSync(path.join(appSupport, 'icons', `${iconName}.png`)),
        true,
        `install.sh must export ${iconName}.png into $APP_SUPPORT/icons/`
      );
    }
    assert.equal(
      fs.readFileSync(path.join(appSupport, 'icons', 'current.png')).equals(
        fs.readFileSync(path.join(appSupport, 'icons', 'obsidian.png'))
      ),
      true,
      'initial install current.png must match obsidian.png'
    );

    // Verify plutil -lint passes on generated plists
    execFileSync('plutil', ['-lint', plistPath], { stdio: 'pipe' });
    execFileSync('plutil', ['-lint', path.join(appBundle, 'Contents', 'Info.plist')], { stdio: 'pipe' });

    // Verify re-running install preserves custom user config AND custom user themes/ and syncs current.png to config theme
    fs.writeFileSync(configPath, JSON.stringify({ theme: 'vampire', palette: 'warm' }), 'utf8');
    const customUserTheme = path.join(appSupport, 'themes', 'my-custom.json');
    fs.writeFileSync(customUserTheme, JSON.stringify({ id: 'my-custom', mode: 'dark' }), 'utf8');
    execFileSync('bash', [path.join(REPO_ROOT, 'scripts', 'install.sh'), '--no-launchctl'], {
      env,
      stdio: 'pipe',
    });
    assert.equal(JSON.parse(fs.readFileSync(configPath, 'utf8')).palette, 'warm');
    assert.equal(fs.existsSync(customUserTheme), true, 're-running install.sh must preserve user themes/');
    assert.equal(
      fs.readFileSync(path.join(appSupport, 'icons', 'current.png')).equals(
        fs.readFileSync(path.join(appSupport, 'icons', 'vampire.png'))
      ),
      true,
      're-running install.sh must update current.png and AppIcon.icns for configured theme'
    );

    // Verify clean uninstall
    execFileSync('bash', [path.join(REPO_ROOT, 'scripts', 'uninstall.sh'), '--no-launchctl'], {
      env,
      stdio: 'pipe',
    });
    assert.equal(fs.existsSync(appBundle), false);
    assert.equal(fs.existsSync(plistPath), false);
    assert.equal(fs.existsSync(appSupport), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('vial-core exports physics engine and scales tick labels accurately for 512k and 1M', () => {
  assert.equal(typeof vialCore.createWaterVialPhysics, 'function');
  assert.equal(typeof vialCore.mountPhysicalWaterVial, 'function');
  assert.equal(vialCore.WAVE_NODES, 24);

  // Dynamic tick scaling for 512k and 1M context windows
  assert.equal(vialCore.formatTickTokens(512000 * 0.25), '128k');
  assert.equal(vialCore.formatTickTokens(512000 * 0.5), '256k');
  assert.equal(vialCore.formatTickTokens(512000 * 0.75), '384k');
  assert.equal(vialCore.formatTickTokens(1000000 * 0.25), '250k');
  assert.equal(vialCore.formatTickTokens(1000000 * 0.5), '500k');
  assert.equal(vialCore.formatTickTokens(1000000 * 0.75), '750k');
  assert.equal(vialCore.formatTickTokens(1000000), '1M');

  const phys = vialCore.createWaterVialPhysics({ fill: 0.31, streaming: false });
  const initSnap = phys.getSnapshot();
  assert.ok(Math.abs(initSnap.fill - 0.31) < 1e-4);
  phys.injectSlosh(1.8);
  phys.step(0.016);
  const activeSnap = phys.getSnapshot();
  assert.ok(activeSnap.waveEnergy > 0, 'slosh impulse should excite shallow-water wave energy');
});

test('effort-visuals provides 22 deterministic stars, gradients, value colors, and Claude detection', () => {
  assert.equal(effortVisuals.PARTICLES.length, 22);
  assert.equal(effortVisuals.PARTICLE_COUNT, 22);
  for (let i = 0; i < 22; i++) {
    const p = effortVisuals.PARTICLES[i];
    assert.equal(p.id, i);
    assert.ok(p.y >= 8 && p.y <= 92);
    assert.ok(p.brightness >= 0.5 && p.brightness <= 1);
    const dur = effortVisuals.starDurationFor(p, 1.5);
    assert.ok(Number.isFinite(dur) && dur > 0);
    const delay = effortVisuals.starDelayFor(p, dur);
    assert.ok(Number.isFinite(delay) && delay <= 0);
  }

  assert.equal(effortVisuals.isClaudeModel('Claude Opus 5.5'), true);
  assert.equal(effortVisuals.isClaudeModel('Claude Sonnet 4.5'), true);
  assert.equal(effortVisuals.isClaudeModel('Gemini 4 Neon'), false);

  const bgGemini = effortVisuals.fillBackgroundFor(0.75, 0, 0.5, false, 'follow');
  assert.ok(bgGemini.includes('linear-gradient'), `expected gradient: ${bgGemini}`);
  const bgClaude = effortVisuals.fillBackgroundFor(0.75, 0, 0.5, true, 'follow');
  assert.ok(bgClaude.includes('rgba(142, 118, 192'), `expected claude purple wash: ${bgClaude}`);

  assert.equal(effortVisuals.valueColorFor('XHigh', 3, 4, true, false, false, 'follow'), '#8b5cf6');
  assert.equal(effortVisuals.valueColorFor('Max', 3, 4, true, false, true, 'follow'), '#c4b5fd');
  assert.equal(effortVisuals.valueColorFor('Off', 0, 4, false, true, false, 'follow'), '');
});

test('stream-telemetry parses CN/EN context aria-labels, React fiber fallback, and formats rates honestly', () => {
  const cn = streamTelemetry.parseContextAriaLabel('上下文 398.1k/1M token，已用 38%');
  assert.equal(cn.usedTokens, 398100);
  assert.equal(cn.windowTokens, 1000000);
  assert.equal(cn.percentage, 38);

  const en = streamTelemetry.parseContextAriaLabel('Context 158k of 512k tokens, 31% used');
  assert.equal(en.usedTokens, 158000);
  assert.equal(en.windowTokens, 512000);
  assert.equal(en.percentage, 31);

  // React fiber takes precedence over DOM attributes when present
  const fakeBtn = {
    __reactFiber$test: {
      memoizedProps: {
        usage: {
          usedTokens: 158000,
          windowTokens: 512000,
          percentage: 31,
          estimated: false,
          rows: [
            { name: 'System Prompt', tokens: 18000, deferred: false },
            { name: 'Messages', tokens: 110000, deferred: false },
            { name: 'Tool Results', tokens: 30000, deferred: false },
            { name: 'MCP Schemas', tokens: 12000, deferred: true },
          ],
        },
      },
      return: null,
    },
    getAttribute(attr) {
      if (attr === 'data-native-chat-context-usage') return '31';
      if (attr === 'aria-label') return '上下文 158k/512k token，已用 31%';
      return null;
    },
  };

  const read = streamTelemetry.readContextUsageFromButton(fakeBtn);
  assert.equal(read.source, 'fiber');
  assert.equal(read.usedTokens, 158000);
  assert.equal(read.windowTokens, 512000);
  assert.equal(read.rows.length, 4);

  const layers = streamTelemetry.computeLayerRatios(0.31, 512000, read.rows);
  assert.equal(layers.fromRows, true);
  assert.ok(layers.ratios[0] > 0 && layers.ratios[1] > layers.ratios[2]);

  // Honest dash fallback for unmeasured telemetry
  assert.equal(streamTelemetry.formatTps(null), '—');
  assert.equal(streamTelemetry.formatTps(0), '—');
  assert.equal(streamTelemetry.formatTps(121.84), '121.8 tok/s');
  assert.equal(streamTelemetry.formatTtft(null), '—');
  assert.equal(streamTelemetry.formatTtft(7.664), '7.66s');
  assert.equal(streamTelemetry.formatTokensCompact(398100), '398k');
  assert.equal(streamTelemetry.formatTokensCompact(1000000), '1M');
});

test('parseRateLimitsPayload normalizes real Antigravity, Claude, and Codex payloads and omits error buckets', () => {
  const now = Date.parse('2026-12-08T12:00:00Z');
  const payload = {
    antigravity: {
      status: 'ok',
      buckets: [
        {
          label: 'Gemini Models · Five Hour',
          usedPercent: 15,
          resetsAt: '2026-12-08T13:10:00Z',
        },
        {
          label: 'Gemini Models · Weekly',
          usedPercent: 35,
          resetsAt: '2026-12-12T18:00:00Z',
        },
        {
          label: 'Claude and GPT models · Five Hour',
          usedPercent: 20,
          resetsAt: '2026-12-08T15:00:00Z',
        },
        {
          label: 'Claude and GPT models · Weekly',
          usedPercent: 40,
          resetsAt: '2026-12-13T12:00:00Z',
        },
      ],
    },
    codex: {
      status: 'ok',
      weekly: { usedPercent: 25, resetsAt: '2026-12-11T12:00:00Z' },
    },
    claude: {
      status: 'unauthorized',
      buckets: [{ label: 'Claude · Weekly', usedPercent: 10 }],
    },
  };

  const groups = streamTelemetry.parseRateLimitsPayload(payload, now);
  assert.equal(groups.length, 3, 'should include Gemini, Claude/GPT, and Codex while excluding unauthorized provider');
  const gemini = groups.find((g) => g.key === 'gemini');
  assert.ok(gemini);
  assert.ok(Math.abs(gemini.windows['5h'].remaining - 0.85) < 1e-6);
  assert.ok(Math.abs(gemini.windows.weekly.remaining - 0.65) < 1e-6);
  assert.equal(streamTelemetry.formatDurationCompact(gemini.windows['5h'].resetInMs), '1h10m');
  assert.equal(streamTelemetry.formatDurationCompact(gemini.windows.weekly.resetInMs), '4d6h');

  const pickedClaude = streamTelemetry.chooseQuotaGroup(groups, 'Claude Opus 5.5');
  assert.equal(pickedClaude.key, 'claude');

  const emptyGroups = streamTelemetry.parseRateLimitsPayload({ antigravity: { status: 'error' } }, now);
  assert.equal(emptyGroups.length, 0);
});

test('usage-forecast computes honest idle, ok, tight, exhaust, and missing/expired reset forecasts', () => {
  const now = Date.parse('2026-12-08T12:00:00Z');
  const HOUR = 3600_000;
  const DAY = 86400_000;

  // 1. idle (zero consumption)
  const idleFc = usageForecast.quotaForecast(
    { usedPercent: 0, windowMinutes: 300, resetsAt: new Date(now + 4 * HOUR).toISOString() },
    '5h',
    now
  );
  assert.equal(idleFc.status, 'idle');
  assert.equal(idleFc.remaining, 1);
  assert.equal(idleFc.willExhaust, false);

  // 2. ok (sustainable pace: 50% of 5h elapsed, 30% used -> pace ~0.6)
  const okFc = usageForecast.quotaForecast(
    { usedPercent: 30, windowMinutes: 300, resetsAt: new Date(now + 2.5 * HOUR).toISOString() },
    '5h',
    now
  );
  assert.equal(okFc.status, 'ok');
  assert.equal(okFc.willExhaust, false);
  assert.ok(okFc.endRemaining > 0.3);

  // 3. tight (pace > 1.18 without depleting before reset: 30% of 7d elapsed -> ~2.1d elapsed, 38% used -> pace ~1.27, projected endRem > 0? Wait: 38/30 = 1.26x would deplete! Use 20% elapsed? No, if pace > 1.0 linearly it hits 0 unless elapsed < minElapsedFloor or used < 0.06 -> wait: let's check!)
  // With 5h window: minElapsedFloor = 15m (0.25h). If elapsed = 10m (0.167h -> ideal = 0.0333), used = 5.5% (0.055):
  // pace = 0.055 / 0.0333 = 1.65 > 1.18, used >= 0.05, used < 0.06 so willExhaust = false -> 'tight'!
  const tightFc = usageForecast.quotaForecast(
    { usedPercent: 5.5, windowMinutes: 300, resetsAt: new Date(now + (300 - 10) * 60_000).toISOString() },
    '5h',
    now
  );
  assert.equal(tightFc.status, 'tight');
  assert.equal(tightFc.willExhaust, false);
  assert.ok(tightFc.paceRatio > 1.18);

  // 4. exhaust (96% weekly used with 3d 19h remaining)
  const exhFc = usageForecast.quotaForecast(
    { usedPercent: 96, windowMinutes: 10080, resetsAt: new Date(now + 3 * DAY + 19 * HOUR).toISOString() },
    'weekly',
    now
  );
  assert.equal(exhFc.status, 'exhaust');
  assert.equal(exhFc.willExhaust, true);
  assert.ok(exhFc.exhaustInMs !== null && exhFc.exhaustInMs < 3 * DAY);

  // 5. missing reset timestamp edge cases
  const missingZero = usageForecast.quotaForecast({ usedPercent: 100 }, 'weekly', now);
  assert.equal(missingZero.status, 'exhaust');
  assert.equal(missingZero.resetAtMs, null);

  const missingPartial = usageForecast.quotaForecast({ usedPercent: 40 }, '5h', now);
  assert.equal(missingPartial.status, 'ok');
  assert.equal(missingPartial.resetInMs, 0);

  // 6. expired reset timestamp edge case
  const expiredFc = usageForecast.quotaForecast(
    { usedPercent: 50, resetsAt: new Date(now - 60_000).toISOString() },
    '5h',
    now
  );
  assert.equal(expiredFc.status, 'ok');
  assert.equal(expiredFc.resetInMs, 0);
  assert.equal(expiredFc.willExhaust, false);

  // 7. quotaGroupKind, duration formatting, and pickCriticalWindow
  assert.equal(usageForecast.quotaGroupKind({ name: 'Codex Weekly' }), 'codex');
  assert.equal(usageForecast.quotaGroupKind({ label: 'Claude and GPT models' }), 'claude');
  assert.equal(usageForecast.quotaGroupKind({ label: 'Gemini (Argon)' }), 'gemini-argon');
  assert.equal(usageForecast.formatDurationCompact(3 * DAY + 19 * HOUR), '3d 19h');
  assert.equal(usageForecast.formatDuration(3 * DAY + 19 * HOUR, 'zh-CN'), '3天19小时');
  assert.equal(usageForecast.formatDuration(0, 'en'), 'Refreshing');

  const multiPayload = {
    codex: {
      status: 'ok',
      weekly: { usedPercent: 96, windowMinutes: 10080, resetsAt: new Date(now + 3 * DAY + 19 * HOUR).toISOString() },
    },
    antigravity: {
      status: 'ok',
      buckets: [
        { label: 'Gemini Models · Five Hour', usedPercent: 18, windowMinutes: 300, resetsAt: new Date(now + 2 * HOUR).toISOString() },
        { label: 'Gemini Models · Weekly', usedPercent: 35, windowMinutes: 10080, resetsAt: new Date(now + 4 * DAY).toISOString() },
      ],
    },
    claude: {
      status: 'unauthorized',
      weekly: { usedPercent: 100 },
    },
  };
  const snaps = usageForecast.extractProviderSnapshots(multiPayload, now);
  assert.equal(snaps.length, 2, 'unauthorized provider must be omitted');
  const crit = usageForecast.pickCriticalWindow(snaps, now);
  assert.equal(crit.provider, 'codex');
  assert.equal(crit.status, 'exhaust');
  assert.equal(Math.round(crit.remaining * 100), 4);
});

test('usageComponent config default, bundle wiring, and remove script cleanup', () => {
  assert.equal(DEFAULT_CONFIG.usageComponent, true);

  const bundle = buildInjectBundle();
  assert.ok(bundle.script.includes('vendor/obsidian-prism/usage-forecast.js'), 'bundle must include usage-forecast.js');
  assert.ok(bundle.script.includes('src/orca-usage-panel.js'), 'bundle must include orca-usage-panel.js');
  assert.ok(bundle.script.includes('__ORCA_PRISM_USAGE_FORECAST__'), 'bundle must expose forecast helper');
  assert.ok(bundle.script.includes('__orcaPrismUsagePanel'), 'bundle must expose usage panel module');

  const removeScript = buildRemoveScript();
  assert.ok(removeScript.includes('orca-prism-usage-'), 'remove script must remove #orca-prism-usage-* portals');
  assert.ok(removeScript.includes('orca-prism-quota-vial-popover'), 'remove script must remove #orca-prism-quota-vial-popover portal');
  assert.ok(removeScript.includes('orca-prism-tok-popover'), 'remove script must remove #orca-prism-tok-popover portal');
  assert.ok(removeScript.includes('data-orca-pb-open'), 'remove script must strip data-orca-pb-open attr');
  assert.ok(removeScript.includes('data-orca-prism-usage-chip'), 'remove script must strip usage chip attrs');
  assert.ok(removeScript.includes('data-orca-prism-usage-menu'), 'remove script must strip usage menu attrs');
  assert.ok(removeScript.includes('data-orca-prism-pace'), 'remove script must strip pace attrs');
});

test('real-Orca compatibility: array skip, Antigravity buckets+session dedup, and dual-pool provider key', () => {
  const now = Date.parse('2026-12-08T12:00:00Z');
  const HOUR = 3600_000;
  const DAY = 86400_000;

  // 1. Dual-pool Antigravity status bar chip must classify as 'antigravity', NOT 'claude'
  assert.equal(
    usagePanel.inferProviderKey('Gemini82% 5h·65% 周Claude/GPT100% 5h·100% 周'),
    'antigravity'
  );
  assert.equal(
    usagePanel.inferProviderKey('Gemini 82% · Claude and GPT models 100%'),
    'antigravity'
  );
  assert.equal(
    usageForecast.normalizeProviderKey('Gemini82% 5h·65% 周Claude/GPT100% 5h·100% 周'),
    'antigravity'
  );
  // Standalone Claude still classifies as 'claude'
  assert.equal(usagePanel.inferProviderKey('Claude Pro'), 'claude');

  // 2. Live rateLimits payload with array metadata & duplicate top-level session/weekly aliases
  const livePayload = {
    antigravity: {
      status: 'ok',
      buckets: [
        { label: 'Gemini Models · Five Hour', usedPercent: 18, windowMinutes: 300, resetsAt: new Date(now + 2 * HOUR).toISOString() },
        { label: 'Gemini Models · Weekly', usedPercent: 35, windowMinutes: 10080, resetsAt: new Date(now + 4 * DAY).toISOString() },
        { label: 'Claude and GPT models · Five Hour', usedPercent: 0, windowMinutes: 300, resetsAt: new Date(now + 4 * HOUR).toISOString() },
        { label: 'Claude and GPT models · Weekly', usedPercent: 0, windowMinutes: 10080, resetsAt: new Date(now + 6 * DAY).toISOString() },
      ],
      // Duplicate top-level aliases present in live Orca payloads
      session: { usedPercent: 18, windowMinutes: 300, resetsAt: new Date(now + 2 * HOUR).toISOString() },
      weekly: { usedPercent: 35, windowMinutes: 10080, resetsAt: new Date(now + 4 * DAY).toISOString() },
    },
    antigravityAccounts: [
      { email: 'user@example.com', usedPercent: 18 },
    ],
    inactiveClaudeAccounts: [
      { email: 'inactive@example.com', usedPercent: 0 },
    ],
    inactiveCodexAccounts: [],
  };

  const snaps = usageForecast.extractProviderSnapshots(livePayload, now);
  assert.equal(snaps.length, 1, 'array metadata fields must be skipped');
  assert.equal(snaps[0].provider, 'antigravity');
  assert.equal(snaps[0].windows.length, 4, 'Antigravity top-level session/weekly aliases must not duplicate 4 buckets');
});

/* Lightweight fake DOM harness for unit testing orca-context-vial & orca-effort-slider without jsdom */
function createFakeDom() {
  class FakeClassList {
    constructor(el) {
      this._el = el;
    }
    _tokens() {
      return String(this._el._attrs.get('class') || '')
        .trim()
        .split(/\s+/)
        .filter(Boolean);
    }
    _write(arr) {
      this._el._attrs.set('class', [...new Set(arr)].join(' '));
    }
    add(...names) {
      this._write([...this._tokens(), ...names]);
    }
    remove(...names) {
      const drop = new Set(names);
      this._write(this._tokens().filter((t) => !drop.has(t)));
    }
    contains(name) {
      return this._tokens().includes(name);
    }
    toggle(name, force) {
      const has = this.contains(name);
      const next = force === undefined ? !has : Boolean(force);
      if (next) this.add(name);
      else this.remove(name);
      return next;
    }
  }

  class FakeStyle {
    constructor() {
      this._props = new Map();
    }
    setProperty(k, v) {
      this._props.set(k, String(v));
    }
    removeProperty(k) {
      this._props.delete(k);
    }
    getPropertyValue(k) {
      return this._props.get(k) || '';
    }
    get width() { return this._props.get('width') || ''; }
    set width(v) { this._props.set('width', String(v)); }
    get height() { return this._props.get('height') || ''; }
    set height(v) { this._props.set('height', String(v)); }
    get color() { return this._props.get('color') || ''; }
    set color(v) { this._props.set('color', String(v)); }
    get fontWeight() { return this._props.get('fontWeight') || ''; }
    set fontWeight(v) { this._props.set('fontWeight', String(v)); }
    get top() { return this._props.get('top') || ''; }
    set top(v) { this._props.set('top', String(v)); }
    get left() { return this._props.get('left') || ''; }
    set left(v) { this._props.set('left', String(v)); }
    get visibility() { return this._props.get('visibility') || ''; }
    set visibility(v) { this._props.set('visibility', String(v)); }
    get animationDuration() { return this._props.get('animationDuration') || ''; }
    set animationDuration(v) { this._props.set('animationDuration', String(v)); }
    get animationDelay() { return this._props.get('animationDelay') || ''; }
    set animationDelay(v) { this._props.set('animationDelay', String(v)); }
  }

  function matchSingleSelector(el, sel) {
    const s = sel.trim();
    if (!s || !el) return false;
    // Handle descendant ("A B") and direct-child ("A > B") combinators
    const parts = s.replace(/\s*>\s*/g, ' > ').trim().split(/\s+/);
    if (parts.length > 1) {
      const leaf = parts[parts.length - 1];
      if (!matchCompound(el, leaf)) return false;
      let cur = el.parentElement;
      for (let i = parts.length - 2; i >= 0; i--) {
        if (parts[i] === '>') {
          const parentSel = parts[i - 1];
          if (!parentSel || !cur || !matchCompound(cur, parentSel)) return false;
          cur = cur.parentElement;
          i -= 1;
          continue;
        }
        let matched = false;
        while (cur) {
          if (matchCompound(cur, parts[i])) {
            matched = true;
            cur = cur.parentElement;
            break;
          }
          cur = cur.parentElement;
        }
        if (!matched) return false;
      }
      return true;
    }
    return matchCompound(el, s);
  }

  function matchCompound(el, compound) {
    let rest = compound;
    // Strip :not(...) simple clauses
    const nots = [];
    rest = rest.replace(/:not\(([^)]+)\)/g, (_, inner) => {
      nots.push(inner.trim());
      return '';
    });
    for (const n of nots) {
      if (matchSingleSelector(el, n)) return false;
    }
    // Tag prefix
    const tagMatch = /^([a-zA-Z0-9_-]+)/.exec(rest);
    if (tagMatch) {
      if (el.tagName.toLowerCase() !== tagMatch[1].toLowerCase()) return false;
      rest = rest.slice(tagMatch[0].length);
    }
    // IDs, classes, attrs
    const tokenRe = /#([a-zA-Z0-9_-]+)|\.([a-zA-Z0-9_\\/-]+)|\[([^\]=*~^$|]+)(?:(\*?=)"([^"]*)")?\]/g;
    let m;
    while ((m = tokenRe.exec(rest)) !== null) {
      if (m[1]) {
        if (el.id !== m[1]) return false;
      } else if (m[2]) {
        const cls = m[2].replace(/\\\//g, '/');
        if (!el.classList.contains(cls)) return false;
      } else if (m[3]) {
        const attr = m[3];
        const op = m[4];
        const val = m[5];
        if (!el.hasAttribute(attr)) return false;
        const actual = el.getAttribute(attr);
        if (op === '=' && actual !== val) return false;
        if (op === '*=' && !String(actual || '').includes(val)) return false;
      }
    }
    return true;
  }

  function matchesSelectorList(el, selectorList) {
    return String(selectorList)
      .split(',')
      .some((sel) => matchSingleSelector(el, sel));
  }

  class FakeElement {
    constructor(tagName, ownerDocument) {
      this.nodeType = 1;
      this.tagName = String(tagName || 'div').toUpperCase();
      this.ownerDocument = ownerDocument;
      this.parentNode = null;
      this.children = [];
      this._attrs = new Map();
      this._text = '';
      this.hidden = false;
      this.title = '';
      this.style = new FakeStyle();
      this.classList = new FakeClassList(this);
      this._rect = { left: 0, top: 0, width: 120, height: 28 };
      this._listeners = new Map();
    }
    get parentElement() { return this.parentNode; }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.documentElement) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    get id() { return this._attrs.get('id') || ''; }
    set id(v) { this._attrs.set('id', String(v)); }
    get className() { return this._attrs.get('class') || ''; }
    set className(v) { this._attrs.set('class', String(v)); }
    get firstChild() { return this.children[0] || null; }
    get firstElementChild() { return this.children[0] || null; }
    get lastElementChild() { return this.children[this.children.length - 1] || null; }
    get textContent() {
      if (this.children.length === 0) return this._text;
      return this._text + this.children.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      this.children = [];
      this._text = String(v ?? '');
    }
    setAttribute(k, v) { this._attrs.set(k, String(v)); }
    getAttribute(k) { return this._attrs.has(k) ? this._attrs.get(k) : null; }
    hasAttribute(k) { return this._attrs.has(k); }
    removeAttribute(k) { this._attrs.delete(k); }
    appendChild(child) {
      if (child.parentNode) child.remove();
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    insertBefore(child, ref) {
      if (child.parentNode) child.remove();
      child.parentNode = this;
      const idx = ref ? this.children.indexOf(ref) : -1;
      if (idx === -1) this.children.push(child);
      else this.children.splice(idx, 0, child);
      return child;
    }
    remove() {
      if (!this.parentNode) return;
      const idx = this.parentNode.children.indexOf(this);
      if (idx >= 0) this.parentNode.children.splice(idx, 1);
      this.parentNode = null;
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    getBoundingClientRect() { return { ...this._rect }; }
    getContext(kind) {
      if (this.tagName !== 'CANVAS' || kind !== '2d') return null;
      if (!this._mockCtx) {
        const drawnColors = [];
        this._mockCtx = {
          drawnColors,
          fillStyle: '',
          strokeStyle: '',
          lineWidth: 1,
          lineCap: 'butt',
          lineJoin: 'miter',
          shadowColor: '',
          shadowBlur: 0,
          font: '',
          textAlign: 'left',
          textBaseline: 'alphabetic',
          globalAlpha: 1,
          globalCompositeOperation: 'source-over',
          save() {},
          restore() {},
          setTransform() {},
          clearRect() {},
          scale() {},
          translate() {},
          rotate() {},
          beginPath() {},
          closePath() {},
          moveTo() {},
          lineTo() {},
          quadraticCurveTo() {},
          bezierCurveTo() {},
          arc() {},
          rect() {},
          stroke() {},
          fill() {},
          setLineDash() {},
          fillText() {},
          measureText(t) { return { width: String(t || '').length * 6 }; },
          fillRect() {
            if (typeof this.fillStyle === 'string') drawnColors.push(this.fillStyle);
          },
          createLinearGradient() {
            return { addColorStop() {} };
          },
          createRadialGradient() {
            return { addColorStop() {} };
          },
        };
      }
      return this._mockCtx;
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, []);
      this._listeners.get(type).push(fn);
    }
    removeEventListener(type, fn) {
      const arr = this._listeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    }
    dispatchEvent(ev) {
      let stopped = false;
      const event = {
        bubbles: false,
        preventDefault() {},
        stopPropagation() {
          stopped = true;
        },
        target: this,
        currentTarget: this,
        ...(ev || {}),
      };
      const origStop = event.stopPropagation;
      event.stopPropagation = function () {
        stopped = true;
        if (typeof origStop === 'function' && origStop !== event.stopPropagation) {
          origStop.call(event);
        }
      };
      let cur = this;
      while (cur) {
        event.currentTarget = cur;
        const arr = [...(cur._listeners.get(event.type) || [])];
        for (const fn of arr) fn(event);
        if (stopped || !event.bubbles) break;
        cur = cur.parentNode;
      }
      return true;
    }
    click() {
      this.dispatchEvent({ type: 'click', target: this, bubbles: true });
    }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (matchesSelectorList(cur, sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    matches(sel) {
      if (String(sel).includes(':disabled')) {
        return Boolean(this.disabled || this.hasAttribute('disabled'));
      }
      return matchesSelectorList(this, sel);
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children) {
          if (matchesSelectorList(ch, sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }
  }

  const docListeners = new Map();
  const doc = {
    hidden: false,
    activeElement: null,
    createElement(tag) { return new FakeElement(tag, doc); },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = docListeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    dispatchEvent(ev) {
      const event = {
        preventDefault() {},
        stopPropagation() {},
        target: doc.body,
        ...(ev || {}),
      };
      const arr = [...(docListeners.get(event.type) || [])];
      for (const fn of arr) fn(event);
      return true;
    },
  };
  doc.documentElement = new FakeElement('html', doc);
  doc.documentElement.setAttribute('lang', 'zh-CN');
  doc.body = new FakeElement('body', doc);
  doc.documentElement.appendChild(doc.body);
  doc.querySelector = (s) => doc.documentElement.querySelector(s);
  doc.querySelectorAll = (s) => doc.documentElement.querySelectorAll(s);
  doc.getElementById = (id) => doc.documentElement.querySelector('#' + id);
  return doc;
}

test('orca-context-vial footer prefers 5h quota with progress bar and falls back to weekly only when 5h is absent', async () => {
  const doc = createFakeDom();
  const composer = doc.createElement('div');
  composer.className = 'native-chat-composer-card';
  composer._rect = { left: 0, top: 0, width: 640, height: 120 };

  const toolbar = doc.createElement('div');
  toolbar.className = 'group/toolbar';
  const leftSide = doc.createElement('div');
  const modelCtrl = doc.createElement('div');
  modelCtrl.setAttribute('data-composer-control', 'model');
  const modelBtn = doc.createElement('button');
  modelBtn.setAttribute('aria-haspopup', 'dialog');
  const modelLbl = doc.createElement('span');
  modelLbl.setAttribute('data-composer-label', 'true');
  const modelName = doc.createElement('span');
  modelName.textContent = 'Gemini 4 Neon';
  const modelEffort = doc.createElement('span');
  modelEffort.textContent = 'High';
  modelLbl.appendChild(modelName);
  modelLbl.appendChild(modelEffort);
  modelBtn.appendChild(modelLbl);
  modelCtrl.appendChild(modelBtn);
  leftSide.appendChild(modelCtrl);

  const rightSide = doc.createElement('div');
  const ctxCtrl = doc.createElement('div');
  ctxCtrl.setAttribute('data-composer-control', 'context');
  const ctxBtn = doc.createElement('button');
  ctxBtn.setAttribute('data-native-chat-context-usage', '31');
  ctxBtn.setAttribute('aria-label', '上下文 158k/512k token，已用 31%');
  ctxBtn._rect = { left: 0, top: 0, width: 28, height: 24 };
  ctxCtrl.appendChild(ctxBtn);
  rightSide.appendChild(ctxCtrl);

  toolbar.appendChild(leftSide);
  toolbar.appendChild(rightSide);
  composer.appendChild(toolbar);
  doc.body.appendChild(composer);

  const now = Date.now();
  let updateCb = null;
  const initialPayload = {
    antigravity: {
      status: 'ok',
      buckets: [
        { label: 'Gemini Models · Five Hour', usedPercent: 19, resetsAt: new Date(now + 4200_000).toISOString() },
        { label: 'Gemini Models · Weekly', usedPercent: 37, resetsAt: new Date(now + 4 * 86400_000).toISOString() },
      ],
    },
    codex: {
      status: 'ok',
      weekly: { usedPercent: 92, resetsAt: new Date(now + 2 * 86400_000).toISOString() },
    },
  };

  const win = {
    navigator: { language: 'zh-CN' },
    api: {
      rateLimits: {
        get: () => Promise.resolve(initialPayload),
        onUpdate: (cb) => {
          updateCb = cb;
          return () => {};
        },
      },
    },
  };

  const ctl = contextVial.createContextVialController({
    doc,
    win,
    telemetryApi: streamTelemetry,
    vialCore,
    getTelemetry: () => ({}),
    getConfig: () => ({}),
  });

  // Wait for Promise.resolve(rateLimits.get()) microtask
  await new Promise((r) => setTimeout(r, 10));

  const quotaBtn = doc.querySelector('#orca-prism-pulse-bar .orca-pb-quota');
  assert.ok(quotaBtn, 'quota capsule button should be mounted');
  assert.equal(quotaBtn.hidden, false);
  assert.equal(quotaBtn.getAttribute('data-window'), '5h', 'should prefer 5h window when available');
  assert.equal(quotaBtn.getAttribute('data-warn'), '0');

  const lbl = quotaBtn.querySelector('.orca-pb-qlbl');
  const bar = quotaBtn.querySelector('.orca-pb-qbar');
  const fill = quotaBtn.querySelector('.orca-pb-qfill');
  const pct = quotaBtn.querySelector('.orca-pb-qpct');
  assert.ok(lbl && bar && fill && pct, 'quota capsule must contain label, bar, fill, and pct elements');
  assert.equal(lbl.textContent, '5h');
  assert.equal(fill.style.width, '81%');
  assert.equal(pct.textContent, '81%');
  assert.ok(quotaBtn.title.includes('81%') && quotaBtn.title.includes('63%'), `tooltip should include both 5h and weekly: ${quotaBtn.title}`);

  // Switch active model to Codex (weekly-only provider) -> must fall back to weekly
  modelName.textContent = 'GPT-5.3 Codex';
  ctl.sync();
  assert.equal(quotaBtn.hidden, false);
  assert.equal(quotaBtn.getAttribute('data-window'), 'weekly', 'should fall back to weekly when 5h is unavailable');
  assert.equal(quotaBtn.getAttribute('data-warn'), '2', '8% remaining must trigger warn=2');
  assert.equal(lbl.textContent, '周');
  assert.equal(fill.style.width, '8%');
  assert.equal(pct.textContent, '8%');

  // Empty/error payload -> must hide without fabricating percentages
  updateCb({ antigravity: { status: 'error' } });
  assert.equal(quotaBtn.hidden, true);

  ctl.dispose();
  assert.equal(doc.querySelector('#orca-prism-pulse-bar'), null);
});

test('orca-effort-slider mounts on real-Orca display:contents (0x0 rect) effortRow when inner role="slider" is visible', () => {
  const doc = createFakeDom();
  const popover = doc.createElement('div');
  popover.setAttribute('data-slot', 'popover-content');
  popover.setAttribute('data-state', 'open');
  popover._rect = { left: 100, top: 100, width: 320, height: 340 };

  const shell = doc.createElement('div');
  shell.className = 'flex h-[38px] shrink-0 flex-col justify-center border-t px-2.5';
  shell._rect = { left: 100, top: 400, width: 320, height: 38 };

  const rowParent = doc.createElement('div');
  rowParent.className = 'flex items-center gap-2.5';
  rowParent._rect = { left: 110, top: 404, width: 300, height: 30 };

  // Replicate real Orca's `<div data-option-id="effort" class="contents">` -> 0x0 bounding rect!
  const effortRow = doc.createElement('div');
  effortRow.setAttribute('data-option-id', 'effort');
  effortRow.className = 'contents';
  effortRow._rect = { left: 0, top: 0, width: 0, height: 0 };

  const innerWrap = doc.createElement('div');
  innerWrap.className = 'flex min-w-0 flex-1 items-center gap-2';
  innerWrap._rect = { left: 110, top: 404, width: 300, height: 30 };

  const skeLabel = doc.createElement('span');
  skeLabel.className = 'relative grid shrink-0';
  const invisSpan = doc.createElement('span');
  invisSpan.className = 'invisible';
  invisSpan.textContent = 'Extra high';
  const visSpan = doc.createElement('span');
  visSpan.textContent = 'XHigh';
  skeLabel.appendChild(invisSpan);
  skeLabel.appendChild(visSpan);

  const slider = doc.createElement('div');
  slider.setAttribute('role', 'slider');
  slider.setAttribute('aria-valuemin', '0');
  slider.setAttribute('aria-valuemax', '3');
  slider.setAttribute('aria-valuenow', '3');
  slider.setAttribute('aria-valuetext', 'XHigh');
  slider._rect = { left: 170, top: 408, width: 220, height: 20 };

  innerWrap.appendChild(skeLabel);
  innerWrap.appendChild(slider);
  effortRow.appendChild(innerWrap);

  const emptySpacer = doc.createElement('div');
  emptySpacer.className = 'grid shrink-0';
  emptySpacer.appendChild(doc.createElement('div'));

  rowParent.appendChild(effortRow);
  rowParent.appendChild(emptySpacer);
  shell.appendChild(rowParent);
  popover.appendChild(shell);
  doc.body.appendChild(popover);

  const ctl = effortSlider.createEffortSliderController({
    doc,
    win: { navigator: { language: 'zh-CN' }, devicePixelRatio: 2 },
    effortVisuals,
    getConfig: () => ({ accentTone: 'follow' }),
    isDarkTheme: () => true,
    isMotionReduced: () => true,
  });

  const dbg = ctl.getDebugState();
  assert.equal(dbg.popoverEnhanced, true, 'must detect open popover despite display:contents 0x0 effortRow');
  assert.equal(dbg.sliderMounted, true, 'must mount cosmic starfield capsule inside role="slider"');
  assert.equal(dbg.starCount, 22);
  assert.equal(dbg.valueText, 'XHigh');
  assert.equal(dbg.isMax, true);
  assert.equal(effortRow.getAttribute('data-orca-prism-effort-enhanced'), '1');
  assert.equal(shell.getAttribute('data-orca-prism-effort-shell'), '1');
  assert.equal(rowParent.getAttribute('data-orca-prism-effort-wrap'), '1');
  assert.equal(skeLabel.getAttribute('data-orca-prism-native-hidden'), '1');
  assert.equal(emptySpacer.getAttribute('data-orca-prism-native-hidden'), '1');

  // Verify varied star sizes exist (1.5px..3.2px)
  const dots = slider.querySelectorAll('.ces-star__dot');
  assert.equal(dots.length, 22);
  const distinctSizes = new Set(dots.map((d) => d.style.getPropertyValue('--ces-size')));
  assert.ok(distinctSizes.size > 10, `stars must have varied sizes, got ${distinctSizes.size} distinct sizes`);

  // Verify clean teardown restores every attribute & removes owned nodes
  ctl.dispose();
  assert.equal(popover.hasAttribute('data-orca-prism-model-popover'), false);
  assert.equal(effortRow.hasAttribute('data-orca-prism-effort-enhanced'), false);
  assert.equal(shell.hasAttribute('data-orca-prism-effort-shell'), false);
  assert.equal(rowParent.hasAttribute('data-orca-prism-effort-wrap'), false);
  assert.equal(skeLabel.hasAttribute('data-orca-prism-native-hidden'), false);
  assert.equal(slider.querySelector('.ces-root'), null);
});

test('clicking .orca-pb-quota opens minimal dual horizontal water vial popover (5h + weekly only, missing-window fallback, Escape/outside/re-click & dispose cleanup)', async () => {
  const doc = createFakeDom();
  const composer = doc.createElement('div');
  composer.className = 'native-chat-composer-card';
  composer._rect = { left: 200, top: 680, width: 640, height: 120 };

  const toolbar = doc.createElement('div');
  toolbar.className = 'group/toolbar';
  const leftSide = doc.createElement('div');
  const modelCtrl = doc.createElement('div');
  modelCtrl.setAttribute('data-composer-control', 'model');
  const modelBtn = doc.createElement('button');
  modelBtn.setAttribute('aria-haspopup', 'dialog');
  const modelLbl = doc.createElement('span');
  modelLbl.setAttribute('data-composer-label', 'true');
  const modelName = doc.createElement('span');
  modelName.textContent = 'Gemini 4 Neon';
  const modelEffort = doc.createElement('span');
  modelEffort.textContent = 'High';
  modelLbl.appendChild(modelName);
  modelLbl.appendChild(modelEffort);
  modelBtn.appendChild(modelLbl);
  modelCtrl.appendChild(modelBtn);
  leftSide.appendChild(modelCtrl);

  const rightSide = doc.createElement('div');
  const ctxCtrl = doc.createElement('div');
  ctxCtrl.setAttribute('data-composer-control', 'context');
  const ctxBtn = doc.createElement('button');
  ctxBtn.setAttribute('data-native-chat-context-usage', '31');
  ctxBtn.setAttribute('aria-label', '上下文 158k/512k token，已用 31%');
  ctxBtn._rect = { left: 740, top: 760, width: 28, height: 24 };
  let nativeCtxClicked = 0;
  ctxBtn.addEventListener('click', () => { nativeCtxClicked += 1; });
  ctxCtrl.appendChild(ctxBtn);
  rightSide.appendChild(ctxCtrl);

  toolbar.appendChild(leftSide);
  toolbar.appendChild(rightSide);
  composer.appendChild(toolbar);
  doc.body.appendChild(composer);

  const now = Date.now();
  const HOUR = 3600_000;
  const DAY = 86400_000;
  const payload = {
    antigravity: {
      status: 'ok',
      buckets: [
        { label: 'Gemini Models · Five Hour', usedPercent: 20, windowMinutes: 300, resetsAt: new Date(now + 2 * HOUR).toISOString() },
        { label: 'Gemini Models · Weekly', usedPercent: 37, windowMinutes: 10080, resetsAt: new Date(now + 4 * DAY).toISOString() },
      ],
    },
    codex: {
      status: 'ok',
      weekly: { usedPercent: 96, windowMinutes: 10080, resetsAt: new Date(now + 3 * DAY + 19 * HOUR).toISOString() },
    },
  };

  let mountBoxesCalls = 0;
  let vialMountedCount = 0;
  let vialDisposedCount = 0;
  const mountedStates = new Map();
  const stubVialCore = {
    mountPhysicalWaterVial(canvas, opts) {
      vialMountedCount += 1;
      const key = canvas.getAttribute('data-qv-vial-canvas') || String(vialMountedCount);
      mountedStates.set(key, opts.getState);
      return {
        step() {},
        wake() {},
        impulse() {},
        isSettled() { return true; },
        getDebugState() { return { rendererMode: 'webgl2', fill: opts.getState().fill }; },
        dispose() { vialDisposedCount += 1; },
      };
    },
  };

  const winListeners = new Map();
  const win = {
    innerWidth: 1440,
    innerHeight: 900,
    navigator: { language: 'zh-CN' },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = winListeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    api: {
      rateLimits: {
        get: () => Promise.resolve(payload),
        onUpdate: () => () => {},
      },
    },
  };

  const ctl = contextVial.createContextVialController({
    doc,
    win,
    telemetryApi: streamTelemetry,
    vialCore: stubVialCore,
    forecastApi: usageForecast,
    prismRim: { mountNewBoxes() { mountBoxesCalls += 1; } },
    getTelemetry: () => ({}),
    getConfig: () => ({ prismRim: true }),
  });

  await new Promise((r) => setTimeout(r, 15));

  const quotaBtn = doc.querySelector('#orca-prism-pulse-bar .orca-pb-quota');
  assert.ok(quotaBtn);
  quotaBtn._rect = { left: 660, top: 760, width: 88, height: 22, bottom: 782 };

  // 1. Click quota capsule -> opens minimal dual horizontal water vial popover
  quotaBtn.click();
  assert.equal(nativeCtxClicked, 0, 'clicking .orca-pb-quota must NOT click [data-native-chat-context-usage]');
  assert.equal(quotaBtn.getAttribute('data-orca-pb-open'), '1');
  assert.equal(quotaBtn.getAttribute('aria-expanded'), 'true');
  assert.ok(mountBoxesCalls >= 1, 'prismRim.mountNewBoxes should be invoked for open quota popover');

  const pop = doc.getElementById('orca-prism-quota-vial-popover');
  assert.ok(pop, 'standalone #orca-prism-quota-vial-popover must mount on document.body');
  assert.equal(pop.getAttribute('data-orca-prism-owned'), '1');

  const dbg1 = ctl.getDebugState();
  assert.equal(dbg1.quotaVialOpen, true);
  assert.equal(dbg1.quotaVialTubeCount, 2);
  assert.equal(dbg1.quotaVial5hMode, 'webgl2');
  assert.equal(dbg1.quotaVialWeeklyMode, 'webgl2');
  assert.equal(vialMountedCount, 2, 'must mount TWO independent physical water vials');

  // Verify provider header + status badge + provider tabs + dual tubes (5h窗口 + 周额度)
  const pname = pop.querySelector('.orca-qv-pname');
  const pace = pop.querySelector('.orca-qv-pace');
  const tabs = pop.querySelectorAll('.orca-qv-tab');
  assert.equal(pname?.textContent, 'Gemini');
  assert.equal(pace?.textContent, '充裕');
  assert.equal(tabs.length, 2, 'must show provider switcher tabs when multiple providers exist');
  assert.equal(tabs[0].getAttribute('data-qgroup'), 'gemini');
  assert.equal(tabs[0].getAttribute('aria-pressed'), 'true');
  assert.equal(tabs[1].getAttribute('data-qgroup'), 'codex');
  assert.equal(tabs[1].getAttribute('aria-pressed'), 'false');

  const tubes = pop.querySelectorAll('[data-quota-tube]');
  assert.equal(tubes.length, 2);
  const tube5h = pop.querySelector('[data-quota-tube="5h"]');
  const tubeWk = pop.querySelector('[data-quota-tube="weekly"]');
  assert.ok(tube5h && tubeWk);
  assert.equal(tube5h.querySelector('.orca-qv-tube-lbl').textContent, '5h窗口');
  assert.equal(tube5h.querySelector('.orca-qv-tube-pct').textContent, '80%');
  assert.equal(tubeWk.querySelector('.orca-qv-tube-lbl').textContent, '周额度');
  assert.equal(tubeWk.querySelector('.orca-qv-tube-pct').textContent, '63%');
  assert.ok(tube5h.querySelector('.orca-qv-tube-cd').textContent.length > 0);
  assert.ok(tubeWk.querySelector('.orca-qv-tube-cd').textContent.length > 0);
  assert.equal(pop.querySelectorAll('.orca-qv-card, .orca-qv-ptab, .orca-qv-wbtn, .orca-qv-refresh, .orca-qv-hero').length, 0);

  // 2. Switch active model to Codex (weekly-only 4% remaining) -> 5h degrades symmetrically to -- & empty glass vial, weekly turns critical crimson
  modelName.textContent = 'GPT-5.3 Codex';
  ctl.sync();
  assert.equal(pname?.textContent, 'Codex');
  assert.equal(tabs[1].getAttribute('aria-pressed'), 'true');
  assert.equal(tube5h.querySelector('.orca-qv-tube-pct').textContent, '--');
  assert.equal(tube5h.querySelector('.orca-qv-tube-cd').textContent, '--');
  assert.equal(tube5h.getAttribute('data-empty'), '1');
  assert.equal(mountedStates.get('5h')().empty, true);
  assert.equal(tubeWk.querySelector('.orca-qv-tube-pct').textContent, '4%');
  assert.equal(tubeWk.getAttribute('data-warn'), '2');
  assert.equal(mountedStates.get('weekly')().accentTone, 'crimson');

  // 3. Dismiss via Escape key -> BOTH WebGL2 vials disposed cleanly
  doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(doc.getElementById('orca-prism-quota-vial-popover'), null, 'Escape must close quota popover');
  assert.equal(ctl.getDebugState().quotaVialOpen, false);
  assert.equal(ctl.getDebugState().quotaVialTubeCount, 0);
  assert.equal(quotaBtn.hasAttribute('data-orca-pb-open'), false);
  assert.equal(quotaBtn.getAttribute('aria-expanded'), 'false');
  assert.equal(vialDisposedCount, 2, 'closing must dispose BOTH water vial WebGL2 instances');

  // 4. Re-open and dismiss via outside pointerdown
  quotaBtn.click();
  assert.ok(doc.getElementById('orca-prism-quota-vial-popover'));
  doc.dispatchEvent({ type: 'pointerdown', target: doc.body });
  assert.equal(doc.getElementById('orca-prism-quota-vial-popover'), null, 'outside click must close quota popover');
  assert.equal(vialDisposedCount, 4);

  // 5. Re-open and dismiss via re-clicking quotaBtn
  quotaBtn.click();
  assert.ok(doc.getElementById('orca-prism-quota-vial-popover'));
  quotaBtn.click();
  assert.equal(doc.getElementById('orca-prism-quota-vial-popover'), null, 're-clicking quotaBtn must toggle closed');
  assert.equal(vialDisposedCount, 6);

  // 6. Open again and verify dispose() cleans up both vials and portal
  quotaBtn.click();
  assert.ok(doc.getElementById('orca-prism-quota-vial-popover'));
  ctl.dispose();
  assert.equal(doc.getElementById('orca-prism-quota-vial-popover'), null);
  assert.equal(doc.querySelector('#orca-prism-pulse-bar'), null);
  assert.equal(vialDisposedCount, 8);
});

test('streamTelemetry records speed curve samples, peakTps, durationSeconds, and caps turnHistory at 5 with clearHistory()', () => {
  const doc = createFakeDom();
  const root = doc.createElement('div');
  root.setAttribute('data-native-chat-root', '1');
  root.setAttribute('data-native-chat-working', 'false');
  root._rect = { left: 0, top: 0, width: 800, height: 600 };

  const modelCtrl = doc.createElement('div');
  modelCtrl.setAttribute('data-composer-control', 'model');
  const modelBtn = doc.createElement('button');
  modelBtn.setAttribute('aria-haspopup', 'dialog');
  const modelLbl = doc.createElement('span');
  modelLbl.setAttribute('data-composer-label', 'true');
  const modelName = doc.createElement('span');
  modelName.textContent = 'Gemini 4 Neon';
  const modelEff = doc.createElement('span');
  modelEff.textContent = 'High';
  modelLbl.appendChild(modelName);
  modelLbl.appendChild(modelEff);
  modelBtn.appendChild(modelLbl);
  modelCtrl.appendChild(modelBtn);
  doc.body.appendChild(modelCtrl);

  const reply = doc.createElement('div');
  reply.className = 'assistant-reply';
  root.appendChild(reply);
  doc.body.appendChild(root);

  let fakeNow = 1000;
  const tracker = streamTelemetry.createStreamTelemetryTracker({
    doc,
    win: {},
    nowFn: () => fakeNow,
  });

  // Initial idle snapshot is completely honest (no fabricated metrics)
  const snap0 = tracker.getSnapshot();
  assert.equal(snap0.streaming, false);
  assert.equal(snap0.tps, null);
  assert.equal(snap0.latestTps, null);
  assert.equal(snap0.peakTps, null);
  assert.equal(snap0.durationSeconds, null);
  assert.equal(snap0.sampleCount, 0);
  assert.equal(snap0.turnHistoryCount, 0);
  assert.equal(snap0.activeModel, 'Gemini 4 Neon (High)');

  // Run 6 complete streaming turns to verify sampling, persistence after finish, and 5-turn ring buffer
  for (let turn = 1; turn <= 6; turn += 1) {
    root.setAttribute('data-native-chat-working', 'true');
    tracker.sync();
    fakeNow += 220; // TTFT ~0.22s
    for (let c = 0; c < 4; c += 1) {
      const span = doc.createElement('span');
      span.textContent = ` Turn ${turn} chunk ${c + 1} with realistic streamed tokens for speed curve telemetry measurement. `;
      reply.appendChild(span);
      tracker.sync();
      fakeNow += 180;
    }
    root.setAttribute('data-native-chat-working', 'false');
    tracker.sync();
  }

  const snapAfter = tracker.getSnapshot();
  assert.equal(snapAfter.streaming, false);
  assert.equal(snapAfter.tps, null);
  assert.ok(snapAfter.latestTps > 0, 'latestTps must be positive');
  assert.ok(snapAfter.peakTps >= snapAfter.latestTps * 0.5 && snapAfter.peakTps > 0, 'peakTps must be recorded');
  assert.ok(snapAfter.ttftSeconds >= 0.2, `expected TTFT >= 0.2s, got ${snapAfter.ttftSeconds}`);
  assert.ok(snapAfter.durationSeconds >= 0.5, `expected duration >= 0.5s, got ${snapAfter.durationSeconds}`);
  assert.ok(snapAfter.measuredTokens > 0);
  assert.equal(snapAfter.exactTokens, false);
  assert.ok(snapAfter.samples.length >= 2, `curve samples must persist after completion, got ${snapAfter.samples.length}`);
  assert.equal(snapAfter.sampleCount, snapAfter.samples.length);
  assert.equal(snapAfter.turnHistory.length, 5, 'turnHistory must cap at 5 newest turns');
  assert.equal(snapAfter.turnHistoryCount, 5);
  assert.equal(snapAfter.turnHistory[0].id, 6, 'turnHistory must be newest-first');
  assert.equal(snapAfter.turnHistory[4].id, 2);
  assert.equal(snapAfter.turnHistory[0].model, 'Gemini 4 Neon (High)');

  // Clear history cleanly
  tracker.clearHistory();
  const snapCleared = tracker.getSnapshot();
  assert.equal(snapCleared.turnHistory.length, 0);
  assert.equal(snapCleared.turnHistoryCount, 0);

  tracker.dispose();
});

test('clicking .orca-pb-tok opens Token Generation Speed Popover with metrics, history clear, Escape/outside close & 3-way mutual exclusion', async () => {
  const doc = createFakeDom();
  const composer = doc.createElement('div');
  composer.className = 'native-chat-composer-card';
  composer._rect = { left: 200, top: 680, width: 640, height: 120 };

  const toolbar = doc.createElement('div');
  toolbar.className = 'group/toolbar';
  const leftSide = doc.createElement('div');
  const modelCtrl = doc.createElement('div');
  modelCtrl.setAttribute('data-composer-control', 'model');
  const modelBtn = doc.createElement('button');
  modelBtn.setAttribute('aria-haspopup', 'dialog');
  const modelLbl = doc.createElement('span');
  modelLbl.setAttribute('data-composer-label', 'true');
  const modelName = doc.createElement('span');
  modelName.textContent = 'Gemini 4 Neon';
  const modelEffort = doc.createElement('span');
  modelEffort.textContent = 'High';
  modelLbl.appendChild(modelName);
  modelLbl.appendChild(modelEffort);
  modelBtn.appendChild(modelLbl);
  modelCtrl.appendChild(modelBtn);
  leftSide.appendChild(modelCtrl);

  const rightSide = doc.createElement('div');
  const ctxCtrl = doc.createElement('div');
  ctxCtrl.setAttribute('data-composer-control', 'context');
  const ctxBtn = doc.createElement('button');
  ctxBtn.setAttribute('data-native-chat-context-usage', '31');
  ctxBtn.setAttribute('aria-label', '上下文 158k/512k token，已用 31%');
  ctxBtn.setAttribute('aria-expanded', 'false');
  ctxBtn._rect = { left: 740, top: 760, width: 28, height: 24 };
  ctxCtrl.appendChild(ctxBtn);
  rightSide.appendChild(ctxCtrl);

  toolbar.appendChild(leftSide);
  toolbar.appendChild(rightSide);
  composer.appendChild(toolbar);
  doc.body.appendChild(composer);

  // Mock native context popover controlled by ctxBtn click
  const ctxPop = doc.createElement('div');
  ctxPop.setAttribute('data-slot', 'popover-content');
  ctxPop.setAttribute('data-native-chat-context-popover', '1');
  ctxPop.setAttribute('data-state', 'closed');
  ctxPop._rect = { left: 420, top: 360, width: 396, height: 300 };
  doc.body.appendChild(ctxPop);
  ctxBtn.addEventListener('click', () => {
    const isOpen = ctxPop.getAttribute('data-state') === 'open';
    ctxPop.setAttribute('data-state', isOpen ? 'closed' : 'open');
    ctxBtn.setAttribute('aria-expanded', isOpen ? 'false' : 'true');
  });

  const now = Date.now();
  const payload = {
    antigravity: {
      status: 'ok',
      buckets: [
        { label: 'Gemini Models · Five Hour', usedPercent: 15, windowMinutes: 300, resetsAt: new Date(now + 7200_000).toISOString() },
        { label: 'Gemini Models · Weekly', usedPercent: 35, windowMinutes: 10080, resetsAt: new Date(now + 4 * 86400_000).toISOString() },
      ],
    },
  };

  let teleSnap = {
    streaming: false,
    tps: null,
    latestTps: 68.4,
    peakTps: 92.5,
    ttftSeconds: 0.82,
    durationSeconds: 9.4,
    measuredTokens: 640,
    exactTokens: false,
    activeModel: 'Gemini 4 Neon (High)',
    samples: [
      { t: 0, tps: 52.0 },
      { t: 200, tps: 74.5 },
      { t: 400, tps: 92.5 },
      { t: 600, tps: 68.4 },
    ],
    turnHistory: [
      { id: 2, endedAt: now, model: 'Gemini 4 Neon (High)', avgTps: 68.4, peakTps: 92.5, ttftSeconds: 0.82, outputTokens: 640, durationSeconds: 9.4, exactTokens: false },
      { id: 1, endedAt: now - 60000, model: 'Claude Opus 5.5', avgTps: 44.2, peakTps: 58.1, ttftSeconds: 1.15, outputTokens: 320, durationSeconds: 7.2, exactTokens: true },
    ],
  };
  let clearedCalls = 0;

  let vialDisposedCount = 0;
  const stubVialCore = {
    mountPhysicalWaterVial(_cv, opts) {
      return {
        step() {},
        wake() {},
        impulse() {},
        isSettled() { return true; },
        getDebugState() { return { rendererMode: 'webgl2', fill: opts.getState().fill }; },
        dispose() { vialDisposedCount += 1; },
      };
    },
  };

  const win = {
    innerWidth: 1440,
    innerHeight: 900,
    navigator: { language: 'zh-CN' },
    addEventListener() {},
    removeEventListener(type, fn) {
      const arr = winListeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    api: {
      rateLimits: {
        get: () => Promise.resolve(payload),
        onUpdate: () => () => {},
      },
    },
  };

  const ctl = contextVial.createContextVialController({
    doc,
    win,
    telemetryApi: streamTelemetry,
    vialCore: stubVialCore,
    forecastApi: usageForecast,
    getTelemetry: () => teleSnap,
    clearTelemetryHistory: () => {
      clearedCalls += 1;
      teleSnap = { ...teleSnap, turnHistory: [] };
    },
    getConfig: () => ({ prismRim: false }),
  });

  await new Promise((r) => setTimeout(r, 15));

  const tokBtn = doc.querySelector('#orca-prism-pulse-bar button.orca-pb-tok');
  const quotaBtn = doc.querySelector('#orca-prism-pulse-bar button.orca-pb-quota');
  assert.ok(tokBtn, 'button.orca-pb-tok must be mounted');
  assert.equal(tokBtn.getAttribute('data-orca-pb-part'), 'tok');
  assert.equal(tokBtn.getAttribute('aria-haspopup'), 'dialog');
  assert.equal(tokBtn.getAttribute('aria-expanded'), 'false');
  tokBtn._rect = { left: 600, top: 760, width: 78, height: 22, bottom: 782 };
  quotaBtn._rect = { left: 500, top: 760, width: 88, height: 22, bottom: 782 };

  // 1. Click .orca-pb-tok -> opens #orca-prism-tok-popover with full metrics & history
  tokBtn.click();
  const tokPop = doc.getElementById('orca-prism-tok-popover');
  assert.ok(tokPop, '#orca-prism-tok-popover must mount on document.body');
  assert.equal(tokPop.getAttribute('data-orca-prism-owned'), '1');
  assert.equal(tokBtn.getAttribute('data-orca-pb-open'), '1');
  assert.equal(tokBtn.getAttribute('aria-expanded'), 'true');
  assert.equal(ctl.getDebugState().tokPopoverOpen, true);

  assert.equal(tokPop.querySelector('.orca-tok-hero-val').textContent, '68.4');
  assert.equal(tokPop.querySelector('.orca-tok-tier').textContent, '流畅');
  assert.equal(tokPop.querySelector('.orca-tok-prec').textContent, '估算');
  assert.equal(tokPop.querySelector('[data-metric="ttft"] .orca-tok-tile-val').textContent, '0.82s');
  assert.equal(tokPop.querySelector('[data-metric="peak"] .orca-tok-tile-val').textContent, '92.5 tok/s');
  assert.equal(tokPop.querySelector('[data-metric="tokens"] .orca-tok-tile-val').textContent, '~640');
  assert.equal(tokPop.querySelector('[data-metric="duration"] .orca-tok-tile-val').textContent, '9.4s');
  assert.equal(tokPop.querySelectorAll('.orca-tok-hist-row').length, 2);

  // 2. Click clear history button -> empties turnHistory cleanly
  const clearBtn = tokPop.querySelector('[data-tok-clear="1"]');
  assert.equal(clearBtn.hidden, false);
  clearBtn.click();
  assert.equal(clearedCalls, 1);
  assert.equal(tokPop.querySelectorAll('.orca-tok-hist-row').length, 0);
  assert.ok(tokPop.querySelector('.orca-tok-hist-empty'));
  assert.equal(clearBtn.hidden, true);

  // 3. 3-way mutual exclusion: opening Quota Vial closes Tok Popover
  quotaBtn.click();
  assert.equal(doc.getElementById('orca-prism-tok-popover'), null, 'opening quota vial must close tok popover');
  assert.ok(doc.getElementById('orca-prism-quota-vial-popover'));
  assert.equal(ctl.getDebugState().tokPopoverOpen, false);
  assert.equal(ctl.getDebugState().quotaVialOpen, true);

  // Opening Tok Popover while Quota Vial is open closes Quota Vial (and disposes both vials)
  const prevDisposed = vialDisposedCount;
  tokBtn.click();
  assert.equal(doc.getElementById('orca-prism-quota-vial-popover'), null, 'opening tok popover must close quota vial');
  assert.ok(doc.getElementById('orca-prism-tok-popover'));
  assert.equal(vialDisposedCount, prevDisposed + 2, 'closing quota vial must dispose both vials');

  // Opening Context Window popover closes Tok Popover
  ctxBtn.click();
  ctl.sync();
  assert.equal(ctxPop.getAttribute('data-state'), 'open');
  assert.equal(doc.getElementById('orca-prism-tok-popover'), null, 'opening context popover must close tok popover');
  assert.equal(ctl.getDebugState().popoverOpen, true);
  assert.equal(ctl.getDebugState().tokPopoverOpen, false);

  // Opening Tok Popover closes Context Window popover
  tokBtn.click();
  assert.equal(ctxPop.getAttribute('data-state'), 'closed', 'opening tok popover must close context popover');
  assert.ok(doc.getElementById('orca-prism-tok-popover'));

  // 4. Escape & outside click & dispose cleanup
  doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(doc.getElementById('orca-prism-tok-popover'), null);
  assert.equal(tokBtn.hasAttribute('data-orca-pb-open'), false);
  assert.equal(tokBtn.getAttribute('aria-expanded'), 'false');

  tokBtn.click();
  assert.ok(doc.getElementById('orca-prism-tok-popover'));
  doc.dispatchEvent({ type: 'pointerdown', target: doc.body });
  assert.equal(doc.getElementById('orca-prism-tok-popover'), null);

  tokBtn.click();
  assert.ok(doc.getElementById('orca-prism-tok-popover'));
  ctl.dispose();
  assert.equal(doc.getElementById('orca-prism-tok-popover'), null);
  assert.equal(doc.querySelector('#orca-prism-pulse-bar'), null);
});

test('theme-resolver validates all 9 built-in themes and resolves cyber-jade SVG assets to data URIs', () => {
  assert.equal(THEME_ID_RE.test('obsidian'), true);
  assert.equal(THEME_ID_RE.test('vampire'), true);
  assert.equal(THEME_ID_RE.test('sakura-noir'), true);
  assert.equal(THEME_ID_RE.test('aurum-sovereign'), true);
  assert.equal(THEME_ID_RE.test('cyberpunk-2077'), true);
  assert.equal(THEME_ID_RE.test('bloodborne'), true);
  assert.equal(THEME_ID_RE.test('warhammer-chaos'), true);
  assert.equal(THEME_ID_RE.test('Bad_Upper'), false);
  assert.equal(THEME_ID_RE.test('../escape'), false);

  const builtins = listBuiltInThemes(REPO_ROOT);
  const ids = builtins.map((t) => t.id);
  assert.deepEqual(ids, ['obsidian', 'vampire', 'ember', 'sakura-noir', 'cyber-jade', 'aurum-sovereign', 'cyberpunk-2077', 'bloodborne', 'warhammer-chaos']);

  for (const t of builtins) {
    const v = validateThemeObject(t);
    assert.equal(v.ok, true, `built-in theme ${t.id} should validate cleanly: ${v.errors.join(', ')}`);
    assert.equal(t.mode, 'dark');
  }

  const tmpIconsDir = '/tmp/orca-prism-test-icons';
  const resolved = resolveActiveTheme({ theme: 'cyber-jade' }, { rootDir: REPO_ROOT, themesDir: null, iconsDir: tmpIconsDir });
  assert.equal(resolved.theme.id, 'cyber-jade');
  assert.equal(resolved.theme.mascot.mode, 'sprite-pack');
  assert.equal(resolved.catalogSummaries.length, 9);
  assert.equal(resolved.catalogEntries.length, 9);

  for (const tid of ['obsidian', 'vampire', 'ember', 'sakura-noir', 'cyber-jade', 'aurum-sovereign', 'cyberpunk-2077', 'bloodborne', 'warhammer-chaos']) {
    const sum = resolved.catalogSummaries.find((s) => s.id === tid);
    const ent = resolved.catalogEntries.find((e) => e.id === tid);
    assert.ok(sum?.appIconPreview?.startsWith('data:image/png;base64,'), `${tid} summary must include compact PNG appIconPreview`);
    assert.equal(sum.exportedIconPath, path.join(tmpIconsDir, `${tid}.png`));
    assert.ok(ent?.appIconPath && fs.existsSync(ent.appIconPath), `${tid} entry must resolve real local appIconPath`);
    assert.equal(resolved.resolvedThemesMap[tid].appIcon, undefined, 'resolvedThemesMap must not bloat CDP bundle with full-res base64 appIcon');
  }
  assert.equal(
    getIconsDir({ platform: 'darwin', env: {}, homeDir: '/Users/example' }),
    '/Users/example/Library/Application Support/orca-prism/icons'
  );
  assert.equal(
    getIconsDir({ platform: 'win32', env: { APPDATA: 'C:\\Users\\example\\AppData\\Roaming' }, homeDir: 'C:\\Users\\example' }),
    'C:\\Users\\example\\AppData\\Roaming\\orca-prism\\icons'
  );
  const expectedIconsSuffix =
    process.platform === 'darwin' ? '/Library/Application Support/orca-prism/icons' : '/orca-prism/icons';
  assert.ok(getIconsDir('/Users/example').replace(/\\/g, '/').endsWith(expectedIconsSuffix));

  const idleFrames = resolved.theme.mascot.states.idle.frames;
  assert.equal(idleFrames.length, 3);
  for (const uri of idleFrames) {
    assert.ok(uri.startsWith('data:image/svg+xml;base64,'), `expected sanitized base64 SVG data URI, got ${uri.slice(0, 40)}`);
  }

  // Verify upgraded ember L2 species & sakura-noir L2 species
  assert.equal(resolved.resolvedThemesMap.ember.mascot.mode, 'pixel-custom');
  assert.equal(resolved.resolvedThemesMap.ember.mascot.species.length, 2);
  assert.deepEqual(
    resolved.resolvedThemesMap.ember.mascot.species.map((s) => s.id),
    ['ember-dragon', 'ember-volcano']
  );
  assert.equal(resolved.resolvedThemesMap.ember.mascot.spec, undefined, 'L2 ember mascot must not leak L1 spec');
  assert.equal(resolved.resolvedThemesMap.ember.colors.accent, '#FF541C');
  assert.equal(resolved.resolvedThemesMap.ember.colors.accent2, '#DC2626');
  assert.equal(resolved.resolvedThemesMap.ember.colors.bg1, '#120706');
  assert.equal(resolved.resolvedThemesMap['sakura-noir'].mascot.mode, 'pixel-custom');
  assert.equal(resolved.resolvedThemesMap['sakura-noir'].mascot.species[0].id, 'sakura-fox');
  assert.equal(resolved.resolvedThemesMap['sakura-noir'].mascot.spec, undefined, 'L2 mascot must not leak L1 spec');

  // Verify buildThemeCssVars emits valid dark smoked-glass CSS vars
  const cssVars = buildThemeCssVars(resolved.theme);
  assert.ok(cssVars.includes('html[data-orca-prism="on"]'));
  assert.ok(cssVars.includes('--op-accent: #2DD4BF;'));
  assert.ok(cssVars.includes('--op-vial-0:'));
  assert.ok(cssVars.includes('--op-effort-0:'));

  // Legacy palette fallback: palette='warm' with default theme='obsidian' -> ember
  const legacyWarm = resolveActiveTheme({ palette: 'warm' }, { rootDir: REPO_ROOT, themesDir: null });
  assert.equal(legacyWarm.theme.id, 'ember');
});

test('theme-resolver custom themesDir discovery, override, partial fallback, and strict security validation', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orca-theme-test-'));
  const outsideFile = path.join(os.tmpdir(), `orca-outside-${Date.now()}.png`);
  try {
    // 1x1 valid PNG bytes
    const tinyPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64'
    );
    fs.writeFileSync(outsideFile, tinyPng);

    // Flat <id>.json partial theme (should merge missing fields from obsidian)
    fs.writeFileSync(
      path.join(tmpDir, 'midnight-mint.json'),
      JSON.stringify({
        id: 'midnight-mint',
        name: '午夜薄荷',
        mode: 'dark',
        colors: { accent: '#34D399' },
      })
    );

    // Directory <id>/theme.json with local PNG asset + built-in override test
    const packDir = path.join(tmpDir, 'custom-koi');
    fs.mkdirSync(path.join(packDir, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(packDir, 'assets', 'idle.png'), tinyPng);
    fs.writeFileSync(
      path.join(packDir, 'theme.json'),
      JSON.stringify({
        id: 'custom-koi',
        name: '自制锦鲤',
        mode: 'dark',
        mascot: {
          mode: 'sprite-pack',
          states: {
            idle: { frames: ['assets/idle.png'], fps: 3, width: 48, height: 48 },
          },
        },
      })
    );

    // Override built-in ember
    fs.writeFileSync(
      path.join(tmpDir, 'ember.json'),
      JSON.stringify({
        id: 'ember',
        name: '自定义余烬',
        mode: 'dark',
        colors: { accent: '#FB923C' },
      })
    );

    // Invalid JSON file (must be skipped with warning, never crash)
    fs.writeFileSync(path.join(tmpDir, 'broken.json'), '{not-valid-json');

    // Light mode theme (must be rejected!)
    const lightCheck = validateThemeObject({ id: 'too-bright', mode: 'light', colors: { bg0: '#ffffff' } });
    assert.equal(lightCheck.ok, false);
    assert.ok(lightCheck.errors.some((e) => e.includes('dark')));

    const cat = loadThemesCatalog({ rootDir: REPO_ROOT, themesDir: tmpDir });
    assert.ok(cat.warnings.some((w) => w.file.endsWith('broken.json')), 'broken JSON should produce a warning');
    assert.ok(cat.byId.has('midnight-mint'));
    assert.ok(cat.byId.has('custom-koi'));
    assert.equal(cat.byId.get('ember').name, '自定义余烬', 'user theme should override built-in');

    // Partial theme fallback to obsidian tokens (must NOT inherit obsidian appIcon)
    const resMint = resolveActiveTheme({ theme: 'midnight-mint' }, { rootDir: REPO_ROOT, themesDir: tmpDir });
    assert.equal(resMint.theme.colors.accent, '#34D399');
    assert.equal(resMint.theme.colors.bg0, '#09090B', 'missing color tokens must inherit from obsidian base');
    const mintSum = resMint.catalogSummaries.find((s) => s.id === 'midnight-mint');
    assert.equal(mintSum.appIconPreview, null, 'custom theme without appIcon must not inherit obsidian icon');
    assert.equal(mintSum.exportedIconPath, null);

    // Local PNG converted to data:image/png;base64,...
    const resKoi = resolveActiveTheme({ theme: 'custom-koi' }, { rootDir: REPO_ROOT, themesDir: tmpDir });
    assert.ok(resKoi.theme.mascot.states.idle.frames[0].startsWith('data:image/png;base64,'));

    // Security checks on resolveThemeAssets:
    // (a) Path traversal blocked (mascot + appIcon)
    assert.throws(
      () =>
        resolveThemeAssets(
          { id: 't1', mode: 'dark', mascot: { mode: 'sprite-pack', states: { idle: { frames: ['../outside.png'] } } } },
          packDir
        ),
      /traversal|outside|escapes/i
    );
    assert.throws(
      () => resolveThemeAssets({ id: 't1-icon', mode: 'dark', appIcon: '../outside.png' }, packDir),
      /traversal|outside|escapes/i
    );

    // (b) Symlink escaping baseDir blocked (mascot + appIcon)
    const symlinkPath = path.join(packDir, 'assets', 'escape-link.png');
    fs.symlinkSync(outsideFile, symlinkPath);
    assert.throws(
      () =>
        resolveThemeAssets(
          { id: 't2', mode: 'dark', mascot: { mode: 'sprite-pack', states: { idle: { frames: ['assets/escape-link.png'] } } } },
          packDir
        ),
      /escape|outside/i
    );
    assert.throws(
      () => resolveThemeAssets({ id: 't2-icon', mode: 'dark', appIcon: 'assets/escape-link.png' }, packDir),
      /escape|outside/i
    );

    // (c) Oversized asset (>512KB) blocked
    const bigPng = path.join(packDir, 'assets', 'huge.png');
    fs.writeFileSync(bigPng, Buffer.alloc(MAX_ASSET_BYTES + 16, 0x41));
    assert.throws(
      () =>
        resolveThemeAssets(
          { id: 't3', mode: 'dark', mascot: { mode: 'sprite-pack', states: { idle: { frames: ['assets/huge.png'] } } } },
          packDir
        ),
      /exceeds/i
    );

    // (d) Unsafe SVG file (<script>, onload=, <foreignObject>) blocked
    for (const [name, badSvg] of [
      ['xss-script.svg', '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'],
      ['xss-onload.svg', '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><rect width="10" height="10"/></svg>'],
      ['xss-fo.svg', '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><div>x</div></foreignObject></svg>'],
    ]) {
      fs.writeFileSync(path.join(packDir, 'assets', name), badSvg);
      assert.throws(
        () =>
          resolveThemeAssets(
            { id: 't4', mode: 'dark', mascot: { mode: 'sprite-pack', states: { idle: { frames: [`assets/${name}`] } } } },
            packDir
          ),
        /unsafe/i,
        `expected ${name} to be rejected`
      );
    }

    // (e) Inline unsafe data:image/svg+xml URI blocked
    const badInline = `data:image/svg+xml;base64,${Buffer.from('<svg onload="evil()"></svg>').toString('base64')}`;
    assert.throws(
      () =>
        resolveThemeAssets(
          { id: 't5', mode: 'dark', mascot: { mode: 'sprite-pack', states: { idle: { frames: [badInline] } } } },
          packDir
        ),
      /unsafe/i
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.rmSync(outsideFile, { force: true });
  }
});

test('orca-mascot-adapter supports L1 pixel-rig (non-mutating paletteOverrides/habitat), L2 pixel-custom, and L3 sprite-pack (frames + sheet)', () => {
  const dualRig = loadUmdModule('vendor/obsidian-prism/dual-mascot-rig.js');
  const adapter = loadUmdModule('src/orca-mascot-adapter.js');

  // Snapshot module-level PALETTES before mounting L1 with overrides
  const origDragonBody = dualRig.PALETTES.dragon['#'];
  const origClawdBody = dualRig.PALETTES.clawd['#'];

  const doc = createFakeDom();
  const win = { devicePixelRatio: 1, matchMedia: () => ({ matches: false }) };
  let l1 = null;
  let l2 = null;
  let l3a = null;
  let l3b = null;
  try {
    const stageL1 = doc.createElement('div');
    stageL1._rect = { left: 0, top: 0, width: 520, height: 84 };
    doc.body.appendChild(stageL1);

    // L1: pixel-rig with paletteOverrides and habitat
    l1 = adapter.mountMascotStage(
      stageL1,
      {
        mode: 'pixel-rig',
        spec: 'r:c1,d1',
        habitat: 'campfire',
        paletteOverrides: {
          dragon: { '#': '#F59E0B', s: '#9A3412' },
          clawd: { '#': '#EA580C' },
        },
      },
      { dualRig, doc, win, reducedMotion: true }
    );
    assert.ok(l1, 'L1 controller should mount');
    assert.equal(l1.mode, 'pixel-rig');
    const l1Dbg = l1.getDebugState();
    assert.equal(l1Dbg.mode, 'pixel-rig');
    assert.equal(l1Dbg.paletteOverridesActive, true);
    assert.equal(l1Dbg.habitat.mode, 'campfire');
    assert.equal(dualRig.PALETTES.dragon['#'], origDragonBody, 'module PALETTES.dragon must NEVER be mutated');
    assert.equal(dualRig.PALETTES.clawd['#'], origClawdBody, 'module PALETTES.clawd must NEVER be mutated');
    // Verify L1 canvas actually painted with overridden palette colors
    const l1Canvases = stageL1.querySelectorAll('canvas.ag-v2-mascot-canvas');
    const l1Drawn = l1Canvases.flatMap((c) => c._mockCtx?.drawnColors || []);
    assert.ok(l1Drawn.includes('#F59E0B'), 'dragon canvas should paint overridden amber scale color #F59E0B');
    assert.ok(l1Drawn.includes('#EA580C'), 'clawd canvas should paint overridden forge color #EA580C');

    l1.setState({ habitat: 'off' });
    assert.equal(l1.getDebugState().habitat.mode, 'off');
    l1.dispose();
    l1 = null;

    // L2: pixel-custom (Sakura Fox from sakura-noir.json)
    const resolvedSakura = resolveActiveTheme({ theme: 'sakura-noir' }, { rootDir: REPO_ROOT, themesDir: null });
    const stageL2 = doc.createElement('div');
    stageL2._rect = { left: 0, top: 0, width: 520, height: 84 };
    doc.body.appendChild(stageL2);

    l2 = adapter.mountMascotStage(stageL2, resolvedSakura.theme.mascot, { doc, win, reducedMotion: true });
    assert.ok(l2, 'L2 pixel-custom controller should mount');
    assert.equal(l2.mode, 'pixel-custom');
    assert.ok(stageL2.classList.contains('orca-prism-custom-mascot-stage'));
    const l2ActorEl = stageL2.querySelector('.orca-custom-mascot-actor');
    assert.ok(l2ActorEl);
    assert.equal(l2ActorEl.getAttribute('data-mascot-mode'), 'pixel-custom');
    const l2Canvas = stageL2.querySelector('canvas.orca-custom-mascot-canvas');
    assert.ok(l2Canvas?._mockCtx?.drawnColors?.includes('#fff1f5'), 'L2 Sakura Fox canvas must paint custom palette pixels');

    l2.onUserType('hello');
    assert.equal(l2.getDebugState().actors[0].state, 'typing');
    l2.setState({ streaming: true });
    assert.equal(l2.getDebugState().actors[0].state, 'working');
    l2.setRimLight({ active: true, strength: 0.75, localX: 200 });
    assert.equal(l2.getDebugState().rimLight.active, true);
    l2.poke();
    assert.equal(l2.getDebugState().actors[0].pokeCount, 1);
    assert.equal(l2.getDebugState().actors[0].state, 'poke');
    l2.dispose();
    l2 = null;
    assert.equal(stageL2.querySelector('.orca-custom-mascot-actor'), null);
    assert.equal(stageL2.classList.contains('orca-prism-custom-mascot-stage'), false);

    // L3a: sprite-pack frame-array (Jade Koi from cyber-jade.json)
    const resolvedJade = resolveActiveTheme({ theme: 'cyber-jade' }, { rootDir: REPO_ROOT, themesDir: null });
    const stageL3a = doc.createElement('div');
    stageL3a._rect = { left: 0, top: 0, width: 520, height: 84 };
    doc.body.appendChild(stageL3a);

    l3a = adapter.mountMascotStage(stageL3a, resolvedJade.theme.mascot, { doc, win, reducedMotion: true });
    assert.ok(l3a, 'L3 frame-array sprite-pack controller should mount');
    assert.equal(l3a.mode, 'sprite-pack');
    assert.equal(l3a.getDebugState().format, 'frames');
    const img = stageL3a.querySelector('img.orca-custom-mascot-sprite');
    assert.ok(img && img.getAttribute('src').startsWith('data:image/svg+xml;base64,'));
    l3a.onUserType('test');
    assert.equal(l3a.getDebugState().actors[0].state, 'typing');
    l3a.poke();
    // cyber-jade has no explicit poke state -> must safely fall back to idle frames without crashing
    assert.equal(l3a.getDebugState().actors[0].state, 'poke');
    assert.equal(l3a.getDebugState().actors[0].pokeCount, 1);
    l3a.dispose();
    l3a = null;
    assert.equal(stageL3a.querySelector('.orca-custom-mascot-actor'), null);

    // L3b: sprite-pack horizontal sprite-sheet
    const stageL3b = doc.createElement('div');
    stageL3b._rect = { left: 0, top: 0, width: 520, height: 84 };
    doc.body.appendChild(stageL3b);
    const dummySheet = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    l3b = adapter.mountMascotStage(
      stageL3b,
      {
        mode: 'sprite-pack',
        id: 'sheet-bot',
        states: {
          idle: { sheet: dummySheet, frameCount: 4, frameWidth: 32, frameHeight: 32, displayWidth: 48, displayHeight: 48, fps: 4, pixelated: true },
        },
      },
      { doc, win, reducedMotion: true }
    );
    assert.ok(l3b, 'L3 sprite-sheet controller should mount');
    assert.equal(l3b.getDebugState().format, 'sheet');
    const sheetEl = stageL3b.querySelector('.orca-custom-mascot-sheet');
    assert.ok(sheetEl && sheetEl.style.backgroundSize === '192px 48px');
    l3b.dispose();
    l3b = null;
    assert.equal(stageL3b.querySelector('.orca-custom-mascot-actor'), null);

    // mode: 'off' returns null cleanly
    assert.equal(adapter.mountMascotStage(stageL3b, { mode: 'off' }, { doc, win }), null);
  } finally {
    l1?.dispose?.();
    l2?.dispose?.();
    l3a?.dispose?.();
    l3b?.dispose?.();
  }
});

test('buildInjectBundle compiles valid bundles for all 9 built-in themes with invariant codeHash and clean remove script', () => {
  const hashes = new Set();
  const themeHashes = new Set();
  const codeHashes = new Set();
  for (const themeId of ['obsidian', 'vampire', 'ember', 'sakura-noir', 'cyber-jade', 'aurum-sovereign', 'cyberpunk-2077', 'bloodborne', 'warhammer-chaos']) {
    const bundle = buildInjectBundle({ theme: themeId }, { themesDir: null });
    assert.equal(bundle.theme.id, themeId);
    assert.ok(bundle.codeHash && bundle.themeHash);
    assert.ok(bundle.script.includes('__ORCA_PRISM_CODE_HASH__'));
    assert.ok(bundle.script.includes('__ORCA_PRISM_THEME_HASH__'));
    assert.ok(bundle.script.includes('__ORCA_PRISM_THEME__'));
    assert.ok(bundle.script.includes('__ORCA_PRISM_THEME_CSS__'));
    assert.ok(bundle.script.includes('__ORCA_PRISM_THEMES__'));
    assert.ok(bundle.script.includes('__ORCA_PRISM_THEME_CATALOG__'));
    assert.doesNotThrow(() => new vm.Script(bundle.script), `bundle for ${themeId} must be valid JS`);
    const applyScript = buildApplyThemeScript(bundle.themePayload);
    assert.doesNotThrow(() => new vm.Script(applyScript), `applyTheme script for ${themeId} must be valid JS`);
    hashes.add(bundle.hash);
    themeHashes.add(bundle.themeHash);
    codeHashes.add(bundle.codeHash);
  }
  assert.equal(hashes.size, 9, 'each built-in theme must yield a distinct build hash');
  assert.equal(themeHashes.size, 9, 'each built-in theme must yield a distinct themeHash');
  assert.equal(codeHashes.size, 1, 'codeHash must be strictly invariant across theme changes');

  const removeScript = buildRemoveScript();
  assert.ok(removeScript.includes('orca-prism-theme-vars'), 'remove script must remove #orca-prism-theme-vars');
  assert.ok(removeScript.includes('orca-prism-blood-click-canvas'), 'remove script must remove #orca-prism-blood-click-canvas');
  assert.ok(removeScript.includes('__orcaBloodClickFx'), 'remove script must delete window.__orcaBloodClickFx');
  assert.ok(removeScript.includes('orca-prism-chaos-click-canvas'), 'remove script must remove #orca-prism-chaos-click-canvas');
  assert.ok(removeScript.includes('__orcaChaosClickFx'), 'remove script must delete window.__orcaChaosClickFx');
  assert.ok(removeScript.includes('orca-prism-chaos-altar'), 'remove script must remove #orca-prism-chaos-altar');
  assert.ok(removeScript.includes('__orcaChaosWarpAltar'), 'remove script must delete window.__orcaChaosWarpAltar');
  assert.ok(removeScript.includes('orca-prism-composer-altar'), 'remove script must remove #orca-prism-composer-altar');
  assert.ok(removeScript.includes('data-orca-prism-composer-altar'), 'remove script must strip data-orca-prism-composer-altar');
  assert.ok(removeScript.includes('data-orca-prism-click-fx'), 'remove script must strip data-orca-prism-click-fx');
  assert.ok(removeScript.includes('data-orca-prism-composer-frame'), 'remove script must strip data-orca-prism-composer-frame');
  assert.ok(removeScript.includes('data-orca-prism-frame'), 'remove script must strip data-orca-prism-frame');
  assert.ok(removeScript.includes('__orcaCyberpunkHud'), 'remove script must delete __orcaCyberpunkHud');
  assert.ok(removeScript.includes('__orcaCyberpunkClickFx'), 'remove script must delete __orcaCyberpunkClickFx');
  assert.ok(removeScript.includes('--orca-cp-bubble-orn-tl'), 'remove script must strip --orca-cp-* vars');
  assert.ok(removeScript.includes('orca-prism-settings-themes'), 'remove script must remove #orca-prism-settings-themes');
  assert.ok(removeScript.includes('data-orca-prism-settings-themes'), 'remove script must strip data-orca-prism-settings-themes');
  assert.ok(!removeScript.includes('orca-prism-theme-popover'), 'remove script must not reference removed #orca-prism-theme-popover');
  assert.ok(removeScript.includes('data-orca-theme'), 'remove script must remove data-orca-theme attribute');
  assert.ok(removeScript.includes('data-orca-prism-theme'), 'remove script must remove data-orca-prism-theme attribute');

  // Verify effort-visuals customStops override without breaking default
  const effortVisuals = loadUmdModule('vendor/obsidian-prism/effort-visuals.js');
  const customStops = ['#EC4899', '#C084FC', '#7E22CE', '#F9A8D4'];
  assert.equal(effortVisuals.fillColorFor(0, undefined, undefined, false, 'follow', customStops), '#EC4899');
  assert.equal(effortVisuals.fillColorFor(1, undefined, undefined, false, 'follow', customStops), '#7e22ce');
  assert.equal(effortVisuals.valueColorFor('Low', 0, 4, false, false, false, 'follow', customStops), '#EC4899');
  assert.equal(effortVisuals.valueColorFor('Max', 3, 4, true, false, false, 'follow', customStops), '#F9A8D4');
  assert.ok(effortVisuals.fillBackgroundFor(0.8, undefined, undefined, false, 'follow', customStops).includes('#EC4899'));
});

test('vampire flagship theme mounts dual non-overlapping L2 mascots (vampire-count + vampire-bat) with full interaction lifecycle', () => {
  const adapter = loadUmdModule('src/orca-mascot-adapter.js');
  const resolved = resolveActiveTheme({ theme: 'vampire' }, { rootDir: REPO_ROOT, themesDir: null });
  assert.equal(resolved.theme.id, 'vampire');
  assert.equal(resolved.theme.name, '暗夜吸血鬼');
  assert.equal(resolved.theme.colors.accent, '#E11D48');
  assert.equal(resolved.theme.mascot.mode, 'pixel-custom');
  assert.equal(resolved.theme.mascot.species.length, 2);
  assert.deepEqual(
    resolved.theme.mascot.species.map((s) => s.id),
    ['vampire-count', 'vampire-bat']
  );

  // Every state must exist with 16x12 frames
  for (const sp of resolved.theme.mascot.species) {
    for (const st of ['idle', 'blink', 'walk', 'typing', 'working', 'sleep', 'poke']) {
      assert.ok(Array.isArray(sp.frames[st]) && sp.frames[st].length >= 1, `${sp.id} missing state ${st}`);
      for (const frame of sp.frames[st]) {
        assert.equal(frame.length, 12, `${sp.id}.${st} frame must be 12 rows`);
        for (const row of frame) assert.equal(row.length, 16, `${sp.id}.${st} row must be 16 cols`);
      }
    }
  }

  const doc = createFakeDom();
  const win = { devicePixelRatio: 2, matchMedia: () => ({ matches: false }) };
  const stage = doc.createElement('div');
  stage._rect = { left: 0, top: 0, width: 560, height: 84 };
  doc.body.appendChild(stage);

  let ctl = null;
  try {
    ctl = adapter.mountMascotStage(stage, resolved.theme.mascot, { doc, win, reducedMotion: true });
    assert.ok(ctl);
    const dbg = ctl.getDebugState();
    assert.equal(dbg.actors.length, 2);
    assert.ok(Math.abs(dbg.actors[0].x - dbg.actors[1].x) >= 74, 'dual vampire mascots must have non-overlapping separation');

    const canvases = stage.querySelectorAll('canvas.orca-custom-mascot-canvas');
    assert.equal(canvases.length, 2);
    assert.ok(canvases[0]._mockCtx.drawnColors.includes('#e11d48'), 'vampire-count must paint crimson cloak');
    assert.ok(canvases[0]._mockCtx.drawnColors.includes('#ffffff'), 'vampire-count must paint white fangs');
    assert.ok(canvases[1]._mockCtx.drawnColors.includes('#e11d48'), 'vampire-bat must paint crimson wing membrane');

    ctl.onUserType('blood moon');
    assert.equal(ctl.getDebugState().actors[0].state, 'typing');
    assert.equal(ctl.getDebugState().actors[1].state, 'typing');
    ctl.setState({ streaming: true });
    assert.equal(ctl.getDebugState().actors[0].state, 'working');
    ctl.poke('vampire-bat');
    assert.equal(ctl.getDebugState().actors[1].pokeCount, 1);
    assert.equal(ctl.getDebugState().actors[1].state, 'poke');
  } finally {
    ctl?.dispose?.();
  }
  assert.equal(stage.querySelectorAll('.orca-custom-mascot-actor').length, 0);
});

test('aurum-sovereign theme mounts dual non-overlapping L2 black-gold mascots (aurum-tycoon + aurum-drone) with full interaction, drag & piggyback stack', async () => {
  const adapter = loadUmdModule('src/orca-mascot-adapter.js');
  const resolved = resolveActiveTheme({ theme: 'aurum-sovereign' }, { rootDir: REPO_ROOT, themesDir: null });
  assert.equal(resolved.theme.id, 'aurum-sovereign');
  assert.equal(resolved.theme.name, '黑金纪元');
  assert.equal(resolved.theme.nameEn, 'Aurum Sovereign');
  assert.equal(resolved.theme.interactionFx, 'aurum-gild');
  assert.equal(resolved.theme.colors.accent, '#E8C468');
  assert.equal(resolved.theme.mascot.mode, 'pixel-custom');
  assert.equal(resolved.theme.mascot.species.length, 2);
  assert.deepEqual(
    resolved.theme.mascot.species.map((s) => s.id),
    ['aurum-tycoon', 'aurum-drone']
  );

  for (const sp of resolved.theme.mascot.species) {
    for (const st of ['idle', 'blink', 'walk', 'typing', 'working', 'sleep', 'poke']) {
      assert.ok(Array.isArray(sp.frames[st]) && sp.frames[st].length >= 1, `${sp.id} missing state ${st}`);
      const expectedRows = sp.frames.idle[0].length;
      for (const frame of sp.frames[st]) {
        assert.equal(frame.length, expectedRows, `${sp.id}.${st} frame must be ${expectedRows} rows`);
        for (const row of frame) assert.equal(row.length, 16, `${sp.id}.${st} row must be 16 cols`);
      }
    }
  }

  const doc = createFakeDom();
  const win = createFakeWin();
  const stage = doc.createElement('div');
  stage._rect = { left: 0, top: 0, width: 560, height: 84 };
  doc.body.appendChild(stage);

  let ctl = null;
  try {
    ctl = adapter.mountMascotStage(stage, resolved.theme.mascot, { doc, win, reducedMotion: true });
    assert.ok(ctl);
    const dbg = ctl.getDebugState();
    assert.equal(dbg.actors.length, 2);
    assert.ok(Math.abs(dbg.actors[0].x - dbg.actors[1].x) >= 74, 'dual aurum mascots must have non-overlapping separation');

    const canvases = stage.querySelectorAll('canvas.orca-custom-mascot-canvas');
    assert.equal(canvases.length, 2);
    assert.ok(canvases[0]._mockCtx.drawnColors.includes('#e8c468'), 'aurum-tycoon must paint 24K gold visor & crown');
    assert.ok(canvases[0]._mockCtx.drawnColors.includes('#0d0c11'), 'aurum-tycoon must paint jet-black carbon armor');
    assert.ok(canvases[1]._mockCtx.drawnColors.includes('#e8c468'), 'aurum-drone must paint 24K gold orbital rings');

    ctl.onUserType('aurum sovereign');
    assert.equal(ctl.getDebugState().actors[0].state, 'typing');
    assert.equal(ctl.getDebugState().actors[1].state, 'typing');
    ctl.setState({ streaming: true });
    assert.equal(ctl.getDebugState().actors[0].state, 'working');
    assert.equal(ctl.getDebugState().actors[1].state, 'working');
    ctl.setState({ streaming: false });
    ctl.poke('aurum-drone');
    assert.equal(ctl.getDebugState().actors[1].pokeCount, 1);
    assert.equal(ctl.getDebugState().actors[1].state, 'poke');

    // Drag aurum-drone onto aurum-tycoon's head & unstack
    const tycoonEl = stage.querySelector('[data-mascot-id="aurum-tycoon"]');
    const droneEl = stage.querySelector('[data-mascot-id="aurum-drone"]');
    const init = ctl.getDebugState().actors;
    const tycoonX = init[0].x;
    const droneX = init[1].x;

    await dragFakeActor(droneEl, win, droneX + 20, 50, tycoonX + 20, 22, 41);
    const stacked = ctl.getDebugState().actors;
    assert.equal(stacked[1].stackedOn, 'aurum-tycoon');
    assert.equal(stacked[1].x, tycoonX);
    assert.ok(stacked[1].y <= -20 && stacked[1].y >= -45, `drone y (${stacked[1].y}) should perch cleanly on tycoon`);
    assert.equal(droneEl.getAttribute('data-stacked'), '1');
    assert.equal(droneEl.getAttribute('data-stacked-on'), 'aurum-tycoon');

    await dragFakeActor(droneEl, win, tycoonX + 20, 22, tycoonX - 110, 48, 42);
    const unstacked = ctl.getDebugState().actors;
    assert.equal(unstacked[1].stackedOn, null);
    assert.equal(unstacked[1].y, 0);
    assert.equal(droneEl.getAttribute('data-stacked'), null);

    // Ensure carrier drag also detaches safely
    await dragFakeActor(droneEl, win, unstacked[1].x + 20, 50, tycoonX + 20, 22, 43);
    assert.equal(ctl.getDebugState().actors[1].stackedOn, 'aurum-tycoon');
    await dragFakeActor(tycoonEl, win, tycoonX + 20, 50, tycoonX - 80, 50, 44);
    assert.equal(ctl.getDebugState().actors[1].stackedOn, null);
  } finally {
    ctl?.dispose?.();
  }
  assert.equal(stage.querySelectorAll('.orca-custom-mascot-actor').length, 0);
});

test('cyberpunk-2077 flagship theme mounts 4 non-overlapping L3 Night City mascots (v-mercenary, johnny-silverhand, judy-alvarez, adam-smasher) with drag & 4-actor piggyback stack', async () => {
  const adapter = loadUmdModule('src/orca-mascot-adapter.js');
  const resolved = resolveActiveTheme({ theme: 'cyberpunk-2077' }, { rootDir: REPO_ROOT, themesDir: null });
  assert.equal(resolved.theme.id, 'cyberpunk-2077');
  assert.equal(resolved.theme.name, '赛博朋克 2077 · 夜之城');
  assert.equal(resolved.theme.nameEn, 'Cyberpunk 2077');
  assert.equal(resolved.theme.activeSubthemeId, 'night-city');
  assert.equal(resolved.theme.tier, 'flagship');
  assert.equal(resolved.theme.interactionFx, 'cyber-glitch');
  assert.equal(resolved.theme.clickEffect, 'sandevistan-glitch');
  assert.equal(resolved.theme.composerFrame, 'nightcity-hud');
  assert.equal(resolved.theme.colors.accent, '#FCEE0A');
  assert.equal(resolved.theme.colors.accent2, '#FF003C');
  assert.equal(resolved.theme.mascot.mode, 'sprite-pack');
  assert.equal(resolved.theme.mascot.pixelated, false);
  assert.equal(resolved.catalogSummaries.find((s) => s.id === 'cyberpunk-2077')?.mascotTier, 'L3');
  assert.equal(resolved.theme.mascot.actors.length, 4);
  assert.deepEqual(
    resolved.theme.mascot.actors.map((a) => a.id),
    ['v-mercenary', 'johnny-silverhand', 'judy-alvarez', 'adam-smasher']
  );

  for (const actorDef of resolved.theme.mascot.actors) {
    assert.equal(actorDef.pixelated, false, `${actorDef.id} must disable pixelated scaling`);
    for (const st of ['idle', 'walk', 'typing', 'working', 'poke']) {
      const stDef = actorDef.states[st];
      assert.ok(Array.isArray(stDef?.frames) && stDef.frames.length >= 1, `${actorDef.id} missing state ${st}`);
      for (const frameUri of stDef.frames) {
        assert.ok(frameUri.startsWith('data:image/png;base64,'), `${actorDef.id}.${st} must resolve to PNG data URI`);
      }
    }
  }

  const doc = createFakeDom();
  const win = createFakeWin();
  const stage = doc.createElement('div');
  stage._rect = { left: 0, top: 0, width: 680, height: 84 };
  doc.body.appendChild(stage);

  let ctl = null;
  try {
    ctl = adapter.mountMascotStage(stage, resolved.theme.mascot, { doc, win, reducedMotion: true });
    assert.ok(ctl);
    assert.equal(ctl.mode, 'sprite-pack');
    const dbg = ctl.getDebugState();
    assert.equal(dbg.actors.length, 4);
    const sortedX = [...dbg.actors].map((a) => a.x).sort((a, b) => a - b);
    for (let i = 0; i < sortedX.length - 1; i += 1) {
      assert.ok(sortedX[i + 1] - sortedX[i] >= 65, `Night City mascots must not overlap: ${JSON.stringify(sortedX)}`);
    }
    const byId = Object.fromEntries(dbg.actors.map((a) => [a.id, a]));
    assert.ok(byId['v-mercenary'].x + 48 < 300, 'v-mercenary should start on left flank');
    assert.ok(byId['johnny-silverhand'].x + 48 < 300, 'johnny-silverhand should start on left flank');
    assert.ok(byId['judy-alvarez'].x + 48 > 380, 'judy-alvarez should start on right flank');
    assert.ok(byId['adam-smasher'].x + 48 > 380, 'adam-smasher should start on right flank');

    const imgs = stage.querySelectorAll('img.orca-custom-mascot-sprite');
    assert.equal(imgs.length, 4);
    for (let i = 0; i < 4; i += 1) {
      assert.equal(imgs[i].getAttribute('draggable'), 'false');
      assert.equal(imgs[i].style.imageRendering, 'auto');
      assert.equal(imgs[i].getAttribute('src'), resolved.theme.mascot.actors[i].states.idle.frames[0]);
    }

    ctl.onUserType('wake up samurai');
    assert.ok(ctl.getDebugState().actors.every((a) => a.state === 'typing'));
    ctl.setState({ streaming: true });
    assert.ok(ctl.getDebugState().actors.every((a) => a.state === 'working'));
    for (let i = 0; i < 4; i += 1) {
      assert.equal(imgs[i].getAttribute('src'), resolved.theme.mascot.actors[i].states.working.frames[0]);
    }
    ctl.setState({ streaming: false });
    ctl.poke('judy-alvarez');
    assert.equal(ctl.getDebugState().actors.find((a) => a.id === 'judy-alvarez')?.pokeCount, 1);
    assert.equal(ctl.getDebugState().actors.find((a) => a.id === 'judy-alvarez')?.state, 'poke');

    const vEl = stage.querySelector('[data-mascot-id="v-mercenary"]');
    const johnnyEl = stage.querySelector('[data-mascot-id="johnny-silverhand"]');
    const judyEl = stage.querySelector('[data-mascot-id="judy-alvarez"]');
    const smasherEl = stage.querySelector('[data-mascot-id="adam-smasher"]');

    // Stack all 4 actors into a 4-tier piggyback tower:
    // johnny on v -> judy on johnny -> smasher on judy
    const vX = byId['v-mercenary'].x;
    await dragFakeActor(johnnyEl, win, byId['johnny-silverhand'].x + 20, 50, vX + 20, 20, 51);
    assert.equal(ctl.getDebugState().actors.find((a) => a.id === 'johnny-silverhand')?.stackedOn, 'v-mercenary');

    const johnnyTopY = ctl.getDebugState().actors.find((a) => a.id === 'johnny-silverhand').y;
    await dragFakeActor(judyEl, win, byId['judy-alvarez'].x + 20, 50, vX + 20, 48 + johnnyTopY - 35, 52);
    assert.equal(ctl.getDebugState().actors.find((a) => a.id === 'judy-alvarez')?.stackedOn, 'johnny-silverhand');

    const judyTopY = ctl.getDebugState().actors.find((a) => a.id === 'judy-alvarez').y;
    await dragFakeActor(smasherEl, win, byId['adam-smasher'].x + 20, 50, vX + 20, 48 + judyTopY - 35, 53);
    const tower = Object.fromEntries(ctl.getDebugState().actors.map((a) => [a.id, a]));
    assert.equal(tower['johnny-silverhand'].stackedOn, 'v-mercenary');
    assert.equal(tower['judy-alvarez'].stackedOn, 'johnny-silverhand');
    assert.equal(tower['adam-smasher'].stackedOn, 'judy-alvarez');
    assert.ok(tower['adam-smasher'].y < tower['judy-alvarez'].y && tower['judy-alvarez'].y < tower['johnny-silverhand'].y);
    assert.equal(smasherEl.getAttribute('data-stacked'), '1');
    assert.equal(smasherEl.getAttribute('data-stacked-on'), 'judy-alvarez');

    await dragFakeActor(smasherEl, win, vX + 20, 20, vX + 180, 48, 54);
    assert.equal(ctl.getDebugState().actors.find((a) => a.id === 'adam-smasher')?.stackedOn, null);
    assert.equal(ctl.getDebugState().actors.find((a) => a.id === 'adam-smasher')?.y, 0);

    await dragFakeActor(vEl, win, vX + 20, 50, vX + 90, 50, 55);
    assert.equal(ctl.getDebugState().actors.find((a) => a.id === 'johnny-silverhand')?.stackedOn, null);
    assert.equal(ctl.getDebugState().actors.find((a) => a.id === 'judy-alvarez')?.stackedOn, 'johnny-silverhand');
    await dragFakeActor(johnnyEl, win, vX + 20, 50, vX + 360, 48, 56);
    assert.equal(ctl.getDebugState().actors.find((a) => a.id === 'johnny-silverhand')?.stackedOn, null);
    assert.equal(ctl.getDebugState().actors.find((a) => a.id === 'judy-alvarez')?.stackedOn, null);
  } finally {
    ctl?.dispose?.();
  }
  assert.equal(stage.querySelectorAll('.orca-custom-mascot-actor').length, 0);
});

function createFakeWin() {
  const listeners = new Map();
  return {
    devicePixelRatio: 1,
    matchMedia: () => ({ matches: false }),
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const arr = [...(listeners.get(ev.type) || [])];
      const event = {
        preventDefault() {},
        stopPropagation() {},
        ...(ev || {}),
      };
      for (const fn of arr) fn(event);
    },
    listenerCount(type) {
      return listeners.get(type)?.size || 0;
    },
  };
}

async function dragFakeActor(actorEl, win, fromX, fromY, toX, toY, pointerId = 1) {
  let stopped = false;
  actorEl.dispatchEvent({
    type: 'pointerdown',
    button: 0,
    pointerId,
    clientX: fromX,
    clientY: fromY,
    preventDefault() {},
    stopPropagation() { stopped = true; },
  });
  assert.equal(stopped, true, 'mascot pointerdown must call stopPropagation()');
  const midX = Math.round((fromX + toX) / 2);
  const midY = Math.round((fromY + toY) / 2);
  win.dispatchEvent({ type: 'pointermove', pointerId, clientX: midX, clientY: midY });
  win.dispatchEvent({ type: 'pointermove', pointerId, clientX: toX, clientY: toY });
  await new Promise((r) => setTimeout(r, 50));
  win.dispatchEvent({ type: 'pointerup', button: 0, pointerId, clientX: toX, clientY: toY });
}

test('L2 sakura-noir supports pointer drag/drop within bounds without losing click reactivity', async () => {
  const adapter = loadUmdModule('src/orca-mascot-adapter.js');
  const resolved = resolveActiveTheme({ theme: 'sakura-noir' }, { rootDir: REPO_ROOT, themesDir: null });
  const doc = createFakeDom();
  const win = createFakeWin();
  const stage = doc.createElement('div');
  stage._rect = { left: 0, top: 0, width: 520, height: 84 };
  doc.body.appendChild(stage);

  let ctl = null;
  try {
    ctl = adapter.mountMascotStage(stage, resolved.theme.mascot, { doc, win, reducedMotion: true });
    assert.ok(ctl);
    const foxEl = stage.querySelector('[data-mascot-id="sakura-fox"]');
    assert.ok(foxEl);
    assert.equal(foxEl.getAttribute('data-no-press-spring'), '1');
    const startX = ctl.getDebugState().actors[0].x;

    // Small movement (<5px) triggers click/poke without dragging
    foxEl.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 11, clientX: startX + 20, clientY: 50 });
    win.dispatchEvent({ type: 'pointermove', pointerId: 11, clientX: startX + 22, clientY: 51 });
    win.dispatchEvent({ type: 'pointerup', button: 0, pointerId: 11, clientX: startX + 22, clientY: 51 });
    assert.equal(ctl.getDebugState().actors[0].pokeCount, 1);
    assert.equal(ctl.getDebugState().actors[0].x, startX);

    // Drag leftward by 140px (and clamped even if dragged off-stage)
    await dragFakeActor(foxEl, win, startX + 20, 50, startX - 120, 40, 12);
    const afterDrag = ctl.getDebugState().actors[0];
    assert.equal(afterDrag.x, startX - 140);
    assert.equal(afterDrag.y, 0, 'reducedMotion drop should settle onto composer rail');
    assert.equal(afterDrag.dragging, false);
    assert.equal(afterDrag.pokeCount, 1, 'drag release must not double-trigger poke');

    // Drag beyond left boundary -> must clamp cleanly within >= 8px
    await dragFakeActor(foxEl, win, afterDrag.x + 20, 50, -900, 50, 13);
    assert.ok(ctl.getDebugState().actors[0].x >= 8, 'mascot must clamp within left stage bound');
  } finally {
    ctl?.dispose?.();
  }
  assert.equal(win.listenerCount('pointermove'), 0);
  assert.equal(win.listenerCount('pointerup'), 0);
  assert.equal(win.listenerCount('blur'), 0);
});

test('L3 cyber-jade and multi-actor L3 support draggable=false, drag/drop, stacking, and clean listener disposal', async () => {
  const adapter = loadUmdModule('src/orca-mascot-adapter.js');
  const resolved = resolveActiveTheme({ theme: 'cyber-jade' }, { rootDir: REPO_ROOT, themesDir: null });
  const doc = createFakeDom();
  const win = createFakeWin();
  const stage = doc.createElement('div');
  stage._rect = { left: 0, top: 0, width: 520, height: 84 };
  doc.body.appendChild(stage);

  let ctl = null;
  try {
    ctl = adapter.mountMascotStage(stage, resolved.theme.mascot, { doc, win, reducedMotion: true });
    assert.ok(ctl);
    const koiEl = stage.querySelector('.orca-custom-mascot-actor');
    const imgEl = stage.querySelector('img.orca-custom-mascot-sprite');
    assert.equal(imgEl.getAttribute('draggable'), 'false');
    assert.equal(imgEl.draggable, false);
    assert.equal(koiEl.getAttribute('data-no-press-spring'), '1');

    const initX = ctl.getDebugState().actors[0].x;
    await dragFakeActor(koiEl, win, initX + 30, 50, initX - 90, 44, 21);
    const afterX = ctl.getDebugState().actors[0].x;
    assert.equal(afterX, initX - 120);
    assert.equal(ctl.getDebugState().actors[0].y, 0);
  } finally {
    ctl?.dispose?.();
  }
  assert.equal(win.listenerCount('pointermove'), 0);
  assert.equal(win.listenerCount('pointerup'), 0);
  assert.equal(win.listenerCount('blur'), 0);

  // Multi-actor custom L3 theme stacking validation + mount + drag/stack
  const dummySvg = 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="48" height="40"></svg>').toString('base64');
  const multiL3Theme = {
    id: 'custom-l3-duo',
    mode: 'dark',
    mascot: {
      mode: 'sprite-pack',
      actors: [
        { id: 'koi-a', name: 'Koi A', width: 52, height: 40, states: { idle: { frames: [dummySvg] } } },
        { id: 'koi-b', name: 'Koi B', width: 52, height: 40, states: { idle: { frames: [dummySvg] } } },
      ],
    },
  };
  assert.equal(validateThemeObject(multiL3Theme).ok, true);
  const stage2 = doc.createElement('div');
  stage2._rect = { left: 0, top: 0, width: 560, height: 84 };
  doc.body.appendChild(stage2);
  let ctl2 = null;
  try {
    ctl2 = adapter.mountMascotStage(stage2, multiL3Theme.mascot, { doc, win, reducedMotion: true });
    assert.ok(ctl2);
    const actors = ctl2.getDebugState().actors;
    assert.equal(actors.length, 2);
    const elB = stage2.querySelector('[data-mascot-id="koi-b"]');
    await dragFakeActor(elB, win, actors[1].x + 20, 50, actors[0].x + 20, 22, 22);
    const stackedDbg = ctl2.getDebugState().actors;
    assert.equal(stackedDbg[1].stackedOn, 'koi-a');
    assert.ok(stackedDbg[1].y < 0, 'stacked L3 actor must sit above carrier');
    assert.equal(elB.getAttribute('data-stacked'), '1');
  } finally {
    ctl2?.dispose?.();
  }
});

test('L2 vampire dual mascots stack on drag, ride with carrier, and unstack cleanly from top or bottom', async () => {
  const adapter = loadUmdModule('src/orca-mascot-adapter.js');
  const resolved = resolveActiveTheme({ theme: 'vampire' }, { rootDir: REPO_ROOT, themesDir: null });
  const doc = createFakeDom();
  const win = createFakeWin();
  const stage = doc.createElement('div');
  stage._rect = { left: 0, top: 0, width: 560, height: 84 };
  doc.body.appendChild(stage);

  let ctl = null;
  try {
    ctl = adapter.mountMascotStage(stage, resolved.theme.mascot, { doc, win, reducedMotion: true });
    assert.ok(ctl);
    const countEl = stage.querySelector('[data-mascot-id="vampire-count"]');
    const batEl = stage.querySelector('[data-mascot-id="vampire-bat"]');
    const init = ctl.getDebugState().actors;
    const countX = init[0].x;
    const batX = init[1].x;

    // 1. Drag vampire-bat onto vampire-count's head
    await dragFakeActor(batEl, win, batX + 20, 50, countX + 20, 22, 31);
    const stacked = ctl.getDebugState().actors;
    assert.equal(stacked[1].stackedOn, 'vampire-count');
    assert.equal(stacked[1].x, countX);
    assert.ok(stacked[1].y <= -20 && stacked[1].y >= -40, `bat y (${stacked[1].y}) should sit cleanly on count head`);
    assert.equal(batEl.getAttribute('data-stacked'), '1');
    assert.equal(batEl.getAttribute('data-stacked-on'), 'vampire-count');

    // 2. Dragging top actor (vampire-bat) off unstacks it back onto the rail
    await dragFakeActor(batEl, win, countX + 20, 22, countX - 110, 48, 32);
    const unstacked = ctl.getDebugState().actors;
    assert.equal(unstacked[1].stackedOn, null);
    assert.equal(unstacked[1].y, 0);
    assert.equal(batEl.getAttribute('data-stacked'), null);

    // 3. Re-stack vampire-bat onto vampire-count, then drag bottom carrier (vampire-count) -> bat must unstack safely to rail
    await dragFakeActor(batEl, win, unstacked[1].x + 20, 50, countX + 20, 22, 33);
    assert.equal(ctl.getDebugState().actors[1].stackedOn, 'vampire-count');

    await dragFakeActor(countEl, win, countX + 20, 50, countX - 80, 50, 34);
    const afterCarrierDrag = ctl.getDebugState().actors;
    assert.equal(afterCarrierDrag[1].stackedOn, null, 'dragging carrier must unstack top rider');
    assert.equal(afterCarrierDrag[1].y, 0, 'unstacked rider must drop safely onto rail under reducedMotion');
    assert.equal(afterCarrierDrag[0].x, countX - 100);
  } finally {
    ctl?.dispose?.();
  }
  assert.equal(doc.documentElement.getAttribute('data-ag-cs-mascot-drag'), null);

  // 4. Verify synchronized ride when carrier walks under normal motion
  let ctlWalk = null;
  try {
    ctlWalk = adapter.mountMascotStage(stage, resolved.theme.mascot, { doc, win, reducedMotion: false });
    const countEl = stage.querySelector('[data-mascot-id="vampire-count"]');
    const batEl = stage.querySelector('[data-mascot-id="vampire-bat"]');
    const initWalk = ctlWalk.getDebugState().actors;
    await dragFakeActor(batEl, win, initWalk[1].x + 20, 50, initWalk[0].x + 20, 22, 35);
    assert.equal(ctlWalk.getDebugState().actors[1].stackedOn, 'vampire-count');
    const beforeCarrierX = ctlWalk.getDebugState().actors[0].x;
    // Wait long enough for patrol / verify carrier drag or step keeps rider synced
    await new Promise((r) => setTimeout(r, 150));
    const afterWait = ctlWalk.getDebugState().actors;
    assert.equal(afterWait[1].stackedOn, 'vampire-count');
    assert.equal(afterWait[1].x, afterWait[0].x, 'stacked rider x must stay locked to carrier x');
    assert.ok(afterWait[0].x === beforeCarrierX || Math.abs(afterWait[1].x - afterWait[0].x) === 0);
  } finally {
    ctlWalk?.dispose?.();
  }
});

test('L1 pixel-rig (r:c1,d1) fixture retains full drag & piggyback stack parity with obsidian without pointer-capture errors', async () => {
  const dualRig = loadUmdModule('vendor/obsidian-prism/dual-mascot-rig.js');
  const adapter = loadUmdModule('src/orca-mascot-adapter.js');
  const l1FixtureMascot = {
    mode: 'pixel-rig',
    spec: 'r:c1,d1',
    habitat: 'campfire',
    paletteOverrides: {
      clawd: { '#': '#ff541c', s: '#b91c1c', O: '#ff8533', q: '#ffb55a', Q: '#fff3ec' },
      dragon: { '#': '#dc2626', s: '#7f1d1d', o: '#120706', O: '#ff541c', q: '#ff8533', Q: '#fff3ec', U: '#ffb55a', T: '#ff541c', X: '#991b1b' },
    },
  };
  const doc = createFakeDom();
  const win = createFakeWin();
  const stage = doc.createElement('div');
  stage._rect = { left: 0, top: 0, width: 560, height: 84 };
  stage.clientWidth = 560;
  doc.body.appendChild(stage);

  let ctl = null;
  try {
    ctl = adapter.mountMascotStage(stage, l1FixtureMascot, { dualRig, doc, win, reducedMotion: true });
    assert.ok(ctl);
    const init = ctl.getDebugState().actors;
    assert.deepEqual(Array.from(init, (a) => a.id), ['clawd', 'dragon']);
    const clawd = init[0];
    const dragon = init[1];
    const dragonEl = stage.querySelector('[data-mascot-id="dragon"]');
    assert.ok(dragonEl);

    // Drag dragon horizontally onto clawd (even with small vertical lift) -> must snap onto clawd
    await dragFakeActor(dragonEl, win, dragon.x + 20, 50, clawd.x + 20, 44, 41);
    const afterStack = ctl.getDebugState().actors;
    assert.equal(afterStack[1].stackedOn, 'clawd', 'L1 dragon must stack onto clawd');
    assert.equal(dragonEl.getAttribute('data-stacked'), '1');

    // Drag dragon off clawd -> must unstack cleanly
    await dragFakeActor(dragonEl, win, clawd.x + 20, 20, clawd.x - 100, 50, 42);
    const afterUnstack = ctl.getDebugState().actors;
    assert.equal(afterUnstack[1].stackedOn, null);
    assert.equal(afterUnstack[1].y, 0);
  } finally {
    ctl?.dispose?.();
  }
});

test('ember volcanic dragon theme mounts dual L2 mascots (ember-dragon + ember-volcano) with fiery palette, drag, and piggyback stacking', async () => {
  const adapter = loadUmdModule('src/orca-mascot-adapter.js');
  const resolved = resolveActiveTheme({ theme: 'ember' }, { rootDir: REPO_ROOT, themesDir: null });
  assert.equal(resolved.theme.id, 'ember');
  assert.equal(resolved.theme.name, '炽焰琥珀');
  assert.equal(resolved.theme.nameEn, 'Ember Caldera');
  assert.equal(resolved.theme.interactionFx, 'forge-ember');
  assert.equal(resolved.theme.colors.accent, '#FF541C');
  assert.equal(resolved.theme.colors.accent2, '#DC2626');
  assert.equal(resolved.theme.colors.bg1, '#120706');
  assert.deepEqual(resolved.theme.vial.stops, ['#2E0705', '#B91C1C', '#F04416', '#FF7B24']);
  assert.equal(resolved.theme.mascot.mode, 'pixel-custom');
  assert.equal(resolved.theme.mascot.species.length, 2);
  assert.equal(resolved.theme.mascot.species[0].id, 'ember-dragon');
  assert.equal(resolved.theme.mascot.species[1].id, 'ember-volcano');

  const summary = resolved.catalogSummaries.find((s) => s.id === 'ember');
  assert.ok(summary?.mascotLabel.includes('烈焰火龙') && summary?.mascotLabel.includes('熔岩火山'));

  const doc = createFakeDom();
  const win = createFakeWin();
  const stage = doc.createElement('div');
  stage._rect = { left: 0, top: 0, width: 560, height: 84 };
  doc.body.appendChild(stage);

  let ctl = null;
  try {
    ctl = adapter.mountMascotStage(stage, resolved.theme.mascot, { doc, win, reducedMotion: true });
    assert.ok(ctl);
    assert.equal(ctl.mode, 'pixel-custom');
    const init = ctl.getDebugState().actors;
    assert.deepEqual(Array.from(init, (a) => a.id), ['ember-dragon', 'ember-volcano']);
    assert.ok(Math.abs(init[0].x - init[1].x) >= 74, 'ember-dragon and ember-volcano must start non-overlapping');

    const dragonEl = stage.querySelector('[data-mascot-id="ember-dragon"]');
    const volcanoEl = stage.querySelector('[data-mascot-id="ember-volcano"]');
    assert.ok(dragonEl && volcanoEl);

    // Streaming/working + poke reactivity
    ctl.setState({ streaming: true });
    assert.equal(ctl.getDebugState().actors[0].state, 'working');
    assert.equal(ctl.getDebugState().actors[1].state, 'working');
    ctl.poke('ember-dragon');
    ctl.poke('ember-volcano');
    assert.equal(ctl.getDebugState().actors[0].state, 'poke');
    assert.equal(ctl.getDebugState().actors[1].state, 'poke');

    // Drag ember-dragon onto ember-volcano (perch atop erupting volcano)
    await dragFakeActor(dragonEl, win, init[0].x + 20, 50, init[1].x + 20, 22, 51);
    const stacked = ctl.getDebugState().actors;
    assert.equal(stacked[0].stackedOn, 'ember-volcano');
    assert.equal(stacked[0].x, init[1].x);
    assert.ok(stacked[0].y <= -20 && stacked[0].y >= -50, `dragon y (${stacked[0].y}) must perch above volcano`);
    assert.equal(dragonEl.getAttribute('data-stacked'), '1');
    assert.equal(dragonEl.getAttribute('data-stacked-on'), 'ember-volcano');

    // Drag ember-dragon off -> must unstack back onto rail
    await dragFakeActor(dragonEl, win, init[1].x + 20, 22, init[1].x - 115, 48, 52);
    const unstacked = ctl.getDebugState().actors;
    assert.equal(unstacked[0].stackedOn, null);
    assert.equal(unstacked[0].y, 0);
    assert.equal(dragonEl.getAttribute('data-stacked'), null);

    // Also verify vice-versa: drag ember-volcano onto ember-dragon
    await dragFakeActor(volcanoEl, win, unstacked[1].x + 20, 50, unstacked[0].x + 20, 22, 53);
    const viceVersa = ctl.getDebugState().actors;
    assert.equal(viceVersa[1].stackedOn, 'ember-dragon');
    assert.equal(volcanoEl.getAttribute('data-stacked'), '1');
  } finally {
    ctl?.dispose?.();
  }
  assert.equal(doc.documentElement.getAttribute('data-ag-cs-mascot-drag'), null);
});

test('composer pulse bar omits theme button/popover, enforces 3-way mutual exclusion, and preserves .orca-tok-clear across sync()', async () => {
  const streamTelemetry = loadUmdModule('src/orca-stream-telemetry.js');
  const contextVial = loadUmdModule('src/orca-context-vial.js');
  const doc = createFakeDom();

  const composer = doc.createElement('div');
  composer.className = 'native-chat-composer-card';
  composer._rect = { left: 0, top: 720, width: 700, height: 110 };
  const toolbar = doc.createElement('div');
  toolbar.className = 'group/toolbar';
  const leftSide = doc.createElement('div');
  const rightSide = doc.createElement('div');
  const ctxCtrl = doc.createElement('div');
  ctxCtrl.setAttribute('data-composer-control', 'context');
  const ctxBtn = doc.createElement('button');
  ctxBtn.setAttribute('data-native-chat-context-usage', '25');
  ctxBtn.setAttribute('aria-expanded', 'false');
  ctxBtn._rect = { left: 660, top: 760, width: 32, height: 22 };
  ctxCtrl.appendChild(ctxBtn);
  rightSide.appendChild(ctxCtrl);
  toolbar.appendChild(leftSide);
  toolbar.appendChild(rightSide);
  composer.appendChild(toolbar);
  doc.body.appendChild(composer);

  const win = {
    innerWidth: 1280,
    innerHeight: 860,
    navigator: { language: 'zh-CN' },
    api: {
      rateLimits: {
        get: () =>
          Promise.resolve({
            antigravity: {
              status: 'ok',
              buckets: [
                { label: 'Gemini Models · Five Hour', usedPercent: 15, resetsAt: new Date(Date.now() + 3600_000).toISOString() },
              ],
            },
          }),
        onUpdate: () => () => {},
      },
    },
  };

  let clearedCount = 0;
  const ctl = contextVial.createContextVialController({
    doc,
    win,
    telemetryApi: streamTelemetry,
    vialCore: { mountPhysicalWaterVial: () => ({ step() {}, wake() {}, isSettled: () => true, dispose() {} }) },
    getTelemetry: () => ({
      streaming: false,
      latestTps: 62.4,
      peakTps: 74.0,
      measuredTokens: 420,
      turnHistory: [{ id: 1, avgTps: 62.4, ttftSeconds: 0.4, outputTokens: 420, model: 'Gemini 4 Neon' }],
    }),
    clearTelemetryHistory: () => {
      clearedCount += 1;
    },
    getConfig: () => ({ prismRim: false }),
  });

  await new Promise((r) => setTimeout(r, 15));

  assert.equal(doc.querySelector('#orca-prism-pulse-bar button.orca-pb-theme'), null, 'button.orca-pb-theme must not be mounted in composer footer');
  assert.equal(doc.getElementById('orca-prism-theme-popover'), null, '#orca-prism-theme-popover must not exist');
  assert.equal('THEME_POPOVER_ID' in contextVial, false, 'THEME_POPOVER_ID must be removed from context-vial exports');
  assert.equal('openThemePopover' in ctl, false, 'openThemePopover must be removed from context-vial controller');

  const tokBtn = doc.querySelector('#orca-prism-pulse-bar button.orca-pb-tok');
  const quotaBtn = doc.querySelector('#orca-prism-pulse-bar button.orca-pb-quota');
  assert.ok(tokBtn && quotaBtn, 'clean 2-capsule pulse bar (quota + tok/s) must mount');
  tokBtn._rect = { left: 540, top: 760, width: 72, height: 22, bottom: 782 };
  quotaBtn._rect = { left: 450, top: 760, width: 82, height: 22, bottom: 782 };

  // 3-way mutual exclusion: Tok <-> Quota
  tokBtn.click();
  assert.ok(doc.getElementById('orca-prism-tok-popover'));
  const clearBtnBefore = doc.querySelector('#orca-prism-tok-popover button.orca-tok-clear');
  assert.ok(clearBtnBefore, '.orca-tok-clear must mount');
  ctl.sync();
  ctl.sync();
  const clearBtnAfter = doc.querySelector('#orca-prism-tok-popover button.orca-tok-clear');
  assert.strictEqual(clearBtnBefore, clearBtnAfter, '.orca-tok-clear must never be destroyed/recreated on sync()');
  clearBtnAfter.click();
  assert.equal(clearedCount, 1);

  quotaBtn.click();
  assert.equal(doc.getElementById('orca-prism-tok-popover'), null, 'opening quota popover must close tok popover');
  assert.ok(doc.getElementById('orca-prism-quota-vial-popover'));

  tokBtn.click();
  assert.equal(doc.getElementById('orca-prism-quota-vial-popover'), null, 'opening tok popover must close quota popover');
  assert.ok(doc.getElementById('orca-prism-tok-popover'));

  ctl.dispose();
  assert.equal(doc.getElementById('orca-prism-tok-popover'), null);
  assert.equal(doc.querySelector('#orca-prism-pulse-bar'), null);
});

test('syncExportedThemeIcons exports all 9 built-in PNGs and keeps current.png synced to active theme', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orca-icon-sync-'));
  try {
    const iconsDir = path.join(tmpDir, 'icons');
    const resolved = resolveActiveTheme({ theme: 'vampire' }, { rootDir: REPO_ROOT, themesDir: null, iconsDir });
    const res1 = syncExportedThemeIcons({
      catalogEntries: resolved.catalogEntries,
      activeThemeId: 'vampire',
      iconsDir,
    });
    assert.equal(res1.iconsDir, iconsDir);
    assert.equal(res1.exportedCount, 9);
    assert.equal(res1.activeIconPath, path.join(iconsDir, 'vampire.png'));
    for (const id of ['obsidian', 'vampire', 'ember', 'sakura-noir', 'cyber-jade', 'aurum-sovereign', 'cyberpunk-2077', 'bloodborne', 'warhammer-chaos', 'current']) {
      assert.equal(fs.existsSync(path.join(iconsDir, `${id}.png`)), true, `expected ${id}.png exported`);
    }
    assert.equal(
      fs.readFileSync(path.join(iconsDir, 'current.png')).equals(fs.readFileSync(path.join(iconsDir, 'vampire.png'))),
      true
    );

    const res2 = syncExportedThemeIcons({
      catalogEntries: resolved.catalogEntries,
      activeThemeId: 'bloodborne',
      iconsDir,
    });
    assert.equal(res2.activeIconPath, path.join(iconsDir, 'bloodborne.png'));
    assert.equal(
      fs.readFileSync(path.join(iconsDir, 'current.png')).equals(fs.readFileSync(path.join(iconsDir, 'bloodborne.png'))),
      true
    );

    // Verify ember, aurum-sovereign, cyberpunk-2077, bloodborne & warhammer-chaos icon PNG & thumb dimensions + Windows .ico generation + macOS .icns sync
    for (const checkId of ['ember', 'aurum-sovereign', 'cyberpunk-2077', 'bloodborne', 'warhammer-chaos']) {
      const pngBuf = fs.readFileSync(path.join(iconsDir, `${checkId}.png`));
      const thumbBuf = fs.readFileSync(path.join(REPO_ROOT, 'src', 'themes', 'assets', 'icons', `${checkId}-thumb.png`));
      assert.deepEqual(readPngDimensions(pngBuf).width, 512);
      assert.deepEqual(readPngDimensions(pngBuf).height, 512);
      assert.deepEqual(readPngDimensions(thumbBuf).width, 128);
      assert.deepEqual(readPngDimensions(thumbBuf).height, 128);
      const icoBuf = await buildIcoFromPngBuffer(pngBuf, { srcPath: path.join(iconsDir, `${checkId}.png`) });
      assert.equal(icoBuf.readUInt16LE(2), 1);
      assert.equal(readPngDimensions(icoBuf.subarray(22)).width, 256);
    }

    if (process.platform === 'darwin') {
      const appBundle = path.join(tmpDir, 'Orca Prism.app');
      fs.mkdirSync(path.join(appBundle, 'Contents', 'Resources'), { recursive: true });
      const icnsRes = await syncWrapperAppIcon({
        iconPngPath: path.join(iconsDir, 'aurum-sovereign.png'),
        appBundlePath: appBundle,
      });
      assert.equal(icnsRes.ok, true);
      assert.equal(icnsRes.updated, true);
      assert.equal(fs.existsSync(path.join(appBundle, 'Contents', 'Resources', 'AppIcon.icns')), true);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Settings Appearance theme switcher (src/orca-settings-themes.js) mounts React-safely, renders card icons, preserves button identity on sync(), imports custom icon, and cleans up with zero residue', async () => {
  const settingsThemes = loadUmdModule('src/orca-settings-themes.js');
  const streamTelemetry = loadUmdModule('src/orca-stream-telemetry.js');
  const doc = createFakeDom();

  // Replicate real Orca Settings → Appearance DOM: <section id="appearance" data-settings-section="appearance"> [header, bodyDiv]
  const appearanceSec = doc.createElement('section');
  appearanceSec.id = 'appearance';
  appearanceSec.setAttribute('data-settings-section', 'appearance');
  const headerEl = doc.createElement('header');
  headerEl.textContent = '外观';
  const bodyEl = doc.createElement('div');
  bodyEl.className = 'flex flex-col gap-8';
  appearanceSec.appendChild(headerEl);
  appearanceSec.appendChild(bodyEl);
  doc.body.appendChild(appearanceSec);

  const testIconsDir = '/tmp/orca-prism-unit-icons';
  const resolved = resolveActiveTheme({ theme: 'obsidian' }, { rootDir: REPO_ROOT, themesDir: null, iconsDir: testIconsDir });
  let activeThemeId = 'obsidian';
  const selectedCalls = [];
  const bridgeMessages = [];
  const copiedTexts = [];
  let importCustomCalls = 0;
  const settingsSetCalls = [];

  // Track realistic streamTelemetry turnHistory to verify switching themes never touches telemetry
  const teleState = {
    turnHistory: [
      { id: 1, avgTps: 54.2, ttftSeconds: 0.42, outputTokens: 310, model: 'Gemini 4 Neon' },
      { id: 2, avgTps: 68.9, ttftSeconds: 0.35, outputTokens: 520, model: 'Gemini 4 Neon' },
    ],
  };

  const win = {
    navigator: {
      language: 'zh-CN',
      clipboard: {
        writeText: (text) => {
          copiedTexts.push(text);
          return Promise.resolve();
        },
      },
    },
    api: {
      appIcon: {
        importCustom: () => {
          importCustomCalls += 1;
          return Promise.resolve({ ok: true, path: '/mock/vampire.png' });
        },
      },
      settings: {
        set: (patch) => {
          settingsSetCalls.push(patch);
          return Promise.resolve({ ok: true });
        },
      },
    },
    __orcaPrismBridge: (payload) => bridgeMessages.push(JSON.parse(payload)),
  };

  const ctl = settingsThemes.createSettingsThemesController({
    doc,
    win,
    getThemeCatalog: () => ({ activeThemeId, catalog: resolved.catalogSummaries }),
    onSelectTheme: (id) => {
      selectedCalls.push(id);
      activeThemeId = id;
      win.__orcaPrismBridge(JSON.stringify({ type: 'set-theme', themeId: id }));
    },
  });

  // React-safe placement: strictly between header (children[0]) and bodyDiv (children[2])
  assert.equal(appearanceSec.children.length, 3, 'section must contain [header, settingsThemesCard, bodyDiv]');
  assert.strictEqual(appearanceSec.children[0], headerEl, 'React header child must remain untouched at index 0');
  assert.equal(appearanceSec.children[1].id, 'orca-prism-settings-themes');
  assert.equal(appearanceSec.children[1].getAttribute('data-orca-prism-owned'), '1');
  assert.equal(appearanceSec.children[1].getAttribute('data-orca-prism-settings-themes'), '1');
  assert.strictEqual(appearanceSec.children[2], bodyEl, 'React body child must remain untouched at index 2');

  const card = doc.getElementById('orca-prism-settings-themes');
  const btnsBefore = card.querySelectorAll('button.orca-st-card');
  const iconBtnBefore = card.querySelector('button.orca-st-icon-btn');
  assert.ok(iconBtnBefore, '.orca-st-icon-btn must render');
  assert.equal(btnsBefore.length, 9, 'must render all 9 built-in theme cards');
  assert.deepEqual(
    btnsBefore.map((b) => b.getAttribute('data-theme-id')),
    ['obsidian', 'vampire', 'ember', 'sakura-noir', 'cyber-jade', 'aurum-sovereign', 'cyberpunk-2077', 'bloodborne', 'warhammer-chaos']
  );
  const bbBtn = card.querySelector('button.orca-st-card[data-theme-id="bloodborne"]');
  const cpBtn = card.querySelector('button.orca-st-card[data-theme-id="cyberpunk-2077"]');
  const whBtn = card.querySelector('button.orca-st-card[data-theme-id="warhammer-chaos"]');
  assert.equal(bbBtn.getAttribute('data-tier'), 'flagship', 'bloodborne card must have data-tier="flagship"');
  assert.equal(bbBtn.querySelector('.orca-st-badge.is-flagship')?.textContent, '典藏', 'zh locale must render 典藏 flagship badge');
  assert.equal(cpBtn.getAttribute('data-tier'), 'flagship', 'cyberpunk-2077 card must have data-tier="flagship"');
  assert.equal(cpBtn.querySelector('.orca-st-badge.is-flagship')?.textContent, '典藏', 'zh locale must render 典藏 flagship badge on cyberpunk-2077');
  assert.equal(whBtn.getAttribute('data-tier'), 'flagship', 'warhammer-chaos card must have data-tier="flagship"');
  assert.equal(whBtn.querySelector('.orca-st-badge.is-flagship')?.textContent, '典藏', 'zh locale must render 典藏 flagship badge on warhammer-chaos');
  assert.equal(btnsBefore[0].getAttribute('data-tier'), 'standard', 'obsidian card must have data-tier="standard"');
  assert.equal(btnsBefore[0].querySelector('.orca-st-badge.is-flagship'), null, 'standard cards must not render flagship badge');
  for (const b of btnsBefore) {
    const img = b.querySelector('img.orca-st-icon');
    assert.ok(img, `card ${b.getAttribute('data-theme-id')} must render <img class="orca-st-icon">`);
    assert.ok(String(img.getAttribute('src') || '').startsWith('data:image/png;base64,'));
  }
  assert.equal(btnsBefore[0].getAttribute('data-active'), '1');
  assert.equal(btnsBefore[0].getAttribute('aria-pressed'), 'true');

  // CRITICAL: Repeated sync() calls MUST NOT destroy or recreate button or icon-btn DOM references!
  ctl.sync();
  ctl.sync();
  ctl.refreshTheme();
  ctl.sync();
  const btnsAfterSync = card.querySelectorAll('button.orca-st-card');
  const iconBtnAfterSync = card.querySelector('button.orca-st-icon-btn');
  assert.strictEqual(iconBtnBefore, iconBtnAfterSync, '.orca-st-icon-btn DOM node identity must survive sync()');
  assert.equal(btnsAfterSync.length, 9);
  for (let i = 0; i < 9; i += 1) {
    assert.strictEqual(btnsBefore[i], btnsAfterSync[i], `card[${i}] DOM node identity must survive sync()`);
  }

  // Click child span inside vampire card -> event delegation on .orca-st-grid fires onSelectTheme & updates in place
  const vampBtn = card.querySelector('button.orca-st-card[data-theme-id="vampire"]');
  const vampNameSpan = vampBtn.querySelector('.orca-st-name');
  assert.ok(vampNameSpan);
  vampNameSpan.click();

  assert.deepEqual(selectedCalls, ['vampire']);
  assert.deepEqual(bridgeMessages, [{ type: 'set-theme', themeId: 'vampire' }]);
  assert.strictEqual(card.querySelector('button.orca-st-card[data-theme-id="vampire"]'), vampBtn, 'vampire button node must stay identical after click');
  assert.equal(vampBtn.getAttribute('data-active'), '1');
  assert.equal(vampBtn.getAttribute('aria-pressed'), 'true');
  assert.equal(btnsBefore[0].getAttribute('data-active'), '0');
  assert.equal(btnsBefore[0].getAttribute('aria-pressed'), 'false');
  assert.ok(card.querySelector('.orca-st-active-pill').textContent.includes('暗夜吸血鬼'));
  assert.equal(teleState.turnHistory.length, 2, 'streamTelemetry turnHistory must remain intact');

  // Click .orca-st-icon-btn -> copies active theme PNG path & triggers mocked importCustom + settings.set({ appIcon: 'custom' })
  iconBtnAfterSync.click();
  await new Promise((r) => setTimeout(r, 15));
  assert.deepEqual(copiedTexts, [path.join(testIconsDir, 'vampire.png')]);
  assert.equal(importCustomCalls, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(settingsSetCalls)), [{ appIcon: 'custom' }]);
  const feedbackEl = card.querySelector('.orca-st-icon-feedback');
  assert.equal(feedbackEl.getAttribute('data-visible'), '1');
  assert.ok(feedbackEl.textContent.length > 0);

  // Also verify custom theme card without appIconPreview omits <img class="orca-st-icon"> cleanly
  const noIconCtl = settingsThemes.createSettingsThemesController({
    doc,
    win,
    getThemeCatalog: () => ({
      activeThemeId: 'no-icon-theme',
      catalog: [{ id: 'no-icon-theme', name: '无图标主题', previewSwatches: ['#111111', '#222222', '#333333', '#444444'] }],
    }),
  });
  // Unmount primary first so noIconCtl mounts cleanly into reopened/current section
  ctl.dispose();
  noIconCtl.sync();
  const noIconCard = doc.querySelector('#orca-prism-settings-themes button.orca-st-card[data-theme-id="no-icon-theme"]');
  assert.ok(noIconCard, 'custom theme card without appIconPreview must still render');
  assert.equal(noIconCard.querySelector('img.orca-st-icon'), null, 'card without appIconPreview must omit <img> and fall back to swatch');
  noIconCtl.dispose();

  // Re-mount primary ctl to verify close/reopen & dispose lifecycle
  ctl.sync();
  assert.equal(ctl.getDebugState().mounted, false, 'disposed controller must remain disposed');

  const ctl2 = settingsThemes.createSettingsThemesController({
    doc,
    win,
    getThemeCatalog: () => ({ activeThemeId, catalog: resolved.catalogSummaries }),
  });

  const dbg = ctl2.getDebugState();
  assert.deepEqual({ ...dbg }, { mounted: true, cardCount: 9, activeThemeId: 'vampire' });

  // Simulate Settings closing & reopening -> clean unmount & re-attach
  appearanceSec.remove();
  ctl2.sync();
  assert.equal(ctl2.getDebugState().mounted, false);

  const reopenedSec = doc.createElement('section');
  reopenedSec.id = 'appearance';
  reopenedSec.setAttribute('data-settings-section', 'appearance');
  const h2 = doc.createElement('header');
  h2.textContent = '外观';
  const b2 = doc.createElement('div');
  reopenedSec.appendChild(h2);
  reopenedSec.appendChild(b2);
  doc.body.appendChild(reopenedSec);

  ctl2.sync();
  assert.equal(ctl2.getDebugState().mounted, true);
  assert.equal(reopenedSec.children.length, 3);
  assert.equal(reopenedSec.children[1].id, 'orca-prism-settings-themes');
  assert.equal(reopenedSec.querySelector('button.orca-st-card[data-theme-id="vampire"]').getAttribute('data-active'), '1');

  // Dispose leaves zero residue & preserves React children
  ctl2.dispose();
  assert.equal(doc.getElementById('orca-prism-settings-themes'), null);
  assert.equal(doc.querySelectorAll('[data-orca-prism-settings-themes]').length, 0);
  assert.equal(reopenedSec.children.length, 2);
  assert.strictEqual(reopenedSec.children[0], h2);
  assert.strictEqual(reopenedSec.children[1], b2);
  assert.ok(streamTelemetry);
});

test('saveConfigPatch writes atomically and CLI theme list/set/validate work end-to-end', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orca-cli-theme-'));
  try {
    const cfgPath = path.join(tmpDir, 'config.json');
    const themesDir = path.join(tmpDir, 'themes');
    fs.mkdirSync(themesDir, { recursive: true });

    // Atomic saveConfigPatch
    const saved1 = saveConfigPatch({ theme: 'vampire' }, cfgPath);
    assert.equal(saved1.theme, 'vampire');
    const saved2 = saveConfigPatch({ motionLevel: 'standard' }, cfgPath);
    assert.equal(saved2.theme, 'vampire', 'subsequent patch must preserve existing keys');
    assert.equal(saved2.motionLevel, 'standard');

    const cliBin = path.join(REPO_ROOT, 'bin', 'orca-prism.mjs');

    // theme list --json
    const listOut = execFileSync(process.execPath, [cliBin, 'theme', 'list', '--config', cfgPath, '--themes-dir', themesDir, '--json'], {
      encoding: 'utf8',
    });
    const listJson = JSON.parse(listOut);
    assert.equal(listJson.activeThemeId, 'vampire');
    assert.equal(listJson.themes.length, 9);
    assert.equal(listJson.themes.find((t) => t.id === 'vampire').active, true);
    assert.equal(listJson.themes.some((t) => t.id === 'aurum-sovereign'), true);
    assert.equal(listJson.themes.some((t) => t.id === 'cyberpunk-2077'), true);
    assert.equal(listJson.themes.some((t) => t.id === 'bloodborne'), true);
    assert.equal(listJson.themes.some((t) => t.id === 'warhammer-chaos'), true);

    // theme set cyber-jade --json
    const setOut = execFileSync(process.execPath, [cliBin, 'theme', 'set', 'cyber-jade', '--config', cfgPath, '--themes-dir', themesDir, '--json'], {
      encoding: 'utf8',
    });
    const setJson = JSON.parse(setOut);
    assert.equal(setJson.ok, true);
    assert.equal(setJson.theme, 'cyber-jade');
    assert.equal(setJson.iconPath, path.join(tmpDir, 'icons', 'cyber-jade.png'));
    assert.equal(fs.existsSync(setJson.iconPath), true);
    assert.equal(loadConfig(cfgPath).theme, 'cyber-jade');

    // theme icon --json and plain output
    const iconJsonOut = execFileSync(process.execPath, [cliBin, 'theme', 'icon', '--config', cfgPath, '--themes-dir', themesDir, '--json'], {
      encoding: 'utf8',
    });
    const iconJson = JSON.parse(iconJsonOut);
    assert.equal(iconJson.ok, true);
    assert.equal(iconJson.theme, 'cyber-jade');
    assert.equal(iconJson.iconPath, path.join(tmpDir, 'icons', 'cyber-jade.png'));
    const iconPlainOut = execFileSync(process.execPath, [cliBin, 'theme', 'icon', '--config', cfgPath, '--themes-dir', themesDir], {
      encoding: 'utf8',
    });
    assert.equal(iconPlainOut.trim(), path.join(tmpDir, 'icons', 'cyber-jade.png'));

    // theme set unknown -> non-zero exit
    assert.throws(() => {
      execFileSync(process.execPath, [cliBin, 'theme', 'set', 'nonexistent-theme', '--config', cfgPath, '--themes-dir', themesDir], {
        stdio: 'pipe',
      });
    });

    // theme validate valid file -> exit 0
    const validFile = path.join(REPO_ROOT, 'src', 'themes', 'vampire.json');
    const valOkOut = execFileSync(process.execPath, [cliBin, 'theme', 'validate', validFile, '--json'], {
      encoding: 'utf8',
    });
    assert.equal(JSON.parse(valOkOut).ok, true);

    // theme validate invalid light-mode file -> non-zero exit
    const badFile = path.join(tmpDir, 'bad-light.json');
    fs.writeFileSync(badFile, JSON.stringify({ id: 'bad-light', mode: 'light' }), 'utf8');
    assert.throws(() => {
      execFileSync(process.execPath, [cliBin, 'theme', 'validate', badFile, '--json'], { stdio: 'pipe' });
    });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('orca-prism.css forces real-Orca chat containers transparent, themes user bubbles, and adds bottom-up composer gradient', () => {
  const css = fs.readFileSync(path.join(REPO_ROOT, 'src', 'orca-prism.css'), 'utf8');

  // Required real-Orca transparency selectors & CSS variable overrides
  for (const snippet of [
    '--chat-canvas: transparent !important;',
    '--chat-pane: transparent !important;',
    '[data-terminal-workbench-container]',
    '[data-tab-group-body-id]',
    '[data-native-chat-root].bg-chat-canvas',
    '.native-chat-appearance',
    '.native-chat-pane-shell',
    '[data-native-chat-root] .bg-chat-pane',
    '[data-native-chat-root] .bg-chat-canvas:not([data-worker-dock-chip]):not([data-event-badge]):not([data-native-chat-copy-image-src]):not(button):not([role="dialog"])',
    '[data-composer-field]',
    '[data-composer-field].bg-chat-pane',
    '[data-native-chat-dock]',
    '[data-native-chat-root]::before',
    '[data-native-chat-root] .bg-chat-user-surface',
    'color-mix(in srgb, var(--op-glass) 84%, var(--op-accent) 16%)',
  ]) {
    assert.ok(css.includes(snippet), `src/orca-prism.css missing required selector/rule: ${snippet}`);
  }

  // Ensure [data-terminal-workbench-container] and [data-tab-group-body-id] are NOT given opaque dark curtains
  assert.doesNotMatch(
    css,
    /\[data-terminal-workbench-container\][^}]*color-mix\(/,
    '[data-terminal-workbench-container] must stay transparent (72% scrim belongs only on .xterm / .xterm-viewport)'
  );
  assert.doesNotMatch(
    css,
    /\[data-tab-group-body-id\]\s*\{\s*background-color:\s*color-mix\(/,
    '[data-tab-group-body-id] must not apply an opaque veil'
  );
  assert.match(
    css,
    /\.xterm,\s*\nhtml\[data-orca-prism="on"\]\s+\.xterm-viewport\s*\{\s*background-color:\s*color-mix\(in srgb, var\(--op-bg-1, #0B0B0E\) 72%, transparent\)\s*!important;/,
    '.xterm and .xterm-viewport must retain 72% dark scrim'
  );
});

test('orca-prism.css and buildThemeCssVars clear Orca 1.4.299 shell occlusion layers and beat html[style] inline plugin vars', () => {
  const css = fs.readFileSync(path.join(REPO_ROOT, 'src', 'orca-prism.css'), 'utf8');

  for (const snippet of [
    'html[data-orca-prism="on"] .app-shell-frame[data-shell-card]',
    'html[data-orca-prism="on"] [data-workspace-shell-content]',
    'html[data-orca-prism="on"] .tab-group-canvas',
    'html[data-orca-prism="on"] [data-shell-card] .tab-group-canvas',
    'html[data-orca-prism="on"] [data-workspace-surface-id]',
    'html[data-orca-prism="on"] [data-rendered-active-worktree-id]',
    'html[data-orca-prism="on"] [data-app-page-column]',
    'html[data-orca-prism="on"] [data-retained-pane-host]',
    'html[data-orca-prism="on"] [data-pane-card]:not([data-right-sidebar-panel-card])',
    'html[data-orca-prism="on"] [data-terminal-chat-pane] .native-chat-pane-shell',
    'html[data-orca-prism="on"] [data-shell-card] [data-workspace-shell-content]::before',
    'html[data-orca-prism="on"] [data-terminal-chat-pane]:not([data-pane-zoomed]) .pane:has(> .native-chat-pane-shell)',
    'html[data-orca-prism="on"] [data-terminal-chat-pane]:is([data-pane-zoomed], :not(.has-multiple-panes))',
    '--background: var(--op-bg-1) !important;',
    '--app-canvas: var(--op-bg-1) !important;',
  ]) {
    assert.ok(css.includes(snippet), `src/orca-prism.css missing required Item 141 selector/override: ${snippet}`);
  }

  assert.match(
    css,
    /html\[data-orca-prism="on"\] \[data-shell-card\] \[data-workspace-shell-content\]::before\s*\{[^}]*background-color:\s*transparent\s*!important;[^}]*background-image:\s*none\s*!important;/,
    '[data-shell-card] [data-workspace-shell-content]::before must clear both background-color and background-image'
  );
  assert.match(
    css,
    /html\[data-orca-prism="on"\] \.tab-group-canvas,\s*\nhtml\[data-orca-prism="on"\] \[data-shell-card\] \.tab-group-canvas\s*\{[^}]*background-color:\s*transparent\s*!important;/,
    '.tab-group-canvas and [data-shell-card] .tab-group-canvas must force transparent background'
  );

  const resolvedVamp = resolveActiveTheme({ theme: 'vampire' }, { rootDir: REPO_ROOT, themesDir: null });
  const vampVars = buildThemeCssVars(resolvedVamp.theme);
  for (const decl of [
    '--background: #0E080D !important;',
    '--app-canvas: #0E080D !important;',
    '--chat-canvas: transparent !important;',
    '--chat-pane: transparent !important;',
    '--primary: #E11D48 !important;',
  ]) {
    assert.ok(vampVars.includes(decl), `buildThemeCssVars must emit !important Orca override: ${decl}`);
  }
});

function createWsFrame(text) {
  const payload = Buffer.from(text, 'utf8');
  const len = payload.length;
  if (len < 126) {
    return Buffer.concat([Buffer.from([0x81, len]), payload]);
  }
  const hdr = Buffer.alloc(4);
  hdr[0] = 0x81;
  hdr[1] = 126;
  hdr.writeUInt16BE(len, 2);
  return Buffer.concat([hdr, payload]);
}

function parseWsFrames(buf, onMessage) {
  let offset = 0;
  while (offset + 2 <= buf.length) {
    const b0 = buf[offset];
    const b1 = buf[offset + 1];
    const opcode = b0 & 0x0f;
    const masked = (b1 & 0x80) !== 0;
    let len = b1 & 0x7f;
    let pos = offset + 2;
    if (len === 126) {
      if (pos + 2 > buf.length) break;
      len = buf.readUInt16BE(pos);
      pos += 2;
    } else if (len === 127) {
      if (pos + 8 > buf.length) break;
      len = Number(buf.readBigUInt64BE(pos));
      pos += 8;
    }
    const maskLen = masked ? 4 : 0;
    if (pos + maskLen + len > buf.length) break;
    const maskKey = masked ? buf.subarray(pos, pos + 4) : null;
    pos += maskLen;
    const data = Buffer.from(buf.subarray(pos, pos + len));
    if (masked && maskKey) {
      for (let i = 0; i < data.length; i += 1) data[i] ^= maskKey[i & 3];
    }
    offset = pos + len;
    if (opcode === 0x8) return { remaining: buf.subarray(offset), closed: true };
    if (opcode === 0x1) onMessage(data.toString('utf8'));
  }
  return { remaining: buf.subarray(offset), closed: false };
}

test('daemon.mjs re-injects on Page.loadEventFired in-place reload, retries deferred reload in tick(), and cleans up listeners', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orca-daemon-reload-'));
  const cfgPath = path.join(tmpDir, 'config.json');
  const lockPath = path.join(tmpDir, 'daemon.lock');
  const logPath = path.join(tmpDir, 'daemon.log');
  const iconsDir = path.join(tmpDir, 'icons');
  const portFile = path.join(tmpDir, 'DevToolsActivePort');

  let active = false;
  let injectCount = 0;
  let verifyCheckCount = 0;
  let failNextVerify = false;
  let wsSocket = null;

  const server = http.createServer((req, res) => {
    if (req.url === '/json/list') {
      const addr = server.address();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([
        {
          id: 'PAGE_RELOAD_1',
          type: 'page',
          title: 'Orca',
          url: 'file:///Applications/Orca.app/Contents/Resources/app.asar.unpacked/out/renderer/index.html',
          webSocketDebuggerUrl: `ws://127.0.0.1:${addr.port}/devtools/page/PAGE_RELOAD_1`,
        },
      ]));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  server.on('upgrade', (req, socket) => {
    const key = req.headers['sec-websocket-key'];
    const accept = crypto
      .createHash('sha1')
      .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest('base64');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
    );
    wsSocket = socket;
    let recvBuf = Buffer.alloc(0);
    socket.on('data', (chunk) => {
      recvBuf = Buffer.concat([recvBuf, chunk]);
      const parsed = parseWsFrames(recvBuf, (raw) => {
        const msg = JSON.parse(raw);
        let result = {};
        if (msg.method === 'Page.addScriptToEvaluateOnNewDocument') {
          result = { identifier: 'SCRIPT_1' };
        } else if (msg.method === 'Runtime.evaluate') {
          const expr = String(msg.params?.expression || '');
          if (expr.includes('data-orca-prism') && expr.length < 250) {
            verifyCheckCount += 1;
            if (failNextVerify) {
              failNextVerify = false;
              socket.write(createWsFrame(JSON.stringify({
                id: msg.id,
                error: { message: 'Execution context was destroyed.' },
              })));
              return;
            }
            result = { result: { value: active } };
          } else {
            injectCount += 1;
            active = true;
            result = { result: { value: { status: 'injected' } } };
          }
        }
        socket.write(createWsFrame(JSON.stringify({ id: msg.id, result })));
      });
      recvBuf = parsed.remaining;
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  fs.writeFileSync(portFile, `${port}\n/devtools/browser/MOCK\n`, 'utf8');

  const sigintBefore = process.listenerCount('SIGINT');
  const sigtermBefore = process.listenerCount('SIGTERM');
  let daemon = null;

  try {
    daemon = await startWatchDaemon({
      configPath: cfgPath,
      lockPath,
      logPath,
      iconsDir,
      portFile,
      pollIntervalMs: 500,
      silent: true,
    });

    assert.equal(injectCount, 1, 'initial attach must inject once');
    assert.equal(active, true);
    assert.ok(wsSocket, 'mock CDP WebSocket must be connected');

    // Simulate in-place renderer reload keeping the same target & WebSocket open
    active = false;
    wsSocket.write(createWsFrame(JSON.stringify({ method: 'Page.loadEventFired', params: { timestamp: 1 } })));

    for (let i = 0; i < 40 && injectCount < 2; i += 1) {
      await new Promise((r) => setTimeout(r, 25));
    }
    assert.equal(injectCount, 2, 'Page.loadEventFired with inactive DOM must trigger automatic re-injection');
    assert.equal(active, true);
    assert.ok(verifyCheckCount >= 1);

    // Simulate reload where initial loadEventFired verification throws (navigating), then periodic tick() retries
    active = false;
    failNextVerify = true;
    wsSocket.write(createWsFrame(JSON.stringify({ method: 'Runtime.executionContextsCleared', params: {} })));
    wsSocket.write(createWsFrame(JSON.stringify({ method: 'Page.loadEventFired', params: { timestamp: 2 } })));

    for (let i = 0; i < 60 && injectCount < 3; i += 1) {
      await new Promise((r) => setTimeout(r, 40));
    }
    assert.equal(injectCount, 3, 'periodic tick() must re-inject when needsVerify was deferred');
    assert.equal(active, true);

    // Verify CdpSession.off removes listeners cleanly
    const dummyCb = () => {};
    const mockWs = { addEventListener() {}, close() {} };
    const sess = new CdpSession(mockWs);
    sess.on('Page.loadEventFired', dummyCb);
    assert.equal(sess.listeners.get('Page.loadEventFired').length, 1);
    sess.off('Page.loadEventFired', dummyCb);
    assert.equal(sess.listeners.has('Page.loadEventFired'), false);
  } finally {
    daemon?.stop();
    try { wsSocket?.destroy(); } catch {}
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  assert.equal(process.listenerCount('SIGINT'), sigintBefore, 'daemon.stop() must remove SIGINT listener');
  assert.equal(process.listenerCount('SIGTERM'), sigtermBefore, 'daemon.stop() must remove SIGTERM listener');
});

test('interactionFx, tier, clickEffect & composerFrame schema: all 9 built-in themes have valid values and custom themes default/fallback safely', () => {
  const expected = {
    obsidian: 'prism-refraction',
    vampire: 'blood-moon',
    ember: 'forge-ember',
    'sakura-noir': 'sakura-shimmer',
    'cyber-jade': 'cyber-scan',
    'aurum-sovereign': 'aurum-gild',
    'cyberpunk-2077': 'cyber-glitch',
    bloodborne: 'paleblood-hunt',
    'warhammer-chaos': 'chaos-warp-forge',
  };

  const builtIns = listBuiltInThemes(REPO_ROOT);
  assert.equal(builtIns.length, 9);
  for (const t of builtIns) {
    assert.equal(t.interactionFx, expected[t.id], `theme ${t.id} must declare interactionFx=${expected[t.id]}`);
    assert.equal(validateThemeObject(t).ok, true);
  }

  const resolvedAll = resolveActiveTheme({ theme: 'bloodborne' }, { rootDir: REPO_ROOT, themesDir: null });
  assert.equal(resolvedAll.theme.interactionFx, 'paleblood-hunt');
  assert.equal(resolvedAll.theme.tier, 'flagship');
  assert.equal(resolvedAll.theme.clickEffect, 'blood-rune-slash');
  assert.equal(resolvedAll.theme.composerFrame, 'yharnam-altar');
  for (const summary of resolvedAll.catalogSummaries) {
    assert.equal(summary.interactionFx, expected[summary.id], `catalogSummary ${summary.id} must include interactionFx`);
    const expectedTier =
      summary.id === 'bloodborne' || summary.id === 'cyberpunk-2077' || summary.id === 'warhammer-chaos'
        ? 'flagship'
        : 'standard';
    const expectedClick =
      summary.id === 'bloodborne'
        ? 'blood-rune-slash'
        : summary.id === 'cyberpunk-2077'
          ? 'sandevistan-glitch'
          : summary.id === 'warhammer-chaos'
            ? 'chaos-warp-rift'
            : 'default';
    const expectedFrame =
      summary.id === 'bloodborne'
        ? 'yharnam-altar'
        : summary.id === 'cyberpunk-2077'
          ? 'nightcity-hud'
          : summary.id === 'warhammer-chaos'
            ? 'chaos-warp-altar'
            : 'default';
    assert.equal(summary.tier, expectedTier);
    assert.equal(summary.clickEffect, expectedClick);
    assert.equal(summary.composerFrame, expectedFrame);
  }

  // Validation rejects invalid interactionFx, tier, clickEffect, and composerFrame
  const badRes = validateThemeObject({ id: 'bad-fx', interactionFx: 'neon-disco' });
  assert.equal(badRes.ok, false);
  assert.ok(badRes.errors.some((e) => e.includes('interactionFx')));
  assert.equal(validateThemeObject({ id: 'bad-tier', tier: 'legendary' }).ok, false);
  assert.equal(validateThemeObject({ id: 'bad-click', clickEffect: 'laser' }).ok, false);
  assert.equal(validateThemeObject({ id: 'bad-frame', composerFrame: 'baroque' }).ok, false);

  // Validation accepts omitted interactionFx
  assert.equal(validateThemeObject({ id: 'omitted-fx' }).ok, true);

  // Custom user theme omitting interactionFx defaults cleanly to 'prism-refraction'
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orca-fx-themes-'));
  try {
    fs.writeFileSync(
      path.join(tmpDir, 'midnight.json'),
      JSON.stringify({
        id: 'midnight',
        name: 'Midnight Custom',
        colors: { accent: '#38BDF8' },
      }),
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpDir, 'broken.json'),
      JSON.stringify({
        id: 'broken',
        name: 'Broken FX',
        interactionFx: 'invalid-fx-mode',
      }),
      'utf8'
    );

    const customRes = resolveActiveTheme({ theme: 'midnight' }, { rootDir: REPO_ROOT, themesDir: tmpDir });
    assert.equal(customRes.theme.id, 'midnight');
    assert.equal(customRes.theme.interactionFx, 'prism-refraction');
    assert.equal(customRes.catalogSummaries.find((s) => s.id === 'midnight')?.interactionFx, 'prism-refraction');

    // Broken custom theme is rejected with warning & falls back cleanly
    const brokenRes = resolveActiveTheme({ theme: 'broken' }, { rootDir: REPO_ROOT, themesDir: tmpDir });
    assert.equal(brokenRes.theme.id, 'obsidian');
    assert.equal(brokenRes.theme.interactionFx, 'prism-refraction');
    assert.ok(brokenRes.warnings.some((w) => String(w.error || '').includes('interactionFx')));

    // Invalid themeOverrides.interactionFx falls back safely with warning
    const overrideRes = resolveActiveTheme(
      { theme: 'ember', themeOverrides: { interactionFx: 'invalid-override' } },
      { rootDir: REPO_ROOT, themesDir: null }
    );
    assert.equal(overrideRes.theme.interactionFx, 'forge-ember');
    assert.ok(overrideRes.warnings.some((w) => String(w.error || '').includes('interactionFx')));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('orca-button-fx.js tracks cursor coordinates via rAF, skips excluded/disabled targets, and cleans up on out/dispose', () => {
  const buttonFx = loadUmdModule('src/orca-button-fx.js');
  assert.equal(typeof buttonFx.createButtonFxController, 'function');
  assert.ok(buttonFx.INTERACTIVE_SELECTOR.includes('button[data-app-rail-item]'));
  assert.ok(buttonFx.INTERACTIVE_SELECTOR.includes('[data-testid="sortable-tab"]'));
  assert.ok(buttonFx.INTERACTIVE_SELECTOR.includes('button.orca-st-card'));

  const doc = createFakeDom();
  const winListeners = new Map();
  const rafQueue = [];
  let nextRafId = 1;
  const win = {
    requestAnimationFrame(cb) {
      const id = nextRafId++;
      rafQueue.push({ id, cb });
      return id;
    },
    cancelAnimationFrame(id) {
      const idx = rafQueue.findIndex((item) => item.id === id);
      if (idx >= 0) rafQueue.splice(idx, 1);
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = winListeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    dispatchEvent(ev) {
      for (const fn of [...(winListeners.get(ev.type) || [])]) fn(ev);
    },
  };
  const flushRaf = () => {
    const batch = rafQueue.splice(0, rafQueue.length);
    for (const item of batch) item.cb(performance.now());
  };

  let reduced = false;
  const ctl = buttonFx.createButtonFxController({
    doc,
    win,
    isMotionReduced: () => reduced,
  });
  assert.deepEqual({ ...ctl.getDebugState() }, { active: true, hovered: false });

  // Eligible interactive button + nested span
  const railBtn = doc.createElement('button');
  railBtn.setAttribute('data-app-rail-item', '1');
  railBtn._rect = { left: 100, top: 200, width: 200, height: 100 };
  const railIcon = doc.createElement('span');
  railBtn.appendChild(railIcon);
  doc.body.appendChild(railBtn);

  // Second interactive card
  const stCard = doc.createElement('button');
  stCard.className = 'orca-st-card';
  stCard._rect = { left: 400, top: 100, width: 100, height: 50 };
  doc.body.appendChild(stCard);

  // Excluded & disabled controls
  const hideHandle = doc.createElement('button');
  hideHandle.setAttribute('data-app-rail-item', '1');
  hideHandle.setAttribute('data-app-rail-hide-handle', '1');
  doc.body.appendChild(hideHandle);

  const foldBtn = doc.createElement('button');
  foldBtn.setAttribute('data-variant', 'ghost');
  foldBtn.setAttribute('data-sidebar-section-fold', '1');
  doc.body.appendChild(foldBtn);

  const railTick = doc.createElement('button');
  railTick.setAttribute('data-slot', 'button');
  railTick.setAttribute('data-native-chat-rail-tick', '1');
  doc.body.appendChild(railTick);

  const disabledBtn = doc.createElement('button');
  disabledBtn.setAttribute('data-variant', 'default');
  disabledBtn.disabled = true;
  doc.body.appendChild(disabledBtn);

  const ariaDisabledBtn = doc.createElement('button');
  ariaDisabledBtn.setAttribute('data-slot', 'button');
  ariaDisabledBtn.setAttribute('aria-disabled', 'true');
  doc.body.appendChild(ariaDisabledBtn);

  const hiddenNativeBtn = doc.createElement('button');
  hiddenNativeBtn.setAttribute('data-variant', 'ghost');
  hiddenNativeBtn.setAttribute('data-orca-prism-native-hidden', '1');
  doc.body.appendChild(hiddenNativeBtn);

  // 1. Hovering excluded/disabled targets must never stamp data-orca-fx-hover
  for (const bad of [hideHandle, foldBtn, railTick, disabledBtn, ariaDisabledBtn, hiddenNativeBtn]) {
    doc.dispatchEvent({ type: 'pointerover', target: bad, clientX: 120, clientY: 220 });
    flushRaf();
    assert.equal(bad.getAttribute('data-orca-fx-hover'), null);
    assert.equal(ctl.getDebugState().hovered, false);
  }

  // 2. Hovering child span inside railBtn activates railBtn and computes --orca-mx / --orca-my in rAF
  doc.dispatchEvent({ type: 'pointerover', target: railIcon, clientX: 150, clientY: 225 });
  assert.equal(railBtn.getAttribute('data-orca-fx-hover'), '1');
  assert.equal(ctl.getDebugState().hovered, true);
  assert.equal(rafQueue.length, 1);
  flushRaf();
  assert.equal(railBtn.style.getPropertyValue('--orca-mx'), '25.0%');
  assert.equal(railBtn.style.getPropertyValue('--orca-my'), '25.0%');

  // Multiple pointermoves in same frame coalesce to a single rAF
  doc.dispatchEvent({ type: 'pointermove', target: railBtn, clientX: 200, clientY: 250 });
  doc.dispatchEvent({ type: 'pointermove', target: railBtn, clientX: 250, clientY: 275 });
  assert.equal(rafQueue.length, 1);
  flushRaf();
  assert.equal(railBtn.style.getPropertyValue('--orca-mx'), '75.0%');
  assert.equal(railBtn.style.getPropertyValue('--orca-my'), '75.0%');

  // 3. Moving onto stCard cleans railBtn and activates stCard
  doc.dispatchEvent({ type: 'pointerover', target: stCard, clientX: 450, clientY: 125 });
  flushRaf();
  assert.equal(railBtn.getAttribute('data-orca-fx-hover'), null);
  assert.equal(railBtn.style.getPropertyValue('--orca-mx'), '');
  assert.equal(railBtn.style.getPropertyValue('--orca-my'), '');
  assert.equal(stCard.getAttribute('data-orca-fx-hover'), '1');
  assert.equal(stCard.style.getPropertyValue('--orca-mx'), '50.0%');
  assert.equal(stCard.style.getPropertyValue('--orca-my'), '50.0%');

  // 4. pointerout to background cleans stCard
  doc.dispatchEvent({ type: 'pointerout', target: stCard, relatedTarget: doc.body });
  assert.equal(stCard.getAttribute('data-orca-fx-hover'), null);
  assert.equal(stCard.style.getPropertyValue('--orca-mx'), '');
  assert.equal(ctl.getDebugState().hovered, false);

  // 5. Reduced motion still sets data-orca-fx-hover="1" without scheduling rAF pointer coords
  reduced = true;
  doc.dispatchEvent({ type: 'pointerover', target: railBtn, clientX: 160, clientY: 240 });
  assert.equal(railBtn.getAttribute('data-orca-fx-hover'), '1');
  assert.equal(rafQueue.length, 0);
  assert.equal(railBtn.style.getPropertyValue('--orca-mx'), '');

  // 6. dispose() cleans everything and stops listeners
  ctl.dispose();
  assert.equal(railBtn.getAttribute('data-orca-fx-hover'), null);
  assert.deepEqual({ ...ctl.getDebugState() }, { active: false, hovered: false });
  doc.dispatchEvent({ type: 'pointerover', target: stCard, clientX: 450, clientY: 125 });
  assert.equal(stCard.getAttribute('data-orca-fx-hover'), null);
});

test('runtime applyTheme updates html[data-orca-prism-fx] live and buildRemoveScript strips FX attrs & vars', () => {
  const doc = createFakeDom();
  doc.head = doc.createElement('head');
  doc.documentElement.insertBefore(doc.head, doc.body);
  const winListeners = new Map();
  const bundle = buildInjectBundle({ theme: 'obsidian', homeRipple: false, convAura: false, mascot: 'off' }, { themesDir: null });
  const ctx = {
    document: doc,
    console,
    Date,
    Math,
    Number,
    String,
    Array,
    Object,
    Map,
    Set,
    WeakMap,
    Promise,
    JSON,
    RegExp,
    Error,
    location: { href: 'file:///app/index.html' },
    navigator: { language: 'zh-CN' },
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    performance: globalThis.performance,
    MutationObserver: class { observe() {} disconnect() {} },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = winListeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
  };
  ctx.globalThis = ctx;
  ctx.window = ctx;
  doc.defaultView = ctx;

  vm.runInNewContext(bundle.script, ctx, { filename: 'inject-bundle.js' });
  const api = ctx.__orcaPrism;
  assert.ok(api, 'runtime should mount __orcaPrism');
  assert.equal(doc.documentElement.getAttribute('data-orca-prism-fx'), 'prism-refraction');
  assert.equal(api.state.interactionFx, 'prism-refraction');
  assert.equal(api.state.buttonFxActive, true);

  const expectedMap = [
    ['vampire', 'blood-moon'],
    ['ember', 'forge-ember'],
    ['sakura-noir', 'sakura-shimmer'],
    ['cyber-jade', 'cyber-scan'],
    ['aurum-sovereign', 'aurum-gild'],
    ['cyberpunk-2077', 'cyber-glitch'],
    ['bloodborne', 'paleblood-hunt'],
    ['warhammer-chaos', 'chaos-warp-forge'],
    ['obsidian', 'prism-refraction'],
  ];
  for (const [themeId, fx] of expectedMap) {
    const res = api.applyTheme(themeId);
    assert.equal(res.applied, true);
    assert.equal(res.interactionFx, fx);
    assert.equal(doc.documentElement.getAttribute('data-orca-prism-fx'), fx);
    assert.equal(api.state.interactionFx, fx);
  }

  // Simulate hovered button before teardown
  const testBtn = doc.createElement('button');
  testBtn.setAttribute('data-app-rail-item', '1');
  testBtn.setAttribute('data-orca-fx-hover', '1');
  testBtn.style.setProperty('--orca-mx', '42.0%');
  testBtn.style.setProperty('--orca-my', '58.0%');
  doc.body.appendChild(testBtn);

  const removeScript = buildRemoveScript();
  assert.ok(removeScript.includes('data-orca-prism-fx'));
  assert.ok(removeScript.includes('data-orca-fx-hover'));
  assert.ok(removeScript.includes('--orca-mx'));
  assert.ok(removeScript.includes('--orca-my'));

  vm.runInNewContext(removeScript, ctx, { filename: 'remove-script.js' });
  assert.equal(doc.documentElement.getAttribute('data-orca-prism-fx'), null);
  assert.equal(testBtn.getAttribute('data-orca-fx-hover'), null);
  assert.equal(testBtn.style.getPropertyValue('--orca-mx'), '');
  assert.equal(testBtn.style.getPropertyValue('--orca-my'), '');
});

test('launch.sh cold-boot self-bootstraps into isolated HOME and preserves config.json & themes/ across version bump', { skip: process.platform !== 'darwin' }, () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orca-prism-bootstrap-'));
  try {
    const fakeHome = path.join(tmpDir, 'home');
    const appsDir = path.join(tmpDir, 'dist-apps');
    const mockOrcaApp = path.join(tmpDir, 'MockOrca.app');
    fs.mkdirSync(fakeHome, { recursive: true });
    fs.mkdirSync(appsDir, { recursive: true });
    fs.mkdirSync(path.join(mockOrcaApp, 'Contents', 'MacOS'), { recursive: true });

    // Build standalone self-contained Orca Prism.app via build-dmg.sh --app-only
    execFileSync(
      'bash',
      [path.join(REPO_ROOT, 'scripts', 'build-dmg.sh'), '--app-only', '--out', path.join(appsDir, 'unused.dmg')],
      { stdio: 'pipe' }
    );

    const appBundle = path.join(appsDir, 'Orca Prism.app');
    const launchBin = path.join(appBundle, 'Contents', 'MacOS', 'launch');
    const embeddedVersionFile = path.join(appBundle, 'Contents', 'Resources', 'runtime', 'VERSION');
    const embeddedVersion = fs.readFileSync(embeddedVersionFile, 'utf8').trim();
    assert.ok(embeddedVersion.length > 0, 'embedded VERSION must be non-empty');

    const bootEnv = {
      ...process.env,
      HOME: fakeHome,
      ORCA_PRISM_TARGET_APP: mockOrcaApp,
      ORCA_PRISM_NODE_BIN: process.execPath,
      ORCA_PRISM_BOOTSTRAP_ONLY: '1',
      ORCA_PRISM_NO_LAUNCHCTL: '1',
      ELECTRON_RUN_AS_NODE: '1',
    };
    delete bootEnv.ORCA_PRISM_APP_SUPPORT;
    delete bootEnv.ORCA_PRISM_LAUNCH_AGENTS_DIR;
    delete bootEnv.ORCA_PRISM_APP_DIR;
    delete bootEnv.ORCA_PRISM_APP_BUNDLE;

    // 1. First cold boot executing compiled Mach-O binary directly with Finder -psn_* arg
    execFileSync(launchBin, ['-psn_0_12345'], { env: bootEnv, stdio: 'pipe' });

    const appSupport = path.join(fakeHome, 'Library', 'Application Support', 'orca-prism');
    const plistPath = path.join(fakeHome, 'Library', 'LaunchAgents', 'io.fishkiller.orca-prism.plist');
    const configPath = path.join(appSupport, 'config.json');

    assert.equal(fs.existsSync(path.join(appSupport, 'bin', 'orca-prism.mjs')), true);
    assert.equal(fs.existsSync(path.join(appSupport, 'src', 'themes', 'vampire.json')), true);
    assert.equal(fs.existsSync(path.join(appSupport, 'src', 'themes', 'aurum-sovereign.json')), true);
    assert.equal(fs.existsSync(path.join(appSupport, 'src', 'themes', 'cyberpunk-2077.json')), true);
    assert.equal(fs.existsSync(path.join(appSupport, 'src', 'themes', 'bloodborne.json')), true);
    assert.equal(fs.existsSync(path.join(appSupport, 'src', 'themes', 'warhammer-chaos.json')), true);
    assert.equal(fs.existsSync(path.join(appSupport, 'vendor', 'obsidian-prism', 'vial-core.js')), true);
    assert.equal(fs.existsSync(path.join(appSupport, 'themes')), true);
    assert.equal(fs.existsSync(configPath), true);
    assert.equal(fs.readFileSync(path.join(appSupport, '.runtime-version'), 'utf8').trim(), embeddedVersion);
    for (const iconName of ['obsidian', 'vampire', 'ember', 'sakura-noir', 'cyber-jade', 'aurum-sovereign', 'cyberpunk-2077', 'bloodborne', 'warhammer-chaos', 'current']) {
      assert.equal(fs.existsSync(path.join(appSupport, 'icons', `${iconName}.png`)), true);
    }
    assert.equal(
      fs.readFileSync(path.join(appSupport, 'icons', 'current.png')).equals(
        fs.readFileSync(path.join(appSupport, 'icons', 'obsidian.png'))
      ),
      true
    );

    // Verify plutil -lint and plist contents
    execFileSync('plutil', ['-lint', plistPath], { stdio: 'pipe' });
    const plistXml1 = fs.readFileSync(plistPath, 'utf8');
    assert.ok(plistXml1.includes(appSupport), 'plist must point to isolated HOME appSupport');
    assert.ok(plistXml1.includes(appBundle), 'plist must include ORCA_PRISM_APP_BUNDLE');
    assert.equal(plistXml1.includes('ELECTRON_RUN_AS_NODE'), false, 'default node mode must omit ELECTRON_RUN_AS_NODE');

    // 2. Customize config.json and themes/, bump embedded VERSION, and re-run launch.sh
    fs.writeFileSync(configPath, JSON.stringify({ theme: 'vampire', mascot: 'dual' }, null, 2), 'utf8');
    const customThemePath = path.join(appSupport, 'themes', 'user-neon.json');
    fs.writeFileSync(customThemePath, JSON.stringify({ id: 'user-neon', mode: 'dark' }), 'utf8');
    const bumpedVersion = `${embeddedVersion}-upgrade-test`;
    fs.writeFileSync(embeddedVersionFile, `${bumpedVersion}\n`, 'utf8');

    execFileSync(launchBin, [], { env: bootEnv, stdio: 'pipe' });

    assert.equal(fs.readFileSync(path.join(appSupport, '.runtime-version'), 'utf8').trim(), bumpedVersion);
    assert.equal(JSON.parse(fs.readFileSync(configPath, 'utf8')).theme, 'vampire', 'upgrade must preserve config.json');
    assert.equal(JSON.parse(fs.readFileSync(configPath, 'utf8')).mascot, 'dual', 'upgrade must preserve user keys');
    assert.equal(fs.existsSync(customThemePath), true, 'upgrade must preserve user themes/');
    assert.equal(
      fs.readFileSync(path.join(appSupport, 'icons', 'current.png')).equals(
        fs.readFileSync(path.join(appSupport, 'icons', 'vampire.png'))
      ),
      true,
      'upgrade must keep current.png synced with configured theme'
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('launch.sh falls back to Orca.app ELECTRON_RUN_AS_NODE=1 when system node is unavailable', { skip: process.platform !== 'darwin' }, () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orca-prism-electron-fallback-'));
  try {
    const fakeHome = path.join(tmpDir, 'home');
    const appsDir = path.join(tmpDir, 'apps');
    const mockOrcaApp = path.join(tmpDir, 'Orca.app');
    const mockOrcaExec = path.join(mockOrcaApp, 'Contents', 'MacOS', 'Orca');
    fs.mkdirSync(fakeHome, { recursive: true });
    fs.mkdirSync(appsDir, { recursive: true });
    fs.mkdirSync(path.dirname(mockOrcaExec), { recursive: true });

    // Mock Orca binary that only acts as Node when ELECTRON_RUN_AS_NODE=1
    fs.writeFileSync(
      mockOrcaExec,
      `#!/bin/sh
if [ "\${ELECTRON_RUN_AS_NODE:-0}" = "1" ]; then
  exec ${JSON.stringify(process.execPath)} "$@"
fi
exit 1
`,
      'utf8'
    );
    fs.chmodSync(mockOrcaExec, 0o755);

    const appBundle = path.join(appsDir, 'Orca Prism.app');
    execFileSync(
      'bash',
      [path.join(REPO_ROOT, 'scripts', 'build-app-bundle.sh'), '--dest', appBundle],
      { stdio: 'pipe' }
    );

    const env = {
      ...process.env,
      HOME: fakeHome,
      ORCA_PRISM_TARGET_APP: mockOrcaApp,
      ORCA_PRISM_SKIP_SYSTEM_NODE: '1',
      ORCA_PRISM_BOOTSTRAP_ONLY: '1',
      ORCA_PRISM_NO_LAUNCHCTL: '1',
    };
    delete env.ORCA_PRISM_NODE_BIN;
    delete env.ORCA_PRISM_APP_SUPPORT;
    delete env.ORCA_PRISM_LAUNCH_AGENTS_DIR;

    execFileSync(path.join(appBundle, 'Contents', 'MacOS', 'launch'), [], { env, stdio: 'pipe' });

    const plistPath = path.join(fakeHome, 'Library', 'LaunchAgents', 'io.fishkiller.orca-prism.plist');
    execFileSync('plutil', ['-lint', plistPath], { stdio: 'pipe' });
    const plistXml = fs.readFileSync(plistPath, 'utf8');
    assert.ok(plistXml.includes(`<string>${mockOrcaExec}</string>`), 'ProgramArguments[0] must use Orca executable');
    assert.ok(
      /<key>ELECTRON_RUN_AS_NODE<\/key>\s*<string>1<\/string>/.test(plistXml),
      'plist must inject ELECTRON_RUN_AS_NODE=1 in fallback mode'
    );
    assert.ok(
      plistXml.includes(`<string>${fs.realpathSync(appBundle)}</string>`),
      'plist must pass ORCA_PRISM_APP_BUNDLE'
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('scripts/build-dmg.sh builds a valid mountable .dmg with self-contained app, Applications symlink, uninstaller, and guide', { skip: process.platform !== 'darwin' }, () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orca-prism-dmg-'));
  const dmgPath = path.join(tmpDir, 'test-orca-prism.dmg');
  const mountDir = path.join(tmpDir, 'mnt');
  let attached = false;
  try {
    fs.mkdirSync(mountDir, { recursive: true });
    execFileSync(
      'bash',
      [path.join(REPO_ROOT, 'scripts', 'build-dmg.sh'), '--out', dmgPath, '--version', '1.2.3'],
      { stdio: 'pipe' }
    );
    assert.equal(fs.existsSync(dmgPath), true, 'build-dmg.sh must produce output .dmg');

    execFileSync('hdiutil', ['attach', '-nobrowse', '-readonly', '-mountpoint', mountDir, dmgPath], {
      stdio: 'pipe',
    });
    attached = true;

    const dmgApp = path.join(mountDir, 'Orca Prism.app');
    const appsLink = path.join(mountDir, 'Applications');
    const uninstaller = path.join(mountDir, '卸载 Orca Prism.command');
    const guideTxt = path.join(mountDir, '使用说明.txt');

    const dmgLaunch = path.join(dmgApp, 'Contents', 'MacOS', 'launch');
    const dmgLaunchSh = path.join(dmgApp, 'Contents', 'Resources', 'launch.sh');
    const dmgIconSha = path.join(dmgApp, 'Contents', 'Resources', 'AppIcon.sha256');
    assert.equal(fs.existsSync(dmgLaunch), true);
    assert.equal(fs.existsSync(dmgLaunchSh), true);
    assert.equal(fs.existsSync(dmgIconSha), true);
    const dmgFileOut = execFileSync('file', [dmgLaunch], { encoding: 'utf8' });
    assert.ok(dmgFileOut.includes('Mach-O'), `DMG launch must be Mach-O, got: ${dmgFileOut}`);
    const dmgLipoOut = execFileSync('lipo', ['-info', dmgLaunch], { encoding: 'utf8' });
    assert.ok(dmgLipoOut.includes('arm64') && dmgLipoOut.includes('x86_64'), `DMG launch must be universal arm64+x86_64, got: ${dmgLipoOut}`);
    execFileSync('codesign', ['--verify', '--deep', '--strict', dmgApp], { stdio: 'pipe' });
    const dmgXattrs = execFileSync('xattr', ['-lrs', dmgApp], { encoding: 'utf8' });
    assert.equal(dmgXattrs.includes('com.apple.quarantine'), false, 'mounted DMG app must contain zero com.apple.quarantine');

    assert.equal(fs.existsSync(path.join(dmgApp, 'Contents', 'Resources', 'runtime', 'bin', 'orca-prism.mjs')), true);
    assert.equal(fs.existsSync(path.join(dmgApp, 'Contents', 'Resources', 'runtime', 'VERSION')), true);
    assert.equal(fs.existsSync(path.join(dmgApp, 'Contents', 'Resources', 'AppIcon.icns')), true);
    execFileSync('plutil', ['-lint', path.join(dmgApp, 'Contents', 'Info.plist')], { stdio: 'pipe' });
    assert.equal(fs.lstatSync(appsLink).isSymbolicLink(), true, 'Applications entry must be a symlink');
    assert.equal(fs.readlinkSync(appsLink), '/Applications');
    assert.equal(fs.existsSync(uninstaller), true);
    assert.ok((fs.statSync(uninstaller).mode & 0o111) !== 0, '卸载 Orca Prism.command must be executable');
    assert.equal(fs.existsSync(guideTxt), true);
    assert.ok(fs.readFileSync(guideTxt, 'utf8').includes('Settings → 外观'));

    // Also verify the packaged uninstaller cleanly removes isolated artifacts when invoked with --yes
    const uninstallHome = path.join(tmpDir, 'u-home');
    const uninstallApps = path.join(tmpDir, 'u-apps');
    const uninstallSupport = path.join(uninstallHome, 'Library', 'Application Support', 'orca-prism');
    const uninstallAgents = path.join(uninstallHome, 'Library', 'LaunchAgents');
    fs.mkdirSync(uninstallSupport, { recursive: true });
    fs.mkdirSync(uninstallAgents, { recursive: true });
    fs.mkdirSync(path.join(uninstallApps, 'Orca Prism.app'), { recursive: true });
    fs.writeFileSync(path.join(uninstallAgents, 'io.fishkiller.orca-prism.plist'), '<plist/>', 'utf8');

    execFileSync('bash', [uninstaller, '--yes'], {
      env: {
        ...process.env,
        HOME: uninstallHome,
        ORCA_PRISM_APP_SUPPORT: uninstallSupport,
        ORCA_PRISM_LAUNCH_AGENTS_DIR: uninstallAgents,
        ORCA_PRISM_APP_DIR: uninstallApps,
        ORCA_PRISM_NO_LAUNCHCTL: '1',
      },
      stdio: 'pipe',
    });
    assert.equal(fs.existsSync(uninstallSupport), false);
    assert.equal(fs.existsSync(path.join(uninstallAgents, 'io.fishkiller.orca-prism.plist')), false);
    assert.equal(fs.existsSync(path.join(uninstallApps, 'Orca Prism.app')), false);
  } finally {
    if (attached) {
      try {
        execFileSync('hdiutil', ['detach', mountDir, '-force'], { stdio: 'pipe' });
      } catch {}
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('app-icon-sync resolves ORCA_PRISM_APP_BUNDLE precedence and updates AppIcon.icns via env var', { skip: process.platform !== 'darwin' }, async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orca-prism-bundle-res-'));
  try {
    const fakeHome = path.join(tmpDir, 'home');
    const sysApps = path.join(tmpDir, 'sysApps');
    const explicitDir = path.join(tmpDir, 'explicitDir');
    const explicitBundle = path.join(tmpDir, 'customPlace', 'Orca Prism.app');
    const readonlyBundle = path.join(tmpDir, 'readonlyPlace', 'Orca Prism.app');

    fs.mkdirSync(path.join(explicitBundle, 'Contents', 'Resources'), { recursive: true });
    fs.mkdirSync(path.join(readonlyBundle, 'Contents', 'Resources'), { recursive: true });
    fs.mkdirSync(path.join(sysApps, 'Orca Prism.app', 'Contents', 'Resources'), { recursive: true });
    fs.chmodSync(path.join(readonlyBundle, 'Contents', 'Resources'), 0o555);

    // 1. Writable ORCA_PRISM_APP_BUNDLE wins first
    assert.equal(
      getDefaultWrapperBundlePath({
        env: { ORCA_PRISM_APP_BUNDLE: explicitBundle, ORCA_PRISM_APP_DIR: explicitDir },
        homeDir: fakeHome,
        systemApplicationsDir: sysApps,
      }),
      explicitBundle
    );

    // 2. Non-writable ORCA_PRISM_APP_BUNDLE falls back to ORCA_PRISM_APP_DIR
    assert.equal(
      getDefaultWrapperBundlePath({
        env: { ORCA_PRISM_APP_BUNDLE: readonlyBundle, ORCA_PRISM_APP_DIR: explicitDir },
        homeDir: fakeHome,
        systemApplicationsDir: sysApps,
      }),
      path.join(explicitDir, 'Orca Prism.app')
    );

    // 3. Writable /Applications/Orca Prism.app wins over $HOME/Applications
    assert.equal(
      getDefaultWrapperBundlePath({
        env: {},
        homeDir: fakeHome,
        systemApplicationsDir: sysApps,
      }),
      path.join(sysApps, 'Orca Prism.app')
    );

    // 4. Default fallback to $HOME/Applications/Orca Prism.app
    assert.equal(
      getDefaultWrapperBundlePath({
        env: {},
        homeDir: fakeHome,
        systemApplicationsDir: path.join(tmpDir, 'nonexistentSysApps'),
      }),
      path.join(fakeHome, 'Applications', 'Orca Prism.app')
    );

    // End-to-end syncWrapperAppIcon honoring process.env.ORCA_PRISM_APP_BUNDLE
    const tmpIconCopy = path.join(tmpDir, 'vampire.png');
    fs.copyFileSync(path.join(REPO_ROOT, 'src', 'themes', 'assets', 'icons', 'vampire.png'), tmpIconCopy);
    const prevBundleEnv = process.env.ORCA_PRISM_APP_BUNDLE;
    process.env.ORCA_PRISM_APP_BUNDLE = explicitBundle;
    try {
      const iconRes = await syncWrapperAppIcon({
        iconPngPath: tmpIconCopy,
      });
      assert.equal(iconRes.ok, true);
      assert.equal(iconRes.updated, true);
      assert.equal(iconRes.icnsPath, path.join(explicitBundle, 'Contents', 'Resources', 'AppIcon.icns'));
      assert.equal(fs.existsSync(iconRes.icnsPath), true);
    } finally {
      if (prevBundleEnv === undefined) delete process.env.ORCA_PRISM_APP_BUNDLE;
      else process.env.ORCA_PRISM_APP_BUNDLE = prevBundleEnv;
    }
  } finally {
    try {
      fs.chmodSync(path.join(tmpDir, 'readonlyPlace', 'Orca Prism.app', 'Contents', 'Resources'), 0o755);
    } catch {}
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('build-app-bundle.sh produces universal Mach-O launcher, strips com.apple.quarantine, writes AppIcon.sha256, and passes strict codesign', { skip: process.platform !== 'darwin' }, () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orca-prism-macho-bundle-'));
  try {
    const tmpRepo = path.join(tmpDir, 'repo');
    fs.mkdirSync(tmpRepo, { recursive: true });
    for (const rel of ['package.json', 'LICENSE', 'NOTICE', 'assets', 'bin', 'launcher', 'scripts', 'src', 'vendor']) {
      fs.cpSync(path.join(REPO_ROOT, rel), path.join(tmpRepo, rel), { recursive: true });
    }

    // Inject com.apple.quarantine onto source files to ensure build-app-bundle.sh strips it
    for (const qFile of [path.join(tmpRepo, 'LICENSE'), path.join(tmpRepo, 'launcher', 'launch.sh')]) {
      execFileSync('xattr', ['-w', 'com.apple.quarantine', '0081;00000000;Safari;', qFile], { stdio: 'pipe' });
    }

    const appBundle = path.join(tmpDir, 'Orca Prism.app');
    const iconSrc = path.join(tmpRepo, 'src', 'themes', 'assets', 'icons', 'obsidian.png');
    execFileSync(
      'bash',
      [
        path.join(REPO_ROOT, 'scripts', 'build-app-bundle.sh'),
        '--dest',
        appBundle,
        '--icon',
        iconSrc,
        '--repo-root',
        tmpRepo,
      ],
      { stdio: 'pipe' }
    );

    const launchBin = path.join(appBundle, 'Contents', 'MacOS', 'launch');
    const launchSh = path.join(appBundle, 'Contents', 'Resources', 'launch.sh');
    const shaPath = path.join(appBundle, 'Contents', 'Resources', 'AppIcon.sha256');
    const plistPath = path.join(appBundle, 'Contents', 'Info.plist');

    assert.equal(fs.existsSync(launchBin), true);
    assert.equal(fs.existsSync(launchSh), true);
    assert.ok((fs.statSync(launchSh).mode & 0o111) !== 0, 'Contents/Resources/launch.sh must be executable');
    assert.equal(fs.existsSync(shaPath), true);

    const expectedSha = crypto.createHash('sha256').update(fs.readFileSync(iconSrc)).digest('hex');
    assert.equal(fs.readFileSync(shaPath, 'utf8'), `${expectedSha}\n`);

    const fileOut = execFileSync('file', [launchBin], { encoding: 'utf8' });
    assert.ok(fileOut.includes('Mach-O'), `launch binary must be Mach-O, got: ${fileOut}`);
    const lipoOut = execFileSync('lipo', ['-info', launchBin], { encoding: 'utf8' });
    assert.ok(lipoOut.includes('arm64') && lipoOut.includes('x86_64'), `launch binary must be universal arm64+x86_64, got: ${lipoOut}`);

    const plistXml = fs.readFileSync(plistPath, 'utf8');
    assert.ok(
      /<key>CFBundleSignature<\/key>\s*<string>\?\?\?\?<\/string>/.test(plistXml),
      'Info.plist must include CFBundleSignature=????'
    );

    const xattrOut = execFileSync('xattr', ['-lrs', appBundle], { encoding: 'utf8' });
    assert.equal(xattrOut.includes('com.apple.quarantine'), false, 'built bundle must contain zero com.apple.quarantine xattrs');

    execFileSync('codesign', ['--verify', '--deep', '--strict', appBundle], { stdio: 'pipe' });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('syncWrapperAppIcon is idempotent via AppIcon.sha256 and state file, and updates cleanly on PNG change', { skip: process.platform !== 'darwin' }, async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orca-prism-icon-idempotent-'));
  try {
    const appBundle = path.join(tmpDir, 'Orca Prism.app');
    const iconsDir = path.join(tmpDir, 'icons');
    fs.mkdirSync(iconsDir, { recursive: true });
    const obsidianPng = path.join(iconsDir, 'obsidian.png');
    const vampirePng = path.join(iconsDir, 'vampire.png');
    fs.copyFileSync(path.join(REPO_ROOT, 'src', 'themes', 'assets', 'icons', 'obsidian.png'), obsidianPng);
    fs.copyFileSync(path.join(REPO_ROOT, 'src', 'themes', 'assets', 'icons', 'vampire.png'), vampirePng);

    execFileSync(
      'bash',
      [path.join(REPO_ROOT, 'scripts', 'build-app-bundle.sh'), '--dest', appBundle, '--icon', obsidianPng],
      { stdio: 'pipe' }
    );

    const icnsPath = path.join(appBundle, 'Contents', 'Resources', 'AppIcon.icns');
    const shaPath = path.join(appBundle, 'Contents', 'Resources', 'AppIcon.sha256');
    const stat1 = fs.statSync(icnsPath);

    // 1. Matching AppIcon.sha256 from build-app-bundle.sh skips rewrite & codesign
    const skipRes1 = await syncWrapperAppIcon({ iconPngPath: obsidianPng, appBundlePath: appBundle });
    assert.equal(skipRes1.ok, true);
    assert.equal(skipRes1.updated, false);
    assert.equal(skipRes1.skipped, true);
    assert.equal(skipRes1.reason, 'up-to-date');
    const stat2 = fs.statSync(icnsPath);
    assert.equal(stat2.ino, stat1.ino);
    assert.equal(stat2.mtimeMs, stat1.mtimeMs);
    execFileSync('codesign', ['--verify', '--deep', '--strict', appBundle], { stdio: 'pipe' });

    // 2. Different PNG triggers rebuild, updates AppIcon.sha256, and keeps strict codesign valid
    const updateRes = await syncWrapperAppIcon({ iconPngPath: vampirePng, appBundlePath: appBundle });
    assert.equal(updateRes.ok, true);
    assert.equal(updateRes.updated, true);
    const vampireSha = crypto.createHash('sha256').update(fs.readFileSync(vampirePng)).digest('hex');
    assert.equal(fs.readFileSync(shaPath, 'utf8'), `${vampireSha}\n`);
    execFileSync('codesign', ['--verify', '--deep', '--strict', appBundle], { stdio: 'pipe' });

    const statAfterUpdate = fs.statSync(icnsPath);

    // 3. Second call with same vampirePng skips via AppIcon.sha256
    const skipRes2 = await syncWrapperAppIcon({ iconPngPath: vampirePng, appBundlePath: appBundle });
    assert.equal(skipRes2.ok, true);
    assert.equal(skipRes2.updated, false);
    assert.equal(skipRes2.skipped, true);
    assert.equal(skipRes2.reason, 'up-to-date');
    assert.equal(fs.statSync(icnsPath).ino, statAfterUpdate.ino);
    assert.equal(fs.statSync(icnsPath).mtimeMs, statAfterUpdate.mtimeMs);

    // 4. Deleting AppIcon.sha256 still skips via .wrapper-icon-state.json fallback
    fs.rmSync(shaPath, { force: true });
    const skipRes3 = await syncWrapperAppIcon({ iconPngPath: vampirePng, appBundlePath: appBundle });
    assert.equal(skipRes3.ok, true);
    assert.equal(skipRes3.updated, false);
    assert.equal(skipRes3.skipped, true);
    assert.equal(skipRes3.reason, 'up-to-date');
    assert.equal(fs.statSync(icnsPath).ino, statAfterUpdate.ino);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('launch.sh and install.sh avoid kickstart -k after bootstrap and honor ORCA_PRISM_NO_ACTIVATE', { skip: process.platform !== 'darwin' }, () => {
  const launchShSrc = fs.readFileSync(path.join(REPO_ROOT, 'launcher', 'launch.sh'), 'utf8');
  const installShSrc = fs.readFileSync(path.join(REPO_ROOT, 'scripts', 'install.sh'), 'utf8');

  assert.equal(launchShSrc.includes('kickstart -k'), false, 'launch.sh must never call launchctl kickstart -k');
  assert.equal(installShSrc.includes('kickstart -k'), false, 'install.sh must never call launchctl kickstart -k');
  assert.ok(launchShSrc.includes('ORCA_PRISM_NO_ACTIVATE'), 'launch.sh must support ORCA_PRISM_NO_ACTIVATE guard');
  assert.ok(launchShSrc.includes('tell application id "com.stablyai.orca" to activate'), 'launch.sh must activate Orca in cdp mode');

  // Behavioral check on install.sh with mocked launchctl in isolated temp dir
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orca-prism-launchctl-mock-'));
  try {
    const mockBin = path.join(tmpDir, 'mock-bin');
    const launchctlLog = path.join(tmpDir, 'launchctl.log');
    const stateFile = path.join(tmpDir, 'loaded');
    fs.mkdirSync(mockBin, { recursive: true });
    fs.writeFileSync(
      path.join(mockBin, 'launchctl'),
      `#!/bin/sh
echo "$*" >> ${JSON.stringify(launchctlLog)}
case "$1" in
  print)
    [ -f ${JSON.stringify(stateFile)} ] && exit 0 || exit 1
    ;;
  bootstrap)
    touch ${JSON.stringify(stateFile)}
    exit 0
    ;;
  bootout)
    rm -f ${JSON.stringify(stateFile)}
    exit 0
    ;;
  *)
    exit 0
    ;;
esac
`,
      'utf8'
    );
    fs.chmodSync(path.join(mockBin, 'launchctl'), 0o755);

    const env = {
      ...process.env,
      PATH: `${mockBin}:${process.env.PATH}`,
      ORCA_PRISM_APP_SUPPORT: path.join(tmpDir, 'support'),
      ORCA_PRISM_APP_DIR: path.join(tmpDir, 'Applications'),
      ORCA_PRISM_LAUNCH_AGENTS_DIR: path.join(tmpDir, 'LaunchAgents'),
    };

    execFileSync('bash', [path.join(REPO_ROOT, 'scripts', 'install.sh')], { env, stdio: 'pipe' });
    const lines = fs.readFileSync(launchctlLog, 'utf8').trim().split('\n');
    assert.ok(lines.some((l) => l.startsWith('bootstrap ')), 'install.sh must call launchctl bootstrap');
    assert.equal(lines.some((l) => l.includes('kickstart')), false, 'install.sh must not call launchctl kickstart after bootstrap');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('updater semver comparison, URL validation, proxy parsing, and manifest/GitHub API fallback', async () => {
  assert.equal(compareSemver('1.2.0', '1.1.0'), 1);
  assert.equal(compareSemver('v1.2.0', '1.2.0'), 0);
  assert.equal(compareSemver('1.2.0-beta.2', '1.2.0-beta.1'), 1);
  assert.equal(compareSemver('1.2.0', '1.2.0-beta.1'), 1);
  assert.equal(isNewerVersion('1.1.1', '1.1.0'), true);
  assert.equal(isNewerVersion('1.1.0', '1.1.0'), false);

  assert.throws(() => validateFeedUrl('file:///etc/passwd'));
  assert.throws(() => validateFeedUrl('javascript:alert(1)'));
  assert.throws(() => validateFeedUrl('data:text/plain,hi'));
  assert.throws(() => validateFeedUrl('http://example.com/latest.json'));
  assert.equal(validateFeedUrl('https://github.com/Fishkiller111/orca-prism-suite/releases/latest/download/latest.json').startsWith('https://'), true);
  assert.equal(validateFeedUrl('http://127.0.0.1:8080/latest.json'), 'http://127.0.0.1:8080/latest.json');

  const defaultFeeds = resolveFeedUrls({});
  assert.equal(defaultFeeds[0].url, 'https://github.com/Fishkiller111/orca-prism-suite/releases/latest/download/latest.json');
  assert.equal(defaultFeeds[1].url, 'https://api.github.com/repos/Fishkiller111/orca-prism-suite/releases/latest');

  const scutilSample = `<dictionary> {
  HTTPEnable : 1
  HTTPProxy : 127.0.0.1
  HTTPPort : 7890
  HTTPSEnable : 1
  HTTPSProxy : 127.0.0.1
  HTTPSPort : 7890
  ExceptionsList : <array> {
    0 : *.local
    1 : 127.0.0.1
  }
}`;
  assert.equal(parseScutilProxyOutput(scutilSample, 'https://github.com/foo'), 'http://127.0.0.1:7890');
  assert.equal(parseScutilProxyOutput(scutilSample, 'http://127.0.0.1:8080/latest.json'), null);

  // Fallback from 404 latest.json to GitHub Releases API + SHA256SUMS.txt
  const fakeSha = 'a'.repeat(64);
  const fetchedUrls = [];
  const mockFetch = async (url) => {
    fetchedUrls.push(url);
    if (url.endsWith('/latest.json')) {
      return { ok: false, status: 404, url, text: async () => 'Not Found' };
    }
    if (url.includes('api.github.com/repos/')) {
      return {
        ok: true,
        status: 200,
        url,
        text: async () =>
          JSON.stringify({
            tag_name: 'v2.3.4',
            body: 'Fallback API notes',
            html_url: 'https://github.com/Fishkiller111/orca-prism-suite/releases/tag/v2.3.4',
            published_at: '2026-12-09T00:00:00Z',
            assets: [
              {
                name: 'Orca-Prism-macOS-app.zip',
                browser_download_url: 'https://github.com/Fishkiller111/orca-prism-suite/releases/download/v2.3.4/Orca-Prism-macOS-app.zip',
                size: 12345,
              },
              {
                name: 'SHA256SUMS.txt',
                browser_download_url: 'https://github.com/Fishkiller111/orca-prism-suite/releases/download/v2.3.4/SHA256SUMS.txt',
                size: 100,
              },
            ],
          }),
      };
    }
    if (url.endsWith('/SHA256SUMS.txt')) {
      return {
        ok: true,
        status: 200,
        url,
        text: async () => `${fakeSha}  Orca-Prism-macOS-app.zip\n`,
      };
    }
    return { ok: false, status: 404, url, text: async () => '' };
  };

  const { manifest, feedKind } = await fetchManifest({}, { fetchImpl: mockFetch });
  assert.equal(feedKind, 'github-api');
  assert.equal(manifest.version, '2.3.4');
  assert.equal(manifest.assets.macosAppZip.sha256, fakeSha);
  assert.equal(fetchedUrls.length, 3);

  assert.throws(() => parseManifestPayload({ version: 'bad' }));
  assert.throws(() => validateArchiveEntryPaths(['Orca Prism.app/Contents/MacOS/launch', '../evil']));
  assert.throws(() => validateArchiveEntryPaths(['/etc/passwd']));
  assert.throws(() => resolveTargetAppBundles(['/Applications/Orca.app']));
});

test('updater rejects SHA-256 mismatch and path-traversal archive without modifying installed files', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orca-prism-upd-sec-'));
  let server = null;
  try {
    const appSupportDir = path.join(tmpDir, 'support');
    fs.mkdirSync(appSupportDir, { recursive: true });
    fs.writeFileSync(path.join(appSupportDir, 'package.json'), JSON.stringify({ name: 'orca-prism-suite', version: '1.1.0' }), 'utf8');
    fs.writeFileSync(path.join(appSupportDir, 'config.json'), JSON.stringify({ theme: 'vampire' }), 'utf8');

    const badZipPath = path.join(tmpDir, 'bad-payload.zip');
    fs.writeFileSync(badZipPath, Buffer.from('not-a-real-zip-for-sha-test'));
    const realSha = crypto.createHash('sha256').update(fs.readFileSync(badZipPath)).digest('hex');

    // Create a real zip with a traversal-like entry (pure JS, zero external python3 dependency)
    const travZipPath = path.join(tmpDir, 'traversal.zip');
    const buildSingleEntryZip = (entryName, payload) => {
      const nameBuf = Buffer.from(entryName, 'utf8');
      const dataBuf = Buffer.from(payload, 'utf8');
      let crc = 0xffffffff;
      for (let i = 0; i < dataBuf.length; i += 1) {
        crc ^= dataBuf[i];
        for (let k = 0; k < 8; k += 1) crc = (crc & 1) ? (0xedb88320 ^ (crc >>> 1)) : (crc >>> 1);
      }
      crc = (crc ^ 0xffffffff) >>> 0;
      const lfh = Buffer.alloc(30 + nameBuf.length);
      lfh.writeUInt32LE(0x04034b50, 0);
      lfh.writeUInt16LE(20, 4);
      lfh.writeUInt16LE(0, 8);
      lfh.writeUInt32LE(crc, 14);
      lfh.writeUInt32LE(dataBuf.length, 18);
      lfh.writeUInt32LE(dataBuf.length, 22);
      lfh.writeUInt16LE(nameBuf.length, 26);
      nameBuf.copy(lfh, 30);

      const cdh = Buffer.alloc(46 + nameBuf.length);
      cdh.writeUInt32LE(0x02014b50, 0);
      cdh.writeUInt16LE(20, 4);
      cdh.writeUInt16LE(20, 6);
      cdh.writeUInt32LE(crc, 16);
      cdh.writeUInt32LE(dataBuf.length, 20);
      cdh.writeUInt32LE(dataBuf.length, 24);
      cdh.writeUInt16LE(nameBuf.length, 28);
      cdh.writeUInt32LE(0, 42);
      nameBuf.copy(cdh, 46);

      const cdOffset = lfh.length + dataBuf.length;
      const eocd = Buffer.alloc(22);
      eocd.writeUInt32LE(0x06054b50, 0);
      eocd.writeUInt16LE(1, 8);
      eocd.writeUInt16LE(1, 10);
      eocd.writeUInt32LE(cdh.length, 12);
      eocd.writeUInt32LE(cdOffset, 16);
      return Buffer.concat([lfh, dataBuf, cdh, eocd]);
    };
    fs.writeFileSync(travZipPath, buildSingleEntryZip('../escape.txt', 'pwn'));
    const travSha = crypto.createHash('sha256').update(fs.readFileSync(travZipPath)).digest('hex');

    let mode = 'mismatch';
    server = http.createServer((req, res) => {
      if (req.url === '/latest.json') {
        const useTrav = mode === 'traversal';
        const sha = useTrav ? travSha : '0'.repeat(64);
        const fileName = useTrav ? 'traversal.zip' : 'bad-payload.zip';
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            schemaVersion: 1,
            version: '9.9.9',
            tag: 'v9.9.9',
            notes: 'test',
            releaseUrl: `http://127.0.0.1:${server.address().port}/release`,
            assets: {
              macosAppZip: {
                name: fileName,
                url: `http://127.0.0.1:${server.address().port}/${fileName}`,
                sha256: sha,
                size: 100,
              },
              windowsZip: {
                name: fileName,
                url: `http://127.0.0.1:${server.address().port}/${fileName}`,
                sha256: sha,
                size: 100,
              },
            },
          })
        );
        return;
      }
      if (req.url === '/bad-payload.zip') {
        res.writeHead(200);
        res.end(fs.readFileSync(badZipPath));
        return;
      }
      if (req.url === '/traversal.zip') {
        res.writeHead(200);
        res.end(fs.readFileSync(travZipPath));
        return;
      }
      res.writeHead(404);
      res.end('not found');
    });

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const feedUrl = `http://127.0.0.1:${server.address().port}/latest.json`;

    await assert.rejects(
      () =>
        applyUpdate({
          config: { updateFeedUrl: feedUrl },
          appSupportDir,
          appBundlePaths: [],
          noRestart: true,
        }),
      /SHA-256 checksum mismatch/i
    );
    assert.equal(getInstalledAppVersion(appSupportDir), '1.1.0');
    assert.notEqual(realSha, '0'.repeat(64));

    mode = 'traversal';
    await assert.rejects(
      () =>
        applyUpdate({
          config: { updateFeedUrl: feedUrl },
          appSupportDir,
          appBundlePaths: [],
          noRestart: true,
        }),
      /Path traversal/i
    );
    assert.equal(getInstalledAppVersion(appSupportDir), '1.1.0');
  } finally {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('release.sh --build-only, end-to-end HTTP update, user-data preservation, and automatic rollback', { skip: process.platform !== 'darwin' }, async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orca-prism-e2e-upd-'));
  let server = null;
  try {
    const releaseOut = path.join(tmpDir, 'dist-release');
    execFileSync(
      'bash',
      [
        path.join(REPO_ROOT, 'scripts', 'release.sh'),
        '--build-only',
        '--version',
        '9.9.9',
        '--notes',
        'Automated E2E release v9.9.9',
        '--out-dir',
        releaseOut,
      ],
      { stdio: 'pipe', timeout: 120000 }
    );

    const manifestPath = path.join(releaseOut, 'latest.json');
    const sumsPath = path.join(releaseOut, 'SHA256SUMS.txt');
    const dmgPath = path.join(releaseOut, 'Orca-Prism-macOS.dmg');
    const zipPath = path.join(releaseOut, 'Orca-Prism-macOS-app.zip');
    const tarPath = path.join(releaseOut, 'orca-prism-runtime.tar.gz');

    assert.equal(fs.existsSync(manifestPath), true);
    assert.equal(fs.existsSync(sumsPath), true);
    assert.equal(fs.existsSync(dmgPath), true);
    assert.equal(fs.existsSync(zipPath), true);
    assert.equal(fs.existsSync(tarPath), true);

    const builtManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    assert.equal(builtManifest.schemaVersion, 1);
    assert.equal(builtManifest.version, '9.9.9');
    assert.equal(builtManifest.tag, 'v9.9.9');
    assert.equal(builtManifest.notes, 'Automated E2E release v9.9.9');
    const zipShaActual = crypto.createHash('sha256').update(fs.readFileSync(zipPath)).digest('hex');
    const tarShaActual = crypto.createHash('sha256').update(fs.readFileSync(tarPath)).digest('hex');
    const dmgShaActual = crypto.createHash('sha256').update(fs.readFileSync(dmgPath)).digest('hex');
    assert.equal(builtManifest.assets.macosAppZip.sha256, zipShaActual);
    assert.equal(builtManifest.assets.runtimeTarball.sha256, tarShaActual);
    assert.equal(builtManifest.assets.macosDmg.sha256, dmgShaActual);

    // Prepare isolated installation at v1.1.0 with user config & custom theme
    const appSupportDir = path.join(tmpDir, 'support');
    const appsDir = path.join(tmpDir, 'Applications');
    const launchAgentsDir = path.join(tmpDir, 'LaunchAgents');
    execFileSync('bash', [path.join(REPO_ROOT, 'scripts', 'install.sh'), '--no-launchctl'], {
      env: {
        ...process.env,
        ORCA_PRISM_APP_SUPPORT: appSupportDir,
        ORCA_PRISM_APP_DIR: appsDir,
        ORCA_PRISM_LAUNCH_AGENTS_DIR: launchAgentsDir,
      },
      stdio: 'pipe',
      timeout: 60000,
    });

    const appBundle = path.join(appsDir, 'Orca Prism.app');
    const userConfigPath = path.join(appSupportDir, 'config.json');
    saveConfigPatch({ theme: 'vampire', customUserField: 'keep-me-intact' }, userConfigPath);
    const customThemeFile = path.join(appSupportDir, 'themes', 'my-custom', 'theme.json');
    fs.mkdirSync(path.dirname(customThemeFile), { recursive: true });
    fs.writeFileSync(customThemeFile, JSON.stringify({ id: 'my-custom', name: 'My Custom', mode: 'dark' }), 'utf8');

    // Serve v9.9.9 artifacts over local HTTP
    server = http.createServer((req, res) => {
      const port = server.address().port;
      if (req.url === '/latest.json') {
        const localManifest = {
          ...builtManifest,
          releaseUrl: `http://127.0.0.1:${port}/releases/v9.9.9`,
          assets: {
            macosAppZip: { ...builtManifest.assets.macosAppZip, url: `http://127.0.0.1:${port}/Orca-Prism-macOS-app.zip` },
            runtimeTarball: { ...builtManifest.assets.runtimeTarball, url: `http://127.0.0.1:${port}/orca-prism-runtime.tar.gz` },
            macosDmg: { ...builtManifest.assets.macosDmg, url: `http://127.0.0.1:${port}/Orca-Prism-macOS.dmg` },
          },
        };
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(localManifest));
        return;
      }
      if (req.url === '/Orca-Prism-macOS-app.zip') {
        res.writeHead(200, { 'Content-Length': fs.statSync(zipPath).size });
        fs.createReadStream(zipPath).pipe(res);
        return;
      }
      if (req.url === '/orca-prism-runtime.tar.gz') {
        res.writeHead(200, { 'Content-Length': fs.statSync(tarPath).size });
        fs.createReadStream(tarPath).pipe(res);
        return;
      }
      res.writeHead(404);
      res.end('not found');
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const feedUrl = `http://127.0.0.1:${server.address().port}/latest.json`;

    // CLI version & update --check --json
    const repoVer = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')).version;
    const verOut = JSON.parse(
      execFileSync('node', [path.join(REPO_ROOT, 'bin', 'orca-prism.mjs'), 'version', '--config', userConfigPath, '--json'], {
        encoding: 'utf8',
      })
    );
    assert.equal(verOut.appVersion, repoVer);
    assert.equal(verOut.runtimeVersion, '2.0.0');

    const { stdout: cliChkStdout } = await execFileAsync(
      'node',
      [
        path.join(REPO_ROOT, 'bin', 'orca-prism.mjs'),
        'update',
        '--check',
        '--feed',
        feedUrl,
        '--config',
        userConfigPath,
        '--json',
      ],
      { encoding: 'utf8', timeout: 15000 }
    );
    const cliChk = JSON.parse(cliChkStdout);
    assert.equal(cliChk.ok, true);
    assert.equal(cliChk.hasUpdate, true);
    assert.equal(cliChk.latestVersion, '9.9.9');

    // 1. Test automatic rollback on simulated mid-install failure
    await assert.rejects(
      () =>
        applyUpdate({
          configPath: userConfigPath,
          config: { ...loadConfig(userConfigPath), updateFeedUrl: feedUrl },
          appSupportDir,
          appBundlePaths: [appBundle],
          noRestart: true,
          failHookForTest: (phase) => {
            if (phase === 'after-runtime-swap') {
              throw new Error('simulated mid-swap disk error');
            }
          },
        }),
      /simulated mid-swap disk error.*rolled back/i
    );
    assert.equal(getInstalledAppVersion(appSupportDir), repoVer, 'rollback must restore previous runtime version');
    assert.equal(readUpdateState(appSupportDir).status, 'error');
    assert.match(readUpdateState(appSupportDir).error, /rolled back/i);

    // 2. Perform full E2E update 1.1.0 -> 9.9.9
    const seenStatuses = [];
    const applyRes = await applyUpdate({
      configPath: userConfigPath,
      config: { ...loadConfig(userConfigPath), updateFeedUrl: feedUrl },
      appSupportDir,
      appBundlePaths: [appBundle],
      noRestart: true,
      onProgress: (st) => seenStatuses.push(st.status),
    });

    assert.equal(applyRes.ok, true);
    assert.equal(applyRes.updated, true);
    assert.equal(applyRes.previousVersion, repoVer);
    assert.equal(applyRes.currentVersion, '9.9.9');
    assert.ok(seenStatuses.includes('downloading'));
    assert.ok(seenStatuses.includes('verifying'));
    assert.ok(seenStatuses.includes('installing'));
    assert.ok(seenStatuses.includes('updated'));

    assert.equal(getInstalledAppVersion(appSupportDir), '9.9.9');
    const plistVer = execFileSync(
      'plutil',
      ['-extract', 'CFBundleShortVersionString', 'raw', path.join(appBundle, 'Contents', 'Info.plist')],
      { encoding: 'utf8' }
    ).trim();
    assert.equal(plistVer, '9.9.9');
    execFileSync('codesign', ['--verify', '--deep', '--strict', appBundle], { stdio: 'pipe' });
    const xattrs = execFileSync('xattr', ['-r', appBundle], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    assert.equal(xattrs.includes('com.apple.quarantine'), false, 'updated bundle must have zero quarantine xattr');

    // User config & custom themes 100% preserved
    const cfgAfter = JSON.parse(fs.readFileSync(userConfigPath, 'utf8'));
    assert.equal(cfgAfter.theme, 'vampire');
    assert.equal(cfgAfter.customUserField, 'keep-me-intact');
    assert.equal(JSON.parse(fs.readFileSync(customThemeFile, 'utf8')).id, 'my-custom');
    assert.equal(fs.existsSync(applyRes.backupDir), true);

    const statusOut = JSON.parse(
      execFileSync(
        'node',
        [path.join(REPO_ROOT, 'bin', 'orca-prism.mjs'), 'status', '--config', userConfigPath, '--json'],
        { encoding: 'utf8' }
      )
    );
    assert.equal(statusOut.appVersion, '9.9.9');
    assert.equal(statusOut.update.status, 'updated');
  } finally {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('bundle-builder & runtime expose appVersion, updateState, and Settings Appearance update controls', () => {
  const bundle = buildInjectBundle({}, { appVersion: '1.1.0' });
  assert.doesNotThrow(() => new vm.Script(bundle.script));
  assert.doesNotThrow(() => new vm.Script(buildUpdateStateScript({ status: 'available', latestVersion: '1.2.0', hasUpdate: true })));
  assert.doesNotThrow(() => new vm.Script(buildStatusScript()));
  assert.doesNotThrow(() => new vm.Script(buildRemoveScript()));
  assert.ok(bundle.script.includes('data-orca-prism-update-check'));
  assert.ok(bundle.script.includes('data-orca-prism-update-install'));
  assert.ok(bundle.script.includes('data-orca-prism-update-auto'));
});

test('updater state normalization strips transient ok/manifest keys so failed checks never poison subsequent checks', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orca-prism-upd-state-'));
  try {
    const appSupportDir = path.join(tmpDir, 'support');
    fs.mkdirSync(appSupportDir, { recursive: true });
    fs.writeFileSync(
      path.join(appSupportDir, 'package.json'),
      JSON.stringify({ name: 'orca-prism-suite', version: '1.1.0' }),
      'utf8'
    );

    const feedUrl = 'https://example.invalid/releases/latest.json';
    const offlineFetch = async () => ({
      ok: false,
      status: 404,
      url: feedUrl,
      text: async () => 'Not Found',
    });

    const failResult = await checkForUpdates({
      config: { updateFeedUrl: feedUrl, autoCheckUpdates: true },
      appSupportDir,
      currentVersion: '1.1.0',
      fetchImpl: offlineFetch,
    });
    assert.equal(failResult.ok, false);
    assert.equal(failResult.status, 'error');
    assert.equal(failResult.manifest, null);

    const stateFilePath = path.join(appSupportDir, 'update-state.json');
    const persistedAfterFail = JSON.parse(fs.readFileSync(stateFilePath, 'utf8'));
    assert.equal('ok' in persistedAfterFail, false, 'update-state.json must not persist transient ok key');
    assert.equal('manifest' in persistedAfterFail, false, 'update-state.json must not persist transient manifest key');

    // Even if daemon/caller spreads failResult directly into writeUpdateState(), transient keys must be stripped
    const writtenState = writeUpdateState(appSupportDir, { ...failResult, extraJunk: 'should-not-persist' });
    assert.equal('ok' in writtenState, false);
    assert.equal('manifest' in writtenState, false);
    assert.equal('extraJunk' in writtenState, false);

    const persistedAfterSpread = JSON.parse(fs.readFileSync(stateFilePath, 'utf8'));
    assert.equal('ok' in persistedAfterSpread, false);
    assert.equal('manifest' in persistedAfterSpread, false);
    assert.equal('extraJunk' in persistedAfterSpread, false);

    // Subsequent up-to-date check must return ok: true, status: 'up-to-date', error: null
    const upToDateFetch = async () => ({
      ok: true,
      status: 200,
      url: feedUrl,
      text: async () =>
        JSON.stringify({
          schemaVersion: 1,
          version: '1.1.0',
          tag: 'v1.1.0',
          notes: 'Up to date',
          releaseUrl: 'https://github.com/Fishkiller111/orca-prism-suite/releases/tag/v1.1.0',
          assets: {},
        }),
    });
    const upToDateResult = await checkForUpdates({
      config: { updateFeedUrl: feedUrl, autoCheckUpdates: true },
      appSupportDir,
      currentVersion: '1.1.0',
      fetchImpl: upToDateFetch,
    });
    assert.equal(upToDateResult.ok, true);
    assert.equal(upToDateResult.status, 'up-to-date');
    assert.equal(upToDateResult.hasUpdate, false);
    assert.equal(upToDateResult.error, null);
    assert.equal(upToDateResult.manifest?.version, '1.1.0');

    // Subsequent check finding a newer version must return ok: true, status: 'available', error: null
    const availableFetch = async () => ({
      ok: true,
      status: 200,
      url: feedUrl,
      text: async () =>
        JSON.stringify({
          schemaVersion: 1,
          version: '1.2.0',
          tag: 'v1.2.0',
          notes: 'New release',
          releaseUrl: 'https://github.com/Fishkiller111/orca-prism-suite/releases/tag/v1.2.0',
          assets: {
            macosAppZip: {
              name: 'Orca-Prism-macOS-app.zip',
              url: 'https://github.com/Fishkiller111/orca-prism-suite/releases/download/v1.2.0/Orca-Prism-macOS-app.zip',
              sha256: 'b'.repeat(64),
              size: 1234,
            },
          },
        }),
    });
    const availableResult = await checkForUpdates({
      config: { updateFeedUrl: feedUrl, autoCheckUpdates: true },
      appSupportDir,
      currentVersion: '1.1.0',
      fetchImpl: availableFetch,
    });
    assert.equal(availableResult.ok, true);
    assert.equal(availableResult.status, 'available');
    assert.equal(availableResult.hasUpdate, true);
    assert.equal(availableResult.error, null);
    assert.equal(availableResult.manifest?.version, '1.2.0');

    const persistedAfterSuccess = JSON.parse(fs.readFileSync(stateFilePath, 'utf8'));
    assert.equal('ok' in persistedAfterSuccess, false);
    assert.equal('manifest' in persistedAfterSuccess, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Windows platform paths, DevToolsActivePort discovery, and file:///C:/... CDP target matching', () => {
  const winSupport = getAppSupportDir({
    platform: 'win32',
    env: { APPDATA: 'C:\\Users\\Alice\\AppData\\Roaming' },
    homeDir: 'C:\\Users\\Alice',
  });
  assert.equal(winSupport, 'C:\\Users\\Alice\\AppData\\Roaming\\orca-prism');

  const overrideSupport = getAppSupportDir({
    platform: 'win32',
    env: { ORCA_PRISM_APP_SUPPORT: 'D:\\Custom\\orca-prism', APPDATA: 'C:\\Users\\Alice\\AppData\\Roaming' },
    homeDir: 'C:\\Users\\Alice',
  });
  assert.equal(overrideSupport, 'D:\\Custom\\orca-prism');

  const darwinSupport = getAppSupportDir({
    platform: 'darwin',
    env: {},
    homeDir: '/Users/alice',
  });
  assert.equal(darwinSupport, '/Users/alice/Library/Application Support/orca-prism');

  const linuxSupport = getAppSupportDir({
    platform: 'linux',
    env: { XDG_CONFIG_HOME: '/home/alice/.xdg' },
    homeDir: '/home/alice',
  });
  assert.equal(linuxSupport, '/home/alice/.xdg/orca-prism');

  const cands = getOrcaUserDataCandidates({
    platform: 'win32',
    env: {
      APPDATA: 'C:\\Users\\Alice\\AppData\\Roaming',
      LOCALAPPDATA: 'C:\\Users\\Alice\\AppData\\Local',
    },
    homeDir: 'C:\\Users\\Alice',
  });
  assert.deepEqual(cands, [
    'C:\\Users\\Alice\\AppData\\Roaming\\orca\\DevToolsActivePort',
    'C:\\Users\\Alice\\AppData\\Roaming\\Orca\\DevToolsActivePort',
    'C:\\Users\\Alice\\AppData\\Local\\orca\\DevToolsActivePort',
    'C:\\Users\\Alice\\AppData\\Local\\Orca\\DevToolsActivePort',
  ]);

  // findDefaultPortFile picks the first existing candidate
  const chosenPort = findDefaultPortFile({
    platform: 'win32',
    env: {
      APPDATA: 'C:\\Users\\Alice\\AppData\\Roaming',
      LOCALAPPDATA: 'C:\\Users\\Alice\\AppData\\Local',
    },
    homeDir: 'C:\\Users\\Alice',
    existsSync: (p) => p === 'C:\\Users\\Alice\\AppData\\Local\\Orca\\DevToolsActivePort',
  });
  assert.equal(chosenPort, 'C:\\Users\\Alice\\AppData\\Local\\Orca\\DevToolsActivePort');

  // Windows Electron file:// renderer URLs
  const ws = 'ws://127.0.0.1:9222/devtools/page/WIN1';
  assert.equal(
    isEligibleOrcaTarget({
      type: 'page',
      url: 'file:///C:/Users/Alice/AppData/Local/Programs/Orca/resources/app.asar/out/renderer/index.html',
      webSocketDebuggerUrl: ws,
    }),
    true
  );
  assert.equal(
    isEligibleOrcaTarget({
      type: 'page',
      url: 'file:///C:/Program%20Files/Orca/resources/app/out/renderer/space.html?id=1',
      webSocketDebuggerUrl: ws,
    }),
    true
  );
  assert.equal(
    isEligibleOrcaTarget({
      type: 'page',
      url: 'file:///D:/Apps/Orca/resources/app/out/renderer/popout.html#view',
      webSocketDebuggerUrl: ws,
    }),
    true
  );
  assert.equal(
    isEligibleOrcaTarget({
      type: 'page',
      url: 'file:///C:/Users/Alice/Desktop/index.html',
      webSocketDebuggerUrl: ws,
    }),
    false
  );
  assert.equal(
    isEligibleOrcaTarget({
      type: 'page',
      url: 'chrome-extension://abcdef/out/renderer/index.html',
      webSocketDebuggerUrl: ws,
    }),
    false
  );
});

test('encodePngToIcoBuffer and buildIcoFromPngBuffer produce valid 256x256 .ico binaries and reject oversized raw PNGs', async () => {
  const thumbPath = path.join(REPO_ROOT, 'src', 'themes', 'assets', 'icons', 'obsidian-thumb.png');
  const fullPath = path.join(REPO_ROOT, 'src', 'themes', 'assets', 'icons', 'vampire.png');
  const thumbBuf = fs.readFileSync(thumbPath);
  const fullBuf = fs.readFileSync(fullPath);

  assert.deepEqual(readPngDimensions(thumbBuf).width, 128);
  assert.deepEqual(readPngDimensions(fullBuf).width, 512);

  // Raw >256px PNG must be rejected by encodePngToIcoBuffer
  assert.throws(() => encodePngToIcoBuffer(fullBuf), /exceed ICO maximum 256x256/);

  // 128x128 PNG encodes directly
  const ico128 = encodePngToIcoBuffer(thumbBuf);
  assert.equal(ico128.readUInt16LE(0), 0); // reserved
  assert.equal(ico128.readUInt16LE(2), 1); // type = ICO
  assert.equal(ico128.readUInt16LE(4), 1); // count = 1
  assert.equal(ico128[6], 128);
  assert.equal(ico128[7], 128);
  assert.equal(ico128.readUInt32LE(14), thumbBuf.length);
  assert.equal(ico128.readUInt32LE(18), 22);
  assert.equal(ico128.subarray(22).equals(thumbBuf), true);

  // 512x512 PNG downsamples cleanly to 256x256 (stored as 0,0 in ICONDIRENTRY)
  const ico256 = await buildIcoFromPngBuffer(fullBuf, { srcPath: fullPath });
  assert.equal(ico256.readUInt16LE(0), 0);
  assert.equal(ico256.readUInt16LE(2), 1);
  assert.equal(ico256.readUInt16LE(4), 1);
  assert.equal(ico256[6], 0); // 256 encoded as 0
  assert.equal(ico256[7], 0);
  const embeddedPng = ico256.subarray(22);
  assert.equal(embeddedPng.length, ico256.readUInt32LE(14));
  const dims256 = readPngDimensions(embeddedPng);
  assert.equal(dims256.width, 256);
  assert.equal(dims256.height, 256);
});

test('syncWindowsShortcutIcons is idempotent via .wrapper-icon-state.json and never updates Orca.exe', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orca-prism-win-lnk-'));
  try {
    const iconsDir = path.join(tmpDir, 'icons');
    fs.mkdirSync(iconsDir, { recursive: true });
    const pngPath = path.join(iconsDir, 'obsidian.png');
    fs.copyFileSync(path.join(REPO_ROOT, 'src', 'themes', 'assets', 'icons', 'obsidian.png'), pngPath);

    const lnkPath = path.join(tmpDir, 'Orca Prism.lnk');
    fs.writeFileSync(lnkPath, 'stub-lnk', 'utf8');

    let psCalls = 0;
    const mockExec = async () => {
      psCalls += 1;
      return { stdout: `${lnkPath}\n`, stderr: '' };
    };

    const res1 = await syncWindowsShortcutIcons({
      iconPngPath: pngPath,
      shortcutPaths: [lnkPath],
      appSupportDir: tmpDir,
      execFileImpl: mockExec,
    });
    assert.equal(res1.ok, true);
    assert.equal(res1.updated, true);
    assert.equal(psCalls, 1);
    assert.equal(fs.existsSync(path.join(iconsDir, 'obsidian.ico')), true);

    // Second run with unchanged icon & shortcut list skips PowerShell invocation
    const res2 = await syncWindowsShortcutIcons({
      iconIcoPath: path.join(iconsDir, 'obsidian.ico'),
      shortcutPaths: [lnkPath],
      appSupportDir: tmpDir,
      execFileImpl: mockExec,
    });
    assert.equal(res2.ok, true);
    assert.equal(res2.updated, false);
    assert.equal(res2.skipped, true);
    assert.equal(psCalls, 1);

    const defShortcuts = getDefaultWindowsShortcutPaths({
      env: { USERPROFILE: 'C:\\Users\\Alice', APPDATA: 'C:\\Users\\Alice\\AppData\\Roaming' },
      homeDir: 'C:\\Users\\Alice',
    });
    assert.ok(defShortcuts.includes('C:\\Users\\Alice\\Desktop\\Orca Prism.lnk'));
    assert.ok(defShortcuts.includes('C:\\Users\\Alice\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs\\Orca Prism.lnk'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('parseWindowsRegProxyOutput parses WinINet registry proxy settings and exceptions', () => {
  const disabledReg = `
HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings
    ProxyEnable    REG_DWORD    0x0
    ProxyServer    REG_SZ    127.0.0.1:7890
`;
  assert.equal(parseWindowsRegProxyOutput(disabledReg, 'https://github.com/test'), null);

  const simpleReg = `
HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings
    ProxyEnable    REG_DWORD    0x1
    ProxyServer    REG_SZ    127.0.0.1:7890
    ProxyOverride    REG_SZ    *.local;10.*;<local>
`;
  assert.equal(parseWindowsRegProxyOutput(simpleReg, 'https://github.com/test'), 'http://127.0.0.1:7890');
  assert.equal(parseWindowsRegProxyOutput(simpleReg, 'http://127.0.0.1:8080/latest.json'), null);
  assert.equal(parseWindowsRegProxyOutput(simpleReg, 'https://printer.local/feed'), null);
  assert.equal(parseWindowsRegProxyOutput(simpleReg, 'https://10.0.0.5/feed'), null);
  assert.equal(parseWindowsRegProxyOutput(simpleReg, 'http://intranet/feed'), null);

  const protoMapReg = `
HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings
    ProxyEnable    REG_DWORD    0x1
    ProxyServer    REG_SZ    http=127.0.0.1:8080;https=127.0.0.1:8443;socks=127.0.0.1:1080
`;
  assert.equal(parseWindowsRegProxyOutput(protoMapReg, 'https://github.com/test'), 'http://127.0.0.1:8443');
  assert.equal(parseWindowsRegProxyOutput(protoMapReg, 'http://example.com/test'), 'http://127.0.0.1:8080');

  const socksOnlyReg = `
    ProxyEnable    REG_DWORD    0x1
    ProxyServer    REG_SZ    socks=127.0.0.1:1080
`;
  assert.equal(parseWindowsRegProxyOutput(socksOnlyReg, 'https://github.com/test'), 'socks5h://127.0.0.1:1080');
});

test('dual-platform manifest parsing, asset selection, and merge-release-manifests.mjs output', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orca-prism-merge-'));
  try {
    const files = [
      ['Orca-Prism-macOS.dmg', 'dmg-bytes'],
      ['Orca-Prism-macOS-app.zip', 'mac-zip-bytes'],
      ['orca-prism-runtime.tar.gz', 'tar-bytes'],
      ['Orca-Prism-Windows.zip', 'win-zip-bytes'],
      ['Orca-Prism-Windows-Setup.exe', 'win-exe-bytes'],
    ];
    for (const [name, content] of files) {
      fs.writeFileSync(path.join(tmpDir, name), content, 'utf8');
    }

    const { manifest, sumsText, outManifest, outSums } = writeUnifiedReleaseMetadata({
      version: '1.2.0',
      repo: 'Fishkiller111/orca-prism-suite',
      notes: 'Dual platform release',
      distDir: tmpDir,
      publishedAt: '2026-12-10T00:00:00Z',
    });

    assert.equal(fs.existsSync(outManifest), true);
    assert.equal(fs.existsSync(outSums), true);
    assert.equal(manifest.version, '1.2.0');
    assert.equal(manifest.tag, 'v1.2.0');
    assert.equal(manifest.assets.macosAppZip.name, 'Orca-Prism-macOS-app.zip');
    assert.equal(manifest.assets.windowsZip.name, 'Orca-Prism-Windows.zip');
    assert.equal(manifest.assets.windowsInstaller.name, 'Orca-Prism-Windows-Setup.exe');
    assert.ok(sumsText.includes('Orca-Prism-Windows-Setup.exe'));
    assert.ok(sumsText.includes('Orca-Prism-macOS.dmg'));

    const parsedJsonManifest = parseManifestPayload(manifest);
    assert.equal(selectPreferredAsset(parsedJsonManifest, 'darwin').name, 'Orca-Prism-macOS-app.zip');
    assert.equal(selectPreferredAsset(parsedJsonManifest, 'win32').name, 'Orca-Prism-Windows.zip');
    assert.equal(selectPreferredAsset(parsedJsonManifest, 'linux').name, 'orca-prism-runtime.tar.gz');

    // GitHub Releases API fallback must not misclassify Windows zip as macOS zip even when listed first
    const apiPayload = {
      tag_name: 'v1.2.0',
      body: 'API release',
      html_url: 'https://github.com/Fishkiller111/orca-prism-suite/releases/tag/v1.2.0',
      assets: [
        {
          name: 'Orca-Prism-Windows.zip',
          browser_download_url: 'https://github.com/Fishkiller111/orca-prism-suite/releases/download/v1.2.0/Orca-Prism-Windows.zip',
          size: 13,
        },
        {
          name: 'Orca-Prism-Windows-Setup.exe',
          browser_download_url: 'https://github.com/Fishkiller111/orca-prism-suite/releases/download/v1.2.0/Orca-Prism-Windows-Setup.exe',
          size: 13,
        },
        {
          name: 'Orca-Prism-macOS-app.zip',
          browser_download_url: 'https://github.com/Fishkiller111/orca-prism-suite/releases/download/v1.2.0/Orca-Prism-macOS-app.zip',
          size: 13,
        },
      ],
    };
    const parsedApi = parseManifestPayload(apiPayload);
    assert.equal(parsedApi.assets.windowsZip.name, 'Orca-Prism-Windows.zip');
    assert.equal(parsedApi.assets.windowsInstaller.name, 'Orca-Prism-Windows-Setup.exe');
    assert.equal(parsedApi.assets.macosAppZip.name, 'Orca-Prism-macOS-app.zip');

    // windows-manifest.json mismatch must throw
    fs.writeFileSync(
      path.join(tmpDir, 'windows-manifest.json'),
      JSON.stringify({ assets: { windowsZip: { sha256: 'f'.repeat(64) } } }),
      'utf8'
    );
    assert.throws(() => buildUnifiedManifest({ version: '1.2.0', distDir: tmpDir }), /SHA-256 mismatch/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('win-launcher discovers Orca.exe, resolves ELECTRON_RUN_AS_NODE=1 fallback, and preserves user data on sync', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orca-prism-win-launch-'));
  try {
    // 1. Orca.exe discovery precedence: env, config.orcaExePath, Squirrel app-*, registry Uninstall
    const regOut = `
HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Orca
    DisplayName    REG_SZ    Orca
    InstallLocation    REG_SZ    "C:\\Custom\\OrcaApp"
`;
    assert.deepEqual(parseUninstallRegistryForOrca(regOut), ['C:\\Custom\\OrcaApp\\Orca.exe']);

    const sqExe = discoverOrcaExe({
      platform: 'win32',
      env: { LOCALAPPDATA: 'C:\\Users\\Alice\\AppData\\Local' },
      existsSync: (p) => p === 'C:\\Users\\Alice\\AppData\\Local\\Orca' || p === 'C:\\Users\\Alice\\AppData\\Local\\Orca\\app-1.4.299\\Orca.exe',
      readdirSync: () => [
        { name: 'app-1.4.100', isDirectory: () => true },
        { name: 'app-1.4.299', isDirectory: () => true },
      ],
    });
    assert.equal(sqExe, 'C:\\Users\\Alice\\AppData\\Local\\Orca\\app-1.4.299\\Orca.exe');

    const cfgExe = discoverOrcaExe({
      platform: 'win32',
      config: { orcaExePath: 'D:\\Portable\\Orca\\Orca.exe' },
      env: {},
      existsSync: (p) => p === 'D:\\Portable\\Orca\\Orca.exe',
    });
    assert.equal(cfgExe, 'D:\\Portable\\Orca\\Orca.exe');

    const regExe = discoverOrcaExe({
      platform: 'win32',
      env: {},
      existsSync: (p) => p === 'C:\\Custom\\OrcaApp\\Orca.exe',
      regQuery: () => regOut,
    });
    assert.equal(regExe, 'C:\\Custom\\OrcaApp\\Orca.exe');

    // 2. Zero-Node ELECTRON_RUN_AS_NODE=1 fallback
    const fallbackRt = resolveWindowsNodeRuntime({
      orcaExePath: 'C:\\Custom\\OrcaApp\\Orca.exe',
      env: {},
      existsSync: (p) => p === 'C:\\Custom\\OrcaApp\\Orca.exe',
      whichNode: () => [],
      checkRuntime: (bin, useElectron) => bin === 'C:\\Custom\\OrcaApp\\Orca.exe' && useElectron === true,
    });
    assert.deepEqual(fallbackRt, {
      command: 'C:\\Custom\\OrcaApp\\Orca.exe',
      envPatch: { ELECTRON_RUN_AS_NODE: '1' },
      usingElectronFallback: true,
    });

    // 3. syncEmbeddedRuntimeWin cold-boot & version bump preserving config.json & themes/
    const embeddedRt = path.join(tmpDir, 'embedded-runtime');
    const appSupport = path.join(tmpDir, 'AppData', 'orca-prism');
    fs.mkdirSync(embeddedRt, { recursive: true });
    for (const rel of ['bin', 'src', 'vendor', 'package.json', 'LICENSE', 'NOTICE']) {
      fs.cpSync(path.join(REPO_ROOT, rel), path.join(embeddedRt, rel), { recursive: true });
    }
    fs.writeFileSync(path.join(embeddedRt, 'VERSION'), '1.2.0+abc123\n', 'utf8');

    const sync1 = syncEmbeddedRuntimeWin({ embeddedRuntimeDir: embeddedRt, appSupportDir: appSupport });
    assert.equal(sync1.synced, true);
    assert.equal(fs.existsSync(path.join(appSupport, 'config.json')), true);
    assert.equal(fs.existsSync(path.join(appSupport, 'icons', 'current.ico')), true);
    assert.equal(fs.readFileSync(path.join(appSupport, '.runtime-version'), 'utf8').trim(), '1.2.0+abc123');

    // Customize config & user theme, bump VERSION, re-sync
    saveConfigPatch({ theme: 'vampire', customFlag: 'keep-win' }, path.join(appSupport, 'config.json'));
    const customTheme = path.join(appSupport, 'themes', 'my-win-theme.json');
    fs.writeFileSync(customTheme, JSON.stringify({ id: 'my-win-theme', mode: 'dark' }), 'utf8');
    fs.writeFileSync(path.join(embeddedRt, 'VERSION'), '1.2.1+def456\n', 'utf8');

    const sync2 = syncEmbeddedRuntimeWin({ embeddedRuntimeDir: embeddedRt, appSupportDir: appSupport });
    assert.equal(sync2.synced, true);
    assert.equal(fs.readFileSync(path.join(appSupport, '.runtime-version'), 'utf8').trim(), '1.2.1+def456');
    const cfgAfter = JSON.parse(fs.readFileSync(path.join(appSupport, 'config.json'), 'utf8'));
    assert.equal(cfgAfter.theme, 'vampire');
    assert.equal(cfgAfter.customFlag, 'keep-win');
    assert.equal(fs.existsSync(customTheme), true);

    const winDir = path.join(tmpDir, 'WinApp');
    fs.mkdirSync(winDir, { recursive: true });
    fs.writeFileSync(path.join(winDir, 'OrcaPrism.exe'), 'stub', 'utf8');
    assert.equal(buildWindowsAutostartCommand({ appDir: winDir, appSupportDir: appSupport, runtimeCommand: 'node.exe' }), `"${path.join(winDir, 'OrcaPrism.exe')}" --daemon-only`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Windows end-to-end HTTP auto-update, config/themes preservation, and rollback', { skip: process.platform !== 'win32' }, async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orca-prism-win-e2e-'));
  let server = null;
  try {
    const appSupportDir = path.join(tmpDir, 'AppData', 'orca-prism');
    const winInstallDir = path.join(tmpDir, 'LocalAppData', 'Orca Prism');
    const stageZipRoot = path.join(tmpDir, 'zip-stage', 'Orca-Prism-Windows');
    fs.mkdirSync(path.join(stageZipRoot, 'runtime'), { recursive: true });
    fs.mkdirSync(appSupportDir, { recursive: true });
    fs.mkdirSync(winInstallDir, { recursive: true });

    const repoVer = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')).version;

    // Install initial repo version state
    for (const rel of ['bin', 'src', 'vendor', 'package.json', 'LICENSE', 'NOTICE']) {
      fs.cpSync(path.join(REPO_ROOT, rel), path.join(appSupportDir, rel), { recursive: true });
      fs.cpSync(path.join(REPO_ROOT, rel), path.join(stageZipRoot, 'runtime', rel), { recursive: true });
    }
    fs.writeFileSync(path.join(winInstallDir, 'OrcaPrism.exe'), `v${repoVer}-exe`, 'utf8');
    fs.writeFileSync(path.join(appSupportDir, '.runtime-version'), `${repoVer}\n`, 'utf8');
    const userConfigPath = path.join(appSupportDir, 'config.json');
    saveConfigPatch({ theme: 'vampire', customUserField: 'win-keep-me' }, userConfigPath);
    const customThemeFile = path.join(appSupportDir, 'themes', 'win-custom', 'theme.json');
    fs.mkdirSync(path.dirname(customThemeFile), { recursive: true });
    fs.writeFileSync(customThemeFile, JSON.stringify({ id: 'win-custom', name: 'Win Custom', mode: 'dark' }), 'utf8');

    // Prepare v9.9.9 Windows zip payload
    const pkg999 = JSON.parse(fs.readFileSync(path.join(stageZipRoot, 'runtime', 'package.json'), 'utf8'));
    pkg999.version = '9.9.9';
    fs.writeFileSync(path.join(stageZipRoot, 'runtime', 'package.json'), JSON.stringify(pkg999, null, 2) + '\n', 'utf8');
    fs.writeFileSync(path.join(stageZipRoot, 'runtime', 'VERSION'), '9.9.9+win999\n', 'utf8');
    fs.writeFileSync(path.join(stageZipRoot, 'OrcaPrism.exe'), 'v9.9.9-exe', 'utf8');

    const winZipPath = path.join(tmpDir, 'Orca-Prism-Windows.zip');
    const psBuildZip = `
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
function Add-DirToZip {
  param($Zip, [string]$DirPath, [string]$Prefix)
  foreach ($item in (Get-ChildItem -LiteralPath $DirPath -Force | Sort-Object Name)) {
    $entry = if ($Prefix) { "$Prefix/$($item.Name)" } else { $item.Name }
    if ($item.PSIsContainer) {
      Add-DirToZip -Zip $Zip -DirPath $item.FullName -Prefix $entry
    } else {
      [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($Zip, $item.FullName, $entry, [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
    }
  }
}
$src = '${stageZipRoot.replace(/'/g, "''")}'
$dst = '${winZipPath.replace(/'/g, "''")}'
$z = [System.IO.Compression.ZipFile]::Open($dst, [System.IO.Compression.ZipArchiveMode]::Create)
try {
  Add-DirToZip -Zip $z -DirPath $src -Prefix 'Orca-Prism-Windows'
} finally {
  $z.Dispose()
}
`.trim();
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psBuildZip], {
      stdio: 'pipe',
    });
    const zipEntriesOut = execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `Add-Type -AssemblyName System.IO.Compression.FileSystem; $z = [System.IO.Compression.ZipFile]::OpenRead('${winZipPath.replace(/'/g, "''")}'); try { $z.Entries | ForEach-Object { $_.FullName } } finally { $z.Dispose() }`,
      ],
      { encoding: 'utf8' }
    );
    const zipEntries = zipEntriesOut.split(/\r?\n/).filter(Boolean);
    assert.ok(zipEntries.includes('Orca-Prism-Windows/OrcaPrism.exe'));
    assert.ok(zipEntries.includes('Orca-Prism-Windows/runtime/bin/orca-prism.mjs'));
    const zipSha = crypto.createHash('sha256').update(fs.readFileSync(winZipPath)).digest('hex');

    server = http.createServer((req, res) => {
      const port = server.address().port;
      if (req.url === '/latest.json') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            schemaVersion: 1,
            version: '9.9.9',
            tag: 'v9.9.9',
            notes: 'Windows E2E v9.9.9',
            releaseUrl: `http://127.0.0.1:${port}/releases/v9.9.9`,
            assets: {
              windowsZip: {
                name: 'Orca-Prism-Windows.zip',
                url: `http://127.0.0.1:${port}/Orca-Prism-Windows.zip`,
                sha256: zipSha,
                size: fs.statSync(winZipPath).size,
              },
            },
          })
        );
        return;
      }
      if (req.url === '/Orca-Prism-Windows.zip') {
        res.writeHead(200, { 'Content-Length': fs.statSync(winZipPath).size });
        fs.createReadStream(winZipPath).pipe(res);
        return;
      }
      res.writeHead(404);
      res.end('not found');
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const feedUrl = `http://127.0.0.1:${server.address().port}/latest.json`;

    // Verify host Orca.exe directory refusal
    const hostOrcaDir = path.join(tmpDir, 'HostOrca');
    fs.mkdirSync(hostOrcaDir, { recursive: true });
    fs.writeFileSync(path.join(hostOrcaDir, 'Orca.exe'), 'host', 'utf8');
    assert.throws(() => resolveTargetWindowsAppDirs([hostOrcaDir]), /Refusing to modify host Orca\.exe/);

    // 1. Automatic rollback on simulated mid-swap failure
    await assert.rejects(
      () =>
        applyUpdate({
          configPath: userConfigPath,
          config: { ...loadConfig(userConfigPath), updateFeedUrl: feedUrl },
          appSupportDir,
          winAppDirs: [winInstallDir],
          noRestart: true,
          failHookForTest: (phase) => {
            if (phase === 'after-runtime-swap') {
              throw new Error('simulated windows mid-swap error');
            }
          },
        }),
      /simulated windows mid-swap error.*rolled back/i
    );
    assert.equal(getInstalledAppVersion(appSupportDir), repoVer);
    assert.equal(fs.readFileSync(path.join(winInstallDir, 'OrcaPrism.exe'), 'utf8'), `v${repoVer}-exe`);

    // 2. Full E2E Windows HTTP upgrade repoVer -> 9.9.9
    const applyRes = await applyUpdate({
      configPath: userConfigPath,
      config: { ...loadConfig(userConfigPath), updateFeedUrl: feedUrl },
      appSupportDir,
      winAppDirs: [winInstallDir],
      noRestart: true,
    });
    assert.equal(applyRes.ok, true);
    assert.equal(applyRes.updated, true);
    assert.equal(applyRes.currentVersion, '9.9.9');
    assert.equal(getInstalledAppVersion(appSupportDir), '9.9.9');
    assert.equal(fs.readFileSync(path.join(winInstallDir, 'OrcaPrism.exe'), 'utf8'), 'v9.9.9-exe');
    const cfgAfter = JSON.parse(fs.readFileSync(userConfigPath, 'utf8'));
    assert.equal(cfgAfter.theme, 'vampire');
    assert.equal(cfgAfter.customUserField, 'win-keep-me');
    assert.equal(JSON.parse(fs.readFileSync(customThemeFile, 'utf8')).id, 'win-custom');
  } finally {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('detectExtractedWindowsAppLayout handles flat root, single subfolder, and nested subfolder', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orca-prism-win-layout-'));
  try {
    const makeLayout = (baseDir) => {
      fs.mkdirSync(path.join(baseDir, 'runtime', 'bin'), { recursive: true });
      fs.mkdirSync(path.join(baseDir, 'runtime', 'src'), { recursive: true });
      fs.writeFileSync(path.join(baseDir, 'OrcaPrism.exe'), 'exe', 'utf8');
      fs.writeFileSync(path.join(baseDir, 'runtime', 'bin', 'orca-prism.mjs'), '', 'utf8');
      fs.writeFileSync(path.join(baseDir, 'runtime', 'src', 'daemon.mjs'), '', 'utf8');
      fs.writeFileSync(path.join(baseDir, 'runtime', 'package.json'), '{}', 'utf8');
    };

    const flatDir = path.join(tmpDir, 'flat');
    makeLayout(flatDir);
    const flatRes = detectExtractedWindowsAppLayout(flatDir);
    assert.equal(flatRes?.extractedWinAppDir, flatDir);
    assert.equal(flatRes?.runtimeDir, path.join(flatDir, 'runtime'));

    const subRoot = path.join(tmpDir, 'sub');
    makeLayout(path.join(subRoot, 'Orca-Prism-Windows'));
    const subRes = detectExtractedWindowsAppLayout(subRoot);
    assert.equal(subRes?.extractedWinAppDir, path.join(subRoot, 'Orca-Prism-Windows'));
    assert.equal(subRes?.runtimeDir, path.join(subRoot, 'Orca-Prism-Windows', 'runtime'));

    const nestedRoot = path.join(tmpDir, 'nested');
    makeLayout(path.join(nestedRoot, 'outer', 'Orca-Prism-Windows'));
    const nestedRes = detectExtractedWindowsAppLayout(nestedRoot);
    assert.equal(nestedRes?.extractedWinAppDir, path.join(nestedRoot, 'outer', 'Orca-Prism-Windows'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('cold-launch config defaults, clamping, bundle wiring, and remove script cleanup', () => {
  assert.equal(DEFAULT_CONFIG.autoBridgeColdLaunch, true);
  assert.equal(DEFAULT_CONFIG.coldLaunchWindowSeconds, 15);

  assert.equal(normalizeColdLaunchWindowSeconds(undefined), 15);
  assert.equal(normalizeColdLaunchWindowSeconds(null), 15);
  assert.equal(normalizeColdLaunchWindowSeconds(''), 15);
  assert.equal(normalizeColdLaunchWindowSeconds(1), 3);
  assert.equal(normalizeColdLaunchWindowSeconds(120), 60);
  assert.equal(normalizeColdLaunchWindowSeconds(18.6), 19);

  const mergedOff = mergeConfig({ autoBridgeColdLaunch: false, coldLaunchWindowSeconds: 45, theme: 'ember' });
  assert.equal(mergedOff.autoBridgeColdLaunch, false);
  assert.equal(mergedOff.coldLaunchWindowSeconds, 45);
  assert.equal(mergedOff.theme, 'ember');

  const bundle = buildInjectBundle({ autoBridgeColdLaunch: true });
  assert.doesNotThrow(() => new vm.Script(bundle.script));
  assert.ok(bundle.script.includes('data-orca-prism-auto-bridge'));
  assert.ok(bundle.script.includes('setAutoBridgeColdLaunch'));
  assert.ok(bundle.script.includes('cold-launch-set'));

  const removeScript = buildRemoveScript();
  assert.doesNotThrow(() => new vm.Script(removeScript));
  assert.ok(removeScript.includes('data-orca-prism-auto-bridge'));
});

test('parseMacPsOutput distinguishes main Orca.app from helpers, sidecars, Prism wrapper, and daemon', () => {
  assert.equal(parseMacElapsedTime('00:03'), 3);
  assert.equal(parseMacElapsedTime('02:00'), 120);
  assert.equal(parseMacElapsedTime('01:02:03'), 3723);
  assert.equal(parseMacElapsedTime('2-00:00:05'), 2 * 86400 + 5);
  assert.equal(parseMacElapsedTime('15'), 15);

  const psOut = [
    '  101 00:03 /Applications/Orca.app/Contents/MacOS/Orca',
    '  102 00:45 /Users/alice/Applications/Orca.app/Contents/MacOS/Orca --remote-debugging-port=0',
    '  103 00:02 /Applications/Orca.app/Contents/Frameworks/Orca Helper.app/Contents/MacOS/Orca Helper --type=renderer --lang=en-US',
    '  104 00:02 /Applications/Orca.app/Contents/Frameworks/Orca Helper (GPU).app/Contents/MacOS/Orca Helper (GPU) --type=gpu-process',
    '  105 00:02 /Applications/Orca.app/Contents/Resources/Orca Agents',
    '  106 00:02 /Applications/Orca.app/Contents/MacOS/orca-sidecar --port 4444',
    '  107 00:02 /Applications/Orca.app/Contents/MacOS/Orca Menu Bar',
    '  108 00:02 /Applications/Orca.app/Contents/MacOS/chrome_crashpad_handler --database=/tmp',
    '  109 00:01 /Applications/Orca Prism.app/Contents/MacOS/launch',
    '  110 00:01 /Applications/Orca.app/Contents/MacOS/Orca /Users/alice/Library/Application Support/orca-prism/bin/orca-prism.mjs watch',
    '  111 00:01 /Applications/Orca.app/Contents/MacOS/Orca --type=utility --utility-sub-type=network.mojom.NetworkService',
  ].join('\n');

  const parsed = parseMacPsOutput(psOut);
  assert.equal(parsed.length, 11);

  const byPid = new Map(parsed.map((p) => [p.pid, p]));
  assert.equal(byPid.get(101).isMainOrca, true);
  assert.equal(byPid.get(101).hasRemoteDebugPort, false);
  assert.equal(byPid.get(101).elapsedSeconds, 3);
  assert.equal(byPid.get(101).appBundlePath, '/Applications/Orca.app');

  assert.equal(byPid.get(102).isMainOrca, true);
  assert.equal(byPid.get(102).hasRemoteDebugPort, true);
  assert.equal(byPid.get(102).elapsedSeconds, 45);
  assert.equal(byPid.get(102).appBundlePath, '/Users/alice/Applications/Orca.app');

  for (const excludedPid of [103, 104, 105, 106, 107, 108, 109, 110, 111]) {
    assert.equal(byPid.get(excludedPid).isMainOrca, false, `PID ${excludedPid} must not be classified as main Orca`);
  }
});

test('parseWinProcessListJson handles single/array JSON, CreationDate formats, and excludes helpers/daemon', () => {
  const nowMs = Date.UTC(2026, 11, 10, 1, 0, 0);
  assert.equal(parseWinCreationDate(`/Date(${nowMs - 4000})/`), nowMs - 4000);
  assert.equal(parseWinCreationDate(`/Date(${nowMs - 120000}+0800)/`), nowMs - 120000);
  assert.equal(parseWinCreationDate(new Date(nowMs - 5000).toISOString()), nowMs - 5000);

  assert.deepEqual(parseWinProcessListJson('', nowMs), []);
  assert.deepEqual(parseWinProcessListJson('null', nowMs), []);

  // Single JSON object (PowerShell ConvertTo-Json omits array brackets when count == 1)
  const singleJson = JSON.stringify({
    ProcessId: 2001,
    ExecutablePath: 'C:\\Users\\Alice\\AppData\\Local\\Programs\\Orca\\Orca.exe',
    CommandLine: '"C:\\Users\\Alice\\AppData\\Local\\Programs\\Orca\\Orca.exe"',
    CreationDate: `/Date(${nowMs - 3000})/`,
  });
  const singleParsed = parseWinProcessListJson(singleJson, nowMs, { ownPid: 99991, ownPpid: 99992 });
  assert.equal(singleParsed.length, 1);
  assert.equal(singleParsed[0].pid, 2001);
  assert.equal(singleParsed[0].isMainOrca, true);
  assert.equal(singleParsed[0].hasRemoteDebugPort, false);
  assert.equal(singleParsed[0].elapsedSeconds, 3);

  // Array JSON with bridged main, renderer/gpu helpers, ELECTRON_RUN_AS_NODE daemon, win-launch, and ownPid
  const arrayJson = JSON.stringify([
    {
      ProcessId: 2002,
      ExecutablePath: 'C:\\Users\\Alice\\AppData\\Local\\Programs\\Orca\\Orca.exe',
      CommandLine: '"C:\\Users\\Alice\\AppData\\Local\\Programs\\Orca\\Orca.exe" --remote-debugging-port=0',
      CreationDate: new Date(nowMs - 80000).toISOString(),
    },
    {
      ProcessId: 2003,
      ExecutablePath: 'C:\\Users\\Alice\\AppData\\Local\\Programs\\Orca\\Orca.exe',
      CommandLine: '"C:\\Users\\Alice\\AppData\\Local\\Programs\\Orca\\Orca.exe" --type=renderer --lang=en-US',
      CreationDate: `/Date(${nowMs - 2000})/`,
    },
    {
      ProcessId: 2004,
      ExecutablePath: 'C:\\Users\\Alice\\AppData\\Local\\Programs\\Orca\\Orca.exe',
      CommandLine: '"C:\\Users\\Alice\\AppData\\Local\\Programs\\Orca\\Orca.exe" --type=gpu-process',
      CreationDate: `/Date(${nowMs - 2000})/`,
    },
    {
      ProcessId: 2005,
      ExecutablePath: 'C:\\Users\\Alice\\AppData\\Local\\Programs\\Orca\\Orca.exe',
      CommandLine: '"C:\\Users\\Alice\\AppData\\Local\\Programs\\Orca\\Orca.exe" "C:\\Users\\Alice\\AppData\\Roaming\\orca-prism\\bin\\orca-prism.mjs" watch',
      CreationDate: `/Date(${nowMs - 2000})/`,
    },
    {
      ProcessId: 2006,
      ExecutablePath: 'C:\\Users\\Alice\\AppData\\Local\\Programs\\Orca\\Orca.exe',
      CommandLine: '"C:\\Users\\Alice\\AppData\\Local\\Programs\\Orca\\Orca.exe" win-launch',
      CreationDate: `/Date(${nowMs - 2000})/`,
    },
    {
      ProcessId: 2007,
      ExecutablePath: 'C:\\Users\\Alice\\AppData\\Local\\Orca Prism\\OrcaPrism.exe',
      CommandLine: '"C:\\Users\\Alice\\AppData\\Local\\Orca Prism\\OrcaPrism.exe" --daemon-only',
      CreationDate: `/Date(${nowMs - 2000})/`,
    },
    {
      ProcessId: 99991,
      ExecutablePath: 'C:\\Users\\Alice\\AppData\\Local\\Programs\\Orca\\Orca.exe',
      CommandLine: '"C:\\Users\\Alice\\AppData\\Local\\Programs\\Orca\\Orca.exe"',
      CreationDate: `/Date(${nowMs - 1000})/`,
    },
  ]);

  const multi = parseWinProcessListJson(arrayJson, nowMs, { ownPid: 99991, ownPpid: 99992 });
  const byPid = new Map(multi.map((p) => [p.pid, p]));
  assert.equal(byPid.get(2002).isMainOrca, true);
  assert.equal(byPid.get(2002).hasRemoteDebugPort, true);
  assert.equal(byPid.get(2002).elapsedSeconds, 80);

  for (const excludedPid of [2003, 2004, 2005, 2006, 2007, 99991]) {
    assert.equal(byPid.get(excludedPid).isMainOrca, false, `Windows PID ${excludedPid} must be excluded`);
  }
});

test('createColdLaunchGuard relaunches cold unbridged Orca, skips long-running/bridged sessions, and enforces backoff & circuit-breaker', async () => {
  // 1. Cold unbridged Orca (elapsedSeconds: 3) -> gentle quit -> launches bridged Orca
  {
    let clock = 100_000;
    const quitCalls = [];
    const launchCalls = [];
    const logs = [];
    const guard = createColdLaunchGuard({
      platform: 'darwin',
      logger: { info: (m) => logs.push(m), warn: (m) => logs.push(m) },
      listProcesses: async () =>
        parseMacPsOutput('301 00:03 /Applications/Orca.app/Contents/MacOS/Orca'),
      requestGentleQuit: async (proc) => {
        quitCalls.push(proc.pid);
        return true;
      },
      launchBridgedOrca: async (proc) => {
        launchCalls.push(proc.appBundlePath);
      },
      nowFn: () => clock,
      checkIntervalMs: 1500,
      cooldownMs: 20000,
    });

    const r1 = await guard.tick({ enabled: true, hasActiveCdp: false, isUpdating: false, windowSeconds: 15 });
    assert.equal(r1.action, 'relaunched');
    assert.equal(r1.pid, 301);
    assert.deepEqual(quitCalls, [301]);
    assert.deepEqual(launchCalls, ['/Applications/Orca.app']);
    assert.equal(guard.getState().relaunchCount, 1);

    // Immediate next tick within 20s cooldown must be noop without re-probing
    clock += 2000;
    const r2 = await guard.tick({ enabled: true, hasActiveCdp: false, isUpdating: false, windowSeconds: 15 });
    assert.equal(r2.action, 'noop');
    assert.equal(r2.reason, 'cooldown');
  }

  // 2. Long-running unbridged Orca (elapsedSeconds: 120 > 15) -> NEVER touched, logged once per PID
  {
    let clock = 200_000;
    let quitCalled = false;
    let launchCalled = false;
    const logs = [];
    const guard = createColdLaunchGuard({
      platform: 'darwin',
      logger: { info: (m) => logs.push(m), warn: (m) => logs.push(m) },
      listProcesses: async () =>
        parseMacPsOutput('401 02:00 /Applications/Orca.app/Contents/MacOS/Orca'),
      requestGentleQuit: async () => {
        quitCalled = true;
        return true;
      },
      launchBridgedOrca: async () => {
        launchCalled = true;
      },
      nowFn: () => clock,
      checkIntervalMs: 1000,
    });

    const r1 = await guard.tick({ enabled: true, hasActiveCdp: false, isUpdating: false, windowSeconds: 15 });
    assert.equal(r1.action, 'noop');
    assert.equal(r1.reason, 'long-running-only');
    assert.equal(quitCalled, false);
    assert.equal(launchCalled, false);
    assert.equal(logs.filter((l) => l.includes('401')).length, 1);

    clock += 2000;
    const r2 = await guard.tick({ enabled: true, hasActiveCdp: false, isUpdating: false, windowSeconds: 15 });
    assert.equal(r2.action, 'noop');
    assert.equal(logs.filter((l) => l.includes('401')).length, 1, 'long-running skip must log once per PID');
  }

  // 3. Already bridged Orca (--remote-debugging-port=0) -> NEVER touched, resets cooldown & failure count
  {
    let clock = 300_000;
    let quitCalled = false;
    let mode = 'fail';
    const guard = createColdLaunchGuard({
      platform: 'darwin',
      listProcesses: async () => {
        if (mode === 'fail') {
          return parseMacPsOutput('501 00:02 /Applications/Orca.app/Contents/MacOS/Orca');
        }
        return parseMacPsOutput(
          '502 00:04 /Applications/Orca.app/Contents/MacOS/Orca --remote-debugging-port=0\n503 00:02 /Applications/Orca.app/Contents/MacOS/Orca'
        );
      },
      requestGentleQuit: async () => {
        quitCalled = true;
        return false; // Refuse gentle quit -> enters failure cooldown
      },
      launchBridgedOrca: async () => {},
      nowFn: () => clock,
      checkIntervalMs: 1000,
      cooldownMs: 20000,
    });

    const rFail = await guard.tick({ enabled: true, hasActiveCdp: false, isUpdating: false, windowSeconds: 15 });
    assert.equal(rFail.action, 'quit-aborted');
    assert.equal(guard.getState().consecutiveFailures, 1);
    assert.ok(guard.getState().cooldownUntil > clock);

    // Observing bridged Orca resets failure count & cooldown once cooldown elapses or via hasActiveCdp
    mode = 'bridged';
    quitCalled = false;
    clock += 25000;
    const rBridged = await guard.tick({ enabled: true, hasActiveCdp: false, isUpdating: false, windowSeconds: 15 });
    assert.equal(rBridged.action, 'noop');
    assert.equal(rBridged.reason, 'bridged-present');
    assert.equal(quitCalled, false);
    assert.equal(guard.getState().consecutiveFailures, 0);
    assert.equal(guard.getState().cooldownUntil, null);
  }

  // 4. Gentle quit timeout aborts WITHOUT force-kill, triggers exponential backoff (20s -> 60s -> 300s) & circuit-breaker cap
  {
    let clock = 400_000;
    let pidCounter = 600;
    let launchCount = 0;
    const guard = createColdLaunchGuard({
      platform: 'win32',
      listProcesses: async () => {
        pidCounter += 1;
        return [
          {
            pid: pidCounter,
            elapsedSeconds: 4,
            command: '"C:\\Orca\\Orca.exe"',
            executablePath: 'C:\\Orca\\Orca.exe',
            isMainOrca: true,
            hasRemoteDebugPort: false,
            appBundlePath: null,
          },
        ];
      },
      requestGentleQuit: async () => false, // Refuses gentle quit
      launchBridgedOrca: async () => {
        launchCount += 1;
      },
      nowFn: () => clock,
      checkIntervalMs: 0,
      cooldownMs: 20000,
      maxConsecutiveFailures: 3, // Exercise all 3 backoff steps: 20s -> 60s -> 300s
    });

    const f1 = await guard.tick({ enabled: true, hasActiveCdp: false, isUpdating: false, windowSeconds: 15 });
    assert.equal(f1.action, 'quit-aborted');
    assert.equal(guard.getState().cooldownUntil, clock + 20_000);
    assert.equal(launchCount, 0);

    clock += 20_000;
    const f2 = await guard.tick({ enabled: true, hasActiveCdp: false, isUpdating: false, windowSeconds: 15 });
    assert.equal(f2.action, 'quit-aborted');
    assert.equal(guard.getState().cooldownUntil, clock + 60_000);

    clock += 60_000;
    const f3 = await guard.tick({ enabled: true, hasActiveCdp: false, isUpdating: false, windowSeconds: 15 });
    assert.equal(f3.action, 'quit-aborted');
    assert.equal(guard.getState().cooldownUntil, clock + 300_000);
    assert.equal(guard.getState().halted, true);

    clock += 400_000;
    const f4 = await guard.tick({ enabled: true, hasActiveCdp: false, isUpdating: false, windowSeconds: 15 });
    assert.equal(f4.action, 'noop');
    assert.equal(f4.reason, 'circuit-open');

    // Default maxConsecutiveFailures=2 hard-caps after 2 failures and resets on hasActiveCdp: true
    let defaultPid = 700;
    const defaultGuard = createColdLaunchGuard({
      platform: 'darwin',
      listProcesses: async () => {
        defaultPid += 1;
        return parseMacPsOutput(`${defaultPid} 00:02 /Applications/Orca.app/Contents/MacOS/Orca`);
      },
      requestGentleQuit: async () => false,
      launchBridgedOrca: async () => {},
      nowFn: () => clock,
      checkIntervalMs: 0,
      cooldownMs: 20000,
    });
    await defaultGuard.tick({ enabled: true });
    assert.equal(defaultGuard.getState().halted, false);
    clock += 20_000;
    await defaultGuard.tick({ enabled: true });
    assert.equal(defaultGuard.getState().consecutiveFailures, 2);
    assert.equal(defaultGuard.getState().halted, true);
    clock += 100_000;
    const capped = await defaultGuard.tick({ enabled: true });
    assert.equal(capped.reason, 'circuit-open');

    // Active CDP resets circuit-breaker & cooldown immediately
    const resetRes = await defaultGuard.tick({ enabled: true, hasActiveCdp: true });
    assert.equal(resetRes.reason, 'cdp-active');
    assert.equal(defaultGuard.getState().halted, false);
    assert.equal(defaultGuard.getState().consecutiveFailures, 0);
    assert.equal(defaultGuard.getState().cooldownUntil, null);
  }

  // 5. enabled=false, isUpdating=true, hasActiveCdp=true -> strictly noop without scanning processes
  {
    let listCalls = 0;
    const guard = createColdLaunchGuard({
      platform: 'darwin',
      listProcesses: async () => {
        listCalls += 1;
        return [];
      },
      checkIntervalMs: 0,
    });
    assert.equal((await guard.tick({ enabled: false })).reason, 'disabled');
    assert.equal((await guard.tick({ enabled: true, isUpdating: true })).reason, 'updating');
    assert.equal((await guard.tick({ enabled: true, hasActiveCdp: true })).reason, 'cdp-active');
    assert.equal(listCalls, 0);
  }
});

test('daemon runStatusOnce exposes autoBridgeColdLaunch & coldLaunchWindowSeconds', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orca-prism-status-bridge-'));
  try {
    const cfgPath = path.join(tmpDir, 'config.json');
    const lockPath = path.join(tmpDir, 'daemon.lock');
    const portFile = path.join(tmpDir, 'DevToolsActivePort');
    saveConfigPatch({ autoBridgeColdLaunch: false, coldLaunchWindowSeconds: 25 }, cfgPath);

    const status = await runStatusOnce({
      configPath: cfgPath,
      lockPath,
      portFile,
      appSupportDir: tmpDir,
    });
    assert.equal(status.autoBridgeColdLaunch, false);
    assert.equal(status.coldLaunchWindowSeconds, 25);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('getOrcaCustomIconPath, writeOrcaCustomIcon, detectActiveOrcaIconThemeId, and autoSyncOrcaIcon config isolate cleanly via ORCA_PORT_FILE', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orca-prism-icon-sync-'));
  try {
    const fakeOrcaUserData = path.join(tmpDir, 'orca-user-data');
    const fakePortFile = path.join(fakeOrcaUserData, 'DevToolsActivePort');
    const cfgPath = path.join(tmpDir, 'prism', 'config.json');
    const iconsDir = path.join(tmpDir, 'prism', 'icons');

    // 1. Config default & persistence for autoSyncOrcaIcon
    assert.equal(DEFAULT_CONFIG.autoSyncOrcaIcon, true);
    assert.equal(mergeConfig({}).autoSyncOrcaIcon, true);
    assert.equal(mergeConfig({ autoSyncOrcaIcon: false }).autoSyncOrcaIcon, false);
    const saved = saveConfigPatch({ autoSyncOrcaIcon: false }, cfgPath);
    assert.equal(saved.autoSyncOrcaIcon, false);
    assert.equal(loadConfig(cfgPath).autoSyncOrcaIcon, false);

    // 2. ORCA_PORT_FILE isolation (macOS + Windows paths)
    assert.equal(
      getDefaultOrcaPortFile({ env: { ORCA_PORT_FILE: fakePortFile } }),
      fakePortFile
    );
    assert.equal(
      getOrcaCustomIconPath({ env: { ORCA_PORT_FILE: fakePortFile } }),
      path.join(fakeOrcaUserData, 'app-icon', 'custom.png')
    );
    assert.equal(
      getOrcaCustomIconPath({
        platform: 'win32',
        env: { ORCA_PORT_FILE: 'C:\\Users\\Alice\\AppData\\Roaming\\orca\\DevToolsActivePort' },
      }),
      'C:\\Users\\Alice\\AppData\\Roaming\\orca\\app-icon\\custom.png'
    );

    // 3. Export built-in PNGs and test atomic write + SHA-256 detection
    const resolved = resolveActiveTheme({ theme: 'obsidian' }, { rootDir: REPO_ROOT, themesDir: null, iconsDir });
    syncExportedThemeIcons({ catalogEntries: resolved.catalogEntries, activeThemeId: 'obsidian', iconsDir });

    const vampirePng = path.join(iconsDir, 'vampire.png');
    const writeRes = writeOrcaCustomIcon(vampirePng, { env: { ORCA_PORT_FILE: fakePortFile } });
    assert.equal(writeRes.ok, true);
    assert.equal(writeRes.customIconPath, path.join(fakeOrcaUserData, 'app-icon', 'custom.png'));
    assert.equal(writeRes.width, writeRes.height);
    assert.ok(writeRes.sha256 && writeRes.sha256.length === 64);
    assert.equal(fs.existsSync(writeRes.customIconPath), true);
    assert.equal(
      fs.readdirSync(path.dirname(writeRes.customIconPath)).some((f) => f.endsWith('.tmp')),
      false,
      'no leftover .tmp files after atomic rename'
    );

    // SHA-256 match
    const detected = detectActiveOrcaIconThemeId({
      iconsDir,
      catalogEntries: resolved.catalogEntries,
      env: { ORCA_PORT_FILE: fakePortFile },
    });
    assert.equal(detected, 'vampire');

    // Mismatch when custom.png differs from all theme icons (valid square PNG with different bytes)
    const customOnlyPng = path.join(tmpDir, 'other-square.png');
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(32, 0);
    ihdr.writeUInt32BE(32, 4);
    ihdr[8] = 8;
    ihdr[9] = 6;
    const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const ihdrLen = Buffer.alloc(4);
    ihdrLen.writeUInt32BE(13, 0);
    const dummyPng = Buffer.concat([
      pngSig,
      ihdrLen,
      Buffer.from('IHDR'),
      ihdr,
      Buffer.alloc(4),
      Buffer.alloc(4),
      Buffer.from('IEND'),
      Buffer.alloc(4),
    ]);
    fs.writeFileSync(customOnlyPng, dummyPng);
    const writeCustomOnly = writeOrcaCustomIcon(customOnlyPng, { env: { ORCA_PORT_FILE: fakePortFile } });
    assert.equal(writeCustomOnly.ok, true);
    assert.equal(
      detectActiveOrcaIconThemeId({ iconsDir, catalogEntries: resolved.catalogEntries, env: { ORCA_PORT_FILE: fakePortFile } }),
      null
    );

    // 4. Reject invalid, missing, and non-square PNGs without overwriting existing custom.png
    const missingRes = writeOrcaCustomIcon(path.join(tmpDir, 'does-not-exist.png'), {
      env: { ORCA_PORT_FILE: fakePortFile },
    });
    assert.equal(missingRes.ok, false);
    assert.ok(missingRes.error);

    const badTextFile = path.join(tmpDir, 'not-a-png.png');
    fs.writeFileSync(badTextFile, 'not actually a png');
    const badRes = writeOrcaCustomIcon(badTextFile, { env: { ORCA_PORT_FILE: fakePortFile } });
    assert.equal(badRes.ok, false);
    assert.match(badRes.error, /PNG/i);

    const nonSquarePng = path.join(tmpDir, 'non-square.png');
    const rectIhdr = Buffer.alloc(13);
    rectIhdr.writeUInt32BE(64, 0);
    rectIhdr.writeUInt32BE(32, 4);
    rectIhdr[8] = 8;
    rectIhdr[9] = 6;
    fs.writeFileSync(
      nonSquarePng,
      Buffer.concat([pngSig, ihdrLen, Buffer.from('IHDR'), rectIhdr, Buffer.alloc(4), Buffer.alloc(4), Buffer.from('IEND'), Buffer.alloc(4)])
    );
    const nonSquareRes = writeOrcaCustomIcon(nonSquarePng, { env: { ORCA_PORT_FILE: fakePortFile } });
    assert.equal(nonSquareRes.ok, false);
    assert.match(nonSquareRes.error, /square/i);

    // Existing custom.png remains intact after rejected writes
    const stateAfterReject = getOrcaCustomIconState({ iconsDir, env: { ORCA_PORT_FILE: fakePortFile } });
    assert.equal(stateAfterReject.customIconExists, true);
    assert.equal(stateAfterReject.customIconSha256, writeCustomOnly.sha256);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Direct in-card icon picker (src/orca-icon-picker.js) mounts inside EN & ZH AppIconSelector, tracks native </>/remove, and cleans up', async () => {
  const iconPickerMod = loadUmdModule('src/orca-icon-picker.js');
  const resolved = resolveActiveTheme({ theme: 'obsidian' }, { rootDir: REPO_ROOT, themesDir: null });

  for (const locale of ['zh', 'en']) {
    const doc = createFakeDom();
    doc.documentElement.setAttribute('lang', locale === 'zh' ? 'zh-CN' : 'en-US');
    const sec = doc.createElement('section');
    sec.id = 'appearance';
    sec.setAttribute('data-settings-section', 'appearance');
    const header = doc.createElement('header');
    header.textContent = locale === 'zh' ? '外观' : 'Appearance';
    const body = doc.createElement('div');
    body.className = 'flex flex-col gap-8';

    // Outer card mimicking Orca's Settings -> Appearance App Icon card
    const outerCard = doc.createElement('div');
    outerCard.className = 'rounded-xl border p-4';
    const cardTitle = doc.createElement('div');
    cardTitle.textContent = locale === 'zh' ? '应用图标' : 'App Icon';
    const selectorBox = doc.createElement('div');
    selectorBox.className = 'flex flex-col items-center gap-3';
    const previewRow = doc.createElement('div');
    previewRow.className = 'flex items-center justify-center gap-2';
    const prevBtn = doc.createElement('button');
    prevBtn.setAttribute('aria-label', locale === 'zh' ? '上一个图标' : 'Previous icon');
    const previewImg = doc.createElement('img');
    previewImg.className = 'size-24 rounded-2xl object-contain';
    previewImg.setAttribute('alt', locale === 'zh' ? '选中的应用图标' : 'Selected app icon');
    previewImg.setAttribute('src', 'data:image/png;base64,NATIVE_CLASSIC');
    const nextBtn = doc.createElement('button');
    nextBtn.setAttribute('aria-label', locale === 'zh' ? '下一个图标' : 'Next icon');
    previewRow.appendChild(prevBtn);
    previewRow.appendChild(previewImg);
    previewRow.appendChild(nextBtn);

    const btnRow = doc.createElement('div');
    btnRow.className = 'flex items-center gap-2';
    const replaceBtn = doc.createElement('button');
    replaceBtn.textContent = locale === 'zh' ? '替换自定义图标…' : 'Replace custom icon…';
    const removeBtn = doc.createElement('button');
    removeBtn.textContent = locale === 'zh' ? '移除自定义图标' : 'Remove custom icon';
    btnRow.appendChild(replaceBtn);
    btnRow.appendChild(removeBtn);

    selectorBox.appendChild(previewRow);
    selectorBox.appendChild(btnRow);
    outerCard.appendChild(cardTitle);
    outerCard.appendChild(selectorBox);
    body.appendChild(outerCard);
    sec.appendChild(header);
    sec.appendChild(body);
    doc.body.appendChild(sec);

    let iconState = {
      activeIconThemeId: 'vampire',
      autoSyncOrcaIcon: true,
      customIconExists: true,
      busy: false,
      error: null,
    };
    let currentSettings = { appIcon: 'custom' };
    let settingsChangedCb = null;
    const selectedIcons = [];
    const autoToggles = [];
    const nativeChanges = [];

    const win = {
      navigator: { language: locale === 'zh' ? 'zh-CN' : 'en-US' },
      api: {
        settings: {
          get: () => Promise.resolve({ ...currentSettings }),
          onChanged: (cb) => {
            settingsChangedCb = cb;
            return () => {
              settingsChangedCb = null;
            };
          },
        },
      },
    };

    const ctl = iconPickerMod.createIconPickerController({
      doc,
      win,
      getThemeCatalog: () => ({ activeThemeId: 'obsidian', catalog: resolved.catalogSummaries }),
      getIconState: () => iconState,
      onSelectIcon: (id) => selectedIcons.push(id),
      onToggleAutoSync: (en) => {
        autoToggles.push(en);
        iconState = { ...iconState, autoSyncOrcaIcon: en };
      },
      onNativeAppIconChanged: (appIcon, meta) => {
        nativeChanges.push({ appIcon, meta });
        if (meta?.removedCustom) {
          iconState = { ...iconState, activeIconThemeId: null, customIconExists: false };
        }
      },
    });

    await new Promise((r) => setTimeout(r, 10));

    // Mounted inside outerCard right after selectorBox without touching React nodes
    assert.equal(outerCard.children.length, 3);
    assert.strictEqual(outerCard.children[0], cardTitle);
    assert.strictEqual(outerCard.children[1], selectorBox);
    assert.equal(outerCard.children[2].id, 'orca-prism-icon-picker');
    assert.equal(outerCard.children[2].getAttribute('data-orca-prism-owned'), '1');
    assert.equal(outerCard.children[2].getAttribute('data-orca-prism-icon-picker'), '1');

    const pickerEl = doc.getElementById('orca-prism-icon-picker');
    const expectedTitle = locale === 'zh' ? 'Orca Prism 主题图标' : 'Orca Prism Theme Logos';
    assert.equal(pickerEl.querySelector('.orca-ip-title').textContent, expectedTitle);

    const tilesBefore = pickerEl.querySelectorAll('button.orca-ip-tile');
    assert.equal(tilesBefore.length, 9);
    assert.equal(pickerEl.querySelector('button.orca-ip-tile[data-theme-id="vampire"]').getAttribute('data-active'), '1');

    // Repeated sync() preserves DOM node identity
    ctl.sync();
    ctl.sync();
    const tilesAfter = pickerEl.querySelectorAll('button.orca-ip-tile');
    for (let i = 0; i < tilesBefore.length; i += 1) {
      assert.strictEqual(tilesBefore[i], tilesAfter[i], `${locale} tile[${i}] node identity must survive sync()`);
    }

    // Clicking tile fires onSelectIcon; clicking auto toggle fires onToggleAutoSync
    tilesAfter[4].click();
    assert.deepEqual(selectedIcons, ['cyber-jade']);
    const autoBtn = pickerEl.querySelector('button.orca-ip-auto');
    autoBtn.click();
    assert.deepEqual(autoToggles, [false]);
    assert.equal(autoBtn.getAttribute('data-enabled'), '0');

    // Preview override + native < click clears preview override & active highlight
    ctl.applyPreviewOverride('data:image/png;base64,FRESH_PRISM_ICON');
    assert.equal(previewImg.getAttribute('src'), 'data:image/png;base64,FRESH_PRISM_ICON');
    assert.equal(previewImg.getAttribute('data-orca-prism-icon-preview-override'), '1');

    currentSettings = { appIcon: 'classic' };
    prevBtn.click();
    await new Promise((r) => setTimeout(r, 35));
    assert.equal(previewImg.getAttribute('src'), 'data:image/png;base64,NATIVE_CLASSIC');
    assert.equal(previewImg.getAttribute('data-orca-prism-icon-preview-override'), null);
    assert.equal(pickerEl.querySelector('button.orca-ip-tile[data-theme-id="vampire"]').getAttribute('data-active'), '0');

    // Switching back via settings.onChanged('custom') re-highlights, then Remove custom icon clears it
    settingsChangedCb({ appIcon: 'custom' });
    assert.equal(pickerEl.querySelector('button.orca-ip-tile[data-theme-id="vampire"]').getAttribute('data-active'), '1');
    ctl.applyPreviewOverride('data:image/png;base64,FRESH_PRISM_ICON');
    removeBtn.click();
    assert.equal(previewImg.getAttribute('src'), 'data:image/png;base64,NATIVE_CLASSIC');
    assert.equal(pickerEl.querySelector('button.orca-ip-tile[data-theme-id="vampire"]').getAttribute('data-active'), '0');
    assert.ok(nativeChanges.some((c) => c.meta?.removedCustom === true));

    // Dispose removes #orca-prism-icon-picker cleanly and leaves React children untouched
    ctl.dispose();
    assert.equal(doc.getElementById('orca-prism-icon-picker'), null);
    assert.equal(outerCard.children.length, 2);
    assert.strictEqual(outerCard.children[0], cardTitle);
    assert.strictEqual(outerCard.children[1], selectorBox);
  }
});

test('Runtime applyOrcaIcon runs serialized zero-dialog IPC sequence, auto-syncs on theme switch, and buildRemoveScript removes all icon-picker residue', async () => {
  const doc = createFakeDom();
  doc.head = doc.createElement('head');
  doc.documentElement.insertBefore(doc.head, doc.body);

  // Build native Settings -> Appearance + AppIconSelector DOM
  const sec = doc.createElement('section');
  sec.id = 'appearance';
  sec.setAttribute('data-settings-section', 'appearance');
  const hdr = doc.createElement('header');
  hdr.textContent = 'Appearance';
  const body = doc.createElement('div');
  const outerCard = doc.createElement('div');
  const selectorBox = doc.createElement('div');
  selectorBox.className = 'flex flex-col items-center gap-3';
  const prevBtn = doc.createElement('button');
  prevBtn.setAttribute('aria-label', 'Previous icon');
  const previewImg = doc.createElement('img');
  previewImg.className = 'size-24 rounded-2xl object-contain';
  previewImg.setAttribute('src', 'data:image/png;base64,OLD_CUSTOM');
  const nextBtn = doc.createElement('button');
  nextBtn.setAttribute('aria-label', 'Next icon');
  const customBtn = doc.createElement('button');
  customBtn.textContent = 'Replace custom icon…';
  selectorBox.appendChild(prevBtn);
  selectorBox.appendChild(previewImg);
  selectorBox.appendChild(nextBtn);
  selectorBox.appendChild(customBtn);
  outerCard.appendChild(selectorBox);
  body.appendChild(outerCard);
  sec.appendChild(hdr);
  sec.appendChild(body);
  doc.body.appendChild(sec);

  const ipcOrder = [];
  let currentOrcaAppIcon = 'classic';
  const bundle = buildInjectBundle({ theme: 'obsidian', homeRipple: false, convAura: false, mascot: 'off' }, { themesDir: null });

  let ctx;
  ctx = {
    document: doc,
    console,
    Date,
    Math,
    Number,
    String,
    Array,
    Object,
    Map,
    Set,
    WeakMap,
    Promise,
    JSON,
    RegExp,
    Error,
    location: { href: 'file:///app/index.html' },
    navigator: { language: 'en-US' },
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    performance: globalThis.performance,
    MutationObserver: class { observe() {} disconnect() {} },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    addEventListener() {},
    removeEventListener(type, fn) {
      const arr = winListeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    api: {
      appIcon: {
        removeCustom: async () => {
          ipcOrder.push('removeCustom');
          return { ok: true };
        },
        readCustomPreview: async () => {
          ipcOrder.push('readCustomPreview');
          return { ok: true, dataUrl: 'data:image/png;base64,DISK_PREVIEW' };
        },
      },
      settings: {
        get: async () => {
          ipcOrder.push(`settings.get(${currentOrcaAppIcon})`);
          return { appIcon: currentOrcaAppIcon };
        },
        set: async (patch) => {
          ipcOrder.push(`settings.set(${patch.appIcon})`);
          currentOrcaAppIcon = patch.appIcon;
          return { ok: true };
        },
      },
    },
    __orcaPrismBridge: (raw) => {
      const msg = JSON.parse(raw);
      if (msg.type === 'apply-orca-icon') {
        ipcOrder.push(`bridge.apply(${msg.themeId})`);
        setTimeout(() => {
          ctx.__orcaPrism.setIconSyncState({
            type: 'icon-apply-result',
            requestId: msg.requestId,
            ok: true,
            themeId: msg.themeId,
            previewDataUrl: `data:image/png;base64,PRISM_${msg.themeId}`,
            error: null,
            iconState: {
              activeIconThemeId: msg.themeId,
              autoSyncOrcaIcon: true,
              customIconExists: true,
              lastAppliedAt: '2026-12-11T00:00:00.000Z',
              busy: false,
              error: null,
            },
          });
        }, 8);
      } else {
        ipcOrder.push(`bridge.${msg.type}`);
      }
    },
  };
  ctx.globalThis = ctx;
  ctx.window = ctx;
  doc.defaultView = ctx;

  vm.runInNewContext(bundle.script, ctx, { filename: 'inject-bundle.js' });
  const api = ctx.__orcaPrism;
  assert.ok(api);
  await new Promise((r) => setTimeout(r, 15));
  ipcOrder.length = 0;

  // 1. Apply from 'classic' -> direct settings.set('custom')
  const r1 = await api.applyOrcaIcon('vampire');
  assert.equal(r1.ok, true);
  assert.deepEqual(ipcOrder, [
    'settings.get(classic)',
    'removeCustom',
    'bridge.apply(vampire)',
    'settings.set(custom)',
    'readCustomPreview',
  ]);
  assert.equal(previewImg.getAttribute('src'), 'data:image/png;base64,PRISM_vampire');

  // 2. Apply while ALREADY 'custom' + test mutex serialization across rapid calls
  ipcOrder.length = 0;
  const pA = api.applyOrcaIcon('ember');
  const pB = api.applyOrcaIcon('cyber-jade');
  const [resA, resB] = await Promise.all([pA, pB]);
  assert.equal(resA.ok, true);
  assert.equal(resB.ok, true);
  assert.deepEqual(ipcOrder, [
    'settings.get(custom)',
    'removeCustom',
    'bridge.apply(ember)',
    'settings.set(classic)',
    'settings.set(custom)',
    'readCustomPreview',
    'settings.get(custom)',
    'removeCustom',
    'bridge.apply(cyber-jade)',
    'settings.set(classic)',
    'settings.set(custom)',
    'readCustomPreview',
  ]);
  assert.equal(previewImg.getAttribute('src'), 'data:image/png;base64,PRISM_cyber-jade');
  assert.equal(api.getIconSyncState().activeIconThemeId, 'cyber-jade');

  // 3. Clicking upper Settings theme card with autoSyncOrcaIcon=true automatically applies icon
  ipcOrder.length = 0;
  doc.querySelector('#orca-prism-settings-themes button.orca-st-card[data-theme-id="sakura-noir"]').click();
  await new Promise((r) => setTimeout(r, 40));
  assert.ok(ipcOrder.includes('bridge.apply(sakura-noir)'));
  assert.equal(api.getIconSyncState().activeIconThemeId, 'sakura-noir');

  // 4. Turning auto-sync off prevents upper theme card click from changing icon
  api.setAutoSyncOrcaIcon(false);
  ipcOrder.length = 0;
  doc.querySelector('#orca-prism-settings-themes button.orca-st-card[data-theme-id="obsidian"]').click();
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(ipcOrder.includes('bridge.apply(obsidian)'), false);
  assert.equal(api.getIconSyncState().activeIconThemeId, 'sakura-noir');

  // 5. buildRemoveScript strips #orca-prism-icon-picker and restores preview <img> src
  const removeScript = buildRemoveScript();
  vm.runInNewContext(removeScript, ctx, { filename: 'remove-script.js' });
  assert.equal(doc.getElementById('orca-prism-icon-picker'), null);
  assert.equal(doc.querySelectorAll('[data-orca-prism-icon-picker]').length, 0);
  assert.equal(doc.querySelectorAll('[data-orca-prism-icon-tile]').length, 0);
  assert.equal(doc.querySelectorAll('[data-orca-prism-icon-auto]').length, 0);
  assert.equal(previewImg.getAttribute('src'), 'data:image/png;base64,OLD_CUSTOM');
  assert.equal(previewImg.getAttribute('data-orca-prism-icon-preview-override'), null);
});

test('daemon.mjs handles __orcaPrismBridge apply-orca-icon, set-auto-sync-orca-icon, and pushes iconState via CDP', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orca-daemon-icon-bridge-'));
  const cfgPath = path.join(tmpDir, 'config.json');
  const lockPath = path.join(tmpDir, 'daemon.lock');
  const logPath = path.join(tmpDir, 'daemon.log');
  const iconsDir = path.join(tmpDir, 'icons');
  const portFile = path.join(tmpDir, 'orca-user', 'DevToolsActivePort');
  fs.mkdirSync(path.dirname(portFile), { recursive: true });

  const evaluatedScripts = [];
  let wsSocket = null;

  const server = http.createServer((req, res) => {
    if (req.url === '/json/list') {
      const addr = server.address();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([
        {
          id: 'PAGE_ICON_1',
          type: 'page',
          title: 'Orca',
          url: 'file:///Applications/Orca.app/Contents/Resources/app.asar.unpacked/out/renderer/index.html',
          webSocketDebuggerUrl: `ws://127.0.0.1:${addr.port}/devtools/page/PAGE_ICON_1`,
        },
      ]));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  server.on('upgrade', (req, socket) => {
    const key = req.headers['sec-websocket-key'];
    const accept = crypto
      .createHash('sha1')
      .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest('base64');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
    );
    wsSocket = socket;
    let recvBuf = Buffer.alloc(0);
    socket.on('data', (chunk) => {
      recvBuf = Buffer.concat([recvBuf, chunk]);
      const parsed = parseWsFrames(recvBuf, (raw) => {
        const msg = JSON.parse(raw);
        let result = {};
        if (msg.method === 'Page.addScriptToEvaluateOnNewDocument') {
          result = { identifier: 'SCRIPT_ICON_1' };
        } else if (msg.method === 'Runtime.evaluate') {
          const expr = String(msg.params?.expression || '');
          evaluatedScripts.push(expr);
          result = { result: { value: { updated: true } } };
        }
        socket.write(createWsFrame(JSON.stringify({ id: msg.id, result })));
      });
      recvBuf = parsed.remaining;
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  fs.writeFileSync(portFile, `${port}\n/devtools/browser/MOCK\n`, 'utf8');

  let daemon = null;
  try {
    daemon = await startWatchDaemon({
      configPath: cfgPath,
      lockPath,
      logPath,
      iconsDir,
      portFile,
      pollIntervalMs: 500,
      silent: true,
      disableAutoUpdateCheck: true,
    });
    assert.ok(wsSocket, 'daemon must connect to mock CDP target');

    // Emit apply-orca-icon over Runtime.bindingCalled
    wsSocket.write(createWsFrame(JSON.stringify({
      method: 'Runtime.bindingCalled',
      params: {
        name: '__orcaPrismBridge',
        payload: JSON.stringify({ type: 'apply-orca-icon', themeId: 'cyber-jade', requestId: 'req_42' }),
      },
    })));

    const expectedCustomPng = path.join(path.dirname(portFile), 'app-icon', 'custom.png');
    for (let i = 0; i < 40 && !fs.existsSync(expectedCustomPng); i += 1) {
      await new Promise((r) => setTimeout(r, 25));
    }
    assert.equal(fs.existsSync(expectedCustomPng), true, 'daemon must atomically write custom.png into orcaUserData/app-icon');
    assert.equal(
      fs.readFileSync(expectedCustomPng).equals(fs.readFileSync(path.join(iconsDir, 'cyber-jade.png'))),
      true,
      'custom.png bytes must match cyber-jade.png'
    );

    for (let i = 0; i < 40 && !evaluatedScripts.some((s) => s.includes('req_42')); i += 1) {
      await new Promise((r) => setTimeout(r, 25));
    }
    const resultScript = evaluatedScripts.find((s) => s.includes('req_42'));
    assert.ok(resultScript, 'daemon must push icon-apply-result with requestId back to page');
    assert.ok(resultScript.includes('"ok":true'));
    assert.ok(resultScript.includes('"themeId":"cyber-jade"'));
    assert.ok(resultScript.includes('data:image/png;base64,'));

    // Emit set-auto-sync-orca-icon false
    wsSocket.write(createWsFrame(JSON.stringify({
      method: 'Runtime.bindingCalled',
      params: {
        name: '__orcaPrismBridge',
        payload: JSON.stringify({ type: 'set-auto-sync-orca-icon', enabled: false }),
      },
    })));
    for (let i = 0; i < 40 && loadConfig(cfgPath).autoSyncOrcaIcon !== false; i += 1) {
      await new Promise((r) => setTimeout(r, 25));
    }
    assert.equal(loadConfig(cfgPath).autoSyncOrcaIcon, false);
  } finally {
    daemon?.stop();
    try { wsSocket?.destroy(); } catch {}
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('bloodborne flagship theme mounts 4 non-overlapping L3 painted Yharnam mascots (plain-doll, great-one, dream-messenger, yharnam-hunter) with lantern glow, drag & 4-actor piggyback stack', async () => {
  const adapter = loadUmdModule('src/orca-mascot-adapter.js');
  const resolved = resolveActiveTheme({ theme: 'bloodborne' }, { rootDir: REPO_ROOT, themesDir: null });
  assert.equal(resolved.theme.id, 'bloodborne');
  assert.equal(resolved.theme.name, '血源诅咒');
  assert.equal(resolved.theme.nameEn, 'Yharnam Paleblood');
  assert.equal(resolved.theme.tier, 'flagship');
  assert.equal(resolved.theme.interactionFx, 'paleblood-hunt');
  assert.equal(resolved.theme.clickEffect, 'blood-rune-slash');
  assert.equal(resolved.theme.composerFrame, 'yharnam-altar');
  assert.equal(resolved.theme.colors.accent, '#B81D2B');
  assert.equal(resolved.theme.colors.accent2, '#C4A470');
  assert.equal(resolved.theme.mascot.mode, 'sprite-pack');
  assert.equal(resolved.theme.mascot.pixelated, false);
  assert.equal(resolved.catalogSummaries.find((s) => s.id === 'bloodborne')?.mascotTier, 'L3');
  assert.equal(resolved.theme.mascot.actors.length, 4);
  assert.deepEqual(
    resolved.theme.mascot.actors.map((a) => a.id),
    ['plain-doll', 'great-one', 'dream-messenger', 'yharnam-hunter']
  );

  for (const actorDef of resolved.theme.mascot.actors) {
    assert.equal(actorDef.pixelated, false, `${actorDef.id} must disable pixelated scaling`);
    for (const st of ['idle', 'typing', 'working', 'poke']) {
      const stDef = actorDef.states[st];
      assert.ok(Array.isArray(stDef?.frames) && stDef.frames.length >= 1, `${actorDef.id} missing state ${st}`);
      for (const frameUri of stDef.frames) {
        assert.ok(frameUri.startsWith('data:image/png;base64,'), `${actorDef.id}.${st} must resolve to PNG data URI`);
      }
    }
  }

  const doc = createFakeDom();
  const win = createFakeWin();
  const stage = doc.createElement('div');
  stage._rect = { left: 0, top: 0, width: 680, height: 84 };
  doc.body.appendChild(stage);

  let ctl = null;
  try {
    ctl = adapter.mountMascotStage(stage, resolved.theme.mascot, { doc, win, reducedMotion: true });
    assert.ok(ctl);
    assert.equal(ctl.mode, 'sprite-pack');
    const dbg = ctl.getDebugState();
    assert.equal(dbg.actors.length, 4);
    const sortedX = [...dbg.actors].map((a) => a.x).sort((a, b) => a - b);
    for (let i = 0; i < sortedX.length - 1; i += 1) {
      assert.ok(sortedX[i + 1] - sortedX[i] >= 65, `Bloodborne mascots must not overlap: ${JSON.stringify(sortedX)}`);
    }
    // Left pair avoids center Hunter Mark crest (~340px); right pair sits to right of crest
    const byId = Object.fromEntries(dbg.actors.map((a) => [a.id, a]));
    assert.ok(byId['plain-doll'].x + 48 < 300, 'plain-doll should start on left flank');
    assert.ok(byId['great-one'].x + 48 < 300, 'great-one should start on left flank');
    assert.ok(byId['dream-messenger'].x + 48 > 380, 'dream-messenger should start on right flank');
    assert.ok(byId['yharnam-hunter'].x + 48 > 380, 'yharnam-hunter should start on right flank');

    const imgs = stage.querySelectorAll('img.orca-custom-mascot-sprite');
    assert.equal(imgs.length, 4);
    for (let i = 0; i < 4; i += 1) {
      assert.equal(imgs[i].getAttribute('draggable'), 'false');
      assert.equal(imgs[i].style.imageRendering, 'auto');
      assert.equal(imgs[i].getAttribute('src'), resolved.theme.mascot.actors[i].states.idle.frames[0]);
    }

    const messengerEl = stage.querySelector('[data-mascot-actor="dream-messenger"]');
    const greatOneEl = stage.querySelector('[data-mascot-actor="great-one"]');
    assert.ok(messengerEl?.querySelector('.orca-bb-lantern-glow'), 'dream-messenger must mount .orca-bb-lantern-glow halo');
    assert.ok(greatOneEl?.querySelector('.orca-bb-great-one-glow'), 'great-one must mount .orca-bb-great-one-glow');

    ctl.onUserType('fear the old blood');
    assert.ok(ctl.getDebugState().actors.every((a) => a.state === 'typing'));
    ctl.setState({ streaming: true });
    assert.ok(ctl.getDebugState().actors.every((a) => a.state === 'working'));
    for (let i = 0; i < 4; i += 1) {
      assert.equal(imgs[i].getAttribute('src'), resolved.theme.mascot.actors[i].states.working.frames[0]);
    }
    ctl.setState({ streaming: false });
    ctl.poke('dream-messenger');
    assert.equal(ctl.getDebugState().actors.find((a) => a.id === 'dream-messenger')?.pokeCount, 1);
    assert.equal(ctl.getDebugState().actors.find((a) => a.id === 'dream-messenger')?.state, 'poke');

    const dollEl = stage.querySelector('[data-mascot-id="plain-doll"]');
    const greatOneActorEl = stage.querySelector('[data-mascot-id="great-one"]');
    const hunterEl = stage.querySelector('[data-mascot-id="yharnam-hunter"]');

    // Stack all 4 actors into a 4-tier piggyback tower:
    // great-one on doll -> messenger on great-one -> hunter on messenger
    const dollX = byId['plain-doll'].x;
    await dragFakeActor(greatOneActorEl, win, byId['great-one'].x + 20, 50, dollX + 20, 20, 61);
    assert.equal(ctl.getDebugState().actors.find((a) => a.id === 'great-one')?.stackedOn, 'plain-doll');

    const greatOneTopY = ctl.getDebugState().actors.find((a) => a.id === 'great-one').y;
    await dragFakeActor(messengerEl, win, byId['dream-messenger'].x + 20, 50, dollX + 20, 48 + greatOneTopY - 35, 62);
    assert.equal(ctl.getDebugState().actors.find((a) => a.id === 'dream-messenger')?.stackedOn, 'great-one');

    const msgTopY = ctl.getDebugState().actors.find((a) => a.id === 'dream-messenger').y;
    await dragFakeActor(hunterEl, win, byId['yharnam-hunter'].x + 20, 50, dollX + 20, 48 + msgTopY - 35, 63);
    const tower = Object.fromEntries(ctl.getDebugState().actors.map((a) => [a.id, a]));
    assert.equal(tower['great-one'].stackedOn, 'plain-doll');
    assert.equal(tower['dream-messenger'].stackedOn, 'great-one');
    assert.equal(tower['yharnam-hunter'].stackedOn, 'dream-messenger');
    assert.ok(tower['yharnam-hunter'].y < tower['dream-messenger'].y && tower['dream-messenger'].y < tower['great-one'].y);
    assert.equal(hunterEl.getAttribute('data-stacked'), '1');
    assert.equal(hunterEl.getAttribute('data-stacked-on'), 'dream-messenger');

    // Unstack top rider & bottom carrier cleanly
    await dragFakeActor(hunterEl, win, dollX + 20, 20, dollX + 180, 48, 64);
    assert.equal(ctl.getDebugState().actors.find((a) => a.id === 'yharnam-hunter')?.stackedOn, null);
    assert.equal(ctl.getDebugState().actors.find((a) => a.id === 'yharnam-hunter')?.y, 0);

    await dragFakeActor(dollEl, win, dollX + 20, 50, dollX + 90, 50, 65);
    assert.equal(ctl.getDebugState().actors.find((a) => a.id === 'great-one')?.stackedOn, null);
    assert.equal(ctl.getDebugState().actors.find((a) => a.id === 'dream-messenger')?.stackedOn, 'great-one');
    await dragFakeActor(greatOneActorEl, win, dollX + 20, 50, dollX + 360, 48, 66);
    assert.equal(ctl.getDebugState().actors.find((a) => a.id === 'great-one')?.stackedOn, null);
    assert.equal(ctl.getDebugState().actors.find((a) => a.id === 'dream-messenger')?.stackedOn, null);
  } finally {
    ctl?.dispose?.();
  }
  assert.equal(stage.querySelectorAll('.orca-custom-mascot-actor').length, 0);
});

test('orca-composer-altar.js mounts ONLY for yharnam-altar, tracks ResizeObserver/focus/streaming, suppresses composer prism rim, and tears down cleanly', () => {
  const altarMod = loadUmdModule('src/orca-composer-altar.js');
  assert.equal(typeof altarMod.createComposerAltarController, 'function');

  // 1. Direct controller unit test with ResizeObserver, focus & streaming transitions
  const doc = createFakeDom();
  doc.head = doc.createElement('head');
  doc.documentElement.insertBefore(doc.head, doc.body);

  const composerCard = doc.createElement('div');
  composerCard.className = 'native-chat-composer-card';
  composerCard._rect = { left: 260, top: 610, width: 680, height: 112 };
  const editor = doc.createElement('div');
  editor.setAttribute('contenteditable', 'true');
  composerCard.appendChild(editor);
  doc.body.appendChild(composerCard);

  const winListeners = new Map();
  let roCb = null;
  class MockResizeObserver {
    constructor(cb) { roCb = cb; }
    observe() {}
    unobserve() {}
    disconnect() { roCb = null; }
  }
  const win = {
    devicePixelRatio: 1,
    ResizeObserver: MockResizeObserver,
    requestAnimationFrame: (fn) => { fn(performance.now()); return 1; },
    cancelAnimationFrame: () => {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = winListeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
  };
  win.globalThis = win;
  win.window = win;
  doc.defaultView = win;

  const ctl = altarMod.createComposerAltarController({ doc, win, reducedMotion: true });
  const altarEl = doc.getElementById('orca-prism-composer-altar');
  assert.ok(altarEl, '#orca-prism-composer-altar must mount');
  assert.equal(altarEl.getAttribute('data-orca-prism-composer-altar'), '1');
  assert.equal(altarEl.getAttribute('data-orca-prism-owned'), '1');
  assert.equal(altarEl.getAttribute('data-altar-state'), 'rest');
  assert.equal(ctl.getDebugState().mounted, true);
  assert.equal(ctl.getState().mounted, true);
  assert.equal(ctl.getState().tentacleCount, 6, 'altarCtl.getState() must expose 6 Eldritch Great One tentacles');
  assert.equal(ctl.getDebugState().tentacleCount, 6);
  assert.equal(ctl.getState().coilingMode, 'wrapped', 'altarCtl.getState() must report coilingMode === "wrapped"');
  assert.equal(ctl.getDebugState().coilingMode, 'wrapped');
  assert.ok(ctl.getState().bloodDropCount >= 4, 'altarCtl.getState() must expose >= 4 arterial blood drops');
  assert.equal(ctl.getState().bloodDropCount, 5);
  assert.equal(ctl.getDebugState().rect.width, 680);
  assert.ok(altarEl.querySelector('.orca-bb-altar-svg'), 'must render gothic filigree SVG');
  assert.ok(altarEl.querySelector('.orca-bb-altar-canvas'), 'must render atmospheric perimeter canvas');
  assert.equal(altarEl.querySelectorAll('.orca-bb-altar-corner').length, 4, 'must render 4 gothic corner brackets');
  assert.ok(altarEl.querySelector('.orca-bb-altar-rune-glyph'), 'must render top-center Caryll Rune medallion crest');

  // Verify zero white-fog ellipse / fillRect clipping, strict >= 18px canvas interior margin,
  // foreground coiling points over composer corners, and clear center typing interior
  const altarCanvas = altarEl.querySelector('.orca-bb-altar-canvas');
  const boxW = 680 + altarMod.PAD_X * 2;
  const boxH = 112 + altarMod.PAD_TOP + altarMod.PAD_BOTTOM;
  assert.ok(altarCanvas.width >= boxW * 2, 'altar canvas must use minimum 2x supersampled backing buffer');
  assert.ok(altarCanvas.height >= boxH * 2, 'altar canvas height must use minimum 2x supersampled backing buffer');
  const mockCtx = altarCanvas.getContext('2d');
  let ellipseCalls = 0;
  let fillRectCalls = 0;
  const outOfMargin = [];
  const cornerCoilingPts = [];
  const centerInteriorPts = [];
  const fx0 = altarMod.PAD_X;
  const fy0 = altarMod.PAD_TOP;
  const fw0 = 680;
  const fh0 = 112;
  mockCtx.ellipse = () => { ellipseCalls += 1; };
  mockCtx.fillRect = () => { fillRectCalls += 1; };
  const origMoveTo = mockCtx.moveTo;
  const origLineTo = mockCtx.lineTo;
  const origQuadTo = mockCtx.quadraticCurveTo;
  const origArc = mockCtx.arc;
  const checkPt = (x, y) => {
    if (x < 17 || x > boxW - 17 || y < 17 || y > boxH - 17) outOfMargin.push([x, y]);
    if (x >= fx0 - 4 && x <= fx0 + 24 && ((y >= fy0 - 6 && y <= fy0 + 14) || (y >= fy0 + fh0 - 16 && y <= fy0 + fh0 + 6))) {
      cornerCoilingPts.push([x, y]);
    }
    if (x >= fx0 + fw0 * 0.25 && x <= fx0 + fw0 * 0.75 && y >= fy0 + 16 && y <= fy0 + fh0 - 16) {
      centerInteriorPts.push([x, y]);
    }
  };
  mockCtx.moveTo = (x, y) => { checkPt(x, y); return origMoveTo.call(mockCtx, x, y); };
  mockCtx.lineTo = (x, y) => { checkPt(x, y); return origLineTo.call(mockCtx, x, y); };
  mockCtx.quadraticCurveTo = (cpx, cpy, x, y) => {
    checkPt(cpx, cpy);
    checkPt(x, y);
    return origQuadTo.call(mockCtx, cpx, cpy, x, y);
  };
  mockCtx.arc = (x, y, r, ...rest) => {
    if (x - r < 17 || x + r > boxW - 17 || y - r < 17 || y + r > boxH - 17) outOfMargin.push([x, y, r]);
    checkPt(x, y);
    return origArc.call(mockCtx, x, y, r, ...rest);
  };
  ctl.setState({ streaming: true });
  ctl.sync({ streaming: true });
  assert.equal(ellipseCalls, 0, 'altar canvas must never paint stretched horizontal fog ellipses');
  assert.equal(fillRectCalls, 0, 'altar canvas must never paint rectangular fog fillRects');
  assert.deepEqual(outOfMargin, [], 'all altar canvas strokes/arcs must stay strictly inside 18px interior safety margin');
  assert.ok(cornerCoilingPts.length >= 10, 'over-rim coiling tendrils & blood must hug composer corner borders');
  assert.deepEqual(centerInteriorPts, [], 'center typing interior must remain completely clear and unobstructed');
  ctl.setState({ streaming: false });

  // Focus state transition
  doc.activeElement = editor;
  doc.dispatchEvent({ type: 'focusin', target: editor });
  assert.equal(altarEl.getAttribute('data-altar-state'), 'focus');

  // Streaming state transition ("Hunter's Blood-Echo Rally")
  ctl.setState({ streaming: true });
  assert.equal(altarEl.getAttribute('data-altar-state'), 'streaming');

  // ResizeObserver updates anchored geometry without layout shift
  composerCard._rect = { left: 260, top: 590, width: 720, height: 124 };
  if (roCb) roCb([]);
  assert.equal(ctl.getDebugState().rect.width, 720);
  assert.equal(ctl.getDebugState().rect.height, 124);

  ctl.dispose();
  assert.equal(ctl.getState().tentacleCount, 0, 'dispose must clear tentacleCount telemetry to 0');
  assert.equal(ctl.getState().bloodDropCount, 0, 'dispose must clear bloodDropCount telemetry to 0');
  assert.equal(doc.getElementById('orca-prism-composer-altar'), null);
  assert.equal(doc.querySelectorAll('[data-orca-prism-composer-altar]').length, 0);

  // 2. Full runtime mount -> switch obsidian <-> bloodborne -> removeScript cleanup
  const doc2 = createFakeDom();
  doc2.documentElement.setAttribute('lang', 'en-US');
  doc2.head = doc2.createElement('head');
  doc2.documentElement.insertBefore(doc2.head, doc2.body);
  const comp2 = doc2.createElement('div');
  comp2.className = 'native-chat-composer-card';
  comp2._rect = { left: 240, top: 600, width: 660, height: 108 };
  doc2.body.appendChild(comp2);

  // Add English Settings section to also verify APEX badge in English locale
  const secEn = doc2.createElement('section');
  secEn.id = 'appearance';
  secEn.setAttribute('data-settings-section', 'appearance');
  const hdrEn = doc2.createElement('header');
  hdrEn.textContent = 'Appearance';
  const bodyEn = doc2.createElement('div');
  secEn.appendChild(hdrEn);
  secEn.appendChild(bodyEn);
  doc2.body.appendChild(secEn);

  const bundle = buildInjectBundle({ theme: 'obsidian', homeRipple: false, convAura: false, mascot: 'off' }, { themesDir: null });
  const ctx2 = {
    document: doc2,
    console,
    Date,
    Math,
    Number,
    String,
    Array,
    Object,
    Map,
    Set,
    WeakMap,
    Promise,
    JSON,
    RegExp,
    Error,
    location: { href: 'file:///app/index.html' },
    navigator: { language: 'en-US' },
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    performance: globalThis.performance,
    MutationObserver: class { observe() {} disconnect() {} },
    ResizeObserver: MockResizeObserver,
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = winListeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    dispatchEvent(ev) {
      for (const fn of [...(winListeners.get(ev.type) || [])]) fn(ev);
    },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
  };
  ctx2.globalThis = ctx2;
  ctx2.window = ctx2;
  doc2.defaultView = ctx2;

  vm.runInNewContext(bundle.script, ctx2, { filename: 'inject-altar-test.js' });
  const api = ctx2.__orcaPrism;
  assert.equal(doc2.getElementById('orca-prism-composer-altar'), null, 'obsidian must NOT mount Yharnam composer altar');
  assert.equal(doc2.getElementById('orca-prism-blood-chat-canvas'), null, 'obsidian must NOT mount blood chat tentacles canvas');
  assert.equal(doc2.getElementById('orca-prism-blood-click-canvas'), null, 'obsidian must NOT mount blood click VFX canvas');
  assert.equal(ctx2.__orcaBloodClickFx, undefined, 'obsidian must NOT expose window.__orcaBloodClickFx');
  assert.equal(ctx2.__orcaBloodChatTentacles, undefined, 'obsidian must NOT expose window.__orcaBloodChatTentacles');
  assert.equal(api.getState().bloodClickFx, null, 'obsidian must report null bloodClickFx telemetry');
  assert.equal(api.getState().bloodChatTentacles, null, 'obsidian must report null bloodChatTentacles telemetry');
  assert.equal(comp2.getAttribute('data-ag-cs-prism-box'), '1', 'obsidian must tag composer for generic prism rim');
  assert.equal(doc2.querySelector('#orca-prism-settings-themes button[data-theme-id="bloodborne"] .orca-st-badge.is-flagship')?.textContent, 'APEX');

  // Switch to bloodborne -> mounts altar, chat dialog tentacles canvas & canvas click VFX engine, suppresses generic composer rim!
  const sw1 = api.applyTheme('bloodborne');
  assert.equal(sw1.applied, true);
  assert.equal(doc2.documentElement.getAttribute('data-orca-prism-composer-frame'), 'yharnam-altar');
  assert.equal(doc2.documentElement.getAttribute('data-orca-prism-click-fx'), 'blood-rune-slash');
  assert.ok(doc2.getElementById('orca-prism-composer-altar'), 'bloodborne must mount #orca-prism-composer-altar');
  assert.ok(doc2.getElementById('orca-prism-blood-chat-canvas'), 'bloodborne must mount #orca-prism-blood-chat-canvas');
  assert.ok(doc2.getElementById('orca-prism-blood-click-canvas'), 'bloodborne must mount #orca-prism-blood-click-canvas');
  assert.equal(ctx2.__orcaBloodChatTentacles?.getState?.()?.mounted, true, 'window.__orcaBloodChatTentacles.getState().mounted must be true');
  assert.equal(ctx2.__orcaBloodClickFx?.getState?.()?.mounted, true, 'window.__orcaBloodClickFx.getState().mounted must be true');
  assert.equal(ctx2.__orcaBloodClickFx?.getState?.()?.active, false, 'idle blood click engine must have active === false (zero idle CPU)');
  assert.equal(ctx2.__orcaBloodClickFx?.getState?.()?.renderMode, 'canvas-physics');
  assert.equal(ctx2.__orcaPrismRuntime?.getState?.()?.bloodClickFx?.mounted, true);
  assert.equal(ctx2.__orcaPrismRuntime?.getState?.()?.bloodClickFx?.renderMode, 'canvas-physics');
  assert.equal(api.state.composerAltar?.tentacleCount, 6, 'bloodborne runtime must report 6 Eldritch tentacles on composer altar');
  assert.equal(api.state.composerAltar?.coilingMode, 'wrapped', 'bloodborne runtime must report coilingMode === "wrapped"');
  assert.ok((api.state.composerAltar?.bloodDropCount || 0) >= 4, 'bloodborne runtime must report >= 4 arterial blood drops');
  assert.ok((api.state.composerAltar?.rivuletCount || 0) >= 12, 'bloodborne runtime must expose creeping blood rivulet count');
  assert.equal(ctx2.__orcaComposerAltar?.getState?.()?.chatOrnamentsReady, true, 'window.__orcaComposerAltar.getState().chatOrnamentsReady must be true');
  for (const prop of ['--orca-bb-bubble-orn-tl', '--orca-bb-bubble-orn-br', '--orca-bb-card-orn-tl', '--orca-bb-card-orn-br']) {
    assert.ok(doc2.documentElement.style.getPropertyValue(prop).includes('data:image/png;base64,'), `${prop} must be populated under bloodborne`);
  }
  assert.equal(comp2.getAttribute('data-ag-cs-prism-box'), null, 'bloodborne must suppress generic composer prism rim');

  // Switch back to obsidian -> altar, chat tentacles & blood click canvas tear down cleanly & composer prism rim returns
  api.applyTheme('obsidian');
  assert.equal(doc2.getElementById('orca-prism-composer-altar'), null, 'switching away from bloodborne must tear down composer altar');
  assert.equal(doc2.getElementById('orca-prism-blood-chat-canvas'), null, 'switching away from bloodborne must tear down blood chat canvas');
  assert.equal(doc2.getElementById('orca-prism-blood-click-canvas'), null, 'switching away from bloodborne must tear down blood click canvas');
  assert.equal(ctx2.__orcaBloodClickFx, undefined, 'switching away from bloodborne must delete window.__orcaBloodClickFx');
  assert.equal(ctx2.__orcaBloodChatTentacles, undefined, 'switching away from bloodborne must delete window.__orcaBloodChatTentacles');
  assert.equal(ctx2.__orcaComposerAltar, undefined, 'switching away from bloodborne must delete window.__orcaComposerAltar');
  assert.equal(doc2.documentElement.getAttribute('data-orca-bb-live-chat-tentacles'), null, 'switching away from bloodborne must clear data-orca-bb-live-chat-tentacles');
  for (const prop of ['--orca-bb-bubble-orn-tl', '--orca-bb-bubble-orn-br', '--orca-bb-card-orn-tl', '--orca-bb-card-orn-br']) {
    assert.equal(doc2.documentElement.style.getPropertyValue(prop), '', `${prop} must be removed when switching away from bloodborne`);
  }
  assert.equal(api.state.composerAltar, null, 'switching away from bloodborne must clear composerAltar telemetry');
  assert.equal(api.state.bloodChatTentacles, null, 'switching away from bloodborne must clear bloodChatTentacles telemetry');
  assert.equal(api.getState().bloodClickFx, null, 'switching away from bloodborne must clear bloodClickFx telemetry');
  assert.equal(comp2.getAttribute('data-ag-cs-prism-box'), '1', 'switching back to obsidian must restore composer prism rim');

  // Switch back to bloodborne, trigger Canvas 2D click VFX, then run buildRemoveScript -> zero residue!
  api.applyTheme('bloodborne');
  assert.ok(doc2.getElementById('orca-prism-composer-altar'));
  assert.ok(doc2.getElementById('orca-prism-blood-chat-canvas'));
  const bloodCanvas = doc2.getElementById('orca-prism-blood-click-canvas');
  assert.ok(bloodCanvas, 'switching back to bloodborne must mount #orca-prism-blood-click-canvas');
  ctx2.dispatchEvent({ type: 'pointerdown', button: 0, clientX: 420, clientY: 360, target: doc2.body });
  const fxState = ctx2.__orcaBloodClickFx.getState();
  assert.equal(fxState.mounted, true);
  assert.equal(fxState.active, true, 'click must activate canvas physics loop');
  assert.equal(fxState.renderMode, 'canvas-physics');
  assert.equal(fxState.activeBurstCount, 1);
  assert.equal(fxState.totalClicks, 1);
  assert.ok(fxState.lastBurstParticles >= 35, `expected >= 35 physics particles, got ${fxState.lastBurstParticles}`);
  assert.deepEqual(ctx2.__orcaPrismRuntime.getState().bloodClickFx, fxState);
  assert.equal(doc2.querySelectorAll('.orca-bb-strike').length, 0, 'must NOT spawn old cartoon DOM .orca-bb-strike');
  assert.equal(doc2.querySelectorAll('#orca-prism-click-ripples .orca-click-ripple').length, 0, 'must replace generic neon click circle');

  vm.runInNewContext(buildRemoveScript(), ctx2, { filename: 'remove-altar-test.js' });
  assert.equal(doc2.getElementById('orca-prism-composer-altar'), null);
  assert.equal(doc2.getElementById('orca-prism-blood-chat-canvas'), null, 'buildRemoveScript must remove #orca-prism-blood-chat-canvas');
  assert.equal(doc2.getElementById('orca-prism-blood-click-canvas'), null, 'buildRemoveScript must remove #orca-prism-blood-click-canvas');
  assert.equal(ctx2.__orcaBloodClickFx, undefined, 'buildRemoveScript must delete window.__orcaBloodClickFx');
  assert.equal(ctx2.__orcaBloodChatTentacles, undefined, 'buildRemoveScript must delete window.__orcaBloodChatTentacles');
  assert.equal(ctx2.__orcaComposerAltar, undefined, 'buildRemoveScript must delete window.__orcaComposerAltar');
  assert.equal(ctx2.__orcaPrismRuntime, undefined, 'buildRemoveScript must delete window.__orcaPrismRuntime');
  assert.equal(doc2.documentElement.getAttribute('data-orca-bb-live-chat-tentacles'), null);
  assert.equal(doc2.querySelectorAll('[data-orca-prism-blood-chat]').length, 0);
  for (const prop of ['--orca-bb-bubble-orn-tl', '--orca-bb-bubble-orn-br', '--orca-bb-card-orn-tl', '--orca-bb-card-orn-br']) {
    assert.equal(doc2.documentElement.style.getPropertyValue(prop), '', `buildRemoveScript must clear ${prop}`);
  }
  assert.equal(doc2.querySelectorAll('[data-orca-prism-composer-altar]').length, 0);
  assert.equal(doc2.querySelectorAll('.orca-bb-strike').length, 0);
  assert.equal(doc2.querySelectorAll('.orca-bb-tentacle').length, 0);
  assert.equal(doc2.documentElement.getAttribute('data-orca-prism-click-fx'), null);
  assert.equal(doc2.documentElement.getAttribute('data-orca-prism-composer-frame'), null);
});

test('orca-composer-altar.js animates tentacles, creeping oxblood rivulets, dripping beads, passive pointer twitch, and reducedMotion/hidden pause', () => {
  const altarMod = loadUmdModule('src/orca-composer-altar.js');
  const doc = createFakeDom();
  const winListeners = new Map();
  let nextRafId = 1;
  const rafQueue = new Map();
  const cancelledRafs = [];
  let fakeNow = 2000;
  const origPerfNow = globalThis.performance.now;
  globalThis.performance.now = () => fakeNow;

  try {
    const composerCard = doc.createElement('div');
    composerCard.className = 'native-chat-composer-card';
    composerCard._rect = { left: 260, top: 610, width: 680, height: 112 };
    doc.body.appendChild(composerCard);

    class MockResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    }

    const win = {
      innerWidth: 1280,
      innerHeight: 800,
      devicePixelRatio: 1,
      ResizeObserver: MockResizeObserver,
      requestAnimationFrame(fn) {
        const id = nextRafId++;
        rafQueue.set(id, fn);
        return id;
      },
      cancelAnimationFrame(id) {
        cancelledRafs.push(id);
        rafQueue.delete(id);
      },
      matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
      addEventListener(type, fn) {
        if (!winListeners.has(type)) winListeners.set(type, []);
        winListeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const arr = winListeners.get(type);
        if (!arr) return;
        const idx = arr.indexOf(fn);
        if (idx >= 0) arr.splice(idx, 1);
      },
      dispatchEvent(ev) {
        for (const fn of [...(winListeners.get(ev.type) || [])]) fn(ev);
      },
      getComputedStyle: () => ({ getPropertyValue: () => '' }),
    };
    doc.defaultView = win;

    const ctl = altarMod.createComposerAltarController({
      doc,
      win,
      reducedMotion: false,
      performanceMode: 'balanced',
      motionLevel: 'ultra',
    });

    const st0 = ctl.getState();
    assert.equal(st0.mounted, true);
    assert.equal(st0.visible, true);
    assert.equal(st0.animating, true);
    assert.equal(st0.targetFps, 60);
    assert.ok(st0.rivuletCount >= 12, 'must expose creeping rivulet count');
    assert.equal(st0.tentacleBloodDropCount, 4, 'must expose flank tentacle blood drop count');

    // Step initial layout/frame + advance 700ms cleanly
    ctl.advanceTime(0);
    const snap0 = ctl.getState().motionSnapshot;
    const fc0 = ctl.getState().frameCount;
    assert.ok(snap0.tips.length === 6);
    assert.ok(snap0.rivulets.length >= 6);
    assert.ok(snap0.drops.length >= 8);

    ctl.advanceTime(700);
    const st1 = ctl.getState();
    const snap1 = st1.motionSnapshot;
    assert.ok(st1.frameCount > fc0, 'frameCount must advance across ticks');

    const tipDist = Math.max(
      ...snap0.tips.map((t0, i) => Math.hypot(snap1.tips[i].x - t0.x, snap1.tips[i].y - t0.y))
    );
    assert.ok(tipDist > 0.35, `composer tentacle tips must visibly move over time in rest state (maxDelta=${tipDist.toFixed(3)})`);

    const rivMoved = snap0.rivulets.some((r0) => {
      const r1 = snap1.rivulets.find((x) => x.id === r0.id);
      return r1 && (Math.abs(r1.u - r0.u) > 0.01 || Math.hypot(r1.x - r0.x, r1.y - r0.y) > 0.25);
    });
    assert.equal(rivMoved, true, 'creeping oxblood rivulets must advance along composer tentacles');

    const dropMoved = snap0.drops.some((d0) => {
      const d1 = snap1.drops.find((x) => x.id === d0.id);
      return d1 && (Math.abs(d1.y - d0.y) > 0.15 || Math.abs(d1.p - d0.p) > 0.05);
    });
    assert.equal(dropMoved, true, 'meniscus blood droplets must swell/drip over time');

    // Passive pointermove near L1 top-left coil triggers pointerActive & subtle organic recoil
    const l1Before = ctl.getState().motionSnapshot.tips[0];
    win.dispatchEvent({ type: 'pointermove', clientX: 260 + 55, clientY: 610 - 4 });
    ctl.advanceTime(32);
    assert.equal(ctl.getState().pointerActive, true);
    const l1After = ctl.getState().motionSnapshot.tips[0];
    assert.ok(Math.hypot(l1After.x - l1Before.x, l1After.y - l1Before.y) > 0.05, 'pointer proximity must nudge nearby tentacle');

    // Eco performanceMode switches targetFps to 30
    ctl.sync({ performanceMode: 'eco' });
    assert.equal(ctl.getState().targetFps, 30);

    // doc.hidden pauses animation loop cleanly
    doc.hidden = true;
    doc.dispatchEvent({ type: 'visibilitychange' });
    assert.equal(ctl.getState().animating, false, 'document.hidden must pause composer altar animation');
    assert.ok(cancelledRafs.length >= 1, 'document.hidden must cancel queued rAF');
    doc.hidden = false;
    doc.dispatchEvent({ type: 'visibilitychange' });
    assert.equal(ctl.getState().animating, true);

    // reducedMotion pauses animation loop cleanly
    ctl.setState({ reducedMotion: true });
    assert.equal(ctl.getState().animating, false, 'reducedMotion must pause composer altar animation');

    ctl.dispose();
    assert.equal(winListeners.get('pointermove')?.length || 0, 0, 'dispose must remove passive pointermove listener');
  } finally {
    globalThis.performance.now = origPerfNow;
  }
});

test('orca-blood-chat-tentacles.js tracks visible bubbles/cards/code blocks within scroll clipRect, animates tentacles & blood, suppresses static PNG duplicates, and tears down cleanly', () => {
  const altarMod = loadUmdModule('src/orca-composer-altar.js');
  const chatMod = loadUmdModule('src/orca-blood-chat-tentacles.js');
  assert.equal(typeof chatMod.createBloodChatTentaclesController, 'function');

  const doc = createFakeDom();
  const winListeners = new Map();
  let nextRafId = 1;
  const rafQueue = new Map();
  const cancelledRafs = [];
  let fakeNow = 5000;
  const origPerfNow = globalThis.performance.now;
  globalThis.performance.now = () => fakeNow;

  try {
    const tabStrip = doc.createElement('div');
    tabStrip.setAttribute('data-tab-group-strip-id', 'main');
    tabStrip._rect = { left: 260, top: 0, width: 820, height: 38, right: 1080, bottom: 38 };
    doc.body.appendChild(tabStrip);

    const scrollBox = doc.createElement('div');
    scrollBox.setAttribute('data-native-chat-scroll', '1');
    scrollBox._rect = { left: 260, top: 38, width: 820, height: 530, right: 1080, bottom: 568 };
    doc.body.appendChild(scrollBox);

    const chatRoot = doc.createElement('section');
    chatRoot.setAttribute('data-native-chat-root', '1');
    chatRoot._rect = { left: 260, top: 38, width: 820, height: 680, right: 1080, bottom: 718 };
    scrollBox.appendChild(chatRoot);

    // Off-screen user bubble (must be culled by scroll clipRect!)
    const offscreenAuthor = doc.createElement('div');
    offscreenAuthor.setAttribute('data-native-chat-message-author', 'user');
    const offscreenBubble = doc.createElement('div');
    offscreenBubble.className = 'bg-chat-user-surface';
    offscreenBubble._rect = { left: 600, top: -240, width: 320, height: 48, right: 920, bottom: -192 };
    offscreenAuthor.appendChild(offscreenBubble);
    chatRoot.appendChild(offscreenAuthor);

    // Visible user bubble
    const visAuthor = doc.createElement('div');
    visAuthor.setAttribute('data-native-chat-message-author', 'user');
    const visBubble = doc.createElement('div');
    visBubble.className = 'bg-chat-user-surface';
    visBubble._rect = { left: 560, top: 120, width: 360, height: 64, right: 920, bottom: 184 };
    visAuthor.appendChild(visBubble);
    chatRoot.appendChild(visAuthor);

    // Visible changed-files card
    const chatCard = doc.createElement('div');
    chatCard.className = 'group/chat-card';
    chatCard._rect = { left: 320, top: 220, width: 580, height: 84, right: 900, bottom: 304 };
    chatRoot.appendChild(chatCard);

    // Visible code block
    const codeBlk = doc.createElement('div');
    codeBlk.setAttribute('data-native-chat-code-block', '1');
    codeBlk._rect = { left: 320, top: 340, width: 580, height: 110, right: 900, bottom: 450 };
    chatRoot.appendChild(codeBlk);

    // Composer below scroll box
    const comp = doc.createElement('div');
    comp.className = 'native-chat-composer-card';
    comp._rect = { left: 320, top: 588, width: 580, height: 100, right: 900, bottom: 688 };
    doc.body.appendChild(comp);

    class MockResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    }

    const win = {
      innerWidth: 1280,
      innerHeight: 800,
      devicePixelRatio: 2,
      ResizeObserver: MockResizeObserver,
      requestAnimationFrame(fn) {
        const id = nextRafId++;
        rafQueue.set(id, fn);
        return id;
      },
      cancelAnimationFrame(id) {
        cancelledRafs.push(id);
        rafQueue.delete(id);
      },
      addEventListener(type, fn) {
        if (!winListeners.has(type)) winListeners.set(type, []);
        winListeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const arr = winListeners.get(type);
        if (!arr) return;
        const idx = arr.indexOf(fn);
        if (idx >= 0) arr.splice(idx, 1);
      },
      getComputedStyle: () => ({ overflowY: 'auto' }),
    };
    doc.defaultView = win;

    const ctl = chatMod.createBloodChatTentaclesController({
      doc,
      win,
      reducedMotion: false,
      performanceMode: 'balanced',
      motionLevel: 'ultra',
      primitives: altarMod.BLOOD_PRIMITIVES,
    });

    const canvas = doc.getElementById('orca-prism-blood-chat-canvas');
    assert.ok(canvas, '#orca-prism-blood-chat-canvas must mount');
    assert.equal(canvas.getAttribute('data-orca-prism-blood-chat'), '1');
    assert.equal(doc.documentElement.getAttribute('data-orca-bb-live-chat-tentacles'), '1', 'must suppress static PNG overlays while live tentacles are active');

    const st0 = ctl.getState();
    assert.equal(st0.mounted, true);
    assert.equal(st0.visible, true);
    assert.equal(st0.animating, true);
    assert.equal(st0.trackedTargets, 3, 'must track only the 3 visible dialog boxes and cull off-screen bubble');
    assert.ok(st0.tentacleCount >= 6, `expected >= 6 dialog tentacles, got ${st0.tentacleCount}`);
    assert.ok(st0.rivuletCount >= 6, `expected >= 6 dialog rivulets, got ${st0.rivuletCount}`);
    assert.ok(st0.bloodDropCount >= 6, `expected >= 6 dialog blood drops, got ${st0.bloodDropCount}`);
    assert.ok(st0.clipRect.top >= 38 && st0.clipRect.bottom <= 568 && st0.clipRect.left >= 260 && st0.clipRect.right <= 1080);

    // Advance simulation 700ms -> assert dialog tentacle tips, rivulets & droplets move!
    const snap0 = st0.motionSnapshot;
    const fc0 = st0.frameCount;
    ctl.advanceTime(700);
    const st1 = ctl.getState();
    const snap1 = st1.motionSnapshot;
    assert.ok(st1.frameCount > fc0, 'dialog tentacles frameCount must advance');

    const maxTipDelta = Math.max(
      ...snap0.tips.map((t0, i) => Math.hypot(snap1.tips[i].x - t0.x, snap1.tips[i].y - t0.y))
    );
    assert.ok(maxTipDelta > 0.35, `dialog tentacle tips must visibly move over time (maxDelta=${maxTipDelta.toFixed(3)})`);

    const rivMoved = snap0.rivulets.some((r0) => {
      const r1 = snap1.rivulets.find((x) => x.id === r0.id);
      return r1 && (Math.abs(r1.u - r0.u) > 0.01 || Math.hypot(r1.x - r0.x, r1.y - r0.y) > 0.25);
    });
    assert.equal(rivMoved, true, 'dialog creeping oxblood rivulets must advance over time');

    const dropMoved = snap0.drops.some((d0) => {
      const d1 = snap1.drops.find((x) => x.id === d0.id);
      return d1 && (Math.abs(d1.y - d0.y) > 0.12 || Math.abs(d1.p - d0.p) > 0.04);
    });
    assert.equal(dropMoved, true, 'dialog blood droplets must swell/drip over time');

    // document.hidden pauses rAF cleanly
    doc.hidden = true;
    doc.dispatchEvent({ type: 'visibilitychange' });
    assert.equal(ctl.getState().animating, false);
    assert.ok(cancelledRafs.length >= 1);
    doc.hidden = false;
    doc.dispatchEvent({ type: 'visibilitychange' });
    assert.equal(ctl.getState().animating, true);

    // reducedMotion pauses rAF and clears live attr for static fallback
    ctl.setState({ reducedMotion: true });
    assert.equal(ctl.getState().animating, false);
    assert.equal(doc.documentElement.getAttribute('data-orca-bb-live-chat-tentacles'), null, 'reducedMotion must clear live attr to allow static fallback');

    ctl.dispose();
    assert.equal(doc.getElementById('orca-prism-blood-chat-canvas'), null);
    assert.equal(doc.documentElement.getAttribute('data-orca-bb-live-chat-tentacles'), null);
    assert.equal(winListeners.get('resize')?.length || 0, 0);
    assert.equal(winListeners.get('scroll')?.length || 0, 0);
  } finally {
    globalThis.performance.now = origPerfNow;
  }
});

test('Bloodborne tentacle & blood animation maintains strict C1 continuity (zero phase jump/restart/remount) across clicks, focus, streaming, and identical updateConfig at t >= 50s', () => {
  const altarMod = loadUmdModule('src/orca-composer-altar.js');
  const chatMod = loadUmdModule('src/orca-blood-chat-tentacles.js');

  const doc = createFakeDom();
  doc.head = doc.createElement('head');
  doc.documentElement.insertBefore(doc.head, doc.body);

  const tabStrip = doc.createElement('div');
  tabStrip.setAttribute('data-tab-group-strip-id', 'main');
  tabStrip._rect = { left: 260, top: 0, width: 820, height: 38, right: 1080, bottom: 38 };
  doc.body.appendChild(tabStrip);

  const scrollBox = doc.createElement('div');
  scrollBox.setAttribute('data-native-chat-scroll', '1');
  scrollBox._rect = { left: 260, top: 38, width: 820, height: 530, right: 1080, bottom: 568 };
  doc.body.appendChild(scrollBox);

  const chatRoot = doc.createElement('section');
  chatRoot.setAttribute('data-native-chat-root', '1');
  chatRoot._rect = { left: 260, top: 38, width: 820, height: 680, right: 1080, bottom: 718 };
  scrollBox.appendChild(chatRoot);

  const visAuthor = doc.createElement('div');
  visAuthor.setAttribute('data-native-chat-message-author', 'user');
  const visBubble = doc.createElement('div');
  visBubble.className = 'bg-chat-user-surface';
  visBubble._rect = { left: 560, top: 120, width: 360, height: 64, right: 920, bottom: 184 };
  visAuthor.appendChild(visBubble);
  chatRoot.appendChild(visBubble.parentNode);

  const chatCard = doc.createElement('div');
  chatCard.className = 'group/chat-card';
  chatCard._rect = { left: 320, top: 220, width: 580, height: 84, right: 900, bottom: 304 };
  chatRoot.appendChild(chatCard);

  const composerCard = doc.createElement('div');
  composerCard.className = 'native-chat-composer-card';
  composerCard._rect = { left: 260, top: 610, width: 680, height: 112, right: 940, bottom: 722 };
  const editor = doc.createElement('div');
  editor.setAttribute('contenteditable', 'true');
  composerCard.appendChild(editor);
  doc.body.appendChild(composerCard);

  const winListeners = new Map();
  let nextRafId = 1;
  const rafQueue = new Map();
  let fakeNow = 10000;
  const origPerfNow = globalThis.performance.now;
  globalThis.performance.now = () => fakeNow;

  try {
    class MockResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    }

    const win = {
      innerWidth: 1280,
      innerHeight: 800,
      devicePixelRatio: 1,
      ResizeObserver: MockResizeObserver,
      requestAnimationFrame(fn) {
        const id = nextRafId++;
        rafQueue.set(id, fn);
        return id;
      },
      cancelAnimationFrame(id) {
        rafQueue.delete(id);
      },
      matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
      addEventListener(type, fn) {
        if (!winListeners.has(type)) winListeners.set(type, []);
        winListeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const arr = winListeners.get(type);
        if (!arr) return;
        const idx = arr.indexOf(fn);
        if (idx >= 0) arr.splice(idx, 1);
      },
      dispatchEvent(ev) {
        for (const fn of [...(winListeners.get(ev.type) || [])]) fn(ev);
      },
      getComputedStyle: () => ({ overflowY: 'auto', getPropertyValue: () => '' }),
    };
    doc.defaultView = win;

    const chatCtl = chatMod.createBloodChatTentaclesController({
      doc,
      win,
      reducedMotion: false,
      performanceMode: 'balanced',
      motionLevel: 'ultra',
      primitives: altarMod.BLOOD_PRIMITIVES,
    });
    const altarCtl = altarMod.createComposerAltarController({
      doc,
      win,
      reducedMotion: false,
      performanceMode: 'balanced',
      motionLevel: 'ultra',
      getChatTentaclesState: () => chatCtl.getState(),
    });

    const altarCanvasRef = doc.getElementById('orca-prism-composer-altar')?.querySelector('.orca-bb-altar-canvas');
    const chatCanvasRef = doc.getElementById('orca-prism-blood-chat-canvas');
    assert.ok(altarCanvasRef && chatCanvasRef, 'both Bloodborne canvases must mount');

    // Advance both controllers through t = 50.0s so any t * variableSpeed bug explodes immediately
    altarCtl.advanceTime(0);
    chatCtl.advanceTime(0);
    altarCtl.advanceTime(50000);
    chatCtl.advanceTime(50000);
    fakeNow += 50000;

    let worstAltarTipDelta = 0;
    let worstChatTipDelta = 0;
    let maxRivDelta = 0;
    let maxDropDelta = 0;

    const assertStepContinuity = (label, prevAltar, nextAltar, prevChat, nextChat) => {
      assert.equal(
        doc.getElementById('orca-prism-composer-altar')?.querySelector('.orca-bb-altar-canvas'),
        altarCanvasRef,
        `${label}: composer altar canvas DOM node identity must never change`
      );
      assert.equal(
        doc.getElementById('orca-prism-blood-chat-canvas'),
        chatCanvasRef,
        `${label}: blood chat canvas DOM node identity must never change`
      );
      assert.ok(nextAltar.frameCount > prevAltar.frameCount, `${label}: altar frameCount must strictly increase`);
      assert.ok(nextChat.frameCount > prevChat.frameCount, `${label}: chat frameCount must strictly increase`);

      for (const t0 of prevAltar.motionSnapshot.tips) {
        const t1 = nextAltar.motionSnapshot.tips.find((x) => x.id === t0.id);
        assert.ok(t1, `${label}: missing altar tip ${t0.id}`);
        const d = Math.hypot(t1.x - t0.x, t1.y - t0.y);
        if (d > worstAltarTipDelta) worstAltarTipDelta = d;
        assert.ok(d < 2.5, `${label}: altar tip ${t0.id} teleported ${d.toFixed(3)}px >= 2.5px`);
      }

      for (const t0 of prevChat.motionSnapshot.tips) {
        const t1 = nextChat.motionSnapshot.tips.find((x) => x.id === t0.id);
        assert.ok(t1, `${label}: missing chat tip ${t0.id}`);
        const d = Math.hypot(t1.x - t0.x, t1.y - t0.y);
        if (d > worstChatTipDelta) worstChatTipDelta = d;
        assert.ok(d < 2.5, `${label}: chat tip ${t0.id} teleported ${d.toFixed(3)}px >= 2.5px`);
      }

      for (const [scope, prevSnap, nextSnap] of [
        ['altar', prevAltar.motionSnapshot, nextAltar.motionSnapshot],
        ['chat', prevChat.motionSnapshot, nextChat.motionSnapshot],
      ]) {
        for (const r0 of prevSnap.rivulets) {
          const r1 = nextSnap.rivulets.find((x) => x.id === r0.id);
          if (!r1) continue;
          const du = (r1.u - r0.u + 1) % 1;
          if (du > maxRivDelta) maxRivDelta = du;
          assert.ok(du >= 0 && du < 0.05, `${label} (${scope}): rivulet ${r0.id} phase jumped (${r0.u} -> ${r1.u}, du=${du.toFixed(4)})`);
        }
        for (const d0 of prevSnap.drops) {
          const d1 = nextSnap.drops.find((x) => x.id === d0.id);
          assert.ok(d1, `${label} (${scope}): missing drop ${d0.id}`);
          const dp = (d1.p - d0.p + 1) % 1;
          if (dp > maxDropDelta) maxDropDelta = dp;
          assert.ok(dp >= 0 && dp < 0.05, `${label} (${scope}): drop ${d0.id} phase jumped (${d0.p} -> ${d1.p}, dp=${dp.toFixed(4)})`);
        }
      }
    };

    const stepTransition = (label, triggerFn) => {
      const prevAltar = altarCtl.getState();
      const prevChat = chatCtl.getState();
      triggerFn();
      fakeNow += 16.7;
      altarCtl.advanceTime(16.7);
      chatCtl.advanceTime(16.7);
      const nextAltar = altarCtl.getState();
      const nextChat = chatCtl.getState();
      assertStepContinuity(label, prevAltar, nextAltar, prevChat, nextChat);
    };

    // 1. Click inside composer (rest -> focus) with realistic pointermove near L1 + click
    stepTransition('click-inside-composer (rest -> focus)', () => {
      win.dispatchEvent({ type: 'pointermove', clientX: 260 + 55, clientY: 610 - 4 });
      doc.activeElement = editor;
      doc.dispatchEvent({ type: 'focusin', target: editor });
    });
    assert.equal(altarCtl.getState().state, 'focus');

    // 2. Click on chat bubble (focus -> rest)
    stepTransition('click-chat-bubble (focus -> rest)', () => {
      doc.activeElement = doc.body;
      doc.dispatchEvent({ type: 'focusout', target: editor });
      win.dispatchEvent({ type: 'pointerdown', button: 0, clientX: 640, clientY: 150, target: visBubble });
    });
    assert.equal(altarCtl.getState().state, 'rest');

    // 3. Click outside composer onto chat card while pointer sits outside
    stepTransition('click-outside-composer (chat-card)', () => {
      win.dispatchEvent({ type: 'pointerdown', button: 0, clientX: 420, clientY: 250, target: chatCard });
    });

    // 4. Streaming transitions (rest -> streaming -> rest)
    stepTransition('streaming-start (rest -> streaming)', () => {
      altarCtl.setState({ streaming: true });
      chatCtl.setState({ streaming: true });
    });
    assert.equal(altarCtl.getState().state, 'streaming');

    stepTransition('streaming-stop (streaming -> rest)', () => {
      altarCtl.setState({ streaming: false });
      chatCtl.setState({ streaming: false });
    });
    assert.equal(altarCtl.getState().state, 'rest');

    // 5. Controller sync() with identical options
    stepTransition('controller-sync-identical', () => {
      altarCtl.sync({ streaming: false, reducedMotion: false, performanceMode: 'balanced', motionLevel: 'ultra' });
      chatCtl.sync({ streaming: false, reducedMotion: false, performanceMode: 'balanced', motionLevel: 'ultra' });
    });

    assert.ok(worstAltarTipDelta < 2.5, `worstAltarTipDelta=${worstAltarTipDelta.toFixed(3)}px`);
    assert.ok(worstChatTipDelta < 2.5, `worstChatTipDelta=${worstChatTipDelta.toFixed(3)}px`);
    assert.ok(maxRivDelta >= 0 && maxRivDelta < 0.05, `maxRivDelta=${maxRivDelta.toFixed(4)}`);
    assert.ok(maxDropDelta >= 0 && maxDropDelta < 0.05, `maxDropDelta=${maxDropDelta.toFixed(4)}`);
    console.log(
      `[unit] bloodborne click continuity @50s: worstAltarTipDelta=${worstAltarTipDelta.toFixed(3)}px worstChatTipDelta=${worstChatTipDelta.toFixed(3)}px maxRivDelta=${maxRivDelta.toFixed(4)} maxDropDelta=${maxDropDelta.toFixed(4)}`
    );

    altarCtl.dispose();
    chatCtl.dispose();

    // 6. Full runtime mountOrcaPrism: verify updateConfig() with identical Bloodborne config NEVER remounts/resets canvases!
    const docRt = createFakeDom();
    docRt.head = docRt.createElement('head');
    docRt.documentElement.insertBefore(docRt.head, docRt.body);
    const compRt = docRt.createElement('div');
    compRt.className = 'native-chat-composer-card';
    compRt._rect = { left: 260, top: 610, width: 680, height: 112, right: 940, bottom: 722 };
    docRt.body.appendChild(compRt);
    const scrollRt = docRt.createElement('div');
    scrollRt.setAttribute('data-native-chat-scroll', '1');
    scrollRt._rect = { left: 260, top: 38, width: 820, height: 530, right: 1080, bottom: 568 };
    const chatRt = docRt.createElement('section');
    chatRt.setAttribute('data-native-chat-root', '1');
    chatRt._rect = { left: 260, top: 38, width: 820, height: 680, right: 1080, bottom: 718 };
    const authRt = docRt.createElement('div');
    authRt.setAttribute('data-native-chat-message-author', 'user');
    const bubRt = docRt.createElement('div');
    bubRt.className = 'bg-chat-user-surface';
    bubRt._rect = { left: 560, top: 120, width: 360, height: 64, right: 920, bottom: 184 };
    authRt.appendChild(bubRt);
    chatRt.appendChild(authRt);
    scrollRt.appendChild(chatRt);
    docRt.body.appendChild(scrollRt);

    const bundle = buildInjectBundle({ theme: 'bloodborne', homeRipple: false, convAura: false, mascot: 'off' }, { themesDir: null });
    const rtWinListeners = new Map();
    const ctxRt = {
      document: docRt,
      console,
      Date,
      Math,
      Number,
      String,
      Array,
      Object,
      Map,
      Set,
      WeakMap,
      Promise,
      JSON,
      RegExp,
      Error,
      location: { href: 'file:///app/index.html' },
      navigator: { language: 'en-US' },
      innerWidth: 1280,
      innerHeight: 800,
      devicePixelRatio: 1,
      performance: globalThis.performance,
      MutationObserver: class { observe() {} disconnect() {} },
      ResizeObserver: MockResizeObserver,
      requestAnimationFrame: () => 0,
      cancelAnimationFrame: () => {},
      addEventListener(type, fn) {
        if (!rtWinListeners.has(type)) rtWinListeners.set(type, []);
        rtWinListeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const arr = rtWinListeners.get(type);
        if (!arr) return;
        const idx = arr.indexOf(fn);
        if (idx >= 0) arr.splice(idx, 1);
      },
      dispatchEvent(ev) {
        for (const fn of [...(rtWinListeners.get(ev.type) || [])]) fn(ev);
      },
      matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
      getComputedStyle: () => ({ overflowY: 'auto', getPropertyValue: () => '' }),
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
    };
    ctxRt.globalThis = ctxRt;
    ctxRt.window = ctxRt;
    docRt.defaultView = ctxRt;

    vm.runInNewContext(bundle.script, ctxRt, { filename: 'inject-bloodborne-continuity.js' });
    const rtApi = ctxRt.__orcaPrism;
    const rtAltarCanvas0 = docRt.getElementById('orca-prism-composer-altar')?.querySelector('.orca-bb-altar-canvas');
    const rtChatCanvas0 = docRt.getElementById('orca-prism-blood-chat-canvas');
    ctxRt.__orcaComposerAltar.advanceTime(50000);
    ctxRt.__orcaBloodChatTentacles.advanceTime(50000);
    const fcAltarBeforeCfg = ctxRt.__orcaComposerAltar.getState().frameCount;
    const fcChatBeforeCfg = ctxRt.__orcaBloodChatTentacles.getState().frameCount;

    rtApi.updateConfig({ ...rtApi.config });
    ctxRt.__orcaComposerAltar.advanceTime(16.7);
    ctxRt.__orcaBloodChatTentacles.advanceTime(16.7);

    assert.equal(
      docRt.getElementById('orca-prism-composer-altar')?.querySelector('.orca-bb-altar-canvas'),
      rtAltarCanvas0,
      'updateConfig() with identical config must preserve composer altar canvas node identity'
    );
    assert.equal(
      docRt.getElementById('orca-prism-blood-chat-canvas'),
      rtChatCanvas0,
      'updateConfig() with identical config must preserve blood chat canvas node identity'
    );
    assert.ok(ctxRt.__orcaComposerAltar.getState().frameCount > fcAltarBeforeCfg, 'identical updateConfig() must never reset altar frameCount');
    assert.ok(ctxRt.__orcaBloodChatTentacles.getState().frameCount > fcChatBeforeCfg, 'identical updateConfig() must never reset chat frameCount');
    rtApi.destroy();
  } finally {
    globalThis.performance.now = origPerfNow;
  }
});

test('orca-blood-click-fx.js enforces zero idle CPU, DPR resize, burst/particle caps, reduced-motion, and clean teardown', () => {
  const bloodMod = loadUmdModule('src/orca-blood-click-fx.js');
  const doc = createFakeDom();
  const winListeners = new Map();
  let fakeNow = 1000;
  let nextRafId = 1;
  const rafQueue = new Map();
  const cancelledRafs = [];
  let reduced = false;

  const origPerfNow = globalThis.performance.now;
  globalThis.performance.now = () => fakeNow;
  try {
    const win = {
      innerWidth: 1200,
      innerHeight: 750,
      devicePixelRatio: 2,
      requestAnimationFrame(fn) {
        const id = nextRafId++;
        rafQueue.set(id, fn);
        return id;
      },
      cancelAnimationFrame(id) {
        cancelledRafs.push(id);
        rafQueue.delete(id);
      },
      addEventListener(type, fn) {
        if (!winListeners.has(type)) winListeners.set(type, []);
        winListeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const arr = winListeners.get(type);
        if (!arr) return;
        const idx = arr.indexOf(fn);
        if (idx >= 0) arr.splice(idx, 1);
      },
      dispatchEvent(ev) {
        for (const fn of [...(winListeners.get(ev.type) || [])]) fn(ev);
      },
    };

    const ctl = bloodMod.createBloodClickFxController({
      doc,
      win,
      isMotionReduced: () => reduced,
    });

    const canvas = doc.getElementById('orca-prism-blood-click-canvas');
    assert.ok(canvas, 'must mount #orca-prism-blood-click-canvas');
    assert.equal(canvas.width, 2400, 'must scale backing store width by DPR=2');
    assert.equal(canvas.height, 1500, 'must scale backing store height by DPR=2');
    assert.equal(rafQueue.size, 0, 'zero idle CPU: no rAF scheduled before any click');
    assert.equal(ctl.getState().active, false);

    // Resize updates backing store cleanly
    win.innerWidth = 900;
    win.innerHeight = 600;
    win.dispatchEvent({ type: 'resize' });
    assert.equal(canvas.width, 1800);
    assert.equal(canvas.height, 1200);

    // Rapid multi-clicking caps concurrent bursts at 6
    for (let i = 0; i < 8; i += 1) {
      win.dispatchEvent({ type: 'pointerdown', button: 0, clientX: 200 + i * 20, clientY: 300, target: doc.body });
    }
    assert.equal(ctl.getState().totalClicks, 8);
    assert.equal(ctl.getState().activeBurstCount, 6, 'must cap active bursts at MAX_CONCURRENT_BURSTS=6');
    assert.equal(ctl.getState().active, true);
    assert.equal(rafQueue.size, 1, 'only one single rAF loop scheduled for all concurrent bursts');

    // Advance time past full lifetime (~800ms) -> auto-stops rAF and returns active=false
    fakeNow += 820;
    const pendingFns = [...rafQueue.entries()];
    rafQueue.clear();
    for (const [, fn] of pendingFns) fn(fakeNow);
    assert.equal(ctl.getState().activeBurstCount, 0, 'all expired bursts must be cleared');
    assert.equal(ctl.getState().active, false, 'active must return false once bursts finish');
    assert.equal(rafQueue.size, 0, 'rAF loop must auto-stop when idle');

    // Reduced-motion mode renders grounded glint/mist pulse without ballistic droplets
    reduced = true;
    win.dispatchEvent({ type: 'pointerdown', button: 0, clientX: 400, clientY: 320, target: doc.body });
    assert.equal(ctl.getState().activeBurstCount, 1);
    assert.equal(ctl.getState().lastBurstParticles, 1, 'reduced motion should spawn only subtle mist pulse');

    // Dispose cancels rAF, removes canvas, strips listeners, deletes global
    ctl.dispose();
    assert.ok(cancelledRafs.length >= 1, 'dispose must cancel pending rAF');
    assert.equal(doc.getElementById('orca-prism-blood-click-canvas'), null);
    assert.equal((winListeners.get('resize') || []).length, 0);
    assert.equal((winListeners.get('pointerdown') || []).length, 0);
    assert.equal(ctl.getState().mounted, false);
    assert.equal(ctl.getState().active, false);
  } finally {
    globalThis.performance.now = origPerfNow;
  }
});

test('all 9 built-in themes + custom themes resolve chat transcript & typography CSS vars cleanly', () => {
  const expectedIds = [
    'obsidian',
    'vampire',
    'ember',
    'sakura-noir',
    'cyber-jade',
    'aurum-sovereign',
    'cyberpunk-2077',
    'bloodborne',
    'warhammer-chaos',
  ];
  const resolved = resolveActiveTheme({ theme: 'bloodborne' }, { rootDir: REPO_ROOT, themesDir: null });

  const requiredChatKeys = [
    'foreground',
    'foregroundStrong',
    'foregroundFaint',
    'boldForeground',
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
  ];

  const requiredCssVars = [
    '--orca-chat-user-bg:',
    '--orca-chat-card-bg:',
    '--orca-chat-heading-color:',
    '--orca-chat-bold-color:',
    '--orca-chat-link-color:',
    '--orca-chat-inline-code-bg:',
    '--orca-chat-inline-code-fg:',
    '--orca-chat-code-bg:',
    '--orca-chat-rail:',
    '--chat-foreground:',
    '--chat-foreground-strong:',
    '--chat-foreground-faint:',
    '--chat-bold-foreground:',
    '--chat-link:',
    '--chat-user-surface:',
    '--chat-user-border:',
    '--chat-code-surface:',
    '--chat-code-border:',
    '--chat-code-foreground:',
    '--chat-inline-code-surface:',
    '--chat-inline-code-border-color:',
    '--chat-inline-code-foreground:',
    '--chat-selection-surface:',
    '--chat-selection-foreground:',
    '--chat-sheet:',
    '--chat-focus-ring:',
  ];

  const userBgs = new Set();
  const cardBgs = new Set();
  const headingColors = new Set();
  const linkColors = new Set();

  for (const id of expectedIds) {
    const theme = resolved.resolvedThemesMap[id];
    assert.ok(theme, `Missing resolved theme ${id}`);
    assert.ok(theme.chat && typeof theme.chat === 'object', `${id} must expose chat palette`);
    for (const k of requiredChatKeys) {
      assert.equal(typeof theme.chat[k], 'string', `${id}.chat.${k} must be a string`);
      assert.ok(theme.chat[k].trim().length > 0, `${id}.chat.${k} must be non-empty`);
    }
    const varsCss = buildThemeCssVars(theme);
    for (const snippet of requiredCssVars) {
      assert.ok(varsCss.includes(snippet), `${id} buildThemeCssVars missing ${snippet}`);
    }
    assert.ok(varsCss.includes(`--chat-bold-foreground: ${theme.chat.boldForeground} !important;`));
    assert.ok(varsCss.includes(`--chat-link: ${theme.chat.link} !important;`));
    assert.ok(varsCss.includes(`--chat-inline-code-foreground: ${theme.chat.inlineCodeForeground} !important;`));

    userBgs.add(theme.chat.userBg);
    cardBgs.add(theme.chat.cardBg);
    headingColors.add(theme.chat.heading);
    linkColors.add(theme.chat.link);
  }

  // Distinctness across themes (no copy-paste defaults)
  assert.equal(userBgs.size, 9, 'All 9 built-in themes must have unique user bubble surface colors');
  assert.equal(cardBgs.size, 9, 'All 9 built-in themes must have unique card surface colors');
  assert.ok(linkColors.size >= 8, 'Built-in themes must have distinct themed link colors');
  assert.notEqual(resolved.resolvedThemesMap.bloodborne.chat.link.toLowerCase(), '#4493f8', 'bloodborne link must not be default blue');
  assert.equal(resolved.resolvedThemesMap.bloodborne.chat.heading, '#E6CBA0');
  assert.equal(resolved.resolvedThemesMap.bloodborne.chat.boldForeground, '#F4D6A4');
  assert.equal(resolved.resolvedThemesMap['cyberpunk-2077'].chat.heading, '#FCEE0A');
  assert.equal(resolved.resolvedThemesMap['cyberpunk-2077'].chat.boldForeground, '#FFF59D');
  assert.equal(resolved.resolvedThemesMap['warhammer-chaos'].chat.heading, '#F3C86B');
  assert.equal(resolved.resolvedThemesMap['warhammer-chaos'].chat.boldForeground, '#F8D88A');

  // Custom theme fallback derivation + validation security checks
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orca-chat-theme-'));
  try {
    fs.writeFileSync(
      path.join(tmpDir, 'emerald-custom.json'),
      JSON.stringify({
        id: 'emerald-custom',
        name: 'Emerald Custom',
        mode: 'dark',
        colors: {
          accent: '#10B981',
          accent2: '#06B6D4',
          tok0: '#34D399',
        },
      })
    );
    const customRes = resolveActiveTheme({ theme: 'emerald-custom' }, { rootDir: REPO_ROOT, themesDir: tmpDir });
    const customChat = customRes.theme.chat;
    assert.ok(customChat.heading.includes('#10B981'), 'custom theme heading must derive from its own accent, not obsidian sky-blue');
    assert.ok(customChat.userBg.includes('#10B981'), 'custom theme userBg must derive from its own accent');
    assert.ok(customChat.boldForeground.includes('#34D399'), 'custom theme boldForeground must derive from its own tok0');
    const customCss = buildThemeCssVars(customRes.theme);
    assert.ok(customCss.includes('--orca-chat-card-bg:'));
    assert.ok(customCss.includes('--chat-bold-foreground:'));

    const unsafeChatValidation = validateThemeObject({
      id: 'bad-chat',
      mode: 'dark',
      chat: { link: 'red; background: url(https://evil.test/x)' },
    });
    assert.equal(unsafeChatValidation.ok, false, 'unsafe CSS injection in chat.* must be rejected');

    // Direct deriveChatPalette call also ignores unsafe values safely
    const sanitized = deriveChatPalette({
      colors: { accent: '#38BDF8' },
      chat: { link: 'red; color: blue' },
    });
    assert.ok(!sanitized.link.includes(';'), 'deriveChatPalette must ignore unsafe CSS values');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // Verify orca-prism.css targets all native Orca chat transcript selectors
  const css = fs.readFileSync(path.join(REPO_ROOT, 'src', 'orca-prism.css'), 'utf8');
  for (const sel of [
    '[data-native-chat-message-author="user"] > div.bg-chat-user-surface',
    '.group\\/chat-card',
    '[data-native-chat-code-block]',
    'pre[data-native-chat-code-content="true"]',
    '.native-chat-markdown',
    '[data-native-chat-rail="true"]',
    '[data-native-chat-rail-tick]',
    '[data-native-chat-tool-run-state]',
    '[data-native-chat-ask-row]',
    '[data-native-chat-receipt]',
    '[data-native-chat-message-tone="faint"]',
    '.text-chat-foreground-faint',
  ]) {
    assert.ok(css.includes(sel), `src/orca-prism.css missing native chat transcript selector: ${sel}`);
  }
});

test('orca-cyberpunk-hud.js mounts ONLY for nightcity-hud, enforces 0 outer 17px border pixels, switches bloodborne <-> cyberpunk-2077 <-> obsidian cleanly, and tears down with zero residue', () => {
  const hudMod = loadUmdModule('src/orca-cyberpunk-hud.js');
  assert.equal(typeof hudMod.createCyberpunkHudController, 'function');

  const doc = createFakeDom();
  doc.head = doc.createElement('head');
  doc.documentElement.insertBefore(doc.head, doc.body);

  const composerCard = doc.createElement('div');
  composerCard.className = 'native-chat-composer-card';
  composerCard._rect = { left: 260, top: 610, width: 680, height: 112 };
  const editor = doc.createElement('div');
  editor.setAttribute('contenteditable', 'true');
  composerCard.appendChild(editor);
  doc.body.appendChild(composerCard);

  const winListeners = new Map();
  let roCb = null;
  class MockResizeObserver {
    constructor(cb) { roCb = cb; }
    observe() {}
    unobserve() {}
    disconnect() { roCb = null; }
  }
  const win = {
    devicePixelRatio: 1,
    ResizeObserver: MockResizeObserver,
    requestAnimationFrame: (fn) => { fn(performance.now()); return 1; },
    cancelAnimationFrame: () => {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = winListeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
  };
  win.globalThis = win;
  win.window = win;
  doc.defaultView = win;

  const ctl = hudMod.createCyberpunkHudController({ doc, win, reducedMotion: true });
  const hudEl = doc.getElementById('orca-prism-cyberpunk-hud');
  assert.ok(hudEl, '#orca-prism-cyberpunk-hud must mount');
  assert.equal(hudEl.getAttribute('data-orca-prism-cyberpunk-hud'), '1');
  assert.equal(hudEl.getAttribute('data-orca-prism-owned'), '1');
  assert.equal(hudEl.getAttribute('data-hud-state'), 'idle');
  assert.equal(ctl.getState().mounted, true);
  assert.equal(ctl.getState().visible, true);
  assert.equal(ctl.getState().bracketCount, 4);
  assert.equal(ctl.getState().hudMode, 'nightcity-hud');
  assert.equal(ctl.getState().chatOrnamentsReady, true);
  assert.equal(ctl.getState().rect.width, 680);

  // Verify 0 painted pixels in outer 17px border & clear center typing interior
  const hudCanvas = hudEl.querySelector('.orca-cp-hud-canvas');
  const boxW = hudCanvas.width;
  const boxH = hudCanvas.height;
  const mockCtx = hudCanvas.getContext('2d');
  const outOfMargin = [];
  const centerInteriorPts = [];
  const fx0 = hudMod.PAD_X;
  const fy0 = hudMod.PAD_TOP;
  const fw0 = 680;
  const fh0 = 112;
  const origMoveTo = mockCtx.moveTo;
  const origLineTo = mockCtx.lineTo;
  const origQuadTo = mockCtx.quadraticCurveTo;
  const checkPt = (x, y) => {
    if (x < 17 || x > boxW - 17 || y < 17 || y > boxH - 17) outOfMargin.push([x, y]);
    if (x >= fx0 + 18 && x <= fx0 + fw0 - 18 && y >= fy0 + 14 && y <= fy0 + fh0 - 14) {
      centerInteriorPts.push([x, y]);
    }
  };
  mockCtx.moveTo = (x, y) => { checkPt(x, y); return origMoveTo.call(mockCtx, x, y); };
  mockCtx.lineTo = (x, y) => { checkPt(x, y); return origLineTo.call(mockCtx, x, y); };
  mockCtx.quadraticCurveTo = (cpx, cpy, x, y) => {
    checkPt(cpx, cpy);
    checkPt(x, y);
    return origQuadTo.call(mockCtx, cpx, cpy, x, y);
  };
  ctl.setState({ streaming: true });
  ctl.sync({ streaming: true });
  assert.deepEqual(outOfMargin, [], 'all HUD canvas strokes must stay strictly inside 18px interior safety margin');
  assert.deepEqual(centerInteriorPts, [], 'center typing interior must remain completely clear');
  ctl.setState({ streaming: false });

  // Focus & streaming states
  doc.activeElement = editor;
  doc.dispatchEvent({ type: 'focusin', target: editor });
  assert.equal(hudEl.getAttribute('data-hud-state'), 'focus');
  ctl.setState({ streaming: true });
  assert.equal(hudEl.getAttribute('data-hud-state'), 'streaming');

  composerCard._rect = { left: 260, top: 590, width: 720, height: 124 };
  if (roCb) roCb([]);
  assert.equal(ctl.getState().rect.width, 720);
  assert.equal(ctl.getState().rect.height, 124);

  ctl.dispose();
  assert.equal(ctl.getState().bracketCount, 0);
  assert.equal(doc.getElementById('orca-prism-cyberpunk-hud'), null);
  assert.equal(doc.querySelectorAll('[data-orca-prism-cyberpunk-hud]').length, 0);

  // Full runtime switch: obsidian -> cyberpunk-2077 -> bloodborne -> cyberpunk-2077 -> obsidian -> removeScript
  const doc2 = createFakeDom();
  doc2.documentElement.setAttribute('lang', 'en-US');
  doc2.head = doc2.createElement('head');
  doc2.documentElement.insertBefore(doc2.head, doc2.body);
  const comp2 = doc2.createElement('div');
  comp2.className = 'native-chat-composer-card';
  comp2._rect = { left: 240, top: 600, width: 660, height: 108 };
  doc2.body.appendChild(comp2);

  const secEn = doc2.createElement('section');
  secEn.id = 'appearance';
  secEn.setAttribute('data-settings-section', 'appearance');
  const hdrEn = doc2.createElement('header');
  hdrEn.textContent = 'Appearance';
  secEn.appendChild(hdrEn);
  secEn.appendChild(doc2.createElement('div'));
  doc2.body.appendChild(secEn);

  const bundle = buildInjectBundle({ theme: 'obsidian', homeRipple: false, convAura: false, mascot: 'off' }, { themesDir: null });
  const ctx2 = {
    document: doc2,
    console,
    Date,
    Math,
    Number,
    String,
    Array,
    Object,
    Map,
    Set,
    WeakMap,
    Promise,
    JSON,
    RegExp,
    Error,
    location: { href: 'file:///app/index.html' },
    navigator: { language: 'en-US' },
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    performance: globalThis.performance,
    MutationObserver: class { observe() {} disconnect() {} },
    ResizeObserver: MockResizeObserver,
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = winListeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    dispatchEvent(ev) {
      for (const fn of [...(winListeners.get(ev.type) || [])]) fn(ev);
    },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
  };
  ctx2.globalThis = ctx2;
  ctx2.window = ctx2;
  doc2.defaultView = ctx2;

  vm.runInNewContext(bundle.script, ctx2, { filename: 'inject-cyberpunk-hud-test.js' });
  const api = ctx2.__orcaPrism;
  assert.equal(doc2.querySelector('#orca-prism-settings-themes button[data-theme-id="cyberpunk-2077"] .orca-st-badge.is-flagship')?.textContent, 'APEX');
  assert.equal(doc2.getElementById('orca-prism-cyberpunk-hud'), null);
  assert.equal(doc2.getElementById('orca-prism-cyberpunk-click-canvas'), null);

  // Switch obsidian -> cyberpunk-2077
  api.applyTheme('cyberpunk-2077');
  assert.equal(doc2.documentElement.getAttribute('data-orca-prism-frame'), 'nightcity-hud');
  assert.equal(doc2.documentElement.getAttribute('data-orca-prism-composer-frame'), 'nightcity-hud');
  assert.equal(doc2.documentElement.getAttribute('data-orca-prism-click-fx'), 'sandevistan-glitch');
  assert.ok(doc2.getElementById('orca-prism-cyberpunk-hud'));
  assert.equal(doc2.getElementById('orca-prism-composer-altar'), null);
  assert.ok(doc2.getElementById('orca-prism-cyberpunk-click-canvas'));
  assert.equal(doc2.getElementById('orca-prism-blood-click-canvas'), null);
  assert.equal(ctx2.__orcaCyberpunkHud?.getState?.()?.bracketCount, 4);
  assert.equal(ctx2.__orcaCyberpunkHud?.getState?.()?.hudMode, 'nightcity-hud');
  assert.equal(ctx2.__orcaCyberpunkHud?.getState?.()?.chatOrnamentsReady, true);
  assert.equal(ctx2.__orcaCyberpunkClickFx?.getState?.()?.mounted, true);
  assert.equal(ctx2.__orcaCyberpunkClickFx?.getState?.()?.active, false);
  assert.equal(ctx2.__orcaCyberpunkClickFx?.getState?.()?.renderMode, 'canvas-physics');
  assert.equal(api.getState().cyberpunkHud?.hudMode, 'nightcity-hud');
  assert.equal(api.getState().cyberpunkClickFx?.mounted, true);
  assert.equal(comp2.getAttribute('data-ag-cs-prism-box'), null, 'nightcity-hud must suppress generic composer prism rim');
  for (const prop of ['--orca-cp-bubble-orn-tl', '--orca-cp-bubble-orn-br', '--orca-cp-card-orn-tl', '--orca-cp-card-orn-br']) {
    assert.ok(doc2.documentElement.style.getPropertyValue(prop).includes('data:image/png;base64,'), `${prop} must be set under cyberpunk-2077`);
  }

  // Trigger Sandevistan click VFX
  ctx2.dispatchEvent({ type: 'pointerdown', button: 0, clientX: 410, clientY: 350, target: doc2.body });
  const cpFxState = ctx2.__orcaCyberpunkClickFx.getState();
  assert.equal(cpFxState.active, true);
  assert.equal(cpFxState.activeBurstCount, 1);
  assert.equal(cpFxState.totalClicks, 1);
  assert.ok(cpFxState.lastBurstParticles >= 24, `expected >= 24 Sandevistan glitch particles, got ${cpFxState.lastBurstParticles}`);
  assert.deepEqual(ctx2.__orcaPrismRuntime.getState().cyberpunkClickFx, cpFxState);

  // Switch cyberpunk-2077 -> bloodborne -> zero leaked cyberpunk modules/vars!
  api.applyTheme('bloodborne');
  assert.equal(doc2.getElementById('orca-prism-cyberpunk-hud'), null);
  assert.equal(doc2.getElementById('orca-prism-cyberpunk-click-canvas'), null);
  assert.equal(ctx2.__orcaCyberpunkHud, undefined);
  assert.equal(ctx2.__orcaCyberpunkClickFx, undefined);
  assert.equal(api.getState().cyberpunkHud, null);
  assert.equal(api.getState().cyberpunkClickFx, null);
  for (const prop of ['--orca-cp-bubble-orn-tl', '--orca-cp-bubble-orn-br', '--orca-cp-card-orn-tl', '--orca-cp-card-orn-br']) {
    assert.equal(doc2.documentElement.style.getPropertyValue(prop), '', `${prop} must clear on switch to bloodborne`);
  }
  assert.ok(doc2.getElementById('orca-prism-composer-altar'));
  assert.ok(doc2.getElementById('orca-prism-blood-click-canvas'));

  // Switch bloodborne -> cyberpunk-2077 -> obsidian -> zero leaked modules/vars & rim restored!
  api.applyTheme('cyberpunk-2077');
  assert.equal(doc2.getElementById('orca-prism-composer-altar'), null);
  assert.equal(doc2.getElementById('orca-prism-blood-click-canvas'), null);
  assert.ok(doc2.getElementById('orca-prism-cyberpunk-hud'));
  assert.ok(doc2.getElementById('orca-prism-cyberpunk-click-canvas'));

  api.applyTheme('obsidian');
  assert.equal(doc2.getElementById('orca-prism-cyberpunk-hud'), null);
  assert.equal(doc2.getElementById('orca-prism-cyberpunk-click-canvas'), null);
  assert.equal(comp2.getAttribute('data-ag-cs-prism-box'), '1');

  // Re-apply cyberpunk-2077 and run buildRemoveScript() -> zero residue!
  api.applyTheme('cyberpunk-2077');
  vm.runInNewContext(buildRemoveScript(), ctx2, { filename: 'remove-cyberpunk-test.js' });
  assert.equal(doc2.getElementById('orca-prism-cyberpunk-hud'), null);
  assert.equal(doc2.getElementById('orca-prism-cyberpunk-click-canvas'), null);
  assert.equal(ctx2.__orcaCyberpunkHud, undefined);
  assert.equal(ctx2.__orcaCyberpunkClickFx, undefined);
  for (const prop of ['--orca-cp-bubble-orn-tl', '--orca-cp-bubble-orn-br', '--orca-cp-card-orn-tl', '--orca-cp-card-orn-br']) {
    assert.equal(doc2.documentElement.style.getPropertyValue(prop), '');
  }
  assert.equal(doc2.documentElement.getAttribute('data-orca-prism-frame'), null);
  assert.equal(doc2.documentElement.getAttribute('data-orca-prism-composer-frame'), null);
  assert.equal(doc2.documentElement.getAttribute('data-orca-prism-click-fx'), null);
});

test('orca-cyberpunk-click-fx.js enforces zero idle CPU, DPR resize, burst/particle caps, reduced-motion, and clean teardown', () => {
  const cpClickMod = loadUmdModule('src/orca-cyberpunk-click-fx.js');
  const doc = createFakeDom();
  const winListeners = new Map();
  let fakeNow = 1000;
  let nextRafId = 1;
  const rafQueue = new Map();
  const cancelledRafs = [];
  let reduced = false;

  const origPerfNow = globalThis.performance.now;
  globalThis.performance.now = () => fakeNow;
  try {
    const win = {
      innerWidth: 1200,
      innerHeight: 750,
      devicePixelRatio: 2,
      requestAnimationFrame(fn) {
        const id = nextRafId++;
        rafQueue.set(id, fn);
        return id;
      },
      cancelAnimationFrame(id) {
        cancelledRafs.push(id);
        rafQueue.delete(id);
      },
      addEventListener(type, fn) {
        if (!winListeners.has(type)) winListeners.set(type, []);
        winListeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const arr = winListeners.get(type);
        if (!arr) return;
        const idx = arr.indexOf(fn);
        if (idx >= 0) arr.splice(idx, 1);
      },
      dispatchEvent(ev) {
        for (const fn of [...(winListeners.get(ev.type) || [])]) fn(ev);
      },
    };

    const ctl = cpClickMod.createCyberpunkClickFxController({
      doc,
      win,
      isMotionReduced: () => reduced,
    });

    const canvas = doc.getElementById('orca-prism-cyberpunk-click-canvas');
    assert.ok(canvas, 'must mount #orca-prism-cyberpunk-click-canvas');
    assert.equal(canvas.width, 2400);
    assert.equal(canvas.height, 1500);
    assert.equal(rafQueue.size, 0, 'zero idle CPU: no rAF before click');
    assert.equal(ctl.getState().active, false);

    win.innerWidth = 900;
    win.innerHeight = 600;
    win.dispatchEvent({ type: 'resize' });
    assert.equal(canvas.width, 1800);
    assert.equal(canvas.height, 1200);

    for (let i = 0; i < 8; i += 1) {
      win.dispatchEvent({ type: 'pointerdown', button: 0, clientX: 200 + i * 20, clientY: 300, target: doc.body });
    }
    assert.equal(ctl.getState().totalClicks, 8);
    assert.equal(ctl.getState().activeBurstCount, 6);
    assert.equal(ctl.getState().active, true);
    assert.equal(rafQueue.size, 1);

    fakeNow += 700;
    const pendingFns = [...rafQueue.entries()];
    rafQueue.clear();
    for (const [, fn] of pendingFns) fn(fakeNow);
    assert.equal(ctl.getState().activeBurstCount, 0);
    assert.equal(ctl.getState().active, false);
    assert.equal(rafQueue.size, 0, 'rAF loop must auto-stop once bursts finish');

    reduced = true;
    win.dispatchEvent({ type: 'pointerdown', button: 0, clientX: 400, clientY: 320, target: doc.body });
    assert.equal(ctl.getState().activeBurstCount, 1);
    assert.equal(ctl.getState().lastBurstParticles, 2);

    ctl.dispose();
    assert.ok(cancelledRafs.length >= 1);
    assert.equal(doc.getElementById('orca-prism-cyberpunk-click-canvas'), null);
    assert.equal((winListeners.get('resize') || []).length, 0);
    assert.equal((winListeners.get('pointerdown') || []).length, 0);
    assert.equal(ctl.getState().mounted, false);
    assert.equal(ctl.getState().active, false);
  } finally {
    globalThis.performance.now = origPerfNow;
  }
});

test('orca-effort-slider, orca-button-fx & orca-prism.css enhance + New Tab Agent Launch Submenu (Item 168) across themes with zero teardown residue', () => {
  const doc = createFakeDom();
  const buttonFx = loadUmdModule('src/orca-button-fx.js');

  // 1. Mount realistic + New Tab Menu ([data-slot="dropdown-menu-content"])
  const newTabMenu = doc.createElement('div');
  newTabMenu.setAttribute('data-slot', 'dropdown-menu-content');
  newTabMenu.setAttribute('data-state', 'open');
  newTabMenu.setAttribute('role', 'menu');
  newTabMenu._rect = { left: 280, top: 48, width: 310, height: 220 };

  const menuSearch = doc.createElement('input');
  menuSearch.setAttribute('type', 'text');
  menuSearch.setAttribute('placeholder', '搜索打开的标签页、历史记录、文件、URL 和代');
  newTabMenu.appendChild(menuSearch);

  const toolbarRow = doc.createElement('div');
  const iconBtn = doc.createElement('button');
  iconBtn.setAttribute('type', 'button');
  iconBtn.setAttribute('aria-label', 'New terminal');
  iconBtn._rect = { left: 292, top: 94, width: 32, height: 28 };
  toolbarRow.appendChild(iconBtn);
  newTabMenu.appendChild(toolbarRow);

  const agentRow = doc.createElement('div');
  agentRow.setAttribute('data-agent-launch-row', '');
  agentRow.setAttribute('data-state', 'open');
  agentRow.setAttribute('data-highlighted', '');
  const agentBtn = doc.createElement('button');
  agentBtn.setAttribute('role', 'menuitem');
  agentBtn.setAttribute('aria-expanded', 'true');
  agentBtn.textContent = 'Antigravity';
  agentRow.appendChild(agentBtn);
  newTabMenu.appendChild(agentRow);
  doc.body.appendChild(newTabMenu);

  // 2. Mount realistic Agent Launch Submenu ([data-slot="dropdown-menu-sub-content"][data-variant="picker"])
  const submenu = doc.createElement('div');
  submenu.setAttribute('data-slot', 'dropdown-menu-sub-content');
  submenu.setAttribute('data-variant', 'picker');
  submenu.setAttribute('data-state', 'open');
  submenu.setAttribute('role', 'menu');
  submenu.className = 'flex w-104 min-w-0 flex-col';
  submenu._rect = { left: 600, top: 150, width: 416, height: 420 };

  const searchInput = doc.createElement('input');
  searchInput.setAttribute('type', 'text');
  searchInput.setAttribute('placeholder', '搜索 Antigravity 模型...');
  submenu.appendChild(searchInput);

  const modelRowGemini = doc.createElement('div');
  modelRowGemini.setAttribute('role', 'menuitem');
  modelRowGemini.setAttribute('aria-selected', 'true');
  modelRowGemini.textContent = 'Gemini 4 Hydrogen';
  const checkSvg = doc.createElement('svg');
  checkSvg.classList.add('lucide', 'lucide-check');
  modelRowGemini.appendChild(checkSvg);
  submenu.appendChild(modelRowGemini);

  const modelRowClaude = doc.createElement('div');
  modelRowClaude.setAttribute('role', 'menuitem');
  modelRowClaude.setAttribute('aria-selected', 'false');
  modelRowClaude.textContent = 'Claude Opus 5.5';
  submenu.appendChild(modelRowClaude);

  // Exact real JSX effort row WITHOUT [data-option-id="effort"], and slider WITH flex-1
  const effortRow = doc.createElement('div');
  effortRow.className = 'flex items-center gap-2';
  effortRow._rect = { left: 612, top: 360, width: 392, height: 28 };

  const effortLabel = doc.createElement('span');
  effortLabel.textContent = 'High';
  effortRow.appendChild(effortLabel);

  const slider = doc.createElement('div');
  slider.className = 'flex-1';
  slider.setAttribute('role', 'slider');
  slider.setAttribute('aria-orientation', 'horizontal');
  slider.setAttribute('aria-valuemin', '0');
  slider.setAttribute('aria-valuemax', '3');
  slider.setAttribute('aria-valuenow', '2');
  slider.setAttribute('aria-valuetext', 'High');
  slider.setAttribute('data-dragging', 'false');
  slider._rect = { left: 660, top: 364, width: 332, height: 20 };
  const thumbWrap = doc.createElement('span');
  const thumb = doc.createElement('span');
  thumb.setAttribute('data-effort-thumb', '');
  thumbWrap.appendChild(thumb);
  slider.appendChild(thumbWrap);
  effortRow.appendChild(slider);
  submenu.appendChild(effortRow);

  const promptBox = doc.createElement('textarea');
  promptBox.setAttribute('placeholder', '添加提示词（可选）：/ 选择技能，@ 选择文件');
  submenu.appendChild(promptBox);

  const footerGrid = doc.createElement('div');
  const launchTermBtn = doc.createElement('button');
  launchTermBtn.setAttribute('type', 'button');
  launchTermBtn.setAttribute('data-variant', 'outline');
  launchTermBtn.textContent = '启动终端';
  launchTermBtn._rect = { left: 612, top: 520, width: 190, height: 34 };
  const launchChatBtn = doc.createElement('button');
  launchChatBtn.setAttribute('type', 'button');
  launchChatBtn.setAttribute('data-variant', 'default');
  launchChatBtn.setAttribute('aria-label', '启动聊天');
  launchChatBtn.textContent = '启动聊天';
  launchChatBtn._rect = { left: 810, top: 520, width: 194, height: 34 };
  footerGrid.appendChild(launchTermBtn);
  footerGrid.appendChild(launchChatBtn);
  submenu.appendChild(footerGrid);
  doc.body.appendChild(submenu);

  // Verify button-fx selector coverage for toolbar & footer buttons (and NOT menuitem)
  assert.ok(iconBtn.matches(buttonFx.INTERACTIVE_SELECTOR), 'toolbar icon button must match buttonFx');
  assert.ok(launchTermBtn.matches(buttonFx.INTERACTIVE_SELECTOR), 'outline Launch terminal button must match buttonFx');
  assert.ok(launchChatBtn.matches(buttonFx.INTERACTIVE_SELECTOR), 'primary Launch chat button must match buttonFx');
  assert.equal(agentBtn.matches(buttonFx.INTERACTIVE_SELECTOR), false, 'role="menuitem" must NOT match buttonFx');

  // Verify Cyberpunk theme effort overrides keep Low text legible (never #19071A)
  const cpTheme = resolveActiveTheme({ theme: 'cyberpunk-2077' }, { rootDir: REPO_ROOT, themesDir: null }).theme;
  let activeThemeObj = cpTheme;
  const ctl = effortSlider.createEffortSliderController({
    doc,
    win: { navigator: { language: 'zh-CN' }, devicePixelRatio: 2 },
    effortVisuals,
    getConfig: () => ({ accentTone: 'follow' }),
    getTheme: () => activeThemeObj,
    isDarkTheme: () => true,
    isMotionReduced: () => true,
  });

  const dbg = ctl.getDebugState();
  assert.equal(dbg.popoverEnhanced, true);
  assert.equal(dbg.sliderMounted, true);
  assert.equal(dbg.starCount, 22);
  assert.equal(dbg.theme, 'codex', 'Gemini 4 Hydrogen must resolve codex starfield');
  assert.equal(dbg.valueText, 'High');
  assert.equal(submenu.getAttribute('data-orca-prism-model-popover'), '1');
  assert.equal(newTabMenu.hasAttribute('data-orca-prism-model-popover'), false, 'outer menu without slider must NOT be stamped');
  assert.equal(effortRow.getAttribute('data-orca-prism-effort-enhanced'), '1');
  assert.equal(slider.hasAttribute('data-orca-prism-effort-enhanced'), false, 'slider itself must NEVER be effortRow');
  assert.equal(submenu.hasAttribute('data-orca-prism-effort-shell'), false, 'whole picker submenu must NEVER be stamped as effort-shell');
  assert.equal(submenu.hasAttribute('data-orca-prism-effort-wrap'), false, 'whole picker submenu must NEVER be stamped as effort-wrap');
  assert.equal(slider.querySelectorAll('.ces-star__dot').length, 22);
  assert.equal(effortLabel.getAttribute('data-orca-prism-native-hidden'), '1');

  // Verify Low value color under Cyberpunk is bright crimson (#FF3B30), not dark surface #19071A
  slider.setAttribute('aria-valuenow', '0');
  slider.setAttribute('aria-valuetext', 'Low');
  ctl.sync();
  assert.equal(ctl.getDebugState().valueText, 'Low');
  assert.notEqual(effortRow.querySelector('.ces-ag-effort-value').style.color.toLowerCase(), '#19071a');

  // Verify XHigh update
  slider.setAttribute('aria-valuenow', '3');
  slider.setAttribute('aria-valuetext', 'XHigh');
  ctl.sync();
  assert.equal(ctl.getDebugState().valueText, 'XHigh');
  assert.equal(ctl.getDebugState().isMax, true);

  // Verify switching selected model to Claude Opus 5.5 via checkmark switches effort slider to Claude mode
  modelRowGemini.setAttribute('aria-selected', 'false');
  checkSvg.remove();
  modelRowClaude.setAttribute('aria-selected', 'true');
  modelRowClaude.appendChild(checkSvg);
  ctl.sync();
  assert.equal(ctl.getDebugState().theme, 'claude', 'selecting Claude Opus 5.5 inside submenu must switch to Claude dither mode');

  // Verify Bloodborne theme refresh
  activeThemeObj = resolveActiveTheme({ theme: 'bloodborne' }, { rootDir: REPO_ROOT, themesDir: null }).theme;
  ctl.refreshTheme(activeThemeObj);
  assert.equal(ctl.getDebugState().sliderMounted, true);

  // Verify CSS covers floating menus, pickers, Cyberpunk S1xS2, Bloodborne oxblood-bronze, and all 8 theme buttons
  const css = fs.readFileSync(path.join(REPO_ROOT, 'src', 'orca-prism.css'), 'utf8');
  for (const needle of [
    '[data-slot="dropdown-menu-content"]',
    '[data-slot="dropdown-menu-sub-content"]',
    '[data-slot="context-menu-content"]',
    '[data-slot="select-content"]',
    '[data-variant="picker"]',
    '[data-agent-launch-row]',
    'backdrop-filter: blur(16px) saturate(1.3)',
    '--op-btn-primary-bg',
    'data-orca-prism-theme="cyberpunk-2077"',
    'data-orca-prism-theme="bloodborne"',
    'data-orca-prism-theme="warhammer-chaos"',
  ]) {
    assert.ok(css.includes(needle), `orca-prism.css must contain ${needle}`);
  }

  // Verify clean teardown leaves ZERO residue
  ctl.dispose();
  assert.equal(submenu.hasAttribute('data-orca-prism-model-popover'), false);
  assert.equal(effortRow.hasAttribute('data-orca-prism-effort-enhanced'), false);
  assert.equal(effortLabel.hasAttribute('data-orca-prism-native-hidden'), false);
  assert.equal(slider.querySelector('.ces-root'), null);
  assert.equal(effortRow.querySelector('.ces-ag-effort-head'), null);
});

test('resolveModelProvider & chooseQuotaGroup map Gemini, Orchestrator, Codex/GPT/o-series, Claude, Cursor & disambiguate Antigravity vs native agents with zero cross-provider fallback', () => {
  const now = Date.parse('2026-12-12T10:00:00Z');
  const payload = {
    antigravity: {
      status: 'ok',
      buckets: [
        { id: 'gemini-5h', name: 'Gemini Models · Five Hour', usedPercent: 0, windowMinutes: 300, resetsAt: new Date(now + 18000_000).toISOString() },
        { id: 'gemini-weekly', name: 'Gemini Models · Weekly', usedPercent: 62, windowMinutes: 10080, resetsAt: new Date(now + 43200_000).toISOString() },
        { id: '3p-5h', name: 'Claude and GPT models · Five Hour', usedPercent: 10, windowMinutes: 300, resetsAt: new Date(now + 18000_000).toISOString() },
        { id: '3p-weekly', name: 'Claude and GPT models · Weekly', usedPercent: 20, windowMinutes: 10080, resetsAt: new Date(now + 43200_000).toISOString() },
      ],
    },
    codex: {
      status: 'ok',
      session: { usedPercent: 55, windowMinutes: 300, resetsAt: new Date(now + 7200_000).toISOString() },
      weekly: { usedPercent: 9, windowMinutes: 10080, resetsAt: new Date(now + 5 * 86400_000).toISOString() },
    },
    cursor: {
      status: 'ok',
      monthly: { usedPercent: 100, windowMinutes: 10080, resetsAt: new Date(now + 3 * 86400_000).toISOString() },
      buckets: [{ name: 'Cursor Models', usedPercent: 100, windowMinutes: 10080, resetsAt: new Date(now + 3 * 86400_000).toISOString() }],
    },
    claude: {
      status: 'unavailable',
      error: 'No subscription plan',
    },
    gemini: {
      status: 'unavailable',
    },
  };

  const groups = streamTelemetry.parseRateLimitsPayload(payload, now);
  const cursorGrp = groups.find((g) => g.key === 'cursor');
  assert.ok(cursorGrp, 'Cursor provider must be parsed with canonical key');
  assert.equal(cursorGrp.label, 'Cursor');
  assert.ok(cursorGrp.windows.weekly, 'Cursor 10080-minute window must classify as weekly, not 5h');
  assert.equal(cursorGrp.windows['5h'], undefined);

  // 1. Antigravity models (Gemini 4 Neon/Carbon/Hydrogen, Orchestrator)
  for (const name of ['Gemini 4 Neon', 'Gemini 4 Carbon', 'Gemini 4 Hydrogen', 'Orchestrator (Neon/Carbon/Argon)']) {
    const r = streamTelemetry.resolveModelProvider({ name, agentIcon: 'antigravity' });
    assert.equal(r.provider, 'antigravity');
    assert.equal(r.pool, 'gemini');
    assert.equal(streamTelemetry.chooseQuotaGroup(groups, r)?.id, 'gemini');
  }

  // 2. Codex / GPT / o-series models (including GPT-6.3-Astra which must NEVER map to claude or gemini)
  for (const name of ['GPT-6.3-Astra', 'GPT-5.3 Codex', 'GPT-5.4', 'o1', 'o3-pro', 'o4-mini']) {
    const rNoIcon = streamTelemetry.resolveModelProvider(name);
    assert.equal(rNoIcon.provider, 'codex', `${name} must map to codex`);
    assert.equal(streamTelemetry.chooseQuotaGroup(groups, rNoIcon)?.id, 'codex');
  }
  const codexByIcon = streamTelemetry.resolveModelProvider({
    name: 'GPT-6.3-Astra',
    ariaLabel: 'GPT-6.3-Astra XHigh, Codex',
    agentIcon: 'codex',
  });
  assert.equal(codexByIcon.provider, 'codex');
  assert.equal(codexByIcon.source, 'agent-icon');
  assert.equal(streamTelemetry.chooseQuotaGroup(groups, codexByIcon)?.id, 'codex');

  // 3. Disambiguation: Antigravity running Claude Opus 5.5 vs native Claude Code running Claude Opus 4.5
  const agClaude = streamTelemetry.resolveModelProvider({
    name: 'Claude Opus 5.5',
    ariaLabel: 'Claude Opus 5.5, Antigravity',
    agentIcon: 'antigravity',
  });
  assert.equal(agClaude.provider, 'antigravity');
  assert.equal(agClaude.pool, 'claude-gpt');
  assert.equal(streamTelemetry.chooseQuotaGroup(groups, agClaude)?.id, 'claude-gpt');

  const nativeClaude = streamTelemetry.resolveModelProvider({
    name: 'Claude Opus 4.5',
    ariaLabel: 'Claude Opus 4.5, Claude Code',
    agentIcon: 'claude',
  });
  assert.equal(nativeClaude.provider, 'claude');
  assert.equal(streamTelemetry.chooseQuotaGroup(groups, nativeClaude), null, 'unavailable native Claude must NOT fall back to Antigravity 3P or Gemini');

  // 4. Disambiguation: Cursor running Claude or GPT maps to Cursor quota, NOT Claude/Codex
  const cursorClaude = streamTelemetry.resolveModelProvider({
    name: 'Claude 4.5 Sonnet',
    agentIcon: 'cursor',
  });
  assert.equal(cursorClaude.provider, 'cursor');
  assert.equal(streamTelemetry.chooseQuotaGroup(groups, cursorClaude)?.id, 'cursor');

  const composerModel = streamTelemetry.resolveModelProvider('Composer 1');
  assert.equal(composerModel.provider, 'cursor');
  assert.equal(streamTelemetry.chooseQuotaGroup(groups, composerModel)?.id, 'cursor');

  // 5. Native Gemini CLI unavailable must NOT fall back to Antigravity when agentIcon === 'gemini'
  const nativeGemini = streamTelemetry.resolveModelProvider({ name: 'Gemini 2.5 Pro', agentIcon: 'gemini' });
  assert.equal(nativeGemini.provider, 'gemini');
  assert.equal(streamTelemetry.chooseQuotaGroup(groups, nativeGemini), null);

  // 6. Unknown model must return null (no cross-provider fallback to Gemini)
  const unknown = streamTelemetry.resolveModelProvider('Local Llama 3 70B');
  assert.equal(unknown.provider, 'unknown');
  assert.equal(streamTelemetry.chooseQuotaGroup(groups, unknown), null);

  // 7. Precedence: agentIcon > fiberAgent > ariaLabel > tabAgent > modelName
  const precFiber = streamTelemetry.resolveModelProvider({
    name: 'Claude 4.5 Sonnet',
    fiberAgent: 'cursor',
    ariaLabel: 'Claude 4.5 Sonnet, Codex',
  });
  assert.equal(precFiber.provider, 'cursor');
  assert.equal(precFiber.source, 'fiber');

  const precAria = streamTelemetry.resolveModelProvider({
    name: 'GPT-6.3-Astra',
    ariaLabel: 'GPT-6.3-Astra XHigh, Codex',
  });
  assert.equal(precAria.provider, 'codex');
  assert.equal(precAria.source, 'aria-label');

  const precTab = streamTelemetry.resolveModelProvider({
    name: 'Claude 4.5 Sonnet',
    tabAgent: 'antigravity',
  });
  assert.equal(precTab.provider, 'antigravity');
  assert.equal(precTab.pool, 'claude-gpt');
  assert.equal(precTab.source, 'tab-agent');
});

test('quota pill auto-switches with composer model/agent, resets manual peek on model change, never falls back across providers, and Context Window popover omits all quota data', async () => {
  const doc = createFakeDom();
  const composer = doc.createElement('div');
  composer.className = 'native-chat-composer-card';
  composer._rect = { left: 200, top: 680, width: 640, height: 120 };

  const toolbar = doc.createElement('div');
  toolbar.className = 'group/toolbar';
  const leftSide = doc.createElement('div');
  const modelCtrl = doc.createElement('div');
  modelCtrl.setAttribute('data-composer-control', 'model');
  const modelBtn = doc.createElement('button');
  modelBtn.setAttribute('aria-haspopup', 'dialog');
  modelBtn.setAttribute('aria-label', 'Gemini 4 Neon XHigh, Antigravity');
  const modelLbl = doc.createElement('span');
  modelLbl.setAttribute('data-composer-label', 'true');
  const agentIcon = doc.createElement('span');
  agentIcon.setAttribute('data-agent-icon', 'antigravity');
  const modelName = doc.createElement('span');
  modelName.textContent = 'Gemini 4 Neon';
  const modelEff = doc.createElement('span');
  modelEff.textContent = 'XHigh';
  modelLbl.appendChild(agentIcon);
  modelLbl.appendChild(modelName);
  modelLbl.appendChild(modelEff);
  modelBtn.appendChild(modelLbl);
  modelCtrl.appendChild(modelBtn);
  leftSide.appendChild(modelCtrl);

  const rightSide = doc.createElement('div');
  const ctxCtrl = doc.createElement('div');
  ctxCtrl.setAttribute('data-composer-control', 'context');
  const ctxBtn = doc.createElement('button');
  ctxBtn.setAttribute('data-native-chat-context-usage', '10');
  ctxBtn.setAttribute('aria-label', '上下文 106k/1M token，已用 10%');
  ctxBtn.setAttribute('aria-expanded', 'true');
  ctxBtn._rect = { left: 740, top: 760, width: 28, height: 24 };
  ctxCtrl.appendChild(ctxBtn);
  rightSide.appendChild(ctxCtrl);

  toolbar.appendChild(leftSide);
  toolbar.appendChild(rightSide);
  composer.appendChild(toolbar);
  doc.body.appendChild(composer);

  // Open Context Window popover fixture
  const ctxPopover = doc.createElement('div');
  ctxPopover.id = 'ctx-popover';
  ctxPopover.setAttribute('data-slot', 'popover-content');
  ctxPopover.setAttribute('data-state', 'open');
  ctxPopover.setAttribute('data-native-chat-context-popover', '1');
  ctxPopover._rect = { left: 440, top: 380, width: 396, height: 240 };
  const nativeInner = doc.createElement('div');
  nativeInner.textContent = 'Native Context';
  ctxPopover.appendChild(nativeInner);
  doc.body.appendChild(ctxPopover);
  ctxBtn.addEventListener('click', () => {
    const isOpen = ctxPopover.getAttribute('data-state') === 'open';
    ctxPopover.setAttribute('data-state', isOpen ? 'closed' : 'open');
    ctxBtn.setAttribute('aria-expanded', isOpen ? 'false' : 'true');
  });

  const now = Date.now();
  const HOUR = 3600_000;
  const DAY = 86400_000;
  const payload = {
    antigravity: {
      status: 'ok',
      buckets: [
        { id: 'gemini-5h', name: 'Gemini Models · Five Hour', usedPercent: 0, windowMinutes: 300, resetsAt: new Date(now + 4 * HOUR + 59 * 60_000).toISOString() },
        { id: 'gemini-weekly', name: 'Gemini Models · Weekly', usedPercent: 62, windowMinutes: 10080, resetsAt: new Date(now + 12 * HOUR).toISOString() },
      ],
    },
    codex: {
      status: 'ok',
      session: { usedPercent: 55, windowMinutes: 300, resetsAt: new Date(now + 2 * HOUR).toISOString() },
      weekly: { usedPercent: 9, windowMinutes: 10080, resetsAt: new Date(now + 6 * DAY).toISOString() },
    },
    cursor: {
      status: 'ok',
      monthly: { usedPercent: 100, windowMinutes: 10080, resetsAt: new Date(now + 3 * DAY).toISOString() },
      buckets: [{ name: 'Cursor Models', usedPercent: 100, windowMinutes: 10080, resetsAt: new Date(now + 3 * DAY).toISOString() }],
    },
    claude: { status: 'unavailable' },
  };

  const stubVialCore = {
    mountPhysicalWaterVial() {
      return {
        step() {},
        wake() {},
        impulse() {},
        isSettled() { return true; },
        getDebugState() { return { rendererMode: 'webgl2' }; },
        dispose() {},
      };
    },
  };

  const win = {
    innerWidth: 1440,
    innerHeight: 900,
    navigator: { language: 'zh-CN' },
    addEventListener() {},
    removeEventListener() {},
    api: {
      rateLimits: {
        get: () => Promise.resolve(payload),
        onUpdate: () => () => {},
      },
    },
  };

  const ctl = contextVial.createContextVialController({
    doc,
    win,
    telemetryApi: streamTelemetry,
    vialCore: stubVialCore,
    forecastApi: usageForecast,
    getTelemetry: () => ({ latestTps: 2500.0, ttftSeconds: 12.1 }),
    getConfig: () => ({}),
  });

  await new Promise((r) => setTimeout(r, 15));

  const quotaBtn = doc.querySelector('#orca-prism-pulse-bar .orca-pb-quota');
  assert.ok(quotaBtn);
  quotaBtn._rect = { left: 660, top: 760, width: 88, height: 22, bottom: 782 };

  // A. Context Window popover must contain ZERO quota rows, tabs, or text
  assert.equal(ctxPopover.getAttribute('data-orca-prism-context-popover'), '1');
  assert.equal(ctxPopover.querySelector('.orca-pv-qt'), null, 'Context Window popover must NOT mount .orca-pv-qt');
  assert.equal(ctxPopover.querySelectorAll('.orca-pv-qtab, .orca-pv-qrow').length, 0);
  const ctxText = ctxPopover.textContent;
  assert.equal(/5h\s*配额|周配额|5h窗口|周额度|5h Quota|5h Win/.test(ctxText), false, `Context popover must not show quota text, got: ${ctxText}`);
  assert.ok(ctxText.includes('当前模型') && ctxText.includes('剩余容量') && ctxText.includes('吞吐速率'), 'Context popover must render pure context details');

  // B. Gemini 4 Neon -> Antigravity Gemini 100% 5h
  assert.equal(quotaBtn.getAttribute('data-provider'), 'antigravity');
  assert.equal(quotaBtn.querySelector('.orca-pb-qlbl').textContent, '5h');
  assert.equal(quotaBtn.querySelector('.orca-pb-qpct').textContent, '100%');
  assert.ok(quotaBtn.title.startsWith('Gemini'));

  // C. Switch to GPT-6.3-Astra (Codex) -> immediately switches to Codex 45% 5h
  agentIcon.setAttribute('data-agent-icon', 'codex');
  modelName.textContent = 'GPT-6.3-Astra';
  modelBtn.setAttribute('aria-label', 'GPT-6.3-Astra XHigh, Codex');
  ctl.sync();
  assert.equal(quotaBtn.getAttribute('data-provider'), 'codex');
  assert.equal(quotaBtn.querySelector('.orca-pb-qlbl').textContent, '5h');
  assert.equal(quotaBtn.querySelector('.orca-pb-qpct').textContent, '45%');
  assert.ok(quotaBtn.title.startsWith('Codex'));

  // D. Switch to Cursor -> immediately switches to Cursor weekly 0%
  agentIcon.setAttribute('data-agent-icon', 'cursor');
  modelName.textContent = 'Composer 1';
  modelBtn.setAttribute('aria-label', 'Composer 1, Cursor');
  ctl.sync();
  assert.equal(quotaBtn.getAttribute('data-provider'), 'cursor');
  assert.equal(quotaBtn.getAttribute('data-window'), 'weekly');
  assert.equal(quotaBtn.querySelector('.orca-pb-qlbl').textContent, '周');
  assert.equal(quotaBtn.querySelector('.orca-pb-qpct').textContent, '0%');
  assert.equal(quotaBtn.getAttribute('data-warn'), '2');

  // E. Switch to unavailable native Claude Code -> honest '--' unavailable state, NEVER Gemini's 100%
  agentIcon.setAttribute('data-agent-icon', 'claude');
  modelName.textContent = 'Claude Opus 4.5';
  modelBtn.setAttribute('aria-label', 'Claude Opus 4.5, Claude Code');
  ctl.sync();
  assert.equal(quotaBtn.getAttribute('data-unavailable'), '1');
  assert.equal(quotaBtn.getAttribute('data-provider'), 'claude');
  assert.equal(quotaBtn.querySelector('.orca-pb-qlbl').textContent, 'Claude');
  assert.equal(quotaBtn.querySelector('.orca-pb-qpct').textContent, '--');

  // F. Open Quota Popover, manually peek at Codex via tab, verify manual peek holds on same-model sync(),
  //    then change model back to Gemini 4 Neon and verify manual override resets & auto-syncs to Gemini
  quotaBtn.click();
  const qPop = doc.getElementById('orca-prism-quota-vial-popover');
  assert.ok(qPop);
  assert.equal(qPop.querySelector('.orca-qv-pname').textContent, 'Claude');
  assert.equal(qPop.querySelector('.orca-qv-pace').getAttribute('data-pace'), 'unavailable');
  assert.equal(qPop.querySelector('.orca-qv-pace').textContent, '未配置');

  const codexTab = qPop.querySelector('.orca-qv-tab[data-qgroup="codex"]');
  assert.ok(codexTab);
  codexTab.click();
  assert.equal(qPop.querySelector('.orca-qv-pname').textContent, 'Codex');
  assert.equal(quotaBtn.querySelector('.orca-pb-qpct').textContent, '45%');

  // Same model sync() must preserve manual peek
  ctl.sync();
  assert.equal(qPop.querySelector('.orca-qv-pname').textContent, 'Codex');
  assert.equal(quotaBtn.querySelector('.orca-pb-qpct').textContent, '45%');

  // Changing active composer model overrides manual peek and auto-syncs to Gemini
  agentIcon.setAttribute('data-agent-icon', 'antigravity');
  modelName.textContent = 'Gemini 4 Neon';
  modelBtn.setAttribute('aria-label', 'Gemini 4 Neon XHigh, Antigravity');
  ctl.sync();
  assert.equal(qPop.querySelector('.orca-qv-pname').textContent, 'Gemini');
  assert.equal(quotaBtn.querySelector('.orca-pb-qpct').textContent, '100%');
  assert.equal(ctl.getDebugState().selectedQuotaGroupId, null);

  ctl.dispose();
  assert.equal(doc.getElementById('orca-prism-quota-vial-popover'), null);
  assert.equal(ctxPopover.hasAttribute('data-orca-prism-context-popover'), false);
});

test('hiddenQuotaProviders config default, alias normalization, deduplication, atomic persistence, and CLI config command', () => {
  assert.deepEqual(DEFAULT_CONFIG.hiddenQuotaProviders, []);
  assert.deepEqual(
    normalizeHiddenQuotaProviders(['  Cursor ', 'ANTHROPIC', '', null, 42, 'claude-gpt', 'OpenAI', 'google', 'gemini-cli', 'cursor', 'custom-x']),
    ['cursor', 'claude', 'codex', 'gemini', 'custom-x']
  );
  assert.deepEqual(normalizeHiddenQuotaProviders('Cursor, anthropic, gemini-cli, cursor'), ['cursor', 'claude', 'gemini']);
  assert.deepEqual(normalizeHiddenQuotaProviders(''), []);
  assert.deepEqual(normalizeHiddenQuotaProviders('[]'), []);
  assert.deepEqual(normalizeHiddenQuotaProviders(123), []);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orca-hidden-quota-cfg-'));
  try {
    const cfgPath = path.join(tmpDir, 'config.json');
    const cliBin = path.join(REPO_ROOT, 'bin', 'orca-prism.mjs');

    const saved = saveConfigPatch({ hiddenQuotaProviders: ['Cursor', 'anthropic', 'cursor'] }, cfgPath);
    assert.deepEqual(saved.hiddenQuotaProviders, ['cursor', 'claude']);
    assert.deepEqual(loadConfig(cfgPath).hiddenQuotaProviders, ['cursor', 'claude']);

    // CLI config set/get/reset
    const setOut = execFileSync(
      process.execPath,
      [cliBin, 'config', 'set', 'hiddenQuotaProviders', 'cursor,claude', '--config', cfgPath, '--json'],
      { encoding: 'utf8' }
    );
    const setJson = JSON.parse(setOut);
    assert.equal(setJson.ok, true);
    assert.deepEqual(setJson.value, ['cursor', 'claude']);

    const getOut = execFileSync(
      process.execPath,
      [cliBin, 'config', 'get', 'hiddenQuotaProviders', '--config', cfgPath, '--json'],
      { encoding: 'utf8' }
    );
    assert.deepEqual(JSON.parse(getOut).value, ['cursor', 'claude']);

    const clearOut = execFileSync(
      process.execPath,
      [cliBin, 'config', 'set', 'hiddenQuotaProviders', '', '--config', cfgPath, '--json'],
      { encoding: 'utf8' }
    );
    assert.deepEqual(JSON.parse(clearOut).value, []);
    assert.deepEqual(loadConfig(cfgPath).hiddenQuotaProviders, []);

    execFileSync(
      process.execPath,
      [cliBin, 'config', 'set', 'hiddenQuotaProviders', '["cursor","openai"]', '--config', cfgPath, '--json'],
      { encoding: 'utf8' }
    );
    assert.deepEqual(loadConfig(cfgPath).hiddenQuotaProviders, ['cursor', 'codex']);

    const resetOut = execFileSync(
      process.execPath,
      [cliBin, 'config', 'reset', 'hiddenQuotaProviders', '--config', cfgPath, '--json'],
      { encoding: 'utf8' }
    );
    assert.deepEqual(JSON.parse(resetOut).value, []);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('isQuotaProviderHidden distinguishes Antigravity Claude/GPT pool from Antigravity Gemini pool', () => {
  const gemGroup = { id: 'gemini', key: 'gemini', sourceProvider: 'antigravity', shortLabel: 'Gemini', label: 'Gemini' };
  const claude3pGroup = { id: 'claude-gpt', key: 'claude', sourceProvider: 'antigravity', shortLabel: 'Claude', label: 'Claude / GPT' };
  const nativeClaudeGroup = { id: 'claude', key: 'claude', sourceProvider: 'claude', shortLabel: 'Claude', label: 'Claude' };
  const codexGroup = { id: 'codex', key: 'codex', sourceProvider: 'codex', shortLabel: 'Codex', label: 'Codex' };
  const cursorGroup = { id: 'cursor', key: 'cursor', sourceProvider: 'cursor', shortLabel: 'Cursor', label: 'Cursor' };
  const geminiCliGroup = { id: 'gemini-cli', key: 'gemini', sourceProvider: 'gemini', shortLabel: 'Gemini', label: 'Gemini' };

  // Hiding "claude" hides claude-gpt AND native claude, NEVER gemini (even though sourceProvider === "antigravity")
  assert.equal(streamTelemetry.isQuotaProviderHidden(claude3pGroup, ['claude']), true);
  assert.equal(streamTelemetry.isQuotaProviderHidden(nativeClaudeGroup, ['claude']), true);
  assert.equal(streamTelemetry.isQuotaProviderHidden(gemGroup, ['claude']), false);
  assert.equal(streamTelemetry.isQuotaProviderHidden(codexGroup, ['claude']), false);
  assert.equal(streamTelemetry.isQuotaProviderHidden(cursorGroup, ['claude']), false);

  // Hiding "cursor"
  assert.equal(streamTelemetry.isQuotaProviderHidden(cursorGroup, ['cursor']), true);
  assert.equal(streamTelemetry.isQuotaProviderHidden('cursor', ['cursor']), true);
  assert.equal(streamTelemetry.isQuotaProviderHidden(gemGroup, ['cursor']), false);

  // Hiding "gemini"
  assert.equal(streamTelemetry.isQuotaProviderHidden(gemGroup, ['gemini']), true);
  assert.equal(streamTelemetry.isQuotaProviderHidden(geminiCliGroup, ['gemini']), true);
  assert.equal(streamTelemetry.isQuotaProviderHidden(claude3pGroup, ['gemini']), false);
  assert.equal(streamTelemetry.isQuotaProviderHidden(codexGroup, ['gemini']), false);

  // Hiding "codex"
  assert.equal(streamTelemetry.isQuotaProviderHidden(codexGroup, ['codex']), true);
  assert.equal(streamTelemetry.isQuotaProviderHidden(claude3pGroup, ['codex']), false);
});

test('orca-context-vial filters Quota Popover tabs, hides composer pill on hidden active model, and restores live on config reset', async () => {
  const doc = createFakeDom();
  const composer = doc.createElement('div');
  composer.className = 'native-chat-composer-card';
  composer._rect = { left: 200, top: 680, width: 640, height: 120 };

  const toolbar = doc.createElement('div');
  toolbar.className = 'group/toolbar';
  const leftSide = doc.createElement('div');
  const modelCtrl = doc.createElement('div');
  modelCtrl.setAttribute('data-composer-control', 'model');
  const modelBtn = doc.createElement('button');
  modelBtn.setAttribute('aria-haspopup', 'dialog');
  modelBtn.setAttribute('aria-label', 'Gemini 4 Neon XHigh, Antigravity');
  const modelLbl = doc.createElement('span');
  modelLbl.setAttribute('data-composer-label', 'true');
  const agentIcon = doc.createElement('span');
  agentIcon.setAttribute('data-agent-icon', 'antigravity');
  const modelName = doc.createElement('span');
  modelName.textContent = 'Gemini 4 Neon';
  const modelEff = doc.createElement('span');
  modelEff.textContent = 'XHigh';
  modelLbl.appendChild(agentIcon);
  modelLbl.appendChild(modelName);
  modelLbl.appendChild(modelEff);
  modelBtn.appendChild(modelLbl);
  modelCtrl.appendChild(modelBtn);
  leftSide.appendChild(modelCtrl);

  const rightSide = doc.createElement('div');
  const ctxCtrl = doc.createElement('div');
  ctxCtrl.setAttribute('data-composer-control', 'context');
  const ctxBtn = doc.createElement('button');
  ctxBtn.setAttribute('data-native-chat-context-usage', '25');
  ctxBtn.setAttribute('aria-label', '上下文 250k/1M token，已用 25%');
  ctxBtn._rect = { left: 740, top: 760, width: 28, height: 24 };
  ctxCtrl.appendChild(ctxBtn);
  rightSide.appendChild(ctxCtrl);

  toolbar.appendChild(leftSide);
  toolbar.appendChild(rightSide);
  composer.appendChild(toolbar);
  doc.body.appendChild(composer);

  const now = Date.now();
  const HOUR = 3600_000;
  const DAY = 86400_000;
  const payload = {
    antigravity: {
      status: 'ok',
      buckets: [
        { id: 'gemini-5h', name: 'Gemini Models · Five Hour', usedPercent: 4, windowMinutes: 300, resetsAt: new Date(now + 4 * HOUR).toISOString() },
        { id: 'gemini-weekly', name: 'Gemini Models · Weekly', usedPercent: 64, windowMinutes: 10080, resetsAt: new Date(now + 2 * DAY).toISOString() },
        { id: '3p-5h', name: 'Claude and GPT models · Five Hour', usedPercent: 0, windowMinutes: 300, resetsAt: new Date(now + 5 * HOUR).toISOString() },
        { id: '3p-weekly', name: 'Claude and GPT models · Weekly', usedPercent: 10, windowMinutes: 10080, resetsAt: new Date(now + 5 * DAY).toISOString() },
      ],
    },
    codex: {
      status: 'ok',
      session: { usedPercent: 85, windowMinutes: 300, resetsAt: new Date(now + HOUR).toISOString() },
      weekly: { usedPercent: 13, windowMinutes: 10080, resetsAt: new Date(now + 6 * DAY).toISOString() },
    },
    cursor: {
      status: 'ok',
      monthly: { usedPercent: 100, windowMinutes: 10080, resetsAt: new Date(now + 3 * DAY).toISOString() },
      buckets: [{ name: 'Cursor Models', usedPercent: 100, windowMinutes: 10080, resetsAt: new Date(now + 3 * DAY).toISOString() }],
    },
  };

  let liveConfig = { hiddenQuotaProviders: ['cursor', 'claude'] };
  const stubVialCore = {
    mountPhysicalWaterVial() {
      return {
        step() {},
        wake() {},
        impulse() {},
        isSettled() { return true; },
        getDebugState() { return { rendererMode: 'webgl2' }; },
        dispose() {},
      };
    },
  };
  const win = {
    innerWidth: 1440,
    innerHeight: 900,
    navigator: { language: 'zh-CN' },
    addEventListener() {},
    removeEventListener() {},
    api: {
      rateLimits: {
        get: () => Promise.resolve(payload),
        onUpdate: () => () => {},
      },
    },
  };

  const ctl = contextVial.createContextVialController({
    doc,
    win,
    telemetryApi: streamTelemetry,
    vialCore: stubVialCore,
    forecastApi: usageForecast,
    getTelemetry: () => ({ latestTps: 120 }),
    getConfig: () => liveConfig,
  });
  await new Promise((r) => setTimeout(r, 15));

  const quotaBtn = doc.querySelector('#orca-prism-pulse-bar .orca-pb-quota');
  assert.ok(quotaBtn);
  quotaBtn._rect = { left: 660, top: 760, width: 88, height: 22, bottom: 782 };
  assert.equal(quotaBtn.hidden, false);
  assert.deepEqual([...ctl.getDebugState().hiddenQuotaProviders], ['cursor', 'claude']);
  assert.deepEqual([...ctl.getDebugState().visibleQuotaGroups], ['gemini', 'codex']);

  // Open Quota Popover -> ONLY Gemini & Codex tabs render
  quotaBtn.click();
  const qPop = doc.getElementById('orca-prism-quota-vial-popover');
  assert.ok(qPop);
  assert.deepEqual(
    qPop.querySelectorAll('.orca-qv-tab').map((t) => t.getAttribute('data-qgroup')),
    ['gemini', 'codex']
  );

  // Switch composer model to Codex -> pill switches cleanly to Codex 15%
  agentIcon.setAttribute('data-agent-icon', 'codex');
  modelName.textContent = 'GPT-6.3-Astra';
  modelBtn.setAttribute('aria-label', 'GPT-6.3-Astra XHigh, Codex');
  ctl.sync();
  assert.equal(quotaBtn.hidden, false);
  assert.equal(quotaBtn.getAttribute('data-provider'), 'codex');
  assert.equal(quotaBtn.querySelector('.orca-pb-qpct').textContent, '15%');

  // Switch composer model to Cursor (hidden) -> pill hides cleanly without fallback, popover closes
  agentIcon.setAttribute('data-agent-icon', 'cursor');
  modelName.textContent = 'Composer 1';
  modelBtn.setAttribute('aria-label', 'Composer 1, Cursor');
  ctl.sync();
  assert.equal(quotaBtn.hidden, true, '.orca-pb-quota must hide cleanly when active model is a hidden provider');
  assert.equal(doc.getElementById('orca-prism-quota-vial-popover'), null, 'open popover must close when active pill hides');

  // Switch composer model to Antigravity Claude Opus 5.5 (hidden via claude pool) -> pill stays hidden!
  agentIcon.setAttribute('data-agent-icon', 'antigravity');
  modelName.textContent = 'Claude Opus 5.5';
  modelBtn.setAttribute('aria-label', 'Claude Opus 5.5, Antigravity');
  ctl.sync();
  assert.equal(quotaBtn.hidden, true, '.orca-pb-quota must hide for Antigravity claude-gpt pool when claude is hidden');

  // Switch back to Gemini 4 Neon -> pill immediately reappears
  agentIcon.setAttribute('data-agent-icon', 'antigravity');
  modelName.textContent = 'Gemini 4 Neon';
  modelBtn.setAttribute('aria-label', 'Gemini 4 Neon XHigh, Antigravity');
  ctl.sync();
  assert.equal(quotaBtn.hidden, false);
  assert.equal(quotaBtn.querySelector('.orca-pb-qpct').textContent, '96%');

  // Peek at Codex, then update config to hide Codex too -> selectedQuotaGroupId clears cleanly
  quotaBtn.click();
  doc.querySelector('#orca-prism-quota-vial-popover .orca-qv-tab[data-qgroup="codex"]')?.click();
  assert.equal(ctl.getDebugState().selectedQuotaGroupId, 'codex');
  liveConfig = { hiddenQuotaProviders: ['cursor', 'claude', 'codex'] };
  ctl.updateConfig(liveConfig);
  assert.equal(ctl.getDebugState().selectedQuotaGroupId, null, 'selectedQuotaGroupId must clear when peeked provider becomes hidden');
  assert.deepEqual([...ctl.getDebugState().visibleQuotaGroups], ['gemini']);

  // Hide ALL remaining providers -> pill hides and popover closes
  liveConfig = { hiddenQuotaProviders: ['cursor', 'claude', 'codex', 'gemini'] };
  ctl.updateConfig(liveConfig);
  assert.equal(quotaBtn.hidden, true);
  assert.equal(doc.getElementById('orca-prism-quota-vial-popover'), null);

  // Restore [] -> pill and all 4 popover tabs reappear instantly
  liveConfig = { hiddenQuotaProviders: [] };
  ctl.updateConfig(liveConfig);
  assert.equal(quotaBtn.hidden, false);
  assert.deepEqual([...ctl.getDebugState().visibleQuotaGroups], ['gemini', 'claude-gpt', 'codex', 'cursor']);
  quotaBtn.click();
  assert.deepEqual(
    doc.querySelectorAll('#orca-prism-quota-vial-popover .orca-qv-tab').map((t) => t.getAttribute('data-qgroup')),
    ['gemini', 'claude-gpt', 'codex', 'cursor']
  );

  ctl.dispose();
});

test('orca-usage-panel hides configured providers React-safely via data-orca-usage-hidden, excludes them from critical alert, and cleans up completely', async () => {
  const doc = createFakeDom();
  const statusBar = doc.createElement('footer');
  statusBar.setAttribute('data-orca-status-bar', '');
  const usageArea = doc.createElement('div');
  usageArea.setAttribute('data-usage-area', '');
  const usageRow = doc.createElement('div');
  usageRow.setAttribute('data-usage-row', '');
  const trigger = doc.createElement('button');
  trigger.setAttribute('data-usage-trigger', '');
  const unitSpan = doc.createElement('span');
  unitSpan.textContent = '剩余';

  function makeChip(chipId, title, pctText) {
    const outer = doc.createElement('span');
    outer.className = 'inline-flex items-center';
    if (chipId) outer.setAttribute('data-usage-chip-id', chipId);
    const inner = doc.createElement('span');
    inner.setAttribute('title', title);
    inner.textContent = pctText;
    outer.appendChild(inner);
    return outer;
  }

  const cursorChip = makeChip('', 'Cursor Models 剩余 0%', '0%');
  const codexChip = makeChip('', 'Codex 剩余 15%', '15%');
  const agGeminiChip = makeChip('', 'Antigravity Gemini 周 剩余 36%', '36%');
  const claudeChip = makeChip('claude', 'Claude 剩余 90%', '90%');

  trigger.appendChild(unitSpan);
  trigger.appendChild(cursorChip);
  trigger.appendChild(codexChip);
  trigger.appendChild(agGeminiChip);
  trigger.appendChild(claudeChip);
  usageRow.appendChild(trigger);
  usageArea.appendChild(usageRow);

  const measureWrap = doc.createElement('div');
  measureWrap.setAttribute('aria-hidden', 'true');
  for (const [mId, mTxt] of [['cursor', '0%'], ['codex', '15%'], ['antigravity', '36%'], ['claude', '90%']]) {
    const mc = doc.createElement('span');
    mc.setAttribute('data-measure-chip', mId);
    const inner = doc.createElement('span');
    inner.textContent = mTxt;
    mc.appendChild(inner);
    measureWrap.appendChild(mc);
  }
  usageArea.appendChild(measureWrap);
  statusBar.appendChild(usageArea);
  doc.body.appendChild(statusBar);

  // Also test Usage Roster dropdown menu
  const menu = doc.createElement('div');
  menu.setAttribute('data-slot', 'dropdown-menu-content');
  menu.setAttribute('data-state', 'open');
  menu._rect = { left: 100, top: 400, width: 320, height: 300 };
  const toggleBtn = doc.createElement('button');
  toggleBtn.setAttribute('data-usage-display-toggle', 'remaining');
  toggleBtn.textContent = '剩余';
  menu.appendChild(toggleBtn);
  function makeMenuCard(title) {
    const item = doc.createElement('div');
    item.setAttribute('role', 'menuitem');
    const mode = doc.createElement('div');
    mode.setAttribute('data-usage-mode', 'verbose');
    const head = doc.createElement('div');
    head.textContent = title;
    mode.appendChild(head);
    item.appendChild(mode);
    return item;
  }
  const cursorCard = makeMenuCard('Cursor');
  const claudeCard = makeMenuCard('Claude');
  const codexCard = makeMenuCard('Codex');
  menu.appendChild(cursorCard);
  menu.appendChild(claudeCard);
  menu.appendChild(codexCard);
  doc.body.appendChild(menu);

  const now = Date.now();
  const DAY = 86400_000;
  const payload = {
    cursor: {
      status: 'ok',
      monthly: { usedPercent: 100, windowMinutes: 10080, resetsAt: new Date(now + 3 * DAY).toISOString() },
    },
    codex: {
      status: 'ok',
      session: { usedPercent: 85, windowMinutes: 300, resetsAt: new Date(now + 3600_000).toISOString() },
    },
    antigravity: {
      status: 'ok',
      buckets: [
        { name: 'Gemini Models · Weekly', usedPercent: 64, windowMinutes: 10080, resetsAt: new Date(now + 2 * DAY).toISOString() },
        { name: 'Claude and GPT models · Five Hour', usedPercent: 99, windowMinutes: 300, resetsAt: new Date(now + 3600_000).toISOString() },
      ],
    },
    claude: {
      status: 'ok',
      session: { usedPercent: 10, windowMinutes: 300, resetsAt: new Date(now + 2 * 3600_000).toISOString() },
    },
  };

  let liveCfg = { hiddenQuotaProviders: ['cursor', 'claude'] };
  const win = {
    innerWidth: 1440,
    innerHeight: 900,
    navigator: { language: 'zh-CN' },
    addEventListener() {},
    removeEventListener() {},
    api: {
      rateLimits: {
        get: () => Promise.resolve(payload),
        onUpdate: () => () => {},
      },
    },
  };

  const panel = usagePanel.mountUsagePanel({
    doc,
    win,
    config: liveCfg,
    getConfig: () => liveCfg,
    forecastApi: usageForecast,
    telemetryApi: streamTelemetry,
  });
  await new Promise((r) => setTimeout(r, 15));

  // React-safe: all 4 chips stay in trigger.children, only hidden ones get data-orca-usage-hidden="1"
  assert.equal(trigger.children.length, 5, 'React-safe hiding must never remove DOM children');
  assert.equal(cursorChip.getAttribute('data-orca-usage-hidden'), '1');
  assert.equal(claudeChip.getAttribute('data-orca-usage-hidden'), '1');
  assert.equal(codexChip.hasAttribute('data-orca-usage-hidden'), false);
  assert.equal(agGeminiChip.hasAttribute('data-orca-usage-hidden'), false, 'Antigravity Gemini chip must stay visible when only claude is hidden');
  assert.equal(cursorCard.getAttribute('data-orca-usage-hidden'), '1');
  assert.equal(claudeCard.getAttribute('data-orca-usage-hidden'), '1');
  assert.equal(codexCard.hasAttribute('data-orca-usage-hidden'), false);

  // Critical alert must exclude Cursor (0%) and hidden Antigravity Claude/GPT (99% used) and pick Codex!
  const st = panel.getState();
  assert.equal(st.providerCount, 2, 'only codex and antigravity(gemini) remain visible');
  assert.equal(st.criticalProvider, 'codex');
  assert.equal(st.criticalRemainingPct, 15);

  // CSS rule check
  const bundle = buildInjectBundle({ hiddenQuotaProviders: ['cursor', 'claude'] });
  assert.ok(bundle.script.includes('data-orca-usage-hidden'));
  assert.ok(buildRemoveScript().includes('data-orca-usage-hidden'));

  // Reset config to [] -> data-orca-usage-hidden immediately clears and Cursor becomes criticalProvider again
  liveCfg = { hiddenQuotaProviders: [] };
  panel.updateConfig(liveCfg);
  assert.equal(cursorChip.hasAttribute('data-orca-usage-hidden'), false);
  assert.equal(claudeChip.hasAttribute('data-orca-usage-hidden'), false);
  assert.equal(cursorCard.hasAttribute('data-orca-usage-hidden'), false);
  assert.equal(panel.getState().criticalProvider, 'cursor');
  assert.equal(panel.getState().criticalRemainingPct, 0);

  // Re-hide and test dispose() cleanup
  liveCfg = { hiddenQuotaProviders: ['cursor', 'claude'] };
  panel.updateConfig(liveCfg);
  assert.equal(cursorChip.getAttribute('data-orca-usage-hidden'), '1');
  panel.dispose();
  assert.equal(doc.querySelectorAll('[data-orca-usage-hidden]').length, 0, 'dispose() must strip all data-orca-usage-hidden attributes');
});

test('Settings Quota Providers toggles preserve button identity, update hiddenQuotaProviders via daemon bridge IPC, and push live CDP sync', async () => {
  const settingsThemes = loadUmdModule('src/orca-settings-themes.js');
  const doc = createFakeDom();
  const appearanceSec = doc.createElement('section');
  appearanceSec.id = 'appearance';
  appearanceSec.setAttribute('data-settings-section', 'appearance');
  const headerEl = doc.createElement('header');
  headerEl.textContent = '外观';
  const bodyEl = doc.createElement('div');
  appearanceSec.appendChild(headerEl);
  appearanceSec.appendChild(bodyEl);
  doc.body.appendChild(appearanceSec);

  const resolved = resolveActiveTheme({ theme: 'obsidian' }, { rootDir: REPO_ROOT, themesDir: null, iconsDir: '/tmp/orca-prism-unit-icons' });
  const bridgeMessages = [];
  let hiddenProviders = [];
  const win = {
    navigator: { language: 'zh-CN' },
    __orcaPrismBridge: (payload) => bridgeMessages.push(JSON.parse(payload)),
  };

  const ctl = settingsThemes.createSettingsThemesController({
    doc,
    win,
    getThemeCatalog: () => ({ activeThemeId: 'obsidian', catalog: resolved.catalogSummaries }),
    getHiddenQuotaProviders: () => hiddenProviders,
    getKnownQuotaProviders: () => ['gemini', 'claude', 'codex', 'cursor', 'deepseek'],
    onChangeHiddenQuotaProviders: (nextList) => {
      hiddenProviders = nextList.slice();
      win.__orcaPrismBridge(JSON.stringify({ type: 'set-hidden-quota-providers', hiddenQuotaProviders: nextList }));
    },
  });

  const cursorBtnBefore = doc.querySelector('#orca-prism-settings-themes button.orca-st-quota-pill[data-quota-provider="cursor"]');
  const claudeBtnBefore = doc.querySelector('#orca-prism-settings-themes button.orca-st-quota-pill[data-quota-provider="claude"]');
  const deepseekBtn = doc.querySelector('#orca-prism-settings-themes button.orca-st-quota-pill[data-quota-provider="deepseek"]');
  assert.ok(cursorBtnBefore && claudeBtnBefore && deepseekBtn);
  assert.equal(cursorBtnBefore.getAttribute('data-visible'), '1');

  ctl.sync();
  assert.strictEqual(
    doc.querySelector('#orca-prism-settings-themes button.orca-st-quota-pill[data-quota-provider="cursor"]'),
    cursorBtnBefore,
    'quota provider pill DOM node identity must survive sync()'
  );

  cursorBtnBefore.click();
  claudeBtnBefore.click();
  assert.deepEqual([...hiddenProviders], ['cursor', 'claude']);
  assert.equal(cursorBtnBefore.getAttribute('data-visible'), '0');
  assert.equal(cursorBtnBefore.getAttribute('data-hidden'), '1');
  assert.equal(claudeBtnBefore.getAttribute('aria-pressed'), 'false');
  assert.deepEqual(JSON.parse(JSON.stringify(bridgeMessages.at(-1))), { type: 'set-hidden-quota-providers', hiddenQuotaProviders: ['cursor', 'claude'] });

  // Toggle cursor back on -> restored immediately
  cursorBtnBefore.click();
  assert.deepEqual([...hiddenProviders], ['claude']);
  assert.equal(cursorBtnBefore.getAttribute('data-visible'), '1');

  ctl.dispose();
  assert.equal(doc.getElementById('orca-prism-settings-themes'), null);

  // End-to-end daemon bridge IPC for set-hidden-quota-providers across 2 attached pages
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orca-daemon-hidden-quota-'));
  const cfgPath = path.join(tmpDir, 'config.json');
  const lockPath = path.join(tmpDir, 'daemon.lock');
  const logPath = path.join(tmpDir, 'daemon.log');
  const iconsDir = path.join(tmpDir, 'icons');
  const portFile = path.join(tmpDir, 'orca-user', 'DevToolsActivePort');
  fs.mkdirSync(path.dirname(portFile), { recursive: true });

  const evalByPage = { PAGE_Q1: [], PAGE_Q2: [] };
  const sockets = new Map();
  const server = http.createServer((req, res) => {
    if (req.url === '/json/list') {
      const addr = server.address();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([
        {
          id: 'PAGE_Q1',
          type: 'page',
          title: 'Orca 1',
          url: 'file:///Applications/Orca.app/Contents/Resources/app.asar.unpacked/out/renderer/index.html',
          webSocketDebuggerUrl: `ws://127.0.0.1:${addr.port}/devtools/page/PAGE_Q1`,
        },
        {
          id: 'PAGE_Q2',
          type: 'page',
          title: 'Orca 2',
          url: 'file:///Applications/Orca.app/Contents/Resources/app.asar.unpacked/out/renderer/space.html',
          webSocketDebuggerUrl: `ws://127.0.0.1:${addr.port}/devtools/page/PAGE_Q2`,
        },
      ]));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  server.on('upgrade', (req, socket) => {
    const pageId = req.url.endsWith('PAGE_Q2') ? 'PAGE_Q2' : 'PAGE_Q1';
    const key = req.headers['sec-websocket-key'];
    const accept = crypto.createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
    );
    sockets.set(pageId, socket);
    let recvBuf = Buffer.alloc(0);
    socket.on('data', (chunk) => {
      recvBuf = Buffer.concat([recvBuf, chunk]);
      const parsed = parseWsFrames(recvBuf, (raw) => {
        const msg = JSON.parse(raw);
        let result = {};
        if (msg.method === 'Page.addScriptToEvaluateOnNewDocument') {
          result = { identifier: `SCRIPT_${pageId}` };
        } else if (msg.method === 'Runtime.evaluate') {
          evalByPage[pageId].push(String(msg.params?.expression || ''));
          result = { result: { value: { updated: true } } };
        }
        socket.write(createWsFrame(JSON.stringify({ id: msg.id, result })));
      });
      recvBuf = parsed.remaining;
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  fs.writeFileSync(portFile, `${server.address().port}\n/devtools/browser/MOCK\n`, 'utf8');

  let daemon = null;
  try {
    daemon = await startWatchDaemon({
      configPath: cfgPath,
      lockPath,
      logPath,
      iconsDir,
      portFile,
      pollIntervalMs: 500,
      silent: true,
      disableAutoUpdateCheck: true,
    });
    assert.ok(sockets.get('PAGE_Q1') && sockets.get('PAGE_Q2'));

    sockets.get('PAGE_Q1').write(createWsFrame(JSON.stringify({
      method: 'Runtime.bindingCalled',
      params: {
        name: '__orcaPrismBridge',
        payload: JSON.stringify({ type: 'set-hidden-quota-providers', hiddenQuotaProviders: ['Cursor', 'anthropic'] }),
      },
    })));

    for (let i = 0; i < 40 && loadConfig(cfgPath).hiddenQuotaProviders.length === 0; i += 1) {
      await new Promise((r) => setTimeout(r, 25));
    }
    assert.deepEqual(loadConfig(cfgPath).hiddenQuotaProviders, ['cursor', 'claude']);

    const expectedPush = buildHiddenQuotaProvidersScript(['cursor', 'claude']);
    for (let i = 0; i < 40 && !evalByPage.PAGE_Q2.some((s) => s.includes('setHiddenQuotaProviders(["cursor","claude"])')); i += 1) {
      await new Promise((r) => setTimeout(r, 25));
    }
    assert.ok(
      evalByPage.PAGE_Q2.some((s) => s === expectedPush),
      'daemon must broadcast buildHiddenQuotaProvidersScript to sibling Orca windows'
    );
  } finally {
    daemon?.stop();
    for (const s of sockets.values()) { try { s.destroy(); } catch {} }
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('warhammer-chaos flagship theme mounts 4 non-overlapping L3 Chaos Daemons mascots (khorne-bloodletter, nurgle-nurgling, tzeentch-horror, slaanesh-daemonette) with drag & 4-actor piggyback stack', async () => {
  const adapter = loadUmdModule('src/orca-mascot-adapter.js');
  const resolved = resolveActiveTheme({ theme: 'warhammer-chaos' }, { rootDir: REPO_ROOT, themesDir: null });
  assert.equal(resolved.theme.id, 'warhammer-chaos');
  assert.equal(resolved.theme.name, '战锤 40K · 混沌恶魔');
  assert.equal(resolved.theme.nameEn, 'Warhammer 40K · Chaos Daemons');
  assert.equal(resolved.theme.tier, 'flagship');
  assert.equal(resolved.theme.interactionFx, 'chaos-warp-forge');
  assert.equal(resolved.theme.clickEffect, 'chaos-warp-rift');
  assert.equal(resolved.theme.composerFrame, 'chaos-warp-altar');
  assert.equal(resolved.theme.colors.accent, '#C9964A');
  assert.equal(resolved.theme.colors.accent2, '#C026D3');
  assert.equal(resolved.theme.mascot.mode, 'sprite-pack');
  assert.equal(resolved.theme.mascot.pixelated, false);
  assert.equal(resolved.catalogSummaries.find((s) => s.id === 'warhammer-chaos')?.mascotTier, 'L3');
  assert.equal(resolved.theme.mascot.actors.length, 4);
  assert.deepEqual(
    resolved.theme.mascot.actors.map((a) => a.id),
    ['khorne-bloodletter', 'nurgle-nurgling', 'tzeentch-horror', 'slaanesh-daemonette']
  );

  for (const actorDef of resolved.theme.mascot.actors) {
    assert.equal(actorDef.pixelated, false, `${actorDef.id} must disable pixelated scaling`);
    for (const st of ['idle', 'walk', 'typing', 'working', 'poke']) {
      const stDef = actorDef.states[st];
      assert.ok(Array.isArray(stDef?.frames) && stDef.frames.length >= 1, `${actorDef.id} missing state ${st}`);
      for (const frameUri of stDef.frames) {
        assert.ok(frameUri.startsWith('data:image/png;base64,'), `${actorDef.id}.${st} must resolve to PNG data URI`);
      }
    }
  }

  const doc = createFakeDom();
  const win = createFakeWin();
  const stage = doc.createElement('div');
  stage._rect = { left: 0, top: 0, width: 680, height: 84 };
  doc.body.appendChild(stage);

  let ctl = null;
  try {
    ctl = adapter.mountMascotStage(stage, resolved.theme.mascot, { doc, win, reducedMotion: true });
    assert.ok(ctl);
    assert.equal(ctl.mode, 'sprite-pack');
    const dbg = ctl.getDebugState();
    assert.equal(dbg.actors.length, 4);
    const sortedX = [...dbg.actors].map((a) => a.x).sort((a, b) => a - b);
    for (let i = 0; i < sortedX.length - 1; i += 1) {
      assert.ok(sortedX[i + 1] - sortedX[i] >= 65, `Chaos Daemons mascots must not overlap: ${JSON.stringify(sortedX)}`);
    }
    const byId = Object.fromEntries(dbg.actors.map((a) => [a.id, a]));
    assert.ok(byId['khorne-bloodletter'].x + 48 < 300, 'khorne-bloodletter should start on left flank');
    assert.ok(byId['nurgle-nurgling'].x + 48 < 300, 'nurgle-nurgling should start on left flank');
    assert.ok(byId['tzeentch-horror'].x + 48 > 380, 'tzeentch-horror should start on right flank');
    assert.ok(byId['slaanesh-daemonette'].x + 48 > 380, 'slaanesh-daemonette should start on right flank');

    const imgs = stage.querySelectorAll('img.orca-custom-mascot-sprite');
    assert.equal(imgs.length, 4);
    for (let i = 0; i < 4; i += 1) {
      assert.equal(imgs[i].getAttribute('draggable'), 'false');
      assert.equal(imgs[i].style.imageRendering, 'auto');
      assert.equal(imgs[i].getAttribute('src'), resolved.theme.mascot.actors[i].states.idle.frames[0]);
    }

    ctl.onUserType('blood for the blood god');
    assert.ok(ctl.getDebugState().actors.every((a) => a.state === 'typing'));
    ctl.setState({ streaming: true });
    assert.ok(ctl.getDebugState().actors.every((a) => a.state === 'working'));
    for (let i = 0; i < 4; i += 1) {
      assert.equal(imgs[i].getAttribute('src'), resolved.theme.mascot.actors[i].states.working.frames[0]);
    }
    ctl.setState({ streaming: false });
    ctl.poke('nurgle-nurgling');
    assert.equal(ctl.getDebugState().actors.find((a) => a.id === 'nurgle-nurgling')?.pokeCount, 1);
    assert.equal(ctl.getDebugState().actors.find((a) => a.id === 'nurgle-nurgling')?.state, 'poke');

    const bloodEl = stage.querySelector('[data-mascot-id="khorne-bloodletter"]');
    const nurgleEl = stage.querySelector('[data-mascot-id="nurgle-nurgling"]');
    const horrorEl = stage.querySelector('[data-mascot-id="tzeentch-horror"]');
    const daemonEl = stage.querySelector('[data-mascot-id="slaanesh-daemonette"]');

    // Stack all 4 actors into a 4-tier piggyback tower
    const bloodX = byId['khorne-bloodletter'].x;
    await dragFakeActor(nurgleEl, win, byId['nurgle-nurgling'].x + 20, 50, bloodX + 20, 20, 71);
    assert.equal(ctl.getDebugState().actors.find((a) => a.id === 'nurgle-nurgling')?.stackedOn, 'khorne-bloodletter');

    const nurgleTopY = ctl.getDebugState().actors.find((a) => a.id === 'nurgle-nurgling').y;
    await dragFakeActor(horrorEl, win, byId['tzeentch-horror'].x + 20, 50, bloodX + 20, 48 + nurgleTopY - 35, 72);
    assert.equal(ctl.getDebugState().actors.find((a) => a.id === 'tzeentch-horror')?.stackedOn, 'nurgle-nurgling');

    const horrorTopY = ctl.getDebugState().actors.find((a) => a.id === 'tzeentch-horror').y;
    await dragFakeActor(daemonEl, win, byId['slaanesh-daemonette'].x + 20, 50, bloodX + 20, 48 + horrorTopY - 35, 73);
    const tower = Object.fromEntries(ctl.getDebugState().actors.map((a) => [a.id, a]));
    assert.equal(tower['nurgle-nurgling'].stackedOn, 'khorne-bloodletter');
    assert.equal(tower['tzeentch-horror'].stackedOn, 'nurgle-nurgling');
    assert.equal(tower['slaanesh-daemonette'].stackedOn, 'tzeentch-horror');
    assert.ok(
      tower['slaanesh-daemonette'].y < tower['tzeentch-horror'].y &&
        tower['tzeentch-horror'].y < tower['nurgle-nurgling'].y
    );

    // Unstack cleanly
    await dragFakeActor(daemonEl, win, bloodX + 20, 20, bloodX + 180, 48, 74);
    assert.equal(ctl.getDebugState().actors.find((a) => a.id === 'slaanesh-daemonette')?.stackedOn, null);
    await dragFakeActor(bloodEl, win, bloodX + 20, 50, bloodX + 90, 50, 75);
    assert.equal(ctl.getDebugState().actors.find((a) => a.id === 'nurgle-nurgling')?.stackedOn, null);
  } finally {
    ctl?.dispose?.();
  }
  assert.equal(stage.querySelectorAll('.orca-custom-mascot-actor').length, 0);
});

test('orca-chaos-warp-altar.js mounts ONLY for chaos-warp-altar, enforces safe perimeter & zero chat occlusion, strict C1 click continuity at t>=50s, hidden/reducedMotion pause, and zero-residue teardown', () => {
  const altarMod = loadUmdModule('src/orca-chaos-warp-altar.js');
  assert.equal(typeof altarMod.createChaosWarpAltarController, 'function');
  assert.equal(typeof altarMod.createChaosChatWarpController, 'function');

  const doc = createFakeDom();
  doc.head = doc.createElement('head');
  doc.documentElement.insertBefore(doc.head, doc.body);

  const scroller = doc.createElement('div');
  scroller.className = 'overflow-y-auto';
  scroller._rect = { left: 120, top: 64, width: 880, height: 500 };

  const userMsg = doc.createElement('div');
  userMsg.setAttribute('data-native-chat-message-author', 'user');
  const bubble = doc.createElement('div');
  bubble.className = 'bg-chat-user-surface';
  bubble._rect = { left: 320, top: 140, width: 340, height: 68 };
  userMsg.appendChild(bubble);
  scroller.appendChild(userMsg);

  const cardEl = doc.createElement('div');
  cardEl.className = 'group/chat-card';
  cardEl._rect = { left: 180, top: 240, width: 520, height: 92 };
  scroller.appendChild(cardEl);

  const codeEl = doc.createElement('div');
  codeEl.setAttribute('data-native-chat-code-block', '1');
  codeEl._rect = { left: 180, top: 360, width: 560, height: 120 };
  scroller.appendChild(codeEl);

  doc.body.appendChild(scroller);

  const composerCard = doc.createElement('div');
  composerCard.className = 'native-chat-composer-card';
  composerCard._rect = { left: 240, top: 600, width: 680, height: 112 };
  const editor = doc.createElement('div');
  editor.setAttribute('contenteditable', 'true');
  composerCard.appendChild(editor);
  doc.body.appendChild(composerCard);

  const winListeners = new Map();
  let nextRafId = 1;
  const rafQueue = new Map();
  const cancelledRafs = [];
  let fakeNow = 2000;
  const origPerfNow = globalThis.performance.now;
  globalThis.performance.now = () => fakeNow;

  try {
    class MockResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    const win = {
      innerWidth: 1280,
      innerHeight: 800,
      devicePixelRatio: 1,
      ResizeObserver: MockResizeObserver,
      requestAnimationFrame(fn) {
        const id = nextRafId++;
        rafQueue.set(id, fn);
        return id;
      },
      cancelAnimationFrame(id) {
        cancelledRafs.push(id);
        rafQueue.delete(id);
      },
      matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
      addEventListener(type, fn) {
        if (!winListeners.has(type)) winListeners.set(type, []);
        winListeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const arr = winListeners.get(type);
        if (!arr) return;
        const idx = arr.indexOf(fn);
        if (idx >= 0) arr.splice(idx, 1);
      },
      dispatchEvent(ev) {
        for (const fn of [...(winListeners.get(ev.type) || [])]) fn(ev);
      },
      getComputedStyle: (el) => ({ overflowY: el === scroller ? 'auto' : 'visible', getPropertyValue: () => '' }),
    };
    win.globalThis = win;
    win.window = win;
    doc.defaultView = win;

    const ctl = altarMod.createChaosWarpAltarController({
      doc,
      win,
      reducedMotion: false,
      performanceMode: 'balanced',
      motionLevel: 'ultra',
    });

    const altarEl = doc.getElementById('orca-prism-chaos-altar');
    const altarCanvas = altarEl?.querySelector('canvas.orca-wh-altar-canvas');
    const chatCanvas = doc.getElementById('orca-prism-chaos-chat-canvas');
    assert.ok(altarEl && altarCanvas && chatCanvas, 'Chaos altar & chat warp canvases must mount');
    assert.equal(altarEl.getAttribute('data-orca-prism-chaos-altar'), '1');

    const st0 = ctl.getState();
    assert.equal(st0.mounted, true);
    assert.equal(st0.visible, true);
    assert.equal(st0.animating, true);
    assert.equal(st0.frameMode, 'chaos-warp-altar');
    assert.equal(st0.cornerCount, 4);
    assert.equal(st0.wispCount, 8);
    assert.equal(st0.emberCount, 14);
    assert.equal(st0.chatWarp?.mounted, true);
    assert.equal(st0.chatWarp?.trackedTargets, 3);
    const chaosBoxW = 680 + altarMod.PAD_X * 2;
    const chaosBoxH = 112 + altarMod.PAD_TOP + altarMod.PAD_BOTTOM;
    assert.ok(altarCanvas.width >= chaosBoxW * 2, 'chaos altar canvas must use minimum 2x supersampled backing buffer');
    assert.ok(altarCanvas.height >= chaosBoxH * 2, 'chaos altar canvas height must use minimum 2x supersampled backing buffer');
    assert.ok(chatCanvas.width >= 1280 * 2, 'chaos chat warp canvas must use minimum 2x supersampled backing buffer');

    // Advance to t >= 50s to verify strict C1 continuity across focus/streaming/pointer/updateConfig
    ctl.advanceTime(0);
    ctl.advanceTime(50000);
    fakeNow += 50000;

    let worstAltarDelta = 0;
    let worstChatDelta = 0;

    const verifyContinuity = (label, prevSt, nextSt) => {
      assert.strictEqual(doc.getElementById('orca-prism-chaos-altar')?.querySelector('canvas.orca-wh-altar-canvas'), altarCanvas);
      assert.strictEqual(doc.getElementById('orca-prism-chaos-chat-canvas'), chatCanvas);
      assert.ok(nextSt.frameCount > prevSt.frameCount, `${label}: frameCount must advance`);
      assert.ok(nextSt.chatWarp.frameCount > prevSt.chatWarp.frameCount, `${label}: chatWarp frameCount must advance`);
      for (const w0 of prevSt.motionSnapshot.wisps) {
        const w1 = nextSt.motionSnapshot.wisps.find((x) => x.id === w0.id);
        const d = Math.hypot(w1.x - w0.x, w1.y - w0.y);
        if (d > worstAltarDelta) worstAltarDelta = d;
        assert.ok(d < 2.5, `${label}: altar wisp ${w0.id} jumped ${d.toFixed(3)}px >= 2.5px`);
      }
      for (const cw0 of prevSt.chatWarp.motionSnapshot.wisps) {
        const cw1 = nextSt.chatWarp.motionSnapshot.wisps.find((x) => x.id === cw0.id);
        if (!cw1) continue;
        const d = Math.hypot(cw1.x - cw0.x, cw1.y - cw0.y);
        if (d > worstChatDelta) worstChatDelta = d;
        assert.ok(d < 2.5, `${label}: chat wisp ${cw0.id} jumped ${d.toFixed(3)}px >= 2.5px`);
      }
    };

    const sBase = ctl.getState();
    doc.activeElement = editor;
    doc.dispatchEvent({ type: 'focusin', target: editor });
    ctl.advanceTime(16.7);
    const sFocus = ctl.getState();
    assert.equal(sFocus.state, 'focus');
    verifyContinuity('focus', sBase, sFocus);

    ctl.setState({ streaming: true });
    ctl.advanceTime(16.7);
    const sStream = ctl.getState();
    assert.equal(sStream.state, 'streaming');
    verifyContinuity('streaming', sFocus, sStream);

    win.dispatchEvent({ type: 'pointermove', clientX: 240, clientY: 600 });
    ctl.advanceTime(16.7);
    const sPtr = ctl.getState();
    assert.equal(sPtr.pointerActive, true);
    verifyContinuity('pointer', sStream, sPtr);

    assert.ok(worstAltarDelta < 2.5 && worstChatDelta < 2.5);

    // hidden & reducedMotion pause cleanly
    doc.hidden = true;
    doc.dispatchEvent({ type: 'visibilitychange' });
    assert.equal(ctl.getState().animating, false);
    assert.ok(cancelledRafs.length >= 1);
    doc.hidden = false;
    doc.dispatchEvent({ type: 'visibilitychange' });
    assert.equal(ctl.getState().animating, true);

    ctl.setState({ reducedMotion: true });
    assert.equal(ctl.getState().animating, false);

    ctl.dispose();
    assert.equal(doc.getElementById('orca-prism-chaos-altar'), null);
    assert.equal(doc.getElementById('orca-prism-chaos-chat-canvas'), null);
    assert.equal(winListeners.get('pointermove')?.length || 0, 0);

    // Full runtime switch test: obsidian <-> warhammer-chaos -> bloodborne -> obsidian -> removeScript
    const doc2 = createFakeDom();
    doc2.head = doc2.createElement('head');
    doc2.documentElement.insertBefore(doc2.head, doc2.body);
    const comp2 = doc2.createElement('div');
    comp2.className = 'native-chat-composer-card';
    comp2._rect = { left: 220, top: 610, width: 680, height: 112 };
    doc2.body.appendChild(comp2);

    const bundle = buildInjectBundle(
      { theme: 'warhammer-chaos', homeRipple: false, convAura: false, mascot: 'off' },
      { themesDir: null }
    );
    const rtWinListeners = new Map();
    const ctx2 = {
      console,
      Date,
      Math,
      Number,
      String,
      Array,
      Object,
      Map,
      Set,
      WeakMap,
      Promise,
      JSON,
      RegExp,
      Error,
      performance: globalThis.performance,
      document: doc2,
      navigator: { clipboard: { writeText: async () => {} }, platform: 'MacIntel' },
      location: { href: 'file:///app/index.html', hash: '#/' },
      devicePixelRatio: 1,
      innerWidth: 1280,
      innerHeight: 800,
      Element: doc2.createElement('div').constructor,
      HTMLElement: doc2.createElement('div').constructor,
      Node: doc2.createElement('div').constructor,
      MutationObserver: class { observe() {} disconnect() {} },
      ResizeObserver: MockResizeObserver,
      requestAnimationFrame: () => 0,
      cancelAnimationFrame: () => {},
      addEventListener(type, fn) {
        if (!rtWinListeners.has(type)) rtWinListeners.set(type, []);
        rtWinListeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const arr = rtWinListeners.get(type);
        if (!arr) return;
        const idx = arr.indexOf(fn);
        if (idx >= 0) arr.splice(idx, 1);
      },
      dispatchEvent(ev) {
        for (const fn of [...(rtWinListeners.get(ev.type) || [])]) fn(ev);
      },
      matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
      getComputedStyle: () => ({ overflowY: 'auto', getPropertyValue: () => '' }),
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
    };
    ctx2.globalThis = ctx2;
    ctx2.window = ctx2;
    doc2.defaultView = ctx2;

    vm.runInNewContext(bundle.script, ctx2, { filename: 'inject-warhammer-chaos.js' });
    assert.equal(doc2.documentElement.getAttribute('data-orca-prism-theme'), 'warhammer-chaos');
    assert.equal(doc2.documentElement.getAttribute('data-orca-prism-composer-frame'), 'chaos-warp-altar');
    assert.equal(doc2.documentElement.getAttribute('data-orca-prism-click-fx'), 'chaos-warp-rift');
    assert.equal(doc2.documentElement.getAttribute('data-orca-prism-fx'), 'chaos-warp-forge');
    assert.equal(comp2.getAttribute('data-ag-cs-prism-box'), null, 'Chaos Warp Altar must suppress generic composer prism rim');
    assert.ok(doc2.getElementById('orca-prism-chaos-altar'));
    assert.ok(doc2.getElementById('orca-prism-chaos-click-canvas'));

    // Switch to obsidian -> tears down Chaos altar & click canvas cleanly, restores generic composer rim
    ctx2.__orcaPrism.applyTheme('obsidian');
    assert.equal(doc2.getElementById('orca-prism-chaos-altar'), null);
    assert.equal(doc2.getElementById('orca-prism-chaos-chat-canvas'), null);
    assert.equal(doc2.getElementById('orca-prism-chaos-click-canvas'), null);
    assert.equal(ctx2.__orcaChaosWarpAltar, undefined);
    assert.equal(ctx2.__orcaChaosClickFx, undefined);
    assert.equal(comp2.getAttribute('data-ag-cs-prism-box'), '1');

    // Switch back to warhammer-chaos then run buildRemoveScript() -> zero residue
    ctx2.__orcaPrism.applyTheme('warhammer-chaos');
    assert.ok(doc2.getElementById('orca-prism-chaos-altar'));
    vm.runInNewContext(buildRemoveScript(), ctx2, { filename: 'remove-warhammer-chaos.js' });
    assert.equal(doc2.getElementById('orca-prism-chaos-altar'), null);
    assert.equal(doc2.getElementById('orca-prism-chaos-chat-canvas'), null);
    assert.equal(doc2.getElementById('orca-prism-chaos-click-canvas'), null);
    assert.equal(ctx2.__orcaChaosWarpAltar, undefined);
    assert.equal(ctx2.__orcaChaosClickFx, undefined);
    assert.equal(doc2.documentElement.getAttribute('data-orca-prism-composer-frame'), null);
    assert.equal(doc2.documentElement.getAttribute('data-orca-prism-click-fx'), null);
  } finally {
    globalThis.performance.now = origPerfNow;
  }
});

test('orca-chaos-click-fx.js enforces zero idle CPU, DPR resize, burst/particle caps, reduced-motion, and clean teardown', () => {
  const clickMod = loadUmdModule('src/orca-chaos-click-fx.js');
  const doc = createFakeDom();
  const winListeners = new Map();
  let fakeNow = 1000;
  let nextRafId = 1;
  const rafQueue = new Map();
  let reduced = false;

  const origPerfNow = globalThis.performance.now;
  globalThis.performance.now = () => fakeNow;
  try {
    const win = {
      innerWidth: 1200,
      innerHeight: 750,
      devicePixelRatio: 2,
      requestAnimationFrame(fn) {
        const id = nextRafId++;
        rafQueue.set(id, fn);
        return id;
      },
      cancelAnimationFrame(id) {
        rafQueue.delete(id);
      },
      addEventListener(type, fn) {
        if (!winListeners.has(type)) winListeners.set(type, []);
        winListeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const arr = winListeners.get(type);
        if (!arr) return;
        const idx = arr.indexOf(fn);
        if (idx >= 0) arr.splice(idx, 1);
      },
      dispatchEvent(ev) {
        for (const fn of [...(winListeners.get(ev.type) || [])]) fn(ev);
      },
    };

    const ctl = clickMod.createChaosClickFxController({
      doc,
      win,
      isMotionReduced: () => reduced,
    });

    const canvas = doc.getElementById('orca-prism-chaos-click-canvas');
    assert.ok(canvas, 'must mount #orca-prism-chaos-click-canvas');
    assert.equal(canvas.width, 2400);
    assert.equal(canvas.height, 1500);
    assert.equal(rafQueue.size, 0, 'zero idle CPU before any click');
    assert.equal(ctl.getState().active, false);

    // Resize updates DPR backing store
    win.innerWidth = 960;
    win.innerHeight = 640;
    win.dispatchEvent({ type: 'resize' });
    assert.equal(canvas.width, 1920);
    assert.equal(canvas.height, 1280);

    // Rapid clicks cap active bursts at MAX_CONCURRENT_BURSTS=6
    for (let i = 0; i < 9; i += 1) {
      win.dispatchEvent({ type: 'pointerdown', button: 0, clientX: 200 + i * 24, clientY: 320, target: doc.body });
    }
    assert.equal(ctl.getState().totalClicks, 9);
    assert.equal(ctl.getState().activeBurstCount, 6);
    assert.equal(ctl.getState().active, true);
    assert.equal(rafQueue.size, 1);

    // Advance past burst lifetime (~900ms) -> auto-stops rAF
    fakeNow += 920;
    const fns = [...rafQueue.values()];
    rafQueue.clear();
    for (const fn of fns) fn(fakeNow);
    assert.equal(ctl.getState().activeBurstCount, 0);
    assert.equal(ctl.getState().active, false);
    assert.equal(rafQueue.size, 0);

    // reducedMotion spawns minimal crisp starburst & auto-clears cleanly
    reduced = true;
    win.dispatchEvent({ type: 'pointerdown', button: 0, clientX: 400, clientY: 300, target: doc.body });
    assert.equal(ctl.getState().activeBurstCount, 1);
    assert.ok(ctl.getState().lastBurstParticles <= 8);

    ctl.dispose();
    assert.equal(doc.getElementById('orca-prism-chaos-click-canvas'), null);
    assert.equal(winListeners.get('pointerdown')?.length || 0, 0);
  } finally {
    globalThis.performance.now = origPerfNow;
  }
});

test('themeSubthemes config normalization, prototype-pollution defense, and atomic per-mother persistence', () => {
  assert.deepEqual(DEFAULT_CONFIG.themeSubthemes, {});
  const badInput = Object.create(null);
  badInput['warhammer-chaos'] = 'chaos-daemons';
  badInput['bloodborne'] = 'yharnam-paleblood';
  badInput['InvalidKey!'] = 'ok-id';
  badInput['cyberpunk-2077'] = 'UpperCaseRejected';
  badInput['aurum-sovereign'] = 'bad sub!';
  Object.defineProperty(badInput, '__proto__', { value: 'pwned', enumerable: true });
  Object.defineProperty(badInput, 'constructor', { value: 'pwned', enumerable: true });
  badInput['prototype'] = 'pwned';

  const normalized = normalizeThemeSubthemes(badInput);
  assert.deepEqual(
    { ...normalized },
    { 'warhammer-chaos': 'chaos-daemons', bloodborne: 'yharnam-paleblood' }
  );
  assert.equal(Object.prototype.hasOwnProperty.call(normalized, 'constructor'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(normalized, 'prototype'), false);

  const merged = mergeConfig({ theme: 'warhammer-chaos', themeSubthemes: badInput });
  assert.deepEqual({ ...merged.themeSubthemes }, { 'warhammer-chaos': 'chaos-daemons', bloodborne: 'yharnam-paleblood' });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orca-subtheme-cfg-'));
  const cfgPath = path.join(tmpDir, 'config.json');
  try {
    saveConfigPatch({ theme: 'warhammer-chaos', themeSubthemes: { 'warhammer-chaos': 'chaos-daemons', bloodborne: 'yharnam-paleblood' } }, cfgPath);
    // Updating warhammer-chaos atomically preserves bloodborne selection
    const p1 = saveConfigPatch({ themeSubthemes: { 'warhammer-chaos': 'imperium-astartes' } }, cfgPath);
    assert.deepEqual(
      { ...p1.themeSubthemes },
      { 'warhammer-chaos': 'imperium-astartes', bloodborne: 'yharnam-paleblood' }
    );
    // Switching mother theme and back remembers each mother theme's sub-theme
    saveConfigPatch({ theme: 'bloodborne' }, cfgPath);
    const p2 = loadConfig(cfgPath);
    assert.equal(p2.themeSubthemes['warhammer-chaos'], 'imperium-astartes');
    assert.equal(p2.themeSubthemes['bloodborne'], 'yharnam-paleblood');
    // Resetting replaces cleanly
    const p3 = saveConfigPatch({ themeSubthemes: {} }, cfgPath, { replaceThemeSubthemes: true });
    assert.deepEqual({ ...p3.themeSubthemes }, {});
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

function createDropInSubthemeFixture(themesDir) {
  const subDir = path.join(themesDir, 'subthemes', 'warhammer-chaos');
  fs.mkdirSync(subDir, { recursive: true });
  const marineSvg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect x="12" y="10" width="40" height="44" rx="8" fill="#B45309" stroke="#FDE047" stroke-width="4"/><circle cx="32" cy="26" r="10" fill="#FDE047"/></svg>';
  fs.writeFileSync(path.join(subDir, 'fire-warrior.svg'), marineSvg, 'utf8');
  const subJsonPath = path.join(subDir, 'tau-fire-caste.json');
  const subJson = {
    id: 'tau-fire-caste',
    parentTheme: 'warhammer-chaos',
    name: '钛帝国火战士',
    nameEn: 'Tau Fire Caste',
    badge: '上上善道',
    badgeEn: 'Greater Good',
    description: 'Tau ochre ceramite & ion cyan trim',
    descriptionEn: 'Tau ochre ceramite & ion cyan trim',
    swatches: ['#D97706', '#F6C945', '#38BDF8', '#1F2937'],
    mascot: {
      mode: 'sprite-pack',
      format: 'frames',
      pixelated: false,
      actors: [
        {
          id: 'fire-warrior',
          name: '火战士',
          nameEn: 'Fire Warrior',
          pixelated: false,
          width: 58,
          height: 68,
          states: {
            idle: { frames: ['./fire-warrior.svg'], fps: 2, width: 58, height: 68 },
            walk: { frames: ['./fire-warrior.svg'], fps: 3, width: 58, height: 68 },
            typing: { frames: ['./fire-warrior.svg'], fps: 3, width: 58, height: 68 },
            working: { frames: ['./fire-warrior.svg'], fps: 3, width: 58, height: 68 },
            poke: { frames: ['./fire-warrior.svg'], fps: 3, width: 58, height: 68 },
          },
        },
      ],
    },
    frameStyle: {
      emblem: 'hex',
      cornerStyle: 'chamfer',
      trimPrimary: '#F6C945',
      trimSecondary: '#D9A72A',
      trimHighlight: '#FFF4C2',
      trimDark: '#4D380E',
      ironPrimary: '#1E3A8A',
      ironSecondary: '#172554',
      ironDark: '#0B132B',
      glowPrimary: '#38BDF8',
      glowSecondary: '#F6C945',
      coreHot: '#FFFFFF',
      coreGlow: '#F6C945',
      coreOuter: '#38BDF8',
      runeColor: '#FFF4C2',
      runeAccent: '#38BDF8',
      wispColors: ['#38BDF8', '#F6C945', '#FFF4C2'],
      emberColors: ['#F6C945', '#38BDF8', '#FFFFFF'],
    },
    buttonPalette: {
      bg: 'rgba(23, 37, 84, 0.78)',
      hoverBg: 'rgba(30, 58, 138, 0.92)',
      activeBg: 'rgba(29, 78, 216, 0.96)',
      border: 'rgba(246, 201, 69, 0.56)',
      hoverBorder: 'rgba(255, 244, 194, 0.92)',
      activeBorder: '#F6C945',
      glow: '0 0 18px -4px rgba(56, 189, 248, 0.52)',
      sheen: 'rgba(255, 244, 194, 0.28)',
      accent: 'rgba(56, 189, 248, 0.34)',
      text: '#F8FAFC',
    },
    clickPalette: {
      primary: '#F6C945',
      secondary: '#38BDF8',
      tertiary: '#FFF4C2',
      core: '#FFFFFF',
      ash: '#1E3A8A',
    },
    accentOverrides: {
      accent: '#F6C945',
      accent2: '#38BDF8',
      rim: 'rgba(56, 189, 248, 0.55)',
      glow: 'rgba(246, 201, 69, 0.45)',
    },
  };
  fs.writeFileSync(subJsonPath, JSON.stringify(subJson, null, 2), 'utf8');
  return { subDir, subJsonPath, subJson };
}

test('resolveTheme sub-theme inheritance, drop-in discovery, mother layout invariance, fallback, and traversal rejection', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orca-subtheme-resolver-'));
  const themesDir = path.join(tmpDir, 'themes');
  try {
    // 1. Built-in defaults & non-flagship isolation
    const nonFlagship = resolveTheme('obsidian', { themesDir });
    assert.equal(nonFlagship.activeSubthemeId, null);
    assert.deepEqual(nonFlagship.subthemes, []);

    const catalogDefault = listThemes({ themesDir });
    for (const [id, defSub] of [
      ['warhammer-chaos', 'chaos-daemons'],
      ['bloodborne', 'yharnam-paleblood'],
      ['cyberpunk-2077', 'night-city'],
    ]) {
      const entry = catalogDefault.find((t) => t.id === id);
      assert.ok(entry, `${id} must exist in catalog`);
      assert.ok(Array.isArray(entry.subthemes) && entry.subthemes.length >= 1, `${id} must expose subthemes`);
      assert.equal(entry.subthemes[0].id, defSub);
    }

    // 2. Drop-in 7th sub-theme under warhammer-chaos
    createDropInSubthemeFixture(themesDir);

    // Malicious path traversal sub-theme file must be rejected by validateSubthemeFile & safely skipped
    const badSubPath = path.join(themesDir, 'subthemes', 'warhammer-chaos', 'bad-traversal.json');
    fs.writeFileSync(
      badSubPath,
      JSON.stringify({
        id: 'bad-traversal',
        parentTheme: 'warhammer-chaos',
        name: 'Bad',
        mascot: { tier: 'L2', mode: 'pixel-custom', actors: [{ id: 'evil', sprite: '../../outside.svg' }] },
      }),
      'utf8'
    );
    const badVal = validateSubthemeFile(badSubPath);
    assert.equal(badVal.ok, false, 'path traversal in subtheme asset must fail validation');

    const defaultRes = resolveTheme('warhammer-chaos', { themesDir, subtheme: 'chaos-daemons' });
    const dropRes = resolveTheme('warhammer-chaos', { themesDir, subtheme: 'tau-fire-caste' });

    assert.equal(dropRes.activeSubthemeId, 'tau-fire-caste');
    assert.equal(dropRes.activeSubthemeName, '钛帝国火战士');
    assert.equal(dropRes.mascot.actors.length, 1);
    assert.equal(dropRes.mascot.actors[0].id, 'fire-warrior');
    assert.ok(dropRes.mascot.actors[0].states.idle.frames[0].startsWith('data:image/svg+xml'));
    assert.equal(dropRes.frameStyle.emblem, 'hex');
    assert.equal(dropRes.frameStyle.cornerStyle, 'chamfer');
    assert.equal(dropRes.buttonPalette.border, 'rgba(246, 201, 69, 0.56)');
    assert.equal(dropRes.clickPalette.secondary, '#38BDF8');

    // CRITICAL: Mother theme surface & typography layout MUST remain 100% invariant
    assert.deepEqual(dropRes.surfaces, defaultRes.surfaces);
    assert.deepEqual(dropRes.typography, defaultRes.typography);

    // buildThemeCssVars emits --orca-sub-btn-* and keeps --op-bg-* intact
    const parseCssVars = (cssStr) => {
      const map = {};
      for (const m of cssStr.matchAll(/^\s*(--[a-z0-9-]+)\s*:\s*([^;]+);/gm)) {
        map[m[1]] = m[2].replace(/\s*!important\s*$/, '').trim();
      }
      return map;
    };
    const defaultVars = parseCssVars(buildThemeCssVars(defaultRes));
    const dropVars = parseCssVars(buildThemeCssVars(dropRes));
    assert.equal(dropVars['--op-bg-0'], defaultVars['--op-bg-0']);
    assert.equal(dropVars['--op-bg-2'], defaultVars['--op-bg-2']);
    assert.equal(dropVars['--orca-sub-btn-border'], 'rgba(246, 201, 69, 0.56)');
    assert.equal(dropVars['--orca-sub-btn-hover-border'], 'rgba(255, 244, 194, 0.92)');
    assert.ok(dropVars['--orca-sub-btn-hover-bg-grad'].startsWith('linear-gradient('));
    assert.equal(dropVars['--op-rim'], 'rgba(56, 189, 248, 0.55)');

    // Unknown subtheme safely falls back to defaultSubtheme
    const fallbackRes = resolveTheme('warhammer-chaos', { themesDir, subtheme: 'nonexistent-sub' });
    assert.equal(fallbackRes.activeSubthemeId, 'chaos-daemons');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('runtime live sub-theme hot-swap switches mascots, frameStyle, clickPalette & buttonPalette with Item 175 idempotency and zero-residue teardown', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orca-subtheme-runtime-'));
  const themesDir = path.join(tmpDir, 'themes');
  const doc = createFakeDom();
  doc.head = doc.createElement('head');
  doc.documentElement.insertBefore(doc.head, doc.body);

  const composerCard = doc.createElement('div');
  composerCard.className = 'native-chat-composer-card';
  composerCard._rect = { left: 220, top: 590, width: 700, height: 112 };
  const editor = doc.createElement('div');
  editor.setAttribute('contenteditable', 'true');
  composerCard.appendChild(editor);
  doc.body.appendChild(composerCard);

  const winListeners = new Map();
  let nextRafId = 1;
  const rafQueue = new Map();
  const trackedTimers = new Set();
  const trackedIntervals = new Set();
  let ctx = null;

  try {
    createDropInSubthemeFixture(themesDir);
    const bundle = buildInjectBundle(
      {
        theme: 'warhammer-chaos',
        themeSubthemes: { 'warhammer-chaos': 'chaos-daemons' },
        homeRipple: false,
        convAura: false,
        mascot: 'crab',
      },
      { themesDir }
    );

    class MockResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    }

    ctx = {
      document: doc,
      console,
      Date,
      Math,
      Number,
      String,
      Array,
      Object,
      Map,
      Set,
      WeakMap,
      Float32Array,
      Uint8Array,
      Promise,
      JSON,
      RegExp,
      Error,
      location: { href: 'file:///app/index.html' },
      navigator: { language: 'zh-CN' },
      innerWidth: 1280,
      innerHeight: 800,
      devicePixelRatio: 1,
      ResizeObserver: MockResizeObserver,
      performance: globalThis.performance,
      MutationObserver: class { observe() {} disconnect() {} },
      requestAnimationFrame(fn) {
        const id = nextRafId++;
        rafQueue.set(id, fn);
        return id;
      },
      cancelAnimationFrame(id) {
        rafQueue.delete(id);
      },
      addEventListener(type, fn) {
        if (!winListeners.has(type)) winListeners.set(type, []);
        winListeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const arr = winListeners.get(type);
        if (!arr) return;
        const idx = arr.indexOf(fn);
        if (idx >= 0) arr.splice(idx, 1);
      },
      matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
      getComputedStyle: () => ({ getPropertyValue: () => '' }),
      setTimeout(fn, ms, ...args) {
        const id = globalThis.setTimeout(() => {
          trackedTimers.delete(id);
          fn(...args);
        }, ms);
        trackedTimers.add(id);
        return id;
      },
      clearTimeout(id) {
        trackedTimers.delete(id);
        globalThis.clearTimeout(id);
      },
      setInterval(fn, ms, ...args) {
        const id = globalThis.setInterval(() => fn(...args), ms);
        trackedIntervals.add(id);
        return id;
      },
      clearInterval(id) {
        trackedIntervals.delete(id);
        globalThis.clearInterval(id);
      },
    };
    ctx.globalThis = ctx;
    ctx.window = ctx;
    doc.defaultView = ctx;

    vm.runInNewContext(bundle.script, ctx, { filename: 'inject-subtheme-runtime.js' });
    const api = ctx.__orcaPrism;
    assert.ok(api, 'runtime must mount __orcaPrism');
    assert.equal(api.activeSubthemeId, 'chaos-daemons');
    assert.equal(api.availableSubthemes.length, 7);
    assert.equal(doc.documentElement.getAttribute('data-orca-prism-subtheme'), 'chaos-daemons');
    assert.deepEqual(
      Array.from(api.state.mascotDebug.actors, (a) => a.id),
      ['khorne-bloodletter', 'nurgle-nurgling', 'tzeentch-horror', 'slaanesh-daemonette']
    );

    const altarCanvasBefore = doc.getElementById('orca-prism-chaos-altar')?.querySelector('canvas.orca-wh-altar-canvas');
    assert.ok(altarCanvasBefore, 'Chaos Warp Altar canvas must be mounted');

    // Hot-swap to drop-in tau-fire-caste
    const res = api.applySubtheme('tau-fire-caste');
    assert.equal(res.applied, true);
    assert.equal(res.activeSubthemeId, 'tau-fire-caste');
    assert.equal(api.activeSubthemeId, 'tau-fire-caste');
    assert.equal(doc.documentElement.getAttribute('data-orca-prism-subtheme'), 'tau-fire-caste');
    assert.equal(doc.documentElement.getAttribute('data-orca-sub-btn'), '1');
    assert.equal(doc.documentElement.getAttribute('data-orca-sub-btn-border'), '1');
    const themeStyleText = doc.getElementById('orca-prism-theme-vars')?.textContent || '';
    assert.ok(themeStyleText.includes('--orca-sub-btn-border: rgba(246, 201, 69, 0.56);'), 'theme vars style must emit --orca-sub-btn-border');

    // Mascots cleanly replaced (zero old Chaos actors left)
    assert.deepEqual(
      Array.from(api.state.mascotDebug.actors, (a) => a.id),
      ['fire-warrior']
    );
    // Decorative frame updated in-place on the same canvas (C1 continuity preserved)
    const altarCanvasAfter = doc.getElementById('orca-prism-chaos-altar')?.querySelector('canvas.orca-wh-altar-canvas');
    assert.strictEqual(altarCanvasAfter, altarCanvasBefore, 'same frame engine must update C1 frameStyle in-place');
    assert.equal(api.state.chaosWarpAltar?.frameStyle?.emblem, 'hex');

    // Item 175 idempotency: updateConfig with identical theme + themeSubthemes MUST NOT remount mascot actor
    const mascotNodesBefore = doc.querySelectorAll('.orca-custom-mascot-actor[data-mascot-id]');
    api.updateConfig({ theme: 'warhammer-chaos', themeSubthemes: { 'warhammer-chaos': 'tau-fire-caste' } });
    const mascotNodesAfter = doc.querySelectorAll('.orca-custom-mascot-actor[data-mascot-id]');
    assert.equal(mascotNodesAfter.length, 1);
    assert.strictEqual(mascotNodesAfter[0], mascotNodesBefore[0], 'identical updateConfig must not remount mascot');

    // Switch back to chaos-daemons
    api.applySubtheme('chaos-daemons');
    assert.equal(api.activeSubthemeId, 'chaos-daemons');
    assert.equal(doc.documentElement.getAttribute('data-orca-sub-btn'), '1');
    assert.ok((doc.getElementById('orca-prism-theme-vars')?.textContent || '').includes('--orca-sub-btn-border: rgba(201, 150, 74, 0.56);'));
    assert.deepEqual(
      Array.from(api.state.mascotDebug.actors, (a) => a.id),
      ['khorne-bloodletter', 'nurgle-nurgling', 'tzeentch-horror', 'slaanesh-daemonette']
    );

    // Switch to obsidian -> clears sub-theme buttonPalette attrs & vars
    api.applyTheme('obsidian');
    assert.equal(doc.documentElement.getAttribute('data-orca-sub-btn'), null);
    assert.equal((doc.getElementById('orca-prism-theme-vars')?.textContent || '').includes('--orca-sub-btn-border:'), false);

    // Zero-residue teardown
    vm.runInNewContext(buildRemoveScript(), ctx, { filename: 'remove-subtheme.js' });
    assert.equal(doc.documentElement.getAttribute('data-orca-prism-subtheme'), null);
    assert.equal(doc.documentElement.getAttribute('data-orca-sub-btn'), null);
    assert.equal(doc.documentElement.getAttribute('data-orca-sub-btn-border'), null);
    assert.equal(doc.getElementById('orca-prism-theme-vars'), null);
    assert.equal(ctx.__orcaPrism, undefined);
  } finally {
    if (ctx && ctx.__orcaPrism) {
      try { vm.runInNewContext(buildRemoveScript(), ctx, { filename: 'remove-subtheme-cleanup.js' }); } catch {}
    }
    for (const id of trackedIntervals) globalThis.clearInterval(id);
    for (const id of trackedTimers) globalThis.clearTimeout(id);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Settings sub-theme strip, daemon set-theme-subtheme IPC, and CLI sub-theme commands work end-to-end', async () => {
  const settingsThemes = loadUmdModule('src/orca-settings-themes.js');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orca-subtheme-e2e-'));
  const themesDir = path.join(tmpDir, 'themes');
  const cfgPath = path.join(tmpDir, 'config.json');
  const lockPath = path.join(tmpDir, 'daemon.lock');
  const logPath = path.join(tmpDir, 'daemon.log');
  const iconsDir = path.join(tmpDir, 'icons');
  const portFile = path.join(tmpDir, 'orca-user', 'DevToolsActivePort');
  fs.mkdirSync(path.dirname(portFile), { recursive: true });

  const { subJsonPath } = createDropInSubthemeFixture(themesDir);

  // 1. Settings Appearance Sub-Theme Strip
  const doc = createFakeDom();
  const appearanceSec = doc.createElement('section');
  appearanceSec.id = 'appearance';
  appearanceSec.setAttribute('data-settings-section', 'appearance');
  appearanceSec.appendChild(doc.createElement('header'));
  appearanceSec.appendChild(doc.createElement('div'));
  doc.body.appendChild(appearanceSec);

  let activeThemeId = 'obsidian';
  let activeSubthemeId = null;
  const subClicks = [];
  const bridgeMsgs = [];
  const initialRes = resolveActiveTheme({ theme: 'obsidian' }, { themesDir, iconsDir });
  const win = {
    navigator: { language: 'zh-CN' },
    __orcaPrismBridge: (payload) => bridgeMsgs.push(JSON.parse(payload)),
  };

  const ctl = settingsThemes.createSettingsThemesController({
    doc,
    win,
    themesDirDisplay: themesDir,
    getThemeCatalog: () => {
      const cat = resolveActiveTheme(
        { theme: activeThemeId, themeSubthemes: activeSubthemeId ? { [activeThemeId]: activeSubthemeId } : {} },
        { themesDir, iconsDir }
      );
      return { activeThemeId, activeSubthemeId: cat.theme.activeSubthemeId || null, catalog: cat.catalogSummaries };
    },
    onSelectSubtheme: (subId, motherId) => {
      subClicks.push({ subId, motherId });
      activeSubthemeId = subId;
      win.__orcaPrismBridge(JSON.stringify({ type: 'set-theme-subtheme', themeId: motherId, subthemeId: subId }));
    },
  });

  // Hidden on non-flagship obsidian
  assert.equal(ctl.getSubthemeDebugState().subthemeVisible, false);

  // Visible on flagship warhammer-chaos with 7 pills (6 built-in + 1 drop-in)
  activeThemeId = 'warhammer-chaos';
  activeSubthemeId = 'chaos-daemons';
  ctl.refreshTheme();
  assert.equal(ctl.getSubthemeDebugState().subthemeVisible, true);
  assert.equal(ctl.getSubthemeDebugState().subthemeCount, 7);

  const pillsBefore = doc.querySelectorAll('#orca-prism-settings-themes button.orca-st-subtheme-pill');
  assert.deepEqual(
    pillsBefore.map((b) => b.getAttribute('data-subtheme-id')),
    ['chaos-daemons', 'khorne', 'nurgle', 'tzeentch', 'slaanesh', 'imperium-astartes', 'tau-fire-caste']
  );
  assert.equal(pillsBefore[0].getAttribute('data-active'), '1');

  // Preserve DOM identity across sync() & click
  ctl.sync();
  const pillsAfterSync = doc.querySelectorAll('#orca-prism-settings-themes button.orca-st-subtheme-pill');
  assert.strictEqual(pillsBefore[0], pillsAfterSync[0]);
  assert.strictEqual(pillsBefore[6], pillsAfterSync[6]);

  pillsAfterSync[6].querySelector('.orca-st-subtheme-name').click();
  assert.deepEqual(subClicks, [{ subId: 'tau-fire-caste', motherId: 'warhammer-chaos' }]);
  assert.equal(pillsAfterSync[6].getAttribute('data-active'), '1');
  assert.equal(pillsAfterSync[0].getAttribute('data-active'), '0');
  assert.strictEqual(doc.querySelector('#orca-prism-settings-themes button.orca-st-subtheme-pill[data-subtheme-id="tau-fire-caste"]'), pillsAfterSync[6]);

  ctl.dispose();
  assert.equal(doc.getElementById('orca-prism-settings-themes'), null);

  // 2. CLI theme validate, theme set <id>:<subId>, and theme list --json
  const cliPath = path.join(REPO_ROOT, 'bin', 'orca-prism.mjs');
  const valOut = JSON.parse(execFileSync(process.execPath, [cliPath, 'theme', 'validate', subJsonPath, '--json'], { encoding: 'utf8' }));
  assert.equal(valOut.ok, true);
  assert.equal(valOut.type, 'subtheme');
  assert.equal(valOut.subthemeId, 'tau-fire-caste');

  const setOut = JSON.parse(
    execFileSync(
      process.execPath,
      [cliPath, 'theme', 'set', 'warhammer-chaos:tau-fire-caste', '--config', cfgPath, '--themes-dir', themesDir, '--icons-dir', iconsDir, '--json'],
      { encoding: 'utf8' }
    )
  );
  assert.equal(setOut.ok, true);
  assert.equal(setOut.theme, 'warhammer-chaos');
  assert.equal(setOut.subtheme, 'tau-fire-caste');

  const listOut = JSON.parse(
    execFileSync(
      process.execPath,
      [cliPath, 'theme', 'list', '--config', cfgPath, '--themes-dir', themesDir, '--icons-dir', iconsDir, '--json'],
      { encoding: 'utf8' }
    )
  );
  assert.equal(listOut.activeThemeId, 'warhammer-chaos');
  assert.equal(listOut.activeSubthemeId, 'tau-fire-caste');

  // 3. Daemon bridge IPC set-theme-subtheme pushes live switch to sibling page
  const evalByPage = { PAGE_S1: [], PAGE_S2: [] };
  const sockets = new Map();
  const server = http.createServer((req, res) => {
    if (req.url === '/json/list') {
      const addr = server.address();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify([
          { id: 'PAGE_S1', type: 'page', title: 'S1', url: 'file:///Applications/Orca.app/Contents/Resources/app.asar.unpacked/out/renderer/index.html', webSocketDebuggerUrl: `ws://127.0.0.1:${addr.port}/devtools/page/PAGE_S1` },
          { id: 'PAGE_S2', type: 'page', title: 'S2', url: 'file:///Applications/Orca.app/Contents/Resources/app.asar.unpacked/out/renderer/space.html', webSocketDebuggerUrl: `ws://127.0.0.1:${addr.port}/devtools/page/PAGE_S2` },
        ])
      );
      return;
    }
    res.writeHead(404);
    res.end();
  });
  server.on('upgrade', (req, socket) => {
    const pageId = req.url.endsWith('PAGE_S2') ? 'PAGE_S2' : 'PAGE_S1';
    const key = req.headers['sec-websocket-key'];
    const accept = crypto.createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' + `Sec-WebSocket-Accept: ${accept}\r\n\r\n`);
    sockets.set(pageId, socket);
    let recvBuf = Buffer.alloc(0);
    socket.on('data', (chunk) => {
      recvBuf = Buffer.concat([recvBuf, chunk]);
      const parsed = parseWsFrames(recvBuf, (raw) => {
        const msg = JSON.parse(raw);
        let result = {};
        if (msg.method === 'Page.addScriptToEvaluateOnNewDocument') result = { identifier: `SCRIPT_${pageId}` };
        else if (msg.method === 'Runtime.evaluate') {
          evalByPage[pageId].push(String(msg.params?.expression || ''));
          result = { result: { value: { active: true } } };
        }
        socket.write(createWsFrame(JSON.stringify({ id: msg.id, result })));
      });
      recvBuf = parsed.remaining;
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  fs.writeFileSync(portFile, `${server.address().port}\n/devtools/browser/MOCK\n`, 'utf8');

  let daemon = null;
  try {
    daemon = await startWatchDaemon({
      configPath: cfgPath,
      themesDir,
      lockPath,
      logPath,
      iconsDir,
      portFile,
      pollIntervalMs: 500,
      silent: true,
      disableAutoUpdateCheck: true,
    });
    assert.ok(sockets.get('PAGE_S1') && sockets.get('PAGE_S2'));

    sockets.get('PAGE_S1').write(
      createWsFrame(
        JSON.stringify({
          method: 'Runtime.bindingCalled',
          params: {
            name: '__orcaPrismBridge',
            payload: JSON.stringify({ type: 'set-theme-subtheme', themeId: 'warhammer-chaos', subthemeId: 'chaos-daemons' }),
          },
        })
      )
    );

    for (let i = 0; i < 40 && loadConfig(cfgPath).themeSubthemes['warhammer-chaos'] !== 'chaos-daemons'; i += 1) {
      await new Promise((r) => setTimeout(r, 25));
    }
    assert.equal(loadConfig(cfgPath).themeSubthemes['warhammer-chaos'], 'chaos-daemons');

    for (let i = 0; i < 40 && !evalByPage.PAGE_S2.some((s) => s.includes('applySubtheme') || s.includes('chaos-daemons')); i += 1) {
      await new Promise((r) => setTimeout(r, 25));
    }
    assert.ok(
      evalByPage.PAGE_S2.some((s) => s.includes('chaos-daemons')),
      'daemon must live-push sub-theme change to attached Orca pages'
    );
  } finally {
    daemon?.stop();
    for (const s of sockets.values()) { try { s.destroy(); } catch {} }
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('warhammer-chaos built-in 6 faction sub-themes resolve 12 new alpha-transparent PNGs, 2 Imperium icons, distinct sigils/buttons/clicks & live C1 hot-swap', () => {
  const readPngDimsAndAlpha = (filePath) => {
    const buf = fs.readFileSync(filePath);
    assert.equal(buf.slice(0, 8).toString('hex'), '89504e470d0a1a0a', `${filePath} must be valid PNG`);
    assert.equal(buf.slice(12, 16).toString('ascii'), 'IHDR');
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    const colorType = buf[25];
    assert.equal(colorType, 6, `${filePath} must be RGBA colorType=6`);
    const idatChunks = [];
    let off = 8;
    while (off + 8 <= buf.length) {
      const len = buf.readUInt32BE(off);
      const kind = buf.slice(off + 4, off + 8).toString('ascii');
      if (kind === 'IDAT') idatChunks.push(buf.slice(off + 8, off + 8 + len));
      off += 12 + len;
    }
    const raw = zlib.inflateSync(Buffer.concat(idatChunks));
    const bpp = 4;
    const rowBytes = width * bpp;
    const stride = rowBytes + 1;
    assert.equal(raw.length, height * stride, `${filePath} unexpected RGBA scanline size`);
    const prev = new Uint8Array(rowBytes);
    const curr = new Uint8Array(rowBytes);
    let transparentPx = 0;
    let opaquePx = 0;
    const paeth = (a, b, c) => {
      const p = a + b - c;
      const pa = Math.abs(p - a);
      const pb = Math.abs(p - b);
      const pc = Math.abs(p - c);
      return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
    };
    for (let y = 0; y < height; y += 1) {
      const base = y * stride;
      const f = raw[base];
      for (let i = 0; i < rowBytes; i += 1) {
        const x = raw[base + 1 + i];
        const a = i >= bpp ? curr[i - bpp] : 0;
        const b = prev[i];
        const c = i >= bpp ? prev[i - bpp] : 0;
        if (f === 0) curr[i] = x;
        else if (f === 1) curr[i] = (x + a) & 255;
        else if (f === 2) curr[i] = (x + b) & 255;
        else if (f === 3) curr[i] = (x + ((a + b) >> 1)) & 255;
        else curr[i] = (x + paeth(a, b, c)) & 255;
      }
      for (let x = 0; x < width; x += 1) {
        const al = curr[x * 4 + 3];
        if (al === 0) transparentPx += 1;
        else if (al >= 240) opaquePx += 1;
      }
      prev.set(curr);
    }
    assert.ok(transparentPx > 0, `${filePath} must have transparent alpha pixels`);
    assert.ok(opaquePx > 0, `${filePath} must have opaque foreground pixels`);
    return { width, height, byteLength: buf.length, transparentPx, opaquePx };
  };

  // 1. Verify all 24 newly extracted miniature PNGs (12 idle + 12 working) & 2 Imperium icons
  const newSprites = [
    ['bloodthirster', 186, 176],
    ['fleshhound', 182, 120],
    ['plaguebearer', 100, 156],
    ['great-unclean', 172, 176],
    ['flamer', 134, 156],
    ['lord-of-change', 114, 176],
    ['fiend', 160, 128],
    ['keeper', 126, 176],
    ['intercessor', 104, 148],
    ['terminator', 118, 156],
    ['servo-skull', 78, 124],
    ['dreadnought', 192, 176],
  ];
  for (const [slug, expW, expH] of newSprites) {
    for (const st of ['idle', 'working']) {
      const fp = path.join(REPO_ROOT, 'src', 'themes', 'assets', 'warhammer-chaos', `${slug}-${st}.png`);
      assert.equal(fs.existsSync(fp), true, `missing ${slug}-${st}.png`);
      const info = readPngDimsAndAlpha(fp);
      assert.equal(info.width, expW, `${slug}-${st}.png width`);
      assert.equal(info.height, expH, `${slug}-${st}.png height`);
      assert.ok(info.byteLength <= 512 * 1024, `${slug}-${st}.png must stay within MAX_ASSET_BYTES`);
    }
  }
  const impIcon512 = readPngDimsAndAlpha(path.join(REPO_ROOT, 'src', 'themes', 'assets', 'icons', 'warhammer-imperium.png'));
  assert.equal(impIcon512.width, 512);
  assert.equal(impIcon512.height, 512);
  const impIcon128 = readPngDimsAndAlpha(path.join(REPO_ROOT, 'src', 'themes', 'assets', 'icons', 'warhammer-imperium-thumb.png'));
  assert.equal(impIcon128.width, 128);
  assert.equal(impIcon128.height, 128);

  // 2. Verify all 6 built-in sub-themes resolve cleanly with mother surface/layout invariance
  const expectedSpecs = [
    { id: 'chaos-daemons', frameArch: 'chaos-undivided-altar', actors: ['khorne-bloodletter', 'nurgle-nurgling', 'tzeentch-horror', 'slaanesh-daemonette'], sigil: 'chaos-star', cornerMotif: 'barbed-chaos', clickSigil: 'chaos-star', hasButtonPalette: true },
    { id: 'khorne', frameArch: 'khorne-brass-chains', actors: ['khorne-bloodletter', 'khorne-fleshhound', 'khorne-bloodthirster'], sigil: 'khorne', cornerMotif: 'khorne-serrated', clickSigil: 'khorne', hasButtonPalette: true },
    { id: 'nurgle', frameArch: 'nurgle-blight-vines', actors: ['nurgle-nurgling', 'nurgle-plaguebearer', 'nurgle-great-unclean'], sigil: 'nurgle', cornerMotif: 'nurgle-patina', clickSigil: 'nurgle', hasButtonPalette: true },
    { id: 'tzeentch', frameArch: 'tzeentch-astrolabe', actors: ['tzeentch-horror', 'tzeentch-flamer', 'tzeentch-lord-of-change'], sigil: 'tzeentch', cornerMotif: 'tzeentch-filigree', clickSigil: 'tzeentch', hasButtonPalette: true },
    { id: 'slaanesh', frameArch: 'slaanesh-baroque-gems', actors: ['slaanesh-daemonette', 'slaanesh-fiend', 'slaanesh-keeper'], sigil: 'slaanesh', cornerMotif: 'slaanesh-blade', clickSigil: 'slaanesh', hasButtonPalette: true },
    { id: 'imperium-astartes', frameArch: 'imperium-ceramite-seals', actors: ['astartes-intercessor', 'astartes-terminator', 'astartes-servo-skull', 'astartes-dreadnought'], sigil: 'aquila', cornerMotif: 'astartes-bastion', clickSigil: 'aquila', hasButtonPalette: true, customIcon: true },
  ];

  const defaultCat = listThemes({ themesDir: null });
  const whEntry = defaultCat.find((t) => t.id === 'warhammer-chaos');
  assert.ok(whEntry);
  assert.deepEqual(whEntry.subthemes.map((s) => s.id), expectedSpecs.map((s) => s.id));
  assert.equal(whEntry.subthemes.find((s) => s.id === 'imperium-astartes')?.hasCustomIcon, true);
  assert.equal(new Set(expectedSpecs.map((s) => s.frameArch)).size, 6, 'all 6 sub-themes must use 6 distinct frameArch values');

  const baseMother = resolveTheme('warhammer-chaos', { themesDir: null, subtheme: 'chaos-daemons' });
  for (const spec of expectedSpecs) {
    const r = resolveTheme('warhammer-chaos', { themesDir: null, subtheme: spec.id });
    assert.equal(r.activeSubthemeId, spec.id);
    assert.deepEqual(r.mascot.actors.map((a) => a.id), spec.actors);
    assert.equal(r.frameStyle?.frameArch, spec.frameArch);
    assert.equal(r.frameStyle?.sigil, spec.sigil);
    assert.equal(r.frameStyle?.cornerMotif, spec.cornerMotif);
    assert.equal(r.clickPalette?.sigil, spec.clickSigil);
    assert.equal(Boolean(r.buttonPalette), spec.hasButtonPalette);
    assert.deepEqual(r.surfaces, baseMother.surfaces, `${spec.id} must preserve mother surfaces`);
    assert.deepEqual(r.typography, baseMother.typography, `${spec.id} must preserve mother typography`);
    for (const actor of r.mascot.actors) {
      assert.ok(actor.states.idle.frames[0].startsWith('data:image/png;base64,'));
      assert.ok(actor.states.working.frames[0].startsWith('data:image/png;base64,'));
    }
  }

  // 3. Live runtime hot-swap across all 6 built-in sub-themes preserves same canvas (C1 continuity) & updates clickPalette.sigil
  const doc = createFakeDom();
  doc.head = doc.createElement('head');
  doc.documentElement.insertBefore(doc.head, doc.body);
  const composerCard = doc.createElement('div');
  composerCard.className = 'native-chat-composer-card';
  composerCard._rect = { left: 220, top: 590, width: 700, height: 112 };
  doc.body.appendChild(composerCard);

  const trackedTimers = new Set();
  const trackedIntervals = new Set();
  const ctx = {
    document: doc,
    console,
    Date,
    Math,
    Number,
    String,
    Array,
    Object,
    Map,
    Set,
    WeakMap,
    Float32Array,
    Uint8Array,
    Promise,
    JSON,
    RegExp,
    Error,
    location: { href: 'file:///app/index.html' },
    navigator: { language: 'zh-CN' },
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
    performance: globalThis.performance,
    MutationObserver: class { observe() {} disconnect() {} },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    setTimeout(fn, ms, ...args) {
      const id = globalThis.setTimeout(() => { trackedTimers.delete(id); fn(...args); }, ms);
      trackedTimers.add(id);
      return id;
    },
    clearTimeout(id) { trackedTimers.delete(id); globalThis.clearTimeout(id); },
    setInterval(fn, ms, ...args) {
      const id = globalThis.setInterval(() => fn(...args), ms);
      trackedIntervals.add(id);
      return id;
    },
    clearInterval(id) { trackedIntervals.delete(id); globalThis.clearInterval(id); },
  };
  ctx.globalThis = ctx;
  ctx.window = ctx;
  doc.defaultView = ctx;

  try {
    const bundle = buildInjectBundle(
      { theme: 'warhammer-chaos', themeSubthemes: { 'warhammer-chaos': 'chaos-daemons' }, homeRipple: false, convAura: false },
      { themesDir: null }
    );
    vm.runInNewContext(bundle.script, ctx, { filename: 'inject-wh6-subthemes.js' });
    const api = ctx.__orcaPrism;
    const altarCanvas0 = doc.getElementById('orca-prism-chaos-altar')?.querySelector('canvas.orca-wh-altar-canvas');
    assert.ok(altarCanvas0);

    for (const spec of [...expectedSpecs.slice(1), expectedSpecs[0]]) {
      const res = api.applySubtheme(spec.id);
      assert.equal(res.applied, true);
      assert.equal(api.activeSubthemeId, spec.id);
      assert.equal(doc.documentElement.getAttribute('data-orca-prism-subtheme'), spec.id);
      assert.deepEqual(Array.from(api.state.mascotDebug.actors, (a) => a.id), spec.actors);
      assert.strictEqual(
        doc.getElementById('orca-prism-chaos-altar')?.querySelector('canvas.orca-wh-altar-canvas'),
        altarCanvas0,
        `${spec.id} must preserve same altar canvas for C1 continuity`
      );
      assert.equal(api.state.chaosWarpAltar?.frameArch, spec.frameArch);
      assert.equal(api.state.chaosWarpAltar?.frameStyle?.frameArch, spec.frameArch);
      assert.equal(api.state.chaosWarpAltar?.paletteSummary?.frameArch, spec.frameArch);
      assert.equal(api.state.chaosWarpAltar?.paletteSummary?.sigil, spec.sigil);
      assert.equal(api.state.chaosWarpAltar?.paletteSummary?.cornerMotif, spec.cornerMotif);
      assert.equal(api.state.chaosWarpAltar?.chatWarp?.frameArch, spec.frameArch);
      assert.equal(api.state.chaosClickFx?.paletteResolved?.sigil, spec.clickSigil);
      assert.equal(doc.documentElement.getAttribute('data-orca-sub-btn'), spec.hasButtonPalette ? '1' : null);

      // Verify strict C1 phase continuity at t >= 50s across identical updateConfig() & focus/stream transitions for every frameArch
      const altarCtl = ctx.__orcaChaosWarpAltar;
      assert.ok(altarCtl);
      altarCtl.advanceTime(50000);
      const before = altarCtl.getState();
      api.updateConfig({ theme: 'warhammer-chaos', themeSubthemes: { 'warhammer-chaos': spec.id } });
      altarCtl.setState({ streaming: true });
      altarCtl.advanceTime(16.7);
      const after = altarCtl.getState();
      assert.strictEqual(doc.getElementById('orca-prism-chaos-altar')?.querySelector('canvas.orca-wh-altar-canvas'), altarCanvas0);
      for (const w0 of before.motionSnapshot.wisps) {
        const w1 = after.motionSnapshot.wisps.find((x) => x.id === w0.id);
        const d = Math.hypot(w1.x - w0.x, w1.y - w0.y);
        assert.ok(d < 2.5, `${spec.frameArch} wisp ${w0.id} jumped ${d.toFixed(3)}px >= 2.5px`);
      }
      const angleDiff = Math.abs(after.motionSnapshot.astrolabeAngle - before.motionSnapshot.astrolabeAngle);
      assert.ok(angleDiff < 0.2 || angleDiff > Math.PI * 1.8, `${spec.frameArch} astrolabeAngle jumped ${angleDiff}`);
      assert.ok(Math.abs(after.motionSnapshot.clothWave - before.motionSnapshot.clothWave) < 0.25, `${spec.frameArch} clothWave jumped`);
      assert.ok(Math.abs(after.motionSnapshot.vineSway - before.motionSnapshot.vineSway) < 0.25, `${spec.frameArch} vineSway jumped`);
      assert.ok(Math.abs(after.motionSnapshot.sheenU - before.motionSnapshot.sheenU) < 0.25, `${spec.frameArch} sheenU jumped`);
      assert.ok(Math.abs(after.motionSnapshot.furnacePulse - before.motionSnapshot.furnacePulse) < 0.25, `${spec.frameArch} furnacePulse jumped`);
      altarCtl.setState({ streaming: false });
    }

    vm.runInNewContext(buildRemoveScript(), ctx, { filename: 'remove-wh6.js' });
    assert.equal(ctx.__orcaPrism, undefined);
    assert.equal(doc.getElementById('orca-prism-chaos-altar'), null);
    assert.equal(doc.getElementById('orca-prism-chaos-chat-canvas'), null);
  } finally {
    if (ctx.__orcaPrism) {
      try { vm.runInNewContext(buildRemoveScript(), ctx, { filename: 'remove-wh6-cleanup.js' }); } catch {}
    }
    for (const id of trackedIntervals) globalThis.clearInterval(id);
    for (const id of trackedTimers) globalThis.clearTimeout(id);
  }
});

test('bloodborne built-in 4 sub-themes resolve 18 alpha-transparent PNGs (zero white pockets), 4 distinct frameArch/clickVariant/buttonPalette & live C1 hot-swap at t>=50s', () => {
  const decodePng = (filePath, checkPureWhite = true) => {
    const buf = fs.readFileSync(filePath);
    assert.equal(buf.slice(0, 8).toString('hex'), '89504e470d0a1a0a', `${filePath} must be valid PNG`);
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    assert.equal(buf[25], 6, `${filePath} must be RGBA colorType=6`);
    const idatChunks = [];
    let off = 8;
    while (off + 8 <= buf.length) {
      const len = buf.readUInt32BE(off);
      const kind = buf.slice(off + 4, off + 8).toString('ascii');
      if (kind === 'IDAT') idatChunks.push(buf.slice(off + 8, off + 8 + len));
      off += 12 + len;
    }
    const raw = zlib.inflateSync(Buffer.concat(idatChunks));
    const bpp = 4;
    const rowBytes = width * bpp;
    const stride = rowBytes + 1;
    assert.equal(raw.length, height * stride);
    const rgba = new Uint8Array(width * height * 4);
    const prev = new Uint8Array(rowBytes);
    const curr = new Uint8Array(rowBytes);
    const paeth = (a, b, c) => {
      const p = a + b - c;
      const pa = Math.abs(p - a);
      const pb = Math.abs(p - b);
      const pc = Math.abs(p - c);
      return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
    };
    let transparentPx = 0;
    let opaquePx = 0;
    let pureWhiteOpaquePx = 0;
    for (let y = 0; y < height; y += 1) {
      const base = y * stride;
      const f = raw[base];
      for (let i = 0; i < rowBytes; i += 1) {
        const x = raw[base + 1 + i];
        const a = i >= bpp ? curr[i - bpp] : 0;
        const b = prev[i];
        const c = i >= bpp ? prev[i - bpp] : 0;
        if (f === 0) curr[i] = x;
        else if (f === 1) curr[i] = (x + a) & 255;
        else if (f === 2) curr[i] = (x + b) & 255;
        else if (f === 3) curr[i] = (x + ((a + b) >> 1)) & 255;
        else curr[i] = (x + paeth(a, b, c)) & 255;
      }
      rgba.set(curr, y * rowBytes);
      for (let x = 0; x < width; x += 1) {
        const o = x * 4;
        const al = curr[o + 3];
        if (al === 0) transparentPx += 1;
        else if (al >= 240) opaquePx += 1;
        if (al >= 180 && curr[o] >= 248 && curr[o + 1] >= 248 && curr[o + 2] >= 248) {
          pureWhiteOpaquePx += 1;
        }
      }
      prev.set(curr);
    }
    const cornerAlphas = [
      rgba[3],
      rgba[(width - 1) * 4 + 3],
      rgba[((height - 1) * width) * 4 + 3],
      rgba[(height * width - 1) * 4 + 3],
    ];
    assert.deepEqual(cornerAlphas, [0, 0, 0, 0], `${filePath} must have transparent corners`);
    assert.ok(transparentPx > 0 && opaquePx > 0);
    if (checkPureWhite) {
      assert.equal(pureWhiteOpaquePx, 0, `${filePath} must have zero trapped pure-white pocket pixels`);
    }
    return { width, height, byteLength: buf.length };
  };

  // 1. Verify all 18 newly extracted Bloodborne miniature PNGs (9 idle + 9 working)
  const newSprites = [
    ['cleric-beast', 106, 156],
    ['vicar-amelia', 82, 148],
    ['blood-starved-beast', 142, 116],
    ['moon-presence', 80, 152],
    ['amygdala', 122, 156],
    ['celestial-emissary', 70, 140],
    ['ebrietas', 152, 156],
    ['rom-spider', 152, 108],
    ['orphan-kos', 146, 148],
  ];
  for (const [slug, expW, expH] of newSprites) {
    for (const st of ['idle', 'working']) {
      const fp = path.join(REPO_ROOT, 'src', 'themes', 'assets', 'bloodborne', `${slug}-${st}.png`);
      assert.equal(fs.existsSync(fp), true, `missing ${slug}-${st}.png`);
      const info = decodePng(fp, st === 'idle');
      assert.equal(info.width, expW, `${slug}-${st}.png width`);
      assert.equal(info.height, expH, `${slug}-${st}.png height`);
      assert.ok(info.byteLength <= 512 * 1024, `${slug}-${st}.png must stay within MAX_ASSET_BYTES`);
    }
  }

  // 2. Verify all 4 Bloodborne sub-themes resolve cleanly with mother surface/layout invariance
  const expectedSpecs = [
    {
      id: 'yharnam-paleblood',
      frameArch: 'yharnam-blood-altar',
      clickVariant: 'yharnam-blood-rune',
      actors: ['plain-doll', 'great-one', 'dream-messenger', 'yharnam-hunter'],
      hasButtonPalette: false,
    },
    {
      id: 'beasts-scourge',
      frameArch: 'beasts-scourge-frame',
      clickVariant: 'beast-claw-slash',
      actors: ['cleric-beast', 'vicar-amelia', 'blood-starved-beast'],
      hasButtonPalette: true,
    },
    {
      id: 'outer-gods',
      frameArch: 'outer-gods-cosmos-frame',
      clickVariant: 'astral-call-beyond',
      actors: ['moon-presence', 'amygdala', 'celestial-emissary'],
      hasButtonPalette: true,
    },
    {
      id: 'great-ones',
      frameArch: 'great-ones-abyssal-frame',
      clickVariant: 'augur-abyssal-surge',
      actors: ['ebrietas', 'rom-spider', 'orphan-kos'],
      hasButtonPalette: true,
    },
  ];

  const defaultCat = listThemes({ themesDir: null });
  const bbEntry = defaultCat.find((t) => t.id === 'bloodborne');
  assert.ok(bbEntry);
  assert.deepEqual(bbEntry.subthemes.map((s) => s.id), expectedSpecs.map((s) => s.id));
  assert.equal(new Set(expectedSpecs.map((s) => s.frameArch)).size, 4, 'all 4 Bloodborne sub-themes must use distinct frameArch');
  assert.equal(new Set(expectedSpecs.map((s) => s.clickVariant)).size, 4, 'all 4 Bloodborne sub-themes must use distinct clickVariant');

  const baseMother = resolveTheme('bloodborne', { themesDir: null, subtheme: 'yharnam-paleblood' });
  for (const spec of expectedSpecs) {
    const r = resolveTheme('bloodborne', { themesDir: null, subtheme: spec.id });
    assert.equal(r.activeSubthemeId, spec.id);
    assert.deepEqual(r.mascot.actors.map((a) => a.id), spec.actors);
    assert.equal(r.frameStyle?.frameArch, spec.frameArch);
    assert.equal(r.clickPalette?.clickVariant, spec.clickVariant);
    assert.equal(Boolean(r.buttonPalette), spec.hasButtonPalette);
    assert.deepEqual(r.surfaces, baseMother.surfaces, `${spec.id} must preserve mother surfaces`);
    assert.deepEqual(r.typography, baseMother.typography, `${spec.id} must preserve mother typography`);
    for (const actor of r.mascot.actors) {
      assert.ok(actor.states.idle.frames[0].startsWith('data:image/png;base64,'));
      assert.ok(actor.states.working.frames[0].startsWith('data:image/png;base64,'));
    }
  }

  // 3. Live runtime hot-swap across all 4 Bloodborne sub-themes preserves same canvas & C1 continuity at t >= 50s
  const doc = createFakeDom();
  doc.head = doc.createElement('head');
  doc.documentElement.insertBefore(doc.head, doc.body);
  const composerCard = doc.createElement('div');
  composerCard.className = 'native-chat-composer-card';
  composerCard._rect = { left: 220, top: 590, width: 700, height: 112 };
  doc.body.appendChild(composerCard);

  const trackedTimers = new Set();
  const trackedIntervals = new Set();
  const ctx = {
    document: doc,
    console,
    Date,
    Math,
    Number,
    String,
    Array,
    Object,
    Map,
    Set,
    WeakMap,
    Float32Array,
    Uint8Array,
    Promise,
    JSON,
    RegExp,
    Error,
    location: { href: 'file:///app/index.html' },
    navigator: { language: 'zh-CN' },
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
    performance: globalThis.performance,
    MutationObserver: class { observe() {} disconnect() {} },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    setTimeout(fn, ms, ...args) {
      const id = globalThis.setTimeout(() => { trackedTimers.delete(id); fn(...args); }, ms);
      trackedTimers.add(id);
      return id;
    },
    clearTimeout(id) { trackedTimers.delete(id); globalThis.clearTimeout(id); },
    setInterval(fn, ms, ...args) {
      const id = globalThis.setInterval(() => fn(...args), ms);
      trackedIntervals.add(id);
      return id;
    },
    clearInterval(id) { trackedIntervals.delete(id); globalThis.clearInterval(id); },
  };
  ctx.globalThis = ctx;
  ctx.window = ctx;
  doc.defaultView = ctx;

  try {
    const bundle = buildInjectBundle(
      { theme: 'bloodborne', themeSubthemes: { bloodborne: 'yharnam-paleblood' }, homeRipple: false, convAura: false },
      { themesDir: null }
    );
    vm.runInNewContext(bundle.script, ctx, { filename: 'inject-bb4-subthemes.js' });
    const api = ctx.__orcaPrism;
    const altarCanvas0 = doc.getElementById('orca-prism-composer-altar')?.querySelector('canvas.orca-bb-altar-canvas');
    const chatCanvas0 = doc.getElementById('orca-prism-blood-chat-canvas');
    assert.ok(altarCanvas0);
    assert.ok(chatCanvas0);

    for (const spec of [...expectedSpecs.slice(1), expectedSpecs[0]]) {
      const res = api.applySubtheme(spec.id);
      assert.equal(res.applied, true);
      assert.equal(api.activeSubthemeId, spec.id);
      assert.equal(doc.documentElement.getAttribute('data-orca-prism-subtheme'), spec.id);
      assert.deepEqual(Array.from(api.state.mascotDebug.actors, (a) => a.id), spec.actors);
      assert.strictEqual(
        doc.getElementById('orca-prism-composer-altar')?.querySelector('canvas.orca-bb-altar-canvas'),
        altarCanvas0,
        `${spec.id} must preserve same composer altar canvas for C1 continuity`
      );
      assert.strictEqual(
        doc.getElementById('orca-prism-blood-chat-canvas'),
        chatCanvas0,
        `${spec.id} must preserve same chat canvas for C1 continuity`
      );
      assert.equal(api.state.composerAltar?.frameArch, spec.frameArch);
      assert.equal(api.state.composerAltar?.frameStyle?.frameArch, spec.frameArch);
      assert.equal(api.state.bloodChatTentacles?.frameArch, spec.frameArch);
      assert.equal(api.state.bloodClickFx?.clickVariant, spec.clickVariant);
      assert.equal(doc.documentElement.getAttribute('data-orca-sub-btn'), spec.hasButtonPalette ? '1' : null);

      const altarCtl = ctx.__orcaComposerAltar;
      assert.ok(altarCtl);
      altarCtl.advanceTime(50000);
      const before = altarCtl.getState();
      if (spec.id === 'beasts-scourge') {
        assert.ok((before.furStrandCount || 0) >= 380, `beasts-scourge must expose >= 380 balanced 360° fur strands, got ${before.furStrandCount}`);
        assert.ok((before.beastClawCount || 0) >= 28, `beasts-scourge must expose >= 28 beast claws, got ${before.beastClawCount}`);
        assert.ok((before.bloodDropCount || 0) >= 18, `beasts-scourge must expose >= 18 blood drip emitters, got ${before.bloodDropCount}`);
        assert.ok((before.motionSnapshot?.tips || []).length >= 6, 'beasts-scourge must expose >= 6 fur tip motion snapshots');
        assert.ok((before.motionSnapshot?.drops || []).length >= 6, 'beasts-scourge must expose >= 6 blood drip motion snapshots');
      }
      api.updateConfig({ theme: 'bloodborne', themeSubthemes: { bloodborne: spec.id } });
      altarCtl.setState({ streaming: true });
      altarCtl.advanceTime(16.7);
      const after = altarCtl.getState();
      assert.strictEqual(doc.getElementById('orca-prism-composer-altar')?.querySelector('canvas.orca-bb-altar-canvas'), altarCanvas0);

      for (const t0 of before.motionSnapshot.tips || []) {
        const t1 = (after.motionSnapshot.tips || []).find((x) => x.id === t0.id);
        assert.ok(t1, `${spec.frameArch}: missing tip ${t0.id}`);
        const d = Math.hypot(t1.x - t0.x, t1.y - t0.y);
        assert.ok(d < 2.5, `${spec.frameArch} tip ${t0.id} jumped ${d.toFixed(3)}px >= 2.5px`);
      }
      for (const d0 of before.motionSnapshot.drops || []) {
        const d1 = (after.motionSnapshot.drops || []).find((x) => x.id === d0.id);
        assert.ok(d1, `${spec.frameArch}: missing drop ${d0.id}`);
        const dp = (d1.p - d0.p + 1) % 1;
        assert.ok(dp >= 0 && dp < 0.08, `${spec.frameArch} drop ${d0.id} phase jumped (${d0.p} -> ${d1.p})`);
      }
      for (const p0 of before.motionSnapshot.particles || []) {
        const p1 = (after.motionSnapshot.particles || []).find((x) => x.id === p0.id);
        assert.ok(p1, `${spec.frameArch}: missing particle ${p0.id}`);
        const d = Math.hypot(p1.x - p0.x, p1.y - p0.y);
        assert.ok(d < 3.5, `${spec.frameArch} particle ${p0.id} jumped ${d.toFixed(3)}px >= 3.5px`);
      }
      for (const phaseKey of ['furnacePulsePhase', 'emberClock', 'furSwayPhase', 'furBreezePhase', 'bloodDripClock', 'orbitPhase', 'eyeDilationPhase', 'gazeDriftPhase', 'starlightClock', 'abyssalWavePhase', 'sporeClock']) {
        if (typeof before.motionSnapshot[phaseKey] === 'number' && typeof after.motionSnapshot[phaseKey] === 'number') {
          assert.ok(
            Math.abs(after.motionSnapshot[phaseKey] - before.motionSnapshot[phaseKey]) < 0.25,
            `${spec.frameArch} ${phaseKey} jumped`
          );
        }
      }
      altarCtl.setState({ streaming: false });
    }

    vm.runInNewContext(buildRemoveScript(), ctx, { filename: 'remove-bb4.js' });
    assert.equal(ctx.__orcaPrism, undefined);
    assert.equal(doc.getElementById('orca-prism-composer-altar'), null);
    assert.equal(doc.getElementById('orca-prism-blood-chat-canvas'), null);
    assert.equal(doc.getElementById('orca-prism-blood-click-canvas'), null);
  } finally {
    if (ctx.__orcaPrism) {
      try { vm.runInNewContext(buildRemoveScript(), ctx, { filename: 'remove-bb4-cleanup.js' }); } catch {}
    }
    for (const id of trackedIntervals) globalThis.clearInterval(id);
    for (const id of trackedTimers) globalThis.clearTimeout(id);
  }
});

test('all 6 Warhammer 40K sub-themes resolve distinct typography & textPalette CSS vars, drop-in sub-themes stay bounded, and hot-swap cleans up with zero residue', () => {
  const whSubIds = ['chaos-daemons', 'khorne', 'nurgle', 'tzeentch', 'slaanesh', 'imperium-astartes'];
  const parseCssVars = (cssStr) => {
    const map = {};
    for (const m of cssStr.matchAll(/^\s*(--[a-z0-9-]+)\s*:\s*([^;]+);/gm)) {
      map[m[1]] = m[2].replace(/\s*!important\s*$/, '').trim();
    }
    return map;
  };

  const headings = new Set();
  const strongs = new Set();
  const links = new Set();
  const codeTexts = new Set();
  const codeBgs = new Set();
  const quoteBorders = new Set();
  const subAccents = new Set();
  const subCarets = new Set();

  for (const subId of whSubIds) {
    const theme = resolveTheme('warhammer-chaos', { themesDir: null, subtheme: subId });
    const vars = parseCssVars(buildThemeCssVars(theme));
    assert.ok(vars['--chat-heading'], `${subId} must emit --chat-heading`);
    assert.ok(vars['--chat-strong'], `${subId} must emit --chat-strong`);
    assert.ok(vars['--chat-link'], `${subId} must emit --chat-link`);
    assert.ok(vars['--chat-code-text'], `${subId} must emit --chat-code-text`);
    assert.ok(vars['--chat-code-bg'], `${subId} must emit --chat-code-bg`);
    assert.ok(vars['--chat-quote-border'], `${subId} must emit --chat-quote-border`);
    assert.ok(vars['--orca-sub-text-accent'], `${subId} must emit --orca-sub-text-accent`);
    assert.ok(vars['--orca-sub-caret'], `${subId} must emit --orca-sub-caret`);
    assert.ok(vars['--orca-sub-active-tab-text'], `${subId} must emit --orca-sub-active-tab-text`);
    assert.ok(vars['--orca-sub-active-nav-text'], `${subId} must emit --orca-sub-active-nav-text`);
    assert.ok(vars['--orca-sub-badge-text'], `${subId} must emit --orca-sub-badge-text`);

    headings.add(vars['--chat-heading']);
    strongs.add(vars['--chat-strong']);
    links.add(vars['--chat-link']);
    codeTexts.add(vars['--chat-code-text']);
    codeBgs.add(vars['--chat-code-bg']);
    quoteBorders.add(vars['--chat-quote-border']);
    subAccents.add(vars['--orca-sub-text-accent']);
    subCarets.add(vars['--orca-sub-caret']);
  }

  assert.equal(headings.size, 6, 'all 6 Warhammer 40K sub-themes must have distinct --chat-heading');
  assert.equal(strongs.size, 6, 'all 6 Warhammer 40K sub-themes must have distinct --chat-strong');
  assert.equal(links.size, 6, 'all 6 Warhammer 40K sub-themes must have distinct --chat-link');
  assert.equal(codeTexts.size, 6, 'all 6 Warhammer 40K sub-themes must have distinct --chat-code-text');
  assert.equal(codeBgs.size, 6, 'all 6 Warhammer 40K sub-themes must have distinct --chat-code-bg');
  assert.equal(quoteBorders.size, 6, 'all 6 Warhammer 40K sub-themes must have distinct --chat-quote-border');
  assert.equal(subAccents.size, 6, 'all 6 Warhammer 40K sub-themes must have distinct --orca-sub-text-accent');
  assert.equal(subCarets.size, 6, 'all 6 Warhammer 40K sub-themes must have distinct --orca-sub-caret');

  // Drop-in validation: bounded chat/textPalette allowed; forbidden layout/surface & unknown/unsafe keys rejected
  const validDrop = validateSubthemeObject({
    id: 'tau-typo',
    parentTheme: 'warhammer-chaos',
    name: 'Tau Typo',
    chat: { heading: '#F6C945', link: '#38BDF8', inlineCodeForeground: '#E0F2FE' },
    textPalette: { accent: '#38BDF8', caret: '#F6C945', activeTabText: '#FFF4C2' },
  });
  assert.equal(validDrop.ok, true, `bounded chat+textPalette must validate: ${validDrop.errors.join('; ')}`);

  for (const badField of ['surfaces', 'colors', 'layout', 'spectrum', 'vial', 'effort']) {
    const badRes = validateSubthemeObject({
      id: 'bad-sub',
      parentTheme: 'warhammer-chaos',
      name: 'Bad',
      [badField]: { bg0: '#000000' },
    });
    assert.equal(badRes.ok, false, `forbidden sub-theme field "${badField}" must still be rejected`);
  }

  const badTpKey = validateSubthemeObject({
    id: 'bad-tp',
    parentTheme: 'warhammer-chaos',
    name: 'Bad TP',
    textPalette: { fontFamily: 'Comic Sans MS' },
  });
  assert.equal(badTpKey.ok, false, 'unknown textPalette key must be rejected');

  const badChatKey = validateSubthemeObject({
    id: 'bad-chat-key',
    parentTheme: 'warhammer-chaos',
    name: 'Bad Chat',
    chat: { marginLeft: '20px' },
  });
  assert.equal(badChatKey.ok, false, 'unknown layout key in subtheme.chat must be rejected');

  const unsafeChatVal = validateSubthemeObject({
    id: 'bad-chat-val',
    parentTheme: 'warhammer-chaos',
    name: 'Bad Chat Val',
    chat: { link: 'red; background: url(https://evil.test/x)' },
  });
  assert.equal(unsafeChatVal.ok, false, 'unsafe CSS injection in subtheme.chat must be rejected');

  // Drop-in subtheme inheritance preserves mother layout/surfaces while overriding typography
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orca-subtheme-typo-'));
  try {
    const subDir = path.join(tmpDir, 'subthemes', 'warhammer-chaos');
    fs.mkdirSync(subDir, { recursive: true });
    fs.writeFileSync(
      path.join(subDir, 'tau-typo.json'),
      JSON.stringify({
        id: 'tau-typo',
        parentTheme: 'warhammer-chaos',
        name: 'Tau Typo',
        chat: { heading: '#F6C945', link: '#38BDF8', inlineCodeBg: '#0C2438', inlineCodeForeground: '#BAE6FD' },
        textPalette: { accent: '#38BDF8', caret: '#F6C945', activeTabText: '#FFF4C2' },
      }),
      'utf8'
    );
    const motherDef = resolveTheme('warhammer-chaos', { themesDir: tmpDir, subtheme: 'chaos-daemons' });
    const dropTau = resolveTheme('warhammer-chaos', { themesDir: tmpDir, subtheme: 'tau-typo' });
    assert.deepEqual(dropTau.surfaces, motherDef.surfaces);
    assert.deepEqual(dropTau.typography, motherDef.typography);
    assert.equal(dropTau.chat.heading, '#F6C945');
    assert.equal(dropTau.chat.link, '#38BDF8');
    assert.equal(dropTau.chat.foreground, motherDef.chat.foreground, 'un-overridden chat keys must inherit from mother');
    assert.equal(dropTau.textPalette.caret, '#F6C945');

    // Runtime live hot-swap updates #orca-prism-theme-vars & clears on switch to obsidian + removeScript
    const doc = createFakeDom();
    doc.head = doc.createElement('head');
    doc.documentElement.insertBefore(doc.head, doc.body);
    const composerCard = doc.createElement('div');
    composerCard.className = 'native-chat-composer-card';
    composerCard._rect = { left: 220, top: 590, width: 700, height: 112 };
    doc.body.appendChild(composerCard);

    const trackedTimers = new Set();
    const trackedIntervals = new Set();
    const ctx = {
      document: doc,
      console,
      Date, Math, Number, String, Array, Object, Map, Set, WeakMap, Float32Array, Uint8Array, Promise, JSON, RegExp, Error,
      location: { href: 'file:///app/index.html' },
      navigator: { language: 'zh-CN' },
      innerWidth: 1280,
      innerHeight: 800,
      devicePixelRatio: 1,
      ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
      performance: globalThis.performance,
      MutationObserver: class { observe() {} disconnect() {} },
      requestAnimationFrame: () => 1,
      cancelAnimationFrame: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
      getComputedStyle: () => ({ getPropertyValue: () => '' }),
      setTimeout(fn, ms, ...args) {
        const id = globalThis.setTimeout(() => { trackedTimers.delete(id); fn(...args); }, ms);
        trackedTimers.add(id);
        return id;
      },
      clearTimeout(id) { trackedTimers.delete(id); globalThis.clearTimeout(id); },
      setInterval(fn, ms, ...args) {
        const id = globalThis.setInterval(() => fn(...args), ms);
        trackedIntervals.add(id);
        return id;
      },
      clearInterval(id) { trackedIntervals.delete(id); globalThis.clearInterval(id); },
    };
    ctx.globalThis = ctx;
    ctx.window = ctx;
    doc.defaultView = ctx;

    try {
      const bundle = buildInjectBundle(
        { theme: 'warhammer-chaos', themeSubthemes: { 'warhammer-chaos': 'chaos-daemons' }, homeRipple: false, convAura: false },
        { themesDir: tmpDir }
      );
      vm.runInNewContext(bundle.script, ctx, { filename: 'inject-wh-typo.js' });
      const api = ctx.__orcaPrism;
      assert.equal(doc.documentElement.getAttribute('data-orca-sub-text'), '1');

      api.applySubtheme('khorne');
      let varsText = doc.getElementById('orca-prism-theme-vars')?.textContent || '';
      assert.ok(varsText.includes('--chat-heading: #F2B950 !important;'));
      assert.ok(varsText.includes('--orca-sub-caret: #FF4757;'));

      api.applySubtheme('tzeentch');
      varsText = doc.getElementById('orca-prism-theme-vars')?.textContent || '';
      assert.ok(varsText.includes('--chat-heading: #5CE1FF !important;'));
      assert.ok(varsText.includes('--orca-sub-caret: #19D6FF;'));

      api.applySubtheme('tau-typo');
      varsText = doc.getElementById('orca-prism-theme-vars')?.textContent || '';
      assert.ok(varsText.includes('--chat-heading: #F6C945 !important;'));
      assert.ok(varsText.includes('--orca-sub-active-tab-text: #FFF4C2;'));

      // Switch to obsidian -> zero --orca-sub-* text vars or data-orca-sub-text left behind
      api.applyTheme('obsidian');
      varsText = doc.getElementById('orca-prism-theme-vars')?.textContent || '';
      assert.equal(doc.documentElement.getAttribute('data-orca-sub-text'), null);
      assert.equal(varsText.includes('--orca-sub-text-'), false);
      assert.equal(varsText.includes('--orca-sub-caret:'), false);

      vm.runInNewContext(buildRemoveScript(), ctx, { filename: 'remove-wh-typo.js' });
      assert.equal(doc.documentElement.getAttribute('data-orca-sub-text'), null);
      assert.equal(doc.getElementById('orca-prism-theme-vars'), null);
    } finally {
      if (ctx.__orcaPrism) {
        try { vm.runInNewContext(buildRemoveScript(), ctx, { filename: 'remove-wh-typo-cleanup.js' }); } catch {}
      }
      for (const id of trackedIntervals) globalThis.clearInterval(id);
      for (const id of trackedTimers) globalThis.clearTimeout(id);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('all 4 Bloodborne sub-themes resolve distinct typography & textPalette CSS vars and hot-swap cleanly with zero residue', () => {
  const bbSubIds = ['yharnam-paleblood', 'beasts-scourge', 'outer-gods', 'great-ones'];
  const parseCssVars = (cssStr) => {
    const map = {};
    for (const m of cssStr.matchAll(/^\s*(--[a-z0-9-]+)\s*:\s*([^;]+);/gm)) {
      map[m[1]] = m[2].replace(/\s*!important\s*$/, '').trim();
    }
    return map;
  };

  const mother = resolveTheme('bloodborne', { themesDir: null });
  const headings = new Set();
  const strongs = new Set();
  const links = new Set();
  const codeTexts = new Set();
  const codeBgs = new Set();
  const quoteBorders = new Set();
  const subAccents = new Set();
  const subCarets = new Set();
  const activeTabTexts = new Set();
  const activeNavTexts = new Set();
  const badgeTexts = new Set();

  for (const subId of bbSubIds) {
    const theme = resolveTheme('bloodborne', { themesDir: null, subtheme: subId });
    assert.equal(JSON.stringify(theme.surfaces), JSON.stringify(mother.surfaces), `${subId} must preserve mother surfaces`);
    assert.equal(JSON.stringify(theme.typography), JSON.stringify(mother.typography), `${subId} must preserve mother typography`);
    if (subId === 'yharnam-paleblood') {
      assert.equal(Boolean(theme.buttonPalette), false, 'yharnam-paleblood must preserve buttonPalette: null invariant');
    }

    const vars = parseCssVars(buildThemeCssVars(theme));
    for (const k of [
      '--chat-heading', '--chat-strong', '--chat-link', '--chat-code-text',
      '--chat-code-bg', '--chat-quote-border', '--orca-sub-text-accent',
      '--orca-sub-caret', '--orca-sub-active-tab-text', '--orca-sub-active-nav-text',
      '--orca-sub-badge-text',
    ]) {
      assert.ok(vars[k], `${subId} must emit ${k}`);
    }

    headings.add(vars['--chat-heading']);
    strongs.add(vars['--chat-strong']);
    links.add(vars['--chat-link']);
    codeTexts.add(vars['--chat-code-text']);
    codeBgs.add(vars['--chat-code-bg']);
    quoteBorders.add(vars['--chat-quote-border']);
    subAccents.add(vars['--orca-sub-text-accent']);
    subCarets.add(vars['--orca-sub-caret']);
    activeTabTexts.add(vars['--orca-sub-active-tab-text']);
    activeNavTexts.add(vars['--orca-sub-active-nav-text']);
    badgeTexts.add(vars['--orca-sub-badge-text']);
  }

  for (const [label, setObj] of [
    ['--chat-heading', headings],
    ['--chat-strong', strongs],
    ['--chat-link', links],
    ['--chat-code-text', codeTexts],
    ['--chat-code-bg', codeBgs],
    ['--chat-quote-border', quoteBorders],
    ['--orca-sub-text-accent', subAccents],
    ['--orca-sub-caret', subCarets],
    ['--orca-sub-active-tab-text', activeTabTexts],
    ['--orca-sub-active-nav-text', activeNavTexts],
    ['--orca-sub-badge-text', badgeTexts],
  ]) {
    assert.equal(setObj.size, 4, `all 4 Bloodborne sub-themes must have distinct ${label}`);
  }

  // Runtime live hot-swap updates #orca-prism-theme-vars across all 4 Bloodborne sub-themes and cleans up on obsidian + removeScript
  const doc = createFakeDom();
  doc.head = doc.createElement('head');
  doc.documentElement.insertBefore(doc.head, doc.body);
  const composerCard = doc.createElement('div');
  composerCard.className = 'native-chat-composer-card';
  composerCard._rect = { left: 220, top: 590, width: 700, height: 112 };
  doc.body.appendChild(composerCard);

  const trackedTimers = new Set();
  const trackedIntervals = new Set();
  const ctx = {
    document: doc,
    console,
    Date, Math, Number, String, Array, Object, Map, Set, WeakMap, Float32Array, Uint8Array, Promise, JSON, RegExp, Error,
    location: { href: 'file:///app/index.html' },
    navigator: { language: 'zh-CN' },
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
    performance: globalThis.performance,
    MutationObserver: class { observe() {} disconnect() {} },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    setTimeout(fn, ms, ...args) {
      const id = globalThis.setTimeout(() => { trackedTimers.delete(id); fn(...args); }, ms);
      trackedTimers.add(id);
      return id;
    },
    clearTimeout(id) { trackedTimers.delete(id); globalThis.clearTimeout(id); },
    setInterval(fn, ms, ...args) {
      const id = globalThis.setInterval(() => fn(...args), ms);
      trackedIntervals.add(id);
      return id;
    },
    clearInterval(id) { trackedIntervals.delete(id); globalThis.clearInterval(id); },
  };
  ctx.globalThis = ctx;
  ctx.window = ctx;
  doc.defaultView = ctx;

  try {
    const bundle = buildInjectBundle(
      { theme: 'bloodborne', themeSubthemes: { bloodborne: 'yharnam-paleblood' }, homeRipple: false, convAura: false },
      { themesDir: null }
    );
    vm.runInNewContext(bundle.script, ctx, { filename: 'inject-bb-typo.js' });
    const api = ctx.__orcaPrism;
    assert.equal(doc.documentElement.getAttribute('data-orca-sub-text'), '1');

    let varsText = doc.getElementById('orca-prism-theme-vars')?.textContent || '';
    assert.ok(varsText.includes('--chat-heading: #E6CBA0 !important;'));
    assert.ok(varsText.includes('--orca-sub-badge-text: #C4A470;'));

    api.applySubtheme('beasts-scourge');
    varsText = doc.getElementById('orca-prism-theme-vars')?.textContent || '';
    assert.ok(varsText.includes('--chat-heading: #FF984F !important;'));
    assert.ok(varsText.includes('--orca-sub-caret: #FF6B35;'));

    api.applySubtheme('outer-gods');
    varsText = doc.getElementById('orca-prism-theme-vars')?.textContent || '';
    assert.ok(varsText.includes('--chat-heading: #B8C8FF !important;'));
    assert.ok(varsText.includes('--orca-sub-caret: #A5B4FC;'));

    api.applySubtheme('great-ones');
    varsText = doc.getElementById('orca-prism-theme-vars')?.textContent || '';
    assert.ok(varsText.includes('--chat-heading: #5EEAD4 !important;'));
    assert.ok(varsText.includes('--orca-sub-caret: #2DD4BF;'));

    api.applySubtheme('yharnam-paleblood');
    varsText = doc.getElementById('orca-prism-theme-vars')?.textContent || '';
    assert.ok(varsText.includes('--chat-heading: #E6CBA0 !important;'));
    assert.ok(varsText.includes('--orca-sub-badge-text: #C4A470;'));

    api.applyTheme('obsidian');
    varsText = doc.getElementById('orca-prism-theme-vars')?.textContent || '';
    assert.equal(doc.documentElement.getAttribute('data-orca-sub-text'), null);
    assert.equal(varsText.includes('--orca-sub-text-'), false);
    assert.equal(varsText.includes('--orca-sub-caret:'), false);

    vm.runInNewContext(buildRemoveScript(), ctx, { filename: 'remove-bb-typo.js' });
    assert.equal(doc.documentElement.getAttribute('data-orca-sub-text'), null);
    assert.equal(doc.getElementById('orca-prism-theme-vars'), null);
  } finally {
    if (ctx.__orcaPrism) {
      try { vm.runInNewContext(buildRemoveScript(), ctx, { filename: 'remove-bb-typo-cleanup.js' }); } catch {}
    }
    for (const id of trackedIntervals) globalThis.clearInterval(id);
    for (const id of trackedTimers) globalThis.clearTimeout(id);
  }
});

test('chaos-daemons Four-Gods gradientPalette, backdropPalette, swatches & clickPalette.colors resolve cleanly and stay isolated from mono-factions', () => {
  const chaos = resolveTheme('warhammer-chaos', { themesDir: null, subtheme: 'chaos-daemons' });
  assert.deepEqual(chaos.subthemes.find((s) => s.id === 'chaos-daemons')?.swatches, ['#DC2626', '#6EA842', '#19D6FF', '#EC4899']);
  assert.ok(chaos.gradientPalette?.globalGradient?.includes('#DC2626'));
  assert.ok(chaos.gradientPalette?.textGradient?.includes('#5EE7FF'));
  assert.deepEqual(chaos.backdropPalette?.spectrumStops, ['#DC2626', '#6EA842', '#19D6FF', '#EC4899']);
  assert.deepEqual(chaos.clickPalette?.colors, ['#EF4444', '#7CB342', '#22D3EE', '#EC4899']);

  const chaosVars = buildThemeCssVars(chaos);
  assert.ok(chaosVars.includes('--orca-sub-gradient-global:'));
  assert.ok(chaosVars.includes('--orca-sub-gradient-text:'));
  assert.ok(chaosVars.includes('--orca-sub-quadrant-tl:'));
  assert.ok(chaosVars.includes('--ag-cs-ripple-ink: #19D6FF;'));
  assert.ok(chaosVars.includes('--ag-cs-ripple-wave: #EC4899;'));

  for (const monoId of ['khorne', 'nurgle', 'tzeentch', 'slaanesh', 'imperium-astartes']) {
    const mono = resolveTheme('warhammer-chaos', { themesDir: null, subtheme: monoId });
    assert.equal(mono.gradientPalette, undefined, `${monoId} must NOT inherit chaos-daemons gradientPalette`);
    const monoVars = buildThemeCssVars(mono);
    assert.equal(monoVars.includes('--orca-sub-gradient-'), false, `${monoId} must NOT emit --orca-sub-gradient-* CSS vars`);
    assert.equal(monoVars.includes('--orca-sub-quadrant-'), false, `${monoId} must NOT emit --orca-sub-quadrant-* CSS vars`);
  }

  // Validation security checks for gradientPalette & backdropPalette
  const unsafeGrad = validateSubthemeObject({
    id: 'bad-grad',
    parentTheme: 'warhammer-chaos',
    name: 'Bad Grad',
    gradientPalette: { globalGradient: 'red; url(https://evil.test/x)' },
  });
  assert.equal(unsafeGrad.ok, false);

  const badBackdropStops = validateSubthemeObject({
    id: 'bad-bd',
    parentTheme: 'warhammer-chaos',
    name: 'Bad BD',
    backdropPalette: { spectrumStops: ['#DC2626', '#6EA842'] },
  });
  assert.equal(badBackdropStops.ok, false);

  // Runtime isolation & zero-residue check
  const doc = createFakeDom();
  doc.head = doc.createElement('head');
  doc.documentElement.insertBefore(doc.head, doc.body);
  const composerCard = doc.createElement('div');
  composerCard.className = 'native-chat-composer-card';
  composerCard._rect = { left: 220, top: 590, width: 700, height: 112 };
  doc.body.appendChild(composerCard);

  const trackedTimers = new Set();
  const trackedIntervals = new Set();
  const ctx = {
    document: doc,
    console,
    Date, Math, Number, String, Array, Object, Map, Set, WeakMap, Float32Array, Uint8Array, Promise, JSON, RegExp, Error,
    location: { href: 'file:///app/index.html' },
    navigator: { language: 'zh-CN' },
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
    performance: globalThis.performance,
    MutationObserver: class { observe() {} disconnect() {} },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    setTimeout(fn, ms, ...args) {
      const id = globalThis.setTimeout(() => { trackedTimers.delete(id); fn(...args); }, ms);
      trackedTimers.add(id);
      return id;
    },
    clearTimeout(id) { trackedTimers.delete(id); globalThis.clearTimeout(id); },
    setInterval(fn, ms, ...args) {
      const id = globalThis.setInterval(() => fn(...args), ms);
      trackedIntervals.add(id);
      return id;
    },
    clearInterval(id) { trackedIntervals.delete(id); globalThis.clearInterval(id); },
  };
  ctx.globalThis = ctx;
  ctx.window = ctx;
  doc.defaultView = ctx;

  try {
    const bundle = buildInjectBundle(
      { theme: 'warhammer-chaos', themeSubthemes: { 'warhammer-chaos': 'chaos-daemons' }, homeRipple: false, convAura: false },
      { themesDir: null }
    );
    vm.runInNewContext(bundle.script, ctx, { filename: 'inject-4gods-check.js' });
    const api = ctx.__orcaPrism;
    assert.equal(doc.documentElement.getAttribute('data-orca-sub-gradient'), '1');
    assert.deepEqual(
      [...(ctx.__orcaChaosClickFx?.getState?.()?.paletteResolved?.colors || [])],
      ['239, 68, 68', '124, 179, 66', '34, 211, 238', '236, 72, 153']
    );

    api.applySubtheme('khorne');
    assert.equal(doc.documentElement.getAttribute('data-orca-sub-gradient'), null);
    let varsText = doc.getElementById('orca-prism-theme-vars')?.textContent || '';
    assert.equal(varsText.includes('--orca-sub-gradient-'), false);

    api.applySubtheme('chaos-daemons');
    assert.equal(doc.documentElement.getAttribute('data-orca-sub-gradient'), '1');
    varsText = doc.getElementById('orca-prism-theme-vars')?.textContent || '';
    assert.ok(varsText.includes('--orca-sub-gradient-global:'));

    api.applyTheme('obsidian');
    assert.equal(doc.documentElement.getAttribute('data-orca-sub-gradient'), null);
    vm.runInNewContext(buildRemoveScript(), ctx, { filename: 'remove-4gods-check.js' });
    assert.equal(doc.documentElement.getAttribute('data-orca-sub-gradient'), null);
  } finally {
    if (ctx.__orcaPrism) {
      try { vm.runInNewContext(buildRemoveScript(), ctx, { filename: 'remove-4gods-cleanup.js' }); } catch {}
    }
    for (const id of trackedIntervals) globalThis.clearInterval(id);
    for (const id of trackedTimers) globalThis.clearTimeout(id);
  }
});

test('orca-prism.css prevents gradient headings from leaking transparent -webkit-text-fill-color into code, pre, kbd, samp, mark, or links', () => {
  const css = fs.readFileSync(path.join(REPO_ROOT, 'src', 'orca-prism.css'), 'utf8');

  for (const snippet of [
    'html[data-orca-prism="on"] [data-native-chat-root] .chat-heading :not(pre) > code',
    'html[data-orca-prism="on"] [data-native-chat-root] :is(.native-chat-markdown, .assistant-reply, .chat-heading) :is(a, a *)',
    'html[data-orca-prism="on"] [data-native-chat-root] :is(.chat-heading, .native-chat-markdown :is(h1, h2, h3, h4, h5, h6), .assistant-reply :is(h1, h2, h3, h4, h5, h6)) :is(kbd, samp)',
    '[data-native-chat-code-block] *',
    '-webkit-text-fill-color: currentColor !important;',
    'html[data-orca-prism="on"][data-orca-prism-theme="warhammer-chaos"][data-orca-prism-subtheme="chaos-daemons"] [data-native-chat-root] [data-native-chat-code-block] pre',
    'html[data-orca-prism="on"][data-orca-prism-theme="warhammer-chaos"][data-orca-prism-subtheme="chaos-daemons"] [data-native-chat-root] :is(.native-chat-markdown, .assistant-reply, .chat-heading) :not(pre) > code',
    '-webkit-background-clip: padding-box, border-box !important;',
  ]) {
    assert.ok(css.includes(snippet), `src/orca-prism.css missing code-text-visibility safeguard: ${snippet}`);
  }
});

test('orca-prism.css keeps Radix tooltip labels legible on the dark Prism tooltip surface', () => {
  const css = fs.readFileSync(path.join(REPO_ROOT, 'src', 'orca-prism.css'), 'utf8');
  const rule = css.match(/html\[data-orca-prism="on"\] \[data-slot="tooltip-content"\]\s*\{[^}]*\}/);
  assert.ok(rule, 'missing tooltip-content legibility rule');
  assert.match(rule[0], /color:\s*var\(--op-text-strong, var\(--op-text, #eef1f7\)\) !important;/);
});

test('Item 199/203: runtime computes razor-tight --orca-composer-top-clearance (<=22px) + dynamic scrollable --orca-transcript-bottom-pad + responsive --orca-mascot-scale across all themes, subthemes & viewports, and cleans up with zero residue', () => {
  const doc = createFakeDom();
  doc.head = doc.createElement('head');
  doc.documentElement.insertBefore(doc.head, doc.body);

  const composerCard = doc.createElement('div');
  composerCard.className = 'native-chat-composer-card';
  composerCard._rect = { left: 220, top: 620, width: 700, height: 100 };
  doc.body.appendChild(composerCard);

  const trackedTimers = new Set();
  const trackedIntervals = new Set();
  const winListeners = new Map();
  const ctx = {
    document: doc,
    console,
    Date, Math, Number, String, Array, Object, Map, Set, WeakMap, Float32Array, Uint8Array, Promise, JSON, RegExp, Error,
    location: { href: 'file:///app/index.html' },
    navigator: { language: 'zh-CN' },
    innerWidth: 1440,
    innerHeight: 960,
    devicePixelRatio: 1,
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
    performance: globalThis.performance,
    MutationObserver: class { observe() {} disconnect() {} },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const fns = winListeners.get(ev?.type);
      if (fns) for (const fn of Array.from(fns)) fn(ev);
    },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    setTimeout(fn, ms, ...args) {
      const id = globalThis.setTimeout(() => { trackedTimers.delete(id); fn(...args); }, ms);
      trackedTimers.add(id);
      return id;
    },
    clearTimeout(id) { trackedTimers.delete(id); globalThis.clearTimeout(id); },
    setInterval(fn, ms, ...args) {
      const id = globalThis.setInterval(() => fn(...args), ms);
      trackedIntervals.add(id);
      return id;
    },
    clearInterval(id) { trackedIntervals.delete(id); globalThis.clearInterval(id); },
  };
  ctx.globalThis = ctx;
  ctx.window = ctx;
  doc.defaultView = ctx;

  try {
    const bundle = buildInjectBundle(
      { theme: 'warhammer-chaos', themeSubthemes: { 'warhammer-chaos': 'chaos-daemons' }, homeRipple: false, convAura: false },
      { themesDir: null }
    );
    vm.runInNewContext(bundle.script, ctx, { filename: 'inject-clearance-test.js' });
    const api = ctx.__orcaPrism;

    const readClearance = () => ({
      attr: doc.documentElement.getAttribute('data-orca-composer-clearance'),
      topVar: doc.documentElement.style.getPropertyValue('--orca-composer-top-clearance'),
      botVar: doc.documentElement.style.getPropertyValue('--orca-transcript-bottom-pad'),
      overhangVar: doc.documentElement.style.getPropertyValue('--orca-composer-safe-top-overhang'),
      frameOverhangVar: doc.documentElement.style.getPropertyValue('--orca-composer-frame-top-overhang'),
      scaleVar: doc.documentElement.style.getPropertyValue('--orca-mascot-scale'),
      state: api.state?.composerClearance || null,
    });

    // Desktop (1440x960) -> scale 1.0, razor-tight dock padding <= 22px, dynamic scrollable transcript bottom pad
    const cChaosDaemons = readClearance();
    assert.equal(cChaosDaemons.attr, 'on');
    assert.equal(cChaosDaemons.topVar, '20px');
    assert.equal(cChaosDaemons.frameOverhangVar, '20px');
    assert.equal(cChaosDaemons.overhangVar, '76px');
    assert.equal(cChaosDaemons.botVar, '44px');
    assert.equal(cChaosDaemons.scaleVar, '1');

    // Hot-swap across ALL 9 themes & ALL 14 flagship sub-themes -> dock clearance ALWAYS <= 22px, NEVER 86px!
    const allChecks = [
      ['warhammer-chaos', 'chaos-daemons', 20, 44],
      ['warhammer-chaos', 'khorne', 20, 56],
      ['warhammer-chaos', 'tzeentch', 20, null],
      ['warhammer-chaos', 'nurgle', 20, null],
      ['warhammer-chaos', 'imperium-astartes', 20, null],
      ['bloodborne', 'yharnam-paleblood', 18, 48],
      ['bloodborne', 'beasts-scourge', 18, null],
      ['bloodborne', 'cainhurst-vileblood', 18, null],
      ['bloodborne', 'mensiss-nightmare', 18, null],
      ['bloodborne', 'astral-clocktower', 18, null],
      ['cyberpunk-2077', 'night-city', 14, 44],
      ['cyberpunk-2077', 'edgerunners-1', 14, null],
      ['cyberpunk-2077', 'edgerunners-2', 14, null],
      ['cyberpunk-2077', 'phantom-liberty', 14, null],
      ['obsidian', null, 10, 26],
      ['ember', null, 10, null],
      ['abyssal-void', null, 10, null],
      ['aurora-glass', null, 10, null],
      ['sakura-noir', null, 10, null],
      ['synthwave', null, 10, null],
    ];
    for (const [themeId, subId, expectedTop, expectedBot] of allChecks) {
      api.applyTheme(themeId);
      if (subId) api.applySubtheme(subId, themeId);
      const cur = readClearance();
      const topPx = parseInt(cur.topVar, 10);
      const botPx = parseInt(cur.botVar, 10);
      assert.equal(topPx, expectedTop, `${themeId}:${subId || 'default'} dock clearance must be ${expectedTop}px`);
      assert.ok(topPx <= 22, `${themeId}:${subId || 'default'} dock clearance (${topPx}px) must stay <= 22px`);
      assert.ok(botPx >= 14, `${themeId}:${subId || 'default'} scrollable transcript bottom pad (${botPx}px) must cover mascot + breathing room`);
      if (expectedBot !== null) {
        assert.equal(botPx, expectedBot, `${themeId}:${subId || 'default'} transcriptBottomPad must be ${expectedBot}px`);
      }
    }

    // Responsive 13" MacBook viewport (1280x760) -> scales mascots to 0.80 & adjusts scrollable bottom pad dynamically
    api.applyTheme('bloodborne');
    api.applySubtheme('beasts-scourge', 'bloodborne');
    const desktopBb = readClearance();
    ctx.innerWidth = 1280;
    ctx.innerHeight = 760;
    ctx.dispatchEvent({ type: 'resize' });
    const laptop13Bb = readClearance();
    assert.equal(laptop13Bb.scaleVar, '0.8');
    assert.equal(laptop13Bb.topVar, '18px');
    assert.ok(parseInt(laptop13Bb.botVar, 10) < parseInt(desktopBb.botVar, 10), '13" scaled mascot needs less scrollable bottom pad than desktop');
    assert.ok(parseInt(laptop13Bb.overhangVar, 10) < parseInt(desktopBb.overhangVar, 10));

    // Compact split viewport (1280x620) -> scales mascots to 0.68
    ctx.innerHeight = 620;
    ctx.dispatchEvent({ type: 'resize' });
    const compactBb = readClearance();
    assert.equal(compactBb.scaleVar, '0.68');
    assert.equal(compactBb.topVar, '18px');
    assert.ok(parseInt(compactBb.botVar, 10) < parseInt(laptop13Bb.botVar, 10));

    // Teardown via remove script must wipe attribute and ALL 5 CSS custom properties cleanly
    vm.runInNewContext(buildRemoveScript(), ctx, { filename: 'remove-clearance-test.js' });
    assert.equal(doc.documentElement.getAttribute('data-orca-composer-clearance'), null);
    assert.equal(doc.documentElement.style.getPropertyValue('--orca-composer-top-clearance'), '');
    assert.equal(doc.documentElement.style.getPropertyValue('--orca-transcript-bottom-pad'), '');
    assert.equal(doc.documentElement.style.getPropertyValue('--orca-composer-safe-top-overhang'), '');
    assert.equal(doc.documentElement.style.getPropertyValue('--orca-composer-frame-top-overhang'), '');
    assert.equal(doc.documentElement.style.getPropertyValue('--orca-mascot-scale'), '');

    // Mount with mascot: off & obsidian default frame -> no extra clearance needed
    const bundleOff = buildInjectBundle(
      { theme: 'obsidian', mascot: 'off', homeRipple: false, convAura: false },
      { themesDir: null }
    );
    vm.runInNewContext(bundleOff.script, ctx, { filename: 'inject-clearance-off.js' });
    assert.equal(doc.documentElement.getAttribute('data-orca-composer-clearance'), null);
    assert.equal(doc.documentElement.style.getPropertyValue('--orca-composer-top-clearance'), '');
    assert.equal(doc.documentElement.style.getPropertyValue('--orca-mascot-scale'), '');
    vm.runInNewContext(buildRemoveScript(), ctx, { filename: 'remove-clearance-off.js' });
  } finally {
    if (ctx.__orcaPrism) {
      try { vm.runInNewContext(buildRemoveScript(), ctx, { filename: 'remove-clearance-cleanup.js' }); } catch {}
    }
    for (const id of trackedIntervals) globalThis.clearInterval(id);
    for (const id of trackedTimers) globalThis.clearTimeout(id);
  }
});

test('Item 203: Smart Mascot Auto-Yield yields overlapping actors on mid-scroll cards or task tray bars, preserves active drag, wakes on bottom scroll, and cleans up with zero residue', () => {
  const doc = createFakeDom();
  doc.head = doc.createElement('head');
  doc.documentElement.insertBefore(doc.head, doc.body);

  const chatRoot = doc.createElement('div');
  chatRoot.setAttribute('data-native-chat-root', 'true');
  chatRoot._rect = { left: 200, top: 40, width: 880, height: 700, right: 1080, bottom: 740 };
  doc.body.appendChild(chatRoot);

  const scroller = doc.createElement('div');
  scroller.setAttribute('data-native-chat-scroll', 'true');
  scroller._rect = { left: 200, top: 40, width: 880, height: 570, right: 1080, bottom: 610 };
  const scrollerListeners = new Map();
  scroller.addEventListener = (type, fn) => {
    if (!scrollerListeners.has(type)) scrollerListeners.set(type, new Set());
    scrollerListeners.get(type).add(fn);
  };
  scroller.removeEventListener = (type, fn) => { scrollerListeners.get(type)?.delete(fn); };
  const fireScroll = () => {
    for (const fn of Array.from(scrollerListeners.get('scroll') || [])) fn({ type: 'scroll' });
  };

  const col = doc.createElement('div');
  col.setAttribute('data-native-chat-transcript-column', 'true');
  const card = doc.createElement('div');
  card.className = 'group/chat-card';
  // Start scrolled to bottom: card cleanly ABOVE mascot lane (y=420..520)
  card._rect = { left: 280, top: 420, width: 700, height: 100, right: 980, bottom: 520 };
  col.appendChild(card);
  scroller.appendChild(col);
  chatRoot.appendChild(scroller);

  const dock = doc.createElement('div');
  dock.setAttribute('data-native-chat-dock', 'true');
  dock._rect = { left: 200, top: 610, width: 880, height: 130, right: 1080, bottom: 740 };

  const trayStack = doc.createElement('div');
  trayStack.setAttribute('data-native-chat-composer-tray-stack', '');
  trayStack.style.display = 'none';
  trayStack._rect = { left: 280, top: 0, width: 0, height: 0, right: 280, bottom: 0 };
  const trayRow = doc.createElement('div');
  trayRow.setAttribute('data-composer-tray-row', '');
  trayRow.style.display = 'none';
  trayRow._rect = { left: 280, top: 0, width: 0, height: 0, right: 280, bottom: 0 };
  trayStack.appendChild(trayRow);
  dock.appendChild(trayStack);

  const composerCard = doc.createElement('div');
  composerCard.className = 'native-chat-composer-card';
  composerCard._rect = { left: 280, top: 628, width: 700, height: 96, right: 980, bottom: 724 };
  dock.appendChild(composerCard);
  chatRoot.appendChild(dock);

  const trackedTimers = new Set();
  const trackedIntervals = new Set();
  const rafQueue = [];
  const flushRafs = () => {
    const batch = rafQueue.splice(0, rafQueue.length);
    for (const fn of batch) fn(16);
  };
  const ctx = {
    document: doc,
    console,
    Date, Math, Number, String, Array, Object, Map, Set, WeakMap, Float32Array, Uint8Array, Promise, JSON, RegExp, Error,
    location: { href: 'file:///app/index.html' },
    navigator: { language: 'zh-CN' },
    innerWidth: 1280,
    innerHeight: 760,
    devicePixelRatio: 1,
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
    performance: globalThis.performance,
    MutationObserver: class { observe() {} disconnect() {} },
    requestAnimationFrame: (fn) => { rafQueue.push(fn); return rafQueue.length; },
    cancelAnimationFrame: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: (el) => ({
      display: el?.style?.display || 'block',
      visibility: el?.style?.visibility || 'visible',
      opacity: el?.style?.opacity || '1',
      getPropertyValue: () => '',
    }),
    setTimeout(fn, ms, ...args) {
      const id = globalThis.setTimeout(() => { trackedTimers.delete(id); fn(...args); }, ms);
      trackedTimers.add(id);
      return id;
    },
    clearTimeout(id) { trackedTimers.delete(id); globalThis.clearTimeout(id); },
    setInterval(fn, ms, ...args) {
      const id = globalThis.setInterval(() => fn(...args), ms);
      trackedIntervals.add(id);
      return id;
    },
    clearInterval(id) { trackedIntervals.delete(id); globalThis.clearInterval(id); },
  };
  ctx.globalThis = ctx;
  ctx.window = ctx;
  doc.defaultView = ctx;

  try {
    const bundle = buildInjectBundle(
      { theme: 'bloodborne', themeSubthemes: { bloodborne: 'beasts-scourge' }, homeRipple: false, convAura: false },
      { themesDir: null }
    );
    vm.runInNewContext(bundle.script, ctx, { filename: 'inject-autoyield-test.js' });
    const api = ctx.__orcaPrism;

    const actors = Array.from(doc.querySelectorAll('.orca-custom-mascot-actor'));
    assert.ok(actors.length >= 2, 'Bloodborne beasts-scourge mounts multiple actors');
    // Assign realistic scaled sprite rects standing on composer top (y=628 -> sprite y=566..631)
    actors.forEach((a, idx) => {
      const x = 320 + idx * 170;
      a._rect = { left: x, top: 550, width: 96, height: 84, right: x + 96, bottom: 634 };
      const sp = a.querySelector('.orca-custom-mascot-sprite');
      if (sp) sp._rect = { left: x + 12, top: 566, width: 62, height: 64, right: x + 74, bottom: 630 };
    });

    // 1. Scrolled to bottom (card bottom 520 < mascot top 566) -> ZERO yielded actors
    api.refresh();
    assert.equal(api.state.mascotAutoYield.yieldedCount, 0);
    for (const a of actors) {
      assert.equal(a.getAttribute('data-orca-mascot-yield'), null);
    }

    // 2. Mid-scroll: card moves down into mascot lane (y=510..610) -> overlapping actors yield!
    card._rect = { left: 280, top: 510, width: 700, height: 100, right: 980, bottom: 610 };
    fireScroll();
    flushRafs();
    assert.equal(api.state.mascotAutoYield.yieldedCount, actors.length);
    for (const a of actors) {
      assert.equal(a.getAttribute('data-orca-mascot-yield'), '1');
    }

    // 3. Active drag protection: actor with data-dragging="1" NEVER yields even while overlapping!
    actors[0].setAttribute('data-dragging', '1');
    fireScroll();
    flushRafs();
    assert.equal(actors[0].getAttribute('data-orca-mascot-yield'), null, 'Dragged actor must NEVER yield');
    assert.equal(actors[1].getAttribute('data-orca-mascot-yield'), '1', 'Non-dragged overlapping actor stays yielded');
    actors[0].removeAttribute('data-dragging');

    // 4. Scroll back to bottom (card back at y=420..520) -> all actors immediately wake!
    card._rect = { left: 280, top: 420, width: 700, height: 100, right: 980, bottom: 520 };
    fireScroll();
    flushRafs();
    assert.equal(api.state.mascotAutoYield.yieldedCount, 0);
    for (const a of actors) {
      assert.equal(a.getAttribute('data-orca-mascot-yield'), null);
    }

    // 5. Open `任务 5/5 >` task tray bar directly above composer (y=564..610) -> covered actors yield!
    trayStack.style.display = 'block';
    trayStack._rect = { left: 280, top: 564, width: 700, height: 46, right: 980, bottom: 610 };
    trayRow.style.display = 'flex';
    trayRow._rect = { left: 280, top: 564, width: 700, height: 46, right: 980, bottom: 610 };
    api.refresh();
    assert.equal(api.state.mascotAutoYield.yieldedCount, actors.length, 'Open task tray bar must yield covered mascots');

    // 6. Destroy & verify zero residue (scroll listener removed, yield attrs cleared)
    api.destroy();
    assert.equal(scrollerListeners.get('scroll')?.size || 0, 0, 'Scroll listener must be unbound on destroy');
    assert.equal(doc.querySelectorAll('[data-orca-mascot-yield]').length, 0);
  } finally {
    if (ctx.__orcaPrism) {
      try { vm.runInNewContext(buildRemoveScript(), ctx, { filename: 'remove-autoyield-cleanup.js' }); } catch {}
    }
    for (const id of trackedIntervals) globalThis.clearInterval(id);
    for (const id of trackedTimers) globalThis.clearTimeout(id);
  }
});

test('Item 199/203: chaos & blood chat overlay canvases clamp strictly above dock, bezel, awake mascots, tray bars & visible pills, while NOT clipping prematurely at yielded mascots', () => {
  const chaosMod = loadUmdModule('src/orca-chaos-warp-altar.js');
  const altarMod = loadUmdModule('src/orca-composer-altar.js');
  const bloodChatMod = loadUmdModule('src/orca-blood-chat-tentacles.js');

  function setupOcclusionDoc(opts = {}) {
    const doc = createFakeDom();
    doc.head = doc.createElement('head');
    doc.documentElement.insertBefore(doc.head, doc.body);
    doc.documentElement.style.setProperty('--orca-composer-frame-top-overhang', '18px');

    const scroller = doc.createElement('div');
    scroller.setAttribute('data-native-chat-scroll', 'true');
    scroller._rect = { left: 240, top: 40, width: 840, height: 602, right: 1080, bottom: 642 };
    doc.body.appendChild(scroller);

    const chatRoot = doc.createElement('section');
    chatRoot.setAttribute('data-native-chat-root', 'true');
    chatRoot._rect = { left: 240, top: 40, width: 840, height: 740, right: 1080, bottom: 780 };
    scroller.appendChild(chatRoot);

    const card = doc.createElement('div');
    card.className = 'group/chat-card';
    card._rect = { left: 320, top: 420, width: 680, height: 110, right: 1000, bottom: 530 };
    chatRoot.appendChild(card);

    // Dock & composer card with razor-tight 18px clearance
    const dock = doc.createElement('div');
    dock.setAttribute('data-native-chat-dock', 'true');
    dock._rect = { left: 240, top: 642, width: 840, height: 120, right: 1080, bottom: 762 };
    doc.body.appendChild(dock);

    if (opts.trayOpen) {
      const trayRow = doc.createElement('div');
      trayRow.setAttribute('data-composer-tray-row', '');
      trayRow._rect = { left: 320, top: 596, width: 680, height: 46, right: 1000, bottom: 642 };
      dock.appendChild(trayRow);
    }

    const composer = doc.createElement('div');
    composer.className = 'native-chat-composer-card';
    composer._rect = { left: 320, top: 660, width: 680, height: 96, right: 1000, bottom: 756 };
    dock.appendChild(composer);

    // Docked mascot stage inside composer with aria-hidden="true"
    const stage = doc.createElement('div');
    stage.className = 'ag-cs-crab ag-cs-dual-stage orca-prism-custom-mascot-stage';
    stage.setAttribute('aria-hidden', 'true');
    stage._rect = { left: 320, top: 585, width: 680, height: 84, right: 1000, bottom: 669 };
    composer.appendChild(stage);

    const actor = doc.createElement('div');
    actor.className = 'orca-custom-mascot-actor';
    if (opts.mascotYielded) actor.setAttribute('data-orca-mascot-yield', '1');
    actor._rect = { left: 350, top: 585, width: 96, height: 84, right: 446, bottom: 669 };
    const sprite = doc.createElement('img');
    sprite.className = 'orca-custom-mascot-sprite';
    sprite._rect = { left: 362, top: 587, width: 72, height: 76, right: 434, bottom: 663 };
    actor.appendChild(sprite);
    stage.appendChild(actor);

    // Dragged mascot high up at y=160 must NOT collapse the whole chat clip rect!
    const draggedActor = doc.createElement('div');
    draggedActor.className = 'orca-custom-mascot-actor';
    draggedActor.setAttribute('data-dragging', '1');
    draggedActor._rect = { left: 500, top: 160, width: 96, height: 84, right: 596, bottom: 244 };
    stage.appendChild(draggedActor);

    if (opts.withWorkerPill) {
      const pill = doc.createElement('div');
      pill.setAttribute('data-worker-dock-chip', '');
      pill._rect = { left: 520, top: 546, width: 280, height: 28, right: 800, bottom: 574 };
      doc.body.appendChild(pill);
    }

    // Hidden jump-latest button (must be ignored until data-shown="true")
    const jumpBtn = doc.createElement('button');
    jumpBtn.setAttribute('data-native-chat-jump-latest', '');
    jumpBtn.setAttribute('data-shown', opts.jumpShown ? 'true' : 'false');
    if (!opts.jumpShown) {
      jumpBtn.setAttribute('aria-hidden', 'true');
      jumpBtn.setAttribute('inert', '');
    }
    jumpBtn._rect = { left: 644, top: 504, width: 32, height: 32, right: 676, bottom: 536 };
    doc.body.appendChild(jumpBtn);

    const win = {
      innerWidth: 1280,
      innerHeight: 800,
      devicePixelRatio: 2,
      ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
      requestAnimationFrame: () => 0,
      cancelAnimationFrame: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      getComputedStyle: (el) => ({ overflowY: el === scroller ? 'auto' : 'visible', getPropertyValue: () => '' }),
    };
    doc.defaultView = win;
    return { doc, win };
  }

  // Case 1: awake mascot at top=587, no pill -> clipRect.bottom <= 585 (never paints over awake mascot!)
  {
    const { doc, win } = setupOcclusionDoc({ jumpShown: false, mascotYielded: false, withWorkerPill: false });
    const cCtl = chaosMod.createChaosChatWarpController({ doc, win, reducedMotion: true });
    assert.ok(cCtl.getState().clipRect.bottom <= 585, `chaos chat clipRect.bottom (${cCtl.getState().clipRect.bottom}) must clamp above awake mascot`);
    cCtl.dispose();

    const bCtl = bloodChatMod.createBloodChatTentaclesController({ doc, win, reducedMotion: false, primitives: altarMod.BLOOD_PRIMITIVES });
    assert.ok(bCtl.getState().clipRect.bottom <= 585, `blood chat clipRect.bottom (${bCtl.getState().clipRect.bottom}) must clamp above awake mascot`);
    bCtl.dispose();
  }

  // Case 2: yielded mascot (data-orca-mascot-yield="1") -> clipRect.bottom extends down to dock/bezel (~640), NOT prematurely clipped at 585!
  {
    const { doc, win } = setupOcclusionDoc({ jumpShown: false, mascotYielded: true, withWorkerPill: false });
    const cCtl = chaosMod.createChaosChatWarpController({ doc, win, reducedMotion: true });
    const cBot = cCtl.getState().clipRect.bottom;
    assert.ok(cBot >= 635 && cBot <= 640, `chaos chat clipRect.bottom (${cBot}) must reach dock/bezel when mascot is yielded`);
    cCtl.dispose();

    const bCtl = bloodChatMod.createBloodChatTentaclesController({ doc, win, reducedMotion: false, primitives: altarMod.BLOOD_PRIMITIVES });
    const bBot = bCtl.getState().clipRect.bottom;
    assert.ok(bBot >= 635 && bBot <= 640, `blood chat clipRect.bottom (${bBot}) must reach dock/bezel when mascot is yielded`);
    bCtl.dispose();
  }

  // Case 3: visible `任务 5/5` tray row at top=596 -> clipRect.bottom <= 594
  {
    const { doc, win } = setupOcclusionDoc({ jumpShown: false, mascotYielded: true, trayOpen: true });
    const cCtl = chaosMod.createChaosChatWarpController({ doc, win, reducedMotion: true });
    assert.ok(cCtl.getState().clipRect.bottom <= 594, 'chaos chat clipRect.bottom must clamp above visible task tray row');
    cCtl.dispose();

    const bCtl = bloodChatMod.createBloodChatTentaclesController({ doc, win, reducedMotion: false, primitives: altarMod.BLOOD_PRIMITIVES });
    assert.ok(bCtl.getState().clipRect.bottom <= 594, 'blood chat clipRect.bottom must clamp above visible task tray row');
    bCtl.dispose();
  }

  // Case 4: worker pill at top=546 & jump-latest shown at top=504 -> clamps above both
  {
    const { doc, win } = setupOcclusionDoc({ jumpShown: true, withWorkerPill: true });
    const cCtl = chaosMod.createChaosChatWarpController({ doc, win, reducedMotion: true });
    assert.ok(cCtl.getState().clipRect.bottom <= 502, 'chaos chat clipRect.bottom must clamp above visible jump-latest button');
    cCtl.dispose();

    const bCtl = bloodChatMod.createBloodChatTentaclesController({ doc, win, reducedMotion: false, primitives: altarMod.BLOOD_PRIMITIVES });
    assert.ok(bCtl.getState().clipRect.bottom <= 502, 'blood chat clipRect.bottom must clamp above visible jump-latest button');
    bCtl.dispose();
  }

  // Case 5: CSS strictly excludes tray gutters, keeps scrollable bottom pad, responsive scale & Smart Auto-Yield rules
  const css = fs.readFileSync(path.join(REPO_ROOT, 'src', 'orca-prism.css'), 'utf8');
  for (const snippet of [
    '.native-chat-composer-gutter:not([data-native-chat-composer-tray-gutter])',
    'padding-top: var(--orca-composer-top-clearance, 10px) !important;',
    'html[data-orca-prism="on"][data-orca-composer-clearance="on"] [data-native-chat-scroll] .native-chat-transcript-inset',
    'scale: var(--orca-mascot-scale, 1);',
    '[data-orca-mascot-yield="1"]:not([data-dragging="1"])',
    'opacity: 0.14 !important;',
    'pointer-events: none !important;',
  ]) {
    assert.ok(css.includes(snippet), `src/orca-prism.css missing Item 203 rule: ${snippet}`);
  }
});

test('cyberpunk-2077 4 flagship sub-themes (night-city default, edgerunners-1, edgerunners-2, phantom-liberty) resolve 16 valid L3 pairs, distinct frames/clickVFX/typography, C1 continuity at t>=50s & zero-residue teardown', () => {
  const expectedSpecs = [
    {
      id: 'night-city',
      frameArch: 'nightcity-base-hud',
      clickVariant: 'relic-malfunction',
      actors: ['v-mercenary', 'johnny-silverhand', 'judy-alvarez', 'adam-smasher'],
      heading: '#FCEE0A',
      inlineCodeFg: '#7DF9FF',
      link: '#00F0FF',
    },
    {
      id: 'edgerunners-1',
      frameArch: 'edgerunners-s1-sandevistan',
      clickVariant: 'sandevistan-afterimage',
      actors: ['david-martinez', 'lucy-kushinada', 'rebecca', 'maine'],
      heading: '#FCEE0A',
      inlineCodeFg: '#D8FFF4',
      link: '#00F0FF',
    },
    {
      id: 'edgerunners-2',
      frameArch: 'edgerunners-s2-broadcast',
      clickVariant: 'broadcast-glitch-shutter',
      actors: ['weak-kingsley', 'talia-yang', 'holocam-drone', 'noir-netrunner'],
      heading: '#FF4DA6',
      inlineCodeFg: '#FFD0E6',
      link: '#FF3D9A',
    },
    {
      id: 'phantom-liberty',
      frameArch: 'phantom-liberty-blackwall',
      clickVariant: 'blackwall-breach',
      actors: ['songbird', 'solomon-reed', 'kurt-hansen', 'chimera-mech'],
      heading: '#FBBF24',
      inlineCodeFg: '#FFE4B5',
      link: '#F59E0B',
    },
  ];

  // 1. Catalog order, defaultSubtheme, legacy "edgerunners" fallback & 32 sprite PNG integrity
  const defaultRes = resolveActiveTheme({ theme: 'cyberpunk-2077' }, { rootDir: REPO_ROOT, themesDir: null });
  assert.equal(defaultRes.theme.defaultSubtheme, 'night-city');
  assert.equal(defaultRes.theme.activeSubthemeId, 'night-city');
  assert.deepEqual(
    defaultRes.theme.subthemes.map((s) => s.id),
    expectedSpecs.map((s) => s.id)
  );
  assert.equal(new Set(expectedSpecs.map((s) => s.frameArch)).size, 4);
  assert.equal(new Set(expectedSpecs.map((s) => s.clickVariant)).size, 4);

  const legacyRes = resolveActiveTheme(
    { theme: 'cyberpunk-2077', themeSubthemes: { 'cyberpunk-2077': 'edgerunners' } },
    { rootDir: REPO_ROOT, themesDir: null }
  );
  assert.equal(legacyRes.theme.activeSubthemeId, 'night-city', 'retired "edgerunners" subtheme ID must fall back cleanly to "night-city"');

  const assetDir = path.join(REPO_ROOT, 'src', 'themes', 'assets', 'cyberpunk-2077');
  const pngFiles = fs.readdirSync(assetDir).filter((f) => f.endsWith('.png')).sort();
  assert.equal(pngFiles.length, 32, `expected 32 Cyberpunk 2077 PNGs (16 actors x idle/working), got ${pngFiles.length}`);

  const baseMother = resolveTheme('cyberpunk-2077', { themesDir: null, subtheme: 'night-city' });
  const cssHeadingSet = new Set();
  const cssInlineBgSet = new Set();
  const cssBtnBgSet = new Set();
  const cssRippleInkSet = new Set();

  for (const spec of expectedSpecs) {
    const r = resolveTheme('cyberpunk-2077', { themesDir: null, subtheme: spec.id });
    assert.equal(r.activeSubthemeId, spec.id);
    assert.deepEqual(r.mascot.actors.map((a) => a.id), spec.actors);
    assert.equal(r.frameStyle?.frameArch, spec.frameArch);
    assert.equal(r.clickPalette?.clickVariant, spec.clickVariant);
    assert.equal(r.chat.heading, spec.heading);
    assert.equal(r.chat.inlineCodeForeground, spec.inlineCodeFg);
    assert.equal(r.chat.link, spec.link);
    assert.ok(r.buttonPalette?.primaryBg);
    assert.ok(r.textPalette?.accent);
    assert.ok(Array.isArray(r.backdropPalette?.spectrumStops) && r.backdropPalette.spectrumStops.length === 4);
    assert.deepEqual(r.surfaces, baseMother.surfaces, `${spec.id} must preserve mother surfaces`);
    assert.deepEqual(r.typography, baseMother.typography, `${spec.id} must preserve mother typography`);

    if (spec.id === 'edgerunners-2') {
      const drone = r.mascot.actors.find((a) => a.id === 'holocam-drone');
      assert.equal(drone?.bobMode, 'levitate', 'holocam-drone must use bobMode: "levitate"');
    }

    for (const actor of r.mascot.actors) {
      for (const st of ['idle', 'working']) {
        const uri = actor.states[st].frames[0];
        assert.ok(uri.startsWith('data:image/png;base64,'), `${spec.id}.${actor.id}.${st} must resolve to PNG data URI`);
        const raw = Buffer.from(uri.slice('data:image/png;base64,'.length), 'base64');
        assert.equal(raw.readUInt32BE(0), 0x89504e47, `${spec.id}.${actor.id}.${st} must be valid PNG`);
        assert.equal(raw.readUInt32BE(16), actor.width * 2, `${actor.id}.${st} PNG width must be 2x display width`);
        assert.equal(raw.readUInt32BE(20), actor.height * 2, `${actor.id}.${st} PNG height must be 2x display height`);
      }
    }

    const vars = buildThemeCssVars(r);
    assert.ok(vars.includes(`--orca-chat-inline-code-fg: ${spec.inlineCodeFg};`));
    cssHeadingSet.add(r.chat.heading + '|' + r.chat.boldForeground);
    cssInlineBgSet.add(r.chat.inlineCodeBg);
    cssBtnBgSet.add(r.buttonPalette.primaryBg);
    cssRippleInkSet.add(r.backdropPalette.rippleInk);
  }

  assert.equal(cssHeadingSet.size, 4, 'all 4 Cyberpunk sub-themes must have distinct heading/bold typography');
  assert.equal(cssInlineBgSet.size, 4, 'all 4 Cyberpunk sub-themes must have distinct inline code pill backgrounds');
  assert.equal(cssBtnBgSet.size, 4, 'all 4 Cyberpunk sub-themes must have distinct buttonPalette.primaryBg');
  assert.equal(cssRippleInkSet.size, 4, 'all 4 Cyberpunk sub-themes must have distinct backdropPalette.rippleInk');

  // 2. HUD outer17pxPainted === 0 + zero interior occlusion across all 4 frameArch variants
  const hudMod = loadUmdModule('src/orca-cyberpunk-hud.js');
  for (const spec of expectedSpecs) {
    const r = resolveTheme('cyberpunk-2077', { themesDir: null, subtheme: spec.id });
    const docH = createFakeDom();
    docH.head = docH.createElement('head');
    docH.documentElement.insertBefore(docH.head, docH.body);
    const compH = docH.createElement('div');
    compH.className = 'native-chat-composer-card';
    compH._rect = { left: 260, top: 610, width: 680, height: 112 };
    docH.body.appendChild(compH);
    const winH = {
      devicePixelRatio: 1,
      ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
      requestAnimationFrame: () => 0,
      cancelAnimationFrame: () => {},
      matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
      addEventListener() {},
      removeEventListener() {},
      getComputedStyle: () => ({ getPropertyValue: () => '' }),
    };
    winH.globalThis = winH;
    winH.window = winH;
    docH.defaultView = winH;

    const ctlH = hudMod.createCyberpunkHudController({
      doc: docH,
      win: winH,
      reducedMotion: true,
      frameStyle: r.frameStyle,
      composerFrameVariant: spec.id,
    });
    const hudCanvas = docH.getElementById('orca-prism-cyberpunk-hud').querySelector('.orca-cp-hud-canvas');
    const boxW = hudCanvas.width;
    const boxH = hudCanvas.height;
    const mockCtx = hudCanvas.getContext('2d');
    const outOfMargin = [];
    const interiorPts = [];
    const fx0 = hudMod.PAD_X;
    const fy0 = hudMod.PAD_TOP;
    const origMoveTo = mockCtx.moveTo;
    const origLineTo = mockCtx.lineTo;
    const origQuadTo = mockCtx.quadraticCurveTo;
    const checkPt = (x, y) => {
      if (x < 17 || x > boxW - 17 || y < 17 || y > boxH - 17) outOfMargin.push([x, y]);
      if (x >= fx0 + 18 && x <= fx0 + 680 - 18 && y >= fy0 + 14 && y <= fy0 + 112 - 14) {
        interiorPts.push([x, y]);
      }
    };
    mockCtx.moveTo = (x, y) => { checkPt(x, y); return origMoveTo.call(mockCtx, x, y); };
    mockCtx.lineTo = (x, y) => { checkPt(x, y); return origLineTo.call(mockCtx, x, y); };
    mockCtx.quadraticCurveTo = (cpx, cpy, x, y) => {
      checkPt(cpx, cpy);
      checkPt(x, y);
      return origQuadTo.call(mockCtx, cpx, cpy, x, y);
    };
    ctlH.setState({ streaming: true });
    assert.deepEqual(outOfMargin, [], `${spec.frameArch}: must paint 0 pixels in outer 17px border`);
    assert.deepEqual(interiorPts, [], `${spec.frameArch}: must keep center typing interior clear`);
    assert.equal(ctlH.getState().frameArch, spec.frameArch);
    ctlH.dispose();
  }

  // 3. Live runtime hot-swap across all 4 sub-themes preserves same canvas & C1 continuity at t >= 50s
  const doc = createFakeDom();
  doc.head = doc.createElement('head');
  doc.documentElement.insertBefore(doc.head, doc.body);
  const composerCard = doc.createElement('div');
  composerCard.className = 'native-chat-composer-card';
  composerCard._rect = { left: 220, top: 590, width: 700, height: 112 };
  doc.body.appendChild(composerCard);

  const trackedTimers = new Set();
  const trackedIntervals = new Set();
  const ctx = {
    document: doc,
    console,
    Date, Math, Number, String, Array, Object, Map, Set, WeakMap, Float32Array, Uint8Array, Promise, JSON, RegExp, Error,
    location: { href: 'file:///app/index.html' },
    navigator: { language: 'zh-CN' },
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
    performance: globalThis.performance,
    MutationObserver: class { observe() {} disconnect() {} },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    setTimeout(fn, ms, ...args) {
      const id = globalThis.setTimeout(() => { trackedTimers.delete(id); fn(...args); }, ms);
      trackedTimers.add(id);
      return id;
    },
    clearTimeout(id) { trackedTimers.delete(id); globalThis.clearTimeout(id); },
    setInterval(fn, ms, ...args) {
      const id = globalThis.setInterval(() => fn(...args), ms);
      trackedIntervals.add(id);
      return id;
    },
    clearInterval(id) { trackedIntervals.delete(id); globalThis.clearInterval(id); },
  };
  ctx.globalThis = ctx;
  ctx.window = ctx;
  doc.defaultView = ctx;

  try {
    const bundle = buildInjectBundle(
      { theme: 'cyberpunk-2077', themeSubthemes: { 'cyberpunk-2077': 'night-city' }, homeRipple: false, convAura: false },
      { themesDir: null }
    );
    vm.runInNewContext(bundle.script, ctx, { filename: 'inject-cp4-subthemes.js' });
    const api = ctx.__orcaPrism;
    const hudCanvas0 = doc.getElementById('orca-prism-cyberpunk-hud')?.querySelector('canvas.orca-cp-hud-canvas');
    assert.ok(hudCanvas0);

    for (const spec of [...expectedSpecs.slice(1), expectedSpecs[0]]) {
      const res = api.applySubtheme(spec.id);
      assert.equal(res.applied, true);
      assert.equal(api.activeSubthemeId, spec.id);
      assert.equal(doc.documentElement.getAttribute('data-orca-prism-subtheme'), spec.id);
      assert.deepEqual(Array.from(api.state.mascotDebug.actors, (a) => a.id), spec.actors);
      assert.strictEqual(
        doc.getElementById('orca-prism-cyberpunk-hud')?.querySelector('canvas.orca-cp-hud-canvas'),
        hudCanvas0,
        `${spec.id} must preserve same HUD canvas for C1 continuity`
      );
      assert.equal(api.state.cyberpunkHud?.frameArch, spec.frameArch);
      assert.equal(api.state.cyberpunkClickFx?.clickVariant, spec.clickVariant);
      assert.equal(doc.documentElement.getAttribute('data-orca-sub-btn'), '1');
      assert.equal(doc.documentElement.getAttribute('data-orca-composer-clearance'), 'on');

      const hudCtl = ctx.__orcaCyberpunkHud;
      assert.ok(hudCtl);
      hudCtl.advanceTime(50000);
      const before = hudCtl.getState();
      hudCtl.setState({ streaming: true });
      hudCtl.advanceTime(16.7);
      const after = hudCtl.getState();

      for (const phaseKey of ['breathPhase', 'sweepPhase', 'glitchClock', 'spinePhase', 'tallyPhase', 'breachPhase']) {
        const dp = after.motionSnapshot[phaseKey] - before.motionSnapshot[phaseKey];
        assert.ok(dp >= 0 && dp < 0.16, `${spec.frameArch}.${phaseKey} jumped (${before.motionSnapshot[phaseKey]} -> ${after.motionSnapshot[phaseKey]})`);
      }
      for (const n0 of before.motionSnapshot.crestNodes || []) {
        const n1 = (after.motionSnapshot.crestNodes || []).find((x) => x.id === n0.id);
        assert.ok(n1, `${spec.frameArch}: missing crest node ${n0.id}`);
        const d = Math.hypot(n1.x - n0.x, n1.y - n0.y);
        assert.ok(d < 1.5, `${spec.frameArch} crest node ${n0.id} jumped ${d.toFixed(3)}px >= 1.5px`);
      }
      hudCtl.setState({ streaming: false });
    }

    // Zero-residue teardown
    vm.runInNewContext(buildRemoveScript(), ctx, { filename: 'remove-cp4-subthemes.js' });
    assert.equal(doc.getElementById('orca-prism-cyberpunk-hud'), null);
    assert.equal(doc.getElementById('orca-prism-cyberpunk-click-canvas'), null);
    assert.equal(ctx.__orcaCyberpunkHud, undefined);
    assert.equal(ctx.__orcaCyberpunkClickFx, undefined);
    for (const prop of ['--orca-cp-bubble-orn-tl', '--orca-cp-bubble-orn-br', '--orca-cp-card-orn-tl', '--orca-cp-card-orn-br']) {
      assert.equal(doc.documentElement.style.getPropertyValue(prop), '');
    }
    assert.equal(doc.documentElement.getAttribute('data-orca-prism-subtheme'), null);
  } finally {
    if (ctx.__orcaPrism) {
      try { vm.runInNewContext(buildRemoveScript(), ctx, { filename: 'remove-cp4-cleanup.js' }); } catch {}
    }
    for (const id of trackedIntervals) globalThis.clearInterval(id);
    for (const id of trackedTimers) globalThis.clearTimeout(id);
  }
});

test('Dynamic wallpaper picker (src/orca-settings-themes.js) renders the 4 worlds, switches active state, and bundle carries wallpaper assets', () => {
  const settingsThemes = loadUmdModule('src/orca-settings-themes.js');
  const doc = createFakeDom();
  const appearanceSec = doc.createElement('section');
  appearanceSec.id = 'appearance';
  appearanceSec.setAttribute('data-settings-section', 'appearance');
  const headerEl = doc.createElement('header');
  const bodyEl = doc.createElement('div');
  appearanceSec.appendChild(headerEl);
  appearanceSec.appendChild(bodyEl);
  doc.body.appendChild(appearanceSec);

  let wallpaper = 'daylight-blinds';
  const bridgeMessages = [];
  const win = {
    navigator: { language: 'zh-CN' },
    __orcaPrismBridge: (payload) => bridgeMessages.push(JSON.parse(payload)),
  };
  const ctl = settingsThemes.createSettingsThemesController({
    doc,
    win,
    getThemeCatalog: () => ({ activeThemeId: 'obsidian', catalog: [] }),
    getWallpaper: () => wallpaper,
    onChangeWallpaper: (id) => {
      wallpaper = id;
      win.__orcaPrismBridge(JSON.stringify({ type: 'set-wallpaper', wallpaper: id }));
    },
  });

  const card = doc.getElementById('orca-prism-settings-themes');
  const box = card.querySelector('.orca-st-wallpaper');
  assert.ok(box, '.orca-st-wallpaper box must render in Appearance');
  assert.equal(box.querySelector('.orca-st-wallpaper-title').textContent, '动态壁纸');
  const cards = box.querySelectorAll('button.orca-wp-card');
  assert.deepEqual(
    cards.map((b) => b.getAttribute('data-wallpaper-id')),
    ['daylight-blinds', 'obsidian-caustics', 'liquid-mica', 'off']
  );
  assert.equal(box.querySelector('button.orca-wp-card[data-wallpaper-id="daylight-blinds"]').getAttribute('data-active'), '1');
  const preview = box.querySelector('button.orca-wp-card[data-wallpaper-id="daylight-blinds"] .orca-wp-preview');
  assert.ok(String(preview.style.background || preview.style.backgroundImage || '').includes('linear-gradient'));

  ctl.refreshWallpaper('liquid-mica');
  assert.equal(box.querySelector('button.orca-wp-card[data-wallpaper-id="liquid-mica"]').getAttribute('data-active'), '1');
  assert.equal(box.querySelector('button.orca-wp-card[data-wallpaper-id="liquid-mica"]').getAttribute('aria-pressed'), 'true');
  assert.equal(box.querySelector('button.orca-wp-card[data-wallpaper-id="daylight-blinds"]').getAttribute('data-active'), '0');

  const micaBtn = box.querySelector('button.orca-wp-card[data-wallpaper-id="liquid-mica"]');
  if (typeof micaBtn.click === 'function') {
    micaBtn.click();
  }
  assert.equal(bridgeMessages.some((m) => m.type === 'set-wallpaper' && m.wallpaper === 'liquid-mica'), true);

  ctl.dispose();
  assert.equal(doc.getElementById('orca-prism-settings-themes'), null);

  const bundle = buildInjectBundle({}, { rootDir: REPO_ROOT });
  assert.ok(bundle.script.includes('__ORCA_PRISM_WALLPAPER_ASSETS__'));
  assert.ok(bundle.script.includes('data:image/avif;base64,'));
  assert.ok(bundle.script.includes('setWallpaper'));
  assert.ok(buildRemoveScript().includes('orca-prism-wallpaper'));
});
