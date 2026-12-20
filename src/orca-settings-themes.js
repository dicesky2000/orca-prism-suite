/*
 * Orca Prism Suite — Settings → Appearance Theme & Mascot Switcher
 * Mounts cleanly inside Orca's <section id="appearance" data-settings-section="appearance">
 * using React-safe insertion and click-safe in-place DOM reconciliation.
 * Licensed under GPL-3.0-only (see LICENSE and NOTICE).
 */
(function (root, factory) {
  'use strict';
  var api = factory(root);
  if (typeof module === 'object' && module && typeof module.exports === 'object') {
    module.exports = api;
  }
  if (root && typeof root === 'object') {
    root.__orcaPrismSettingsThemes = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this, function (G) {
  'use strict';

  var SETTINGS_THEMES_ID = 'orca-prism-settings-themes';
  var DEFAULT_SWATCHES = ['#4285F4', '#9B72CB', '#EA4335', '#FBBC04'];
  var BASE_QUOTA_PROVIDERS = ['gemini', 'claude', 'codex', 'cursor'];
  var DEFAULT_WALLPAPER = 'daylight-blinds';
  var DEFAULT_GLOBAL_FONT = 'default';
  var FONT_OPTIONS = [
    { id: 'default', labelKey: 'fontDefault', descKey: 'fontDefaultDesc' },
    { id: 'source-han-sans', labelKey: 'fontSourceHanSans', descKey: 'fontSourceHanSansDesc' },
    { id: 'source-han-serif', labelKey: 'fontSourceHanSerif', descKey: 'fontSourceHanSerifDesc' },
  ];
  function normalizeGlobalFontChoice(raw) {
    var s = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
    return FONT_OPTIONS.some(function (o) { return o.id === s; }) ? s : DEFAULT_GLOBAL_FONT;
  }
  var WALLPAPER_ORDER = ['daylight-blinds', 'obsidian-caustics', 'liquid-mica', 'off'];
  var WALLPAPER_META = {
    'daylight-blinds': {
      gradient: 'linear-gradient(135deg, #e5ecf6, #c7d6ec 52%, #f4e6d2)',
      labelKey: 'wallpaperBlinds',
      descKey: 'wallpaperBlindsDesc',
    },
    'obsidian-caustics': {
      gradient: 'linear-gradient(135deg, #0f1628, #23498f 55%, #5b8ff9)',
      labelKey: 'wallpaperCaustics',
      descKey: 'wallpaperCausticsDesc',
    },
    'liquid-mica': {
      gradient: 'linear-gradient(135deg, #171c2b, #3c4d73 50%, #8fa8d8)',
      labelKey: 'wallpaperMica',
      descKey: 'wallpaperMicaDesc',
    },
    off: {
      gradient: 'linear-gradient(135deg, #14151b, #252836)',
      labelKey: 'wallpaperOff',
      descKey: 'wallpaperOffDesc',
    },
  };

  function normalizeWallpaperChoice(raw) {
    var s = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
    if (s === 'obsidian-facets') s = 'obsidian-caustics';
    else if (s === 'monolith-meridian') s = 'liquid-mica';
    return WALLPAPER_META[s] ? s : DEFAULT_WALLPAPER;
  }
  var QUOTA_PROVIDER_LABELS = {
    gemini: 'Gemini',
    claude: 'Claude',
    codex: 'Codex',
    cursor: 'Cursor',
    copilot: 'Copilot',
    deepseek: 'DeepSeek',
    kimi: 'Kimi',
    minimax: 'MiniMax',
    grok: 'Grok',
    'opencode-go': 'OpenCode Go',
    zcode: 'ZCode',
    muse: 'Muse',
    argon: 'Argon',
    antigravity: 'Antigravity',
  };

  function formatQuotaProviderLabel(key) {
    var k = String(key || '').trim().toLowerCase();
    if (!k) return '';
    return QUOTA_PROVIDER_LABELS[k] || (k.charAt(0).toUpperCase() + k.slice(1));
  }

  function normalizeQuotaProviderList(raw) {
    var tel = G.__orcaPrismStreamTelemetry;
    if (tel && typeof tel.normalizeHiddenQuotaProviders === 'function') {
      return tel.normalizeHiddenQuotaProviders(raw);
    }
    if (!Array.isArray(raw)) return [];
    var out = [];
    var seen = new Set();
    for (var i = 0; i < raw.length; i += 1) {
      if (typeof raw[i] !== 'string') continue;
      var s = raw[i].trim().toLowerCase();
      if (!s || seen.has(s)) continue;
      seen.add(s);
      out.push(s);
    }
    return out;
  }

  function safe(fn) {
    try {
      return fn();
    } catch {
      return undefined;
    }
  }

  function findAppearanceSection(doc) {
    if (!doc || typeof doc.querySelector !== 'function') return null;
    return (
      doc.querySelector('section[data-settings-section="appearance"]') ||
      doc.querySelector('#appearance[data-settings-section]') ||
      null
    );
  }

  function isZhLocale(doc, win, section) {
    var headerText = section?.children?.[0]?.textContent || '';
    if (/[\u4e00-\u9fff]/.test(headerText)) return true;
    var htmlLang = doc?.documentElement?.getAttribute?.('lang') || '';
    var navLang = win?.navigator?.language || '';
    if (/^zh/i.test(htmlLang) || /^zh/i.test(navLang)) return true;
    var ctxBtn = doc?.querySelector?.('button[data-native-chat-context-usage]');
    var aria = ctxBtn?.getAttribute?.('aria-label') || '';
    if (/[\u4e00-\u9fff]/.test(aria)) return true;
    return false;
  }

  function isWindowsPlatform(win) {
    var ua = String(win?.navigator?.userAgent || '');
    var plat = String(win?.navigator?.platform || '');
    return /win/i.test(plat) || /windows/i.test(ua);
  }

  function getStrings(zh, themesDirDisplay, isWin) {
    var dirHint =
      typeof themesDirDisplay === 'string' && themesDirDisplay.trim()
        ? themesDirDisplay.trim()
        : isWin
          ? '%APPDATA%\\orca-prism\\themes\\'
          : '~/Library/Application Support/orca-prism/themes/';
    if (zh) {
      return {
        regionLabel: 'Orca Prism 主题与萌宠',
        title: 'Orca Prism 主题与萌宠',
        desc: '切换全深色配色与输入栏萌宠形象，布局与动效不变，自动同步至 config.json',
        activePrefix: '当前：',
        countSuffix: ' 套',
        activeBadge: '当前',
        userBadge: '自定义',
        flagshipBadge: '典藏',
        gridLabel: '可用主题列表',
        hint: '自定义主题目录：' + dirHint + '（支持 L1/L2/L3 与 PNG/SVG 宠物）',
        importIconBtn: '设为 Orca 图标',
        importIconBtnFallback: '设为 Orca 图标...',
        importIconApplying: '正在直设 Orca 应用图标…',
        importIconDirectAppliedPrefix: '已直设 Orca 图标 · ',
        importIconDirectFailedPrefix: '设置图标失败：',
        importIconCopiedPrefix: '已复制路径 ',
        importIconCopiedSuffix: isWin ? '，在文件选择框按 Ctrl+V 粘贴选择即可' : '，在弹窗按 ⌘⇧G 粘贴选择即可',
        importIconApplied: '已导入并应用当前主题 Orca 图标',
        importIconMissing: '当前主题未配置可导出的 PNG 应用图标',
        updateCheckBtn: '检查更新',
        updateRetryBtn: '重试检查',
        updateInstallBtn: '立即更新',
        updateAutoLabel: '自动检查更新',
        autoBridgeLabel: '重开自动接管',
        autoBridgeTitle: '当 Orca 冷启动未开启 CDP 桥接端口时自动温和重启并接管，绝不中断已运行的会话',
        updateLinkLabel: '查看 Release',
        statusIdle: '自动更新就绪',
        statusChecking: '检查中...',
        statusUpToDate: '已是最新',
        statusAvailablePrefix: '发现新版本 v',
        statusDownloading: '下载中',
        statusVerifying: '校验 SHA-256...',
        statusInstalling: '备份并安装中...',
        statusRestarting: '重启守护进程中...',
        statusUpdatedPrefix: '已更新至 v',
        statusErrorPrefix: '更新异常：',
        quotaTitle: '配额显示',
        quotaHint: '点击隐藏或恢复对应供应商的额度显示（实时同步 config.json）',
        quotaShowPrefix: '点击恢复显示 ',
        quotaHidePrefix: '点击隐藏 ',
        quotaHiddenBadge: '已隐藏',
        fontTitle: '全局字体',
        fontHint: '选择后立即应用并同步 config.json（含聊天与后续终端）',
        fontDefault: '默认（Geist）',
        fontDefaultDesc: '恢复默认界面与聊天字体',
        fontSourceHanSans: '思源黑体',
        fontSourceHanSansDesc: 'Source Han Sans SC · 思源黑体',
        fontSourceHanSerif: '思源宋体',
        fontSourceHanSerifDesc: 'Source Han Serif SC · 思源宋体',
        wallpaperTitle: '动态壁纸',
        wallpaperHint: '参考 Obsidian Prism 的动态壁纸，实时同步至 config.json',
        wallpaperActiveBadge: '当前',
        wallpaperOff: '关闭',
        wallpaperBlinds: '晴日百叶',
        wallpaperCaustics: '深海微光',
        wallpaperMica: '柔雾云母',
        wallpaperOffDesc: '仅使用主题背景',
        wallpaperBlindsDesc: '晴日百叶与香槟金环深度视差',
        wallpaperCausticsDesc: '黑曜丝绸与柔焦焦散光斑',
        wallpaperMicaDesc: '柔雾云母与折射透光镜面',
        subthemeTitle: '典藏子主题',
        subthemeScope: '替换：萌宠 · 装饰框 · 按钮 · 文字配色（继承母版布局）',
        subthemeActiveBadge: '当前',
        subthemeDirPrefix: '扩展目录：',
      };
    }
    return {
      regionLabel: 'Orca Prism Themes & Mascots',
      title: 'Orca Prism Themes & Mascots',
      desc: 'Switch dark color themes and composer mascots without changing layout or motion; syncs automatically to config.json',
      activePrefix: 'Active: ',
      countSuffix: ' themes',
      activeBadge: 'Active',
      userBadge: 'Custom',
      flagshipBadge: 'APEX',
      gridLabel: 'Available themes',
      hint: 'Custom themes dir: ' + dirHint + ' (supports L1/L2/L3 & PNG/SVG mascots)',
      importIconBtn: 'Set as Orca Icon',
      importIconBtnFallback: 'Set as Orca Icon...',
      importIconApplying: 'Applying Orca app icon…',
      importIconDirectAppliedPrefix: 'Applied Orca icon · ',
      importIconDirectFailedPrefix: 'Failed to apply icon: ',
      importIconCopiedPrefix: 'Copied path ',
      importIconCopiedSuffix: isWin ? ' — press Ctrl+V in the file dialog to paste' : ' — press ⌘⇧G in the dialog to paste',
      importIconApplied: 'Custom Orca icon imported and applied',
      importIconMissing: 'Active theme does not define an exportable PNG app icon',
      updateCheckBtn: 'Check Updates',
      updateRetryBtn: 'Retry Check',
      updateInstallBtn: 'Update Now',
      updateAutoLabel: 'Auto-check',
      autoBridgeLabel: 'Auto-bridge',
      autoBridgeTitle: 'Automatically attach Prism when Orca cold-launches without CDP (never interrupts active sessions)',
      updateLinkLabel: 'Release Notes',
      statusIdle: 'Auto-update ready',
      statusChecking: 'Checking...',
      statusUpToDate: 'Up to date',
      statusAvailablePrefix: 'Update available: v',
      statusDownloading: 'Downloading',
      statusVerifying: 'Verifying SHA-256...',
      statusInstalling: 'Backing up & installing...',
      statusRestarting: 'Restarting daemon...',
      statusUpdatedPrefix: 'Updated to v',
      statusErrorPrefix: 'Update error: ',
      quotaTitle: 'Quota Providers',
      quotaHint: 'Click to hide or restore quota providers live (syncs to config.json)',
      quotaShowPrefix: 'Click to show ',
      quotaHidePrefix: 'Click to hide ',
      quotaHiddenBadge: 'Hidden',
      fontTitle: 'Global Font',
      fontHint: 'Applies immediately and syncs to config.json (chat + terminal)',
      fontDefault: 'Default (Geist)',
      fontDefaultDesc: 'Restore default interface and chat font',
      fontSourceHanSans: 'Source Han Sans SC',
      fontSourceHanSansDesc: '思源黑体 · proportional sans',
      fontSourceHanSerif: 'Source Han Serif SC',
      fontSourceHanSerifDesc: '思源宋体 · proportional serif',
      wallpaperTitle: 'Dynamic Wallpaper',
      wallpaperHint: 'Live Obsidian Prism wallpapers; syncs automatically to config.json',
      wallpaperActiveBadge: 'Active',
      wallpaperOff: 'Off',
      wallpaperBlinds: 'Daylight Blinds',
      wallpaperCaustics: 'Obsidian Caustics',
      wallpaperMica: 'Liquid Mica',
      wallpaperOffDesc: 'Theme background only',
      wallpaperBlindsDesc: 'Sunlit blinds with champagne-gold depth parallax',
      wallpaperCausticsDesc: 'Obsidian silk with soft caustics',
      wallpaperMicaDesc: 'Soft mica with refractive lenses',
      subthemeTitle: 'Flagship Sub-Themes',
      subthemeScope: 'Replaces: Mascots · Frames · Buttons · Typography (Mother layout intact)',
      subthemeActiveBadge: 'Active',
      subthemeDirPrefix: 'Drop-in: ',
    };
  }

  function setTextIfChanged(node, text) {
    if (!node) return;
    var next = String(text ?? '');
    if (node.textContent !== next) {
      node.textContent = next;
    }
  }

  function setAttrIfChanged(node, key, val) {
    if (!node || typeof node.setAttribute !== 'function') return;
    var next = String(val);
    if (node.getAttribute?.(key) !== next) {
      node.setAttribute(key, next);
    }
  }

  function normalizeSwatches(raw) {
    var list = Array.isArray(raw) && raw.length > 0 ? raw.slice(0, 4) : DEFAULT_SWATCHES.slice();
    while (list.length < 4) {
      list.push(list[list.length - 1] || DEFAULT_SWATCHES[list.length % DEFAULT_SWATCHES.length]);
    }
    return list;
  }

  function computeCatalogSignature(list, zh) {
    var prefix = zh ? 'zh::' : 'en::';
    var parts = [];
    for (var i = 0; i < list.length; i += 1) {
      var item = list[i] || {};
      var sw = normalizeSwatches(item.previewSwatches).join(',');
      var iconSig = item.appIconPreview
        ? String(item.appIconPreview.length) + ':' + item.appIconPreview.slice(-24)
        : '';
      var subList = Array.isArray(item.subthemes) ? item.subthemes : [];
      var subSig = subList
        .map(function (sub) {
          var s = sub || {};
          var sSw = Array.isArray(s.swatches) ? s.swatches.join(',') : '';
          return [s.id || '', s.name || '', s.nameEn || '', s.badge || '', s.badgeEn || '', sSw].join('^');
        })
        .join('~');
      parts.push(
        [
          item.id || '',
          item.name || '',
          item.nameEn || '',
          item.tier || 'standard',
          item.mascotLabel || '',
          item.mascotMode || '',
          item.mascotTier || '',
          item.source || '',
          iconSig,
          item.exportedIconPath || '',
          sw,
          subSig,
        ].join('|')
      );
    }
    return prefix + parts.join('||');
  }

  function createSettingsThemesController(options) {
    var opts = options || {};
    var doc = opts.doc || (typeof document !== 'undefined' ? document : null);
    var win = opts.win || (typeof window !== 'undefined' ? window : G);
    var isWin = isWindowsPlatform(win);
    var themesDirDisplay = typeof opts.themesDirDisplay === 'string' ? opts.themesDirDisplay : '';
    var getThemeCatalog =
      typeof opts.getThemeCatalog === 'function'
        ? opts.getThemeCatalog
        : function () {
            return { activeThemeId: 'obsidian', catalog: [] };
          };
    var getUpdateState =
      typeof opts.getUpdateState === 'function'
        ? opts.getUpdateState
        : function () {
            return { status: 'idle', currentVersion: '1.7.1', hasUpdate: false, autoCheckUpdates: true };
          };
    var getAutoBridgeColdLaunch =
      typeof opts.getAutoBridgeColdLaunch === 'function'
        ? opts.getAutoBridgeColdLaunch
        : function () {
            return true;
          };
    var fallbackHiddenQuotaProviders = [];
    var getHiddenQuotaProviders =
      typeof opts.getHiddenQuotaProviders === 'function'
        ? opts.getHiddenQuotaProviders
        : function () {
            return fallbackHiddenQuotaProviders;
          };
    var getKnownQuotaProviders =
      typeof opts.getKnownQuotaProviders === 'function'
        ? opts.getKnownQuotaProviders
        : function () {
            return [];
          };
    var onSelectTheme = typeof opts.onSelectTheme === 'function' ? opts.onSelectTheme : null;
    var onSelectSubtheme = typeof opts.onSelectSubtheme === 'function' ? opts.onSelectSubtheme : null;
    var onApplyThemeIcon = typeof opts.onApplyThemeIcon === 'function' ? opts.onApplyThemeIcon : null;
    var onCheckUpdates = typeof opts.onCheckUpdates === 'function' ? opts.onCheckUpdates : null;
    var onInstallUpdate = typeof opts.onInstallUpdate === 'function' ? opts.onInstallUpdate : null;
    var onToggleAutoCheckUpdates =
      typeof opts.onToggleAutoCheckUpdates === 'function' ? opts.onToggleAutoCheckUpdates : null;
    var onToggleAutoBridgeColdLaunch =
      typeof opts.onToggleAutoBridgeColdLaunch === 'function' ? opts.onToggleAutoBridgeColdLaunch : null;
    var onChangeHiddenQuotaProviders =
      typeof opts.onChangeHiddenQuotaProviders === 'function' ? opts.onChangeHiddenQuotaProviders : null;
    var fallbackWallpaper = DEFAULT_WALLPAPER;
    var getWallpaper =
      typeof opts.getWallpaper === 'function'
        ? opts.getWallpaper
        : function () {
            return fallbackWallpaper;
          };
    var onChangeWallpaper = typeof opts.onChangeWallpaper === 'function' ? opts.onChangeWallpaper : null;
    var fallbackGlobalFont = DEFAULT_GLOBAL_FONT;
    var getGlobalFont =
      typeof opts.getGlobalFont === 'function'
        ? opts.getGlobalFont
        : function () {
            return fallbackGlobalFont;
          };
    var onChangeGlobalFont = typeof opts.onChangeGlobalFont === 'function' ? opts.onChangeGlobalFont : null;
    var onStateChange = typeof opts.onStateChange === 'function' ? opts.onStateChange : null;
    var runGuardedMut =
      typeof opts.runGuardedMut === 'function'
        ? opts.runGuardedMut
        : function (fn) {
            return fn();
          };

    if (!doc) {
      return {
        sync: function () {},
        refreshTheme: function () {},
        refreshUpdateState: function () {},
        refreshAutoBridgeState: function () {},
        refreshHiddenQuotaProviders: function () {},
        refreshWallpaper: function () {},
        getDebugState: function () {
          return { mounted: false, cardCount: 0, activeThemeId: 'obsidian' };
        },
        getSubthemeDebugState: function () {
          return { activeSubthemeId: null, subthemeVisible: false, subthemeCount: 0 };
        },
        dispose: function () {},
      };
    }

    var destroyed = false;
    var hostSectionEl = null;
    var cardEl = null;
    var titleEl = null;
    var descEl = null;
    var activePillEl = null;
    var countPillEl = null;
    var updateBoxEl = null;
    var versionPillEl = null;
    var updateStatusEl = null;
    var updateAutoBtnEl = null;
    var autoBridgeBtnEl = null;
    var updateCheckBtnEl = null;
    var updateInstallBtnEl = null;
    var updateProgressEl = null;
    var updateProgressFillEl = null;
    var updateReleaseEl = null;
    var updateNotesEl = null;
    var updateLinkEl = null;
    var quotaBoxEl = null;
    var quotaTitleEl = null;
    var quotaHintEl = null;
    var quotaPillsEl = null;
    var fontBoxEl = null;
    var fontTitleEl = null;
    var fontHintEl = null;
    var fontPillsEl = null;
    var fontClickHandler = null;
    var fontRefsById = Object.create(null);
    var wallpaperBoxEl = null;
    var wallpaperTitleEl = null;
    var wallpaperHintEl = null;
    var wallpaperGridEl = null;
    var wallpaperClickHandler = null;
    var wallpaperRefsById = Object.create(null);
    var lastWallpaperId = DEFAULT_WALLPAPER;
    var gridEl = null;
    var subthemeBoxEl = null;
    var subthemeTitleEl = null;
    var subthemeMotherEl = null;
    var subthemeScopeEl = null;
    var subthemeDirEl = null;
    var subthemePillsEl = null;
    var hintEl = null;
    var iconBtnEl = null;
    var feedbackEl = null;
    var gridClickHandler = null;
    var subthemeClickHandler = null;
    var quotaClickHandler = null;
    var iconBtnClickHandler = null;
    var updateCheckHandler = null;
    var updateInstallHandler = null;
    var updateAutoHandler = null;
    var autoBridgeHandler = null;
    var feedbackTimer = 0;

    var lastCatalogSig = '';
    var lastQuotaSig = '';
    var lastSubthemeStructSig = '';
    var lastActiveThemeId = 'obsidian';
    var lastActiveSubthemeId = null;
    var cardRefsById = Object.create(null);
    var subthemeRefsById = Object.create(null);
    var quotaRefsByKey = Object.create(null);
    var cardCount = 0;

    function el(tag, className, text, attrs) {
      var node = doc.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined && text !== null) node.textContent = String(text);
      if (attrs) {
        for (var k in attrs) {
          if (attrs[k] !== undefined && attrs[k] !== null) {
            node.setAttribute(k, String(attrs[k]));
          }
        }
      }
      return node;
    }

    function notifyStateChange() {
      if (onStateChange && !destroyed) {
        safe(onStateChange);
      }
    }

    function clearFeedbackTimer() {
      if (feedbackTimer) {
        clearTimeout(feedbackTimer);
        feedbackTimer = 0;
      }
    }

    function setFeedback(text) {
      clearFeedbackTimer();
      if (!feedbackEl) return;
      var msg = String(text || '');
      runGuardedMut(function () {
        setTextIfChanged(feedbackEl, msg);
        setAttrIfChanged(feedbackEl, 'data-visible', msg ? '1' : '0');
      });
      if (msg) {
        feedbackTimer = setTimeout(function () {
          feedbackTimer = 0;
          if (destroyed || !feedbackEl) return;
          runGuardedMut(function () {
            setTextIfChanged(feedbackEl, '');
            setAttrIfChanged(feedbackEl, 'data-visible', '0');
          });
        }, 7000);
        if (feedbackTimer && typeof feedbackTimer.unref === 'function') {
          feedbackTimer.unref();
        }
      }
    }

    function unmountCard(removeFromDom) {
      var wasMounted = Boolean(cardEl);
      clearFeedbackTimer();
      if (gridEl && gridClickHandler) {
        safe(function () {
          gridEl.removeEventListener('click', gridClickHandler);
        });
      }
      if (subthemePillsEl && subthemeClickHandler) {
        safe(function () {
          subthemePillsEl.removeEventListener('click', subthemeClickHandler);
        });
      }
      if (quotaPillsEl && quotaClickHandler) {
        safe(function () {
          quotaPillsEl.removeEventListener('click', quotaClickHandler);
        });
      }
      if (wallpaperGridEl && wallpaperClickHandler) {
        safe(function () {
          wallpaperGridEl.removeEventListener('click', wallpaperClickHandler);
        });
      }
      if (iconBtnEl && iconBtnClickHandler) {
        safe(function () {
          iconBtnEl.removeEventListener('click', iconBtnClickHandler);
        });
      }
      if (updateCheckBtnEl && updateCheckHandler) {
        safe(function () {
          updateCheckBtnEl.removeEventListener('click', updateCheckHandler);
        });
      }
      if (updateInstallBtnEl && updateInstallHandler) {
        safe(function () {
          updateInstallBtnEl.removeEventListener('click', updateInstallHandler);
        });
      }
      if (updateAutoBtnEl && updateAutoHandler) {
        safe(function () {
          updateAutoBtnEl.removeEventListener('click', updateAutoHandler);
        });
      }
      if (autoBridgeBtnEl && autoBridgeHandler) {
        safe(function () {
          autoBridgeBtnEl.removeEventListener('click', autoBridgeHandler);
        });
      }
      gridClickHandler = null;
      subthemeClickHandler = null;
      quotaClickHandler = null;
      wallpaperClickHandler = null;
      iconBtnClickHandler = null;
      updateCheckHandler = null;
      updateInstallHandler = null;
      updateAutoHandler = null;
      autoBridgeHandler = null;
      if (removeFromDom && cardEl) {
        runGuardedMut(function () {
          safe(function () {
            cardEl.remove();
          });
        });
      }
      hostSectionEl = null;
      cardEl = null;
      titleEl = null;
      descEl = null;
      activePillEl = null;
      countPillEl = null;
      updateBoxEl = null;
      versionPillEl = null;
      updateStatusEl = null;
      updateAutoBtnEl = null;
      autoBridgeBtnEl = null;
      updateCheckBtnEl = null;
      updateInstallBtnEl = null;
      updateProgressEl = null;
      updateProgressFillEl = null;
      updateReleaseEl = null;
      updateNotesEl = null;
      updateLinkEl = null;
      quotaBoxEl = null;
      quotaTitleEl = null;
      quotaHintEl = null;
      quotaPillsEl = null;
      fontBoxEl = null;
      fontTitleEl = null;
      fontHintEl = null;
      fontPillsEl = null;
      fontRefsById = Object.create(null);
      wallpaperBoxEl = null;
      wallpaperTitleEl = null;
      wallpaperHintEl = null;
      wallpaperGridEl = null;
      wallpaperRefsById = Object.create(null);
      lastWallpaperId = DEFAULT_WALLPAPER;
      gridEl = null;
      subthemeBoxEl = null;
      subthemeTitleEl = null;
      subthemeMotherEl = null;
      subthemeScopeEl = null;
      subthemeDirEl = null;
      subthemePillsEl = null;
      hintEl = null;
      iconBtnEl = null;
      feedbackEl = null;
      lastCatalogSig = '';
      lastQuotaSig = '';
      lastSubthemeStructSig = '';
      lastActiveSubthemeId = null;
      cardRefsById = Object.create(null);
      subthemeRefsById = Object.create(null);
      quotaRefsByKey = Object.create(null);
      cardCount = 0;
      if (wasMounted) notifyStateChange();
    }

    function buildCardNode(item, isActive, zh, str) {
      var sw = normalizeSwatches(item.previewSwatches);
      var isFlagship = item.tier === 'flagship';
      var btn = el('button', 'orca-st-card', null, {
        type: 'button',
        'data-theme-id': item.id,
        'data-tier': isFlagship ? 'flagship' : 'standard',
        'data-active': isActive ? '1' : '0',
        'aria-pressed': String(isActive),
      });

      var topRow = el('span', 'orca-st-card-top');
      var preview = el('span', 'orca-st-preview', null, { 'aria-hidden': 'true' });

      var strip = el('span', 'orca-st-strip');
      strip.style.background =
        'linear-gradient(90deg, ' + sw[0] + ' 0%, ' + sw[1] + ' 34%, ' + sw[2] + ' 68%, ' + sw[3] + ' 100%)';

      var dots = el('span', 'orca-st-dots');
      for (var d = 0; d < 4; d += 1) {
        var dot = el('i', 'orca-st-dot');
        dot.style.background = sw[d];
        dots.appendChild(dot);
      }

      preview.appendChild(strip);
      preview.appendChild(dots);

      var statusEl = el('span', 'orca-st-status', null, {
        'aria-hidden': 'true',
        'data-active': isActive ? '1' : '0',
      });
      var statusLbl = el('span', 'orca-st-status-lbl', isActive ? str.activeBadge : '');
      var statusCheck = el('span', 'orca-st-status-check', isActive ? '✓' : '');
      statusEl.appendChild(statusLbl);
      statusEl.appendChild(statusCheck);

      topRow.appendChild(preview);
      var topRight = el('span', 'orca-st-card-top-right');
      if (isFlagship) {
        topRight.appendChild(
          el('span', 'orca-st-badge is-flagship', str.flagshipBadge, { 'data-tier': 'flagship' })
        );
      }
      topRight.appendChild(statusEl);
      topRow.appendChild(topRight);

      var mainRow = el('span', 'orca-st-card-main');
      if (item.appIconPreview) {
        var iconEl = el('img', 'orca-st-icon', null, {
          alt: '',
          src: item.appIconPreview,
          width: '40',
          height: '40',
          decoding: 'async',
          draggable: 'false',
        });
        mainRow.appendChild(iconEl);
      }

      var infoCol = el('span', 'orca-st-card-info');
      var displayName = zh ? item.name || item.id : item.nameEn || item.name || item.id;
      var nameRow = el('span', 'orca-st-name-row');
      var nameEl = el('span', 'orca-st-name', displayName);
      nameRow.appendChild(nameEl);

      var metaRow = el('span', 'orca-st-meta');
      var mascotText = item.mascotLabel || item.mascotMode || 'pixel-rig';
      var mascotEl = el('span', 'orca-st-mascot', mascotText, { title: mascotText });
      var badgesEl = el('span', 'orca-st-badges');
      if (item.mascotTier) {
        badgesEl.appendChild(el('span', 'orca-st-badge', item.mascotTier, { 'data-tier': item.mascotTier }));
      }
      if (item.source === 'user') {
        badgesEl.appendChild(el('span', 'orca-st-badge is-user', str.userBadge));
      }
      metaRow.appendChild(mascotEl);
      metaRow.appendChild(badgesEl);

      infoCol.appendChild(nameRow);
      infoCol.appendChild(metaRow);
      mainRow.appendChild(infoCol);

      btn.appendChild(topRow);
      btn.appendChild(mainRow);

      return {
        id: item.id,
        btn: btn,
        statusEl: statusEl,
        statusLbl: statusLbl,
        statusCheck: statusCheck,
      };
    }

    function findActiveCatalogItem(list, activeId) {
      for (var i = 0; i < list.length; i += 1) {
        if (list[i] && list[i].id === activeId) {
          return list[i];
        }
      }
      return null;
    }

    function isSafeExternalUrl(url) {
      if (typeof url !== 'string') return false;
      var trimmed = url.trim();
      return /^https:\/\//i.test(trimmed) || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(trimmed);
    }

    function formatUpdateStatusText(st, str) {
      var status = (st && st.status) || 'idle';
      if (status === 'checking') return str.statusChecking;
      if (status === 'up-to-date') return str.statusUpToDate;
      if (status === 'available') return str.statusAvailablePrefix + (st.latestVersion || '');
      if (status === 'downloading') {
        var pct = st.progress && typeof st.progress.percent === 'number' ? ' ' + st.progress.percent + '%' : '...';
        return str.statusDownloading + pct;
      }
      if (status === 'verifying') return str.statusVerifying;
      if (status === 'installing') return str.statusInstalling;
      if (status === 'restarting') return str.statusRestarting;
      if (status === 'updated') return str.statusUpdatedPrefix + (st.currentVersion || '');
      if (status === 'error') return str.statusErrorPrefix + (st.error || 'Unknown error');
      return str.statusIdle;
    }

    function updateAutoBridgeInPlace(str, overrideEnabled) {
      if (!autoBridgeBtnEl) return;
      var bridgeOn =
        overrideEnabled !== undefined ? Boolean(overrideEnabled) : safe(getAutoBridgeColdLaunch) === true;
      var flag = bridgeOn ? '1' : '0';
      setAttrIfChanged(autoBridgeBtnEl, 'aria-checked', bridgeOn ? 'true' : 'false');
      setAttrIfChanged(autoBridgeBtnEl, 'data-active', flag);
      setAttrIfChanged(autoBridgeBtnEl, 'data-enabled', flag);
      setAttrIfChanged(autoBridgeBtnEl, 'title', str.autoBridgeTitle);
      var dotNode = autoBridgeBtnEl.querySelector?.('.orca-st-auto-bridge-dot');
      if (dotNode) setAttrIfChanged(dotNode, 'data-enabled', flag);
      var bridgeLabelNode = autoBridgeBtnEl.querySelector?.('.orca-st-auto-bridge-lbl');
      if (bridgeLabelNode) setTextIfChanged(bridgeLabelNode, str.autoBridgeLabel);
    }

    function updateVersionBarInPlace(zh, str, overrideState) {
      if (!updateBoxEl) return;
      var st = overrideState || safe(getUpdateState) || {};
      var status = st.status || 'idle';
      var curVer = st.currentVersion || '1.7.1';
      var hasUpdate = Boolean(st.hasUpdate && st.latestVersion);
      var busy = status === 'checking' || status === 'downloading' || status === 'verifying' || status === 'installing' || status === 'restarting';
      var installing = status === 'downloading' || status === 'verifying' || status === 'installing' || status === 'restarting';
      var autoOn = st.autoCheckUpdates !== false;

      setAttrIfChanged(updateBoxEl, 'data-update-status', status);
      setAttrIfChanged(updateBoxEl, 'data-has-update', hasUpdate ? '1' : '0');
      setTextIfChanged(versionPillEl, 'Orca Prism v' + curVer);
      setTextIfChanged(updateStatusEl, formatUpdateStatusText(st, str));

      if (updateAutoBtnEl) {
        setAttrIfChanged(updateAutoBtnEl, 'aria-checked', autoOn ? 'true' : 'false');
        setAttrIfChanged(updateAutoBtnEl, 'data-active', autoOn ? '1' : '0');
        var autoLabelNode = updateAutoBtnEl.querySelector?.('.orca-st-update-auto-lbl');
        if (autoLabelNode) setTextIfChanged(autoLabelNode, str.updateAutoLabel);
      }

      updateAutoBridgeInPlace(str);

      if (updateCheckBtnEl) {
        setTextIfChanged(updateCheckBtnEl, status === 'error' ? str.updateRetryBtn : str.updateCheckBtn);
        updateCheckBtnEl.disabled = busy;
      }

      if (updateInstallBtnEl) {
        var showInstall = hasUpdate || installing;
        setTextIfChanged(updateInstallBtnEl, str.updateInstallBtn);
        setAttrIfChanged(updateInstallBtnEl, 'data-visible', showInstall ? '1' : '0');
        updateInstallBtnEl.hidden = !showInstall;
        updateInstallBtnEl.disabled = installing;
      }

      if (updateProgressEl && updateProgressFillEl) {
        setAttrIfChanged(updateProgressEl, 'data-visible', installing ? '1' : '0');
        setAttrIfChanged(updateProgressEl, 'data-phase', status);
        var pctVal = st.progress && typeof st.progress.percent === 'number'
          ? Math.max(4, Math.min(100, st.progress.percent))
          : status === 'verifying'
            ? 85
            : status === 'installing'
              ? 94
              : status === 'restarting'
                ? 100
                : 35;
        updateProgressFillEl.style.width = installing ? pctVal + '%' : '0%';
      }

      if (updateReleaseEl) {
        var notesText = typeof st.notes === 'string' ? st.notes.trim() : '';
        var safeUrl = isSafeExternalUrl(st.releaseUrl) ? st.releaseUrl.trim() : '';
        var showRelease = Boolean(hasUpdate && (notesText || safeUrl));
        setAttrIfChanged(updateReleaseEl, 'data-visible', showRelease ? '1' : '0');
        if (updateNotesEl) {
          setTextIfChanged(updateNotesEl, notesText);
        }
        if (updateLinkEl) {
          if (safeUrl) {
            setAttrIfChanged(updateLinkEl, 'href', safeUrl);
            setTextIfChanged(updateLinkEl, str.updateLinkLabel);
            updateLinkEl.hidden = false;
          } else {
            updateLinkEl.hidden = true;
          }
        }
      }
    }

    function buildSubthemePillNode(sub, isActive, zh, str) {
      var sw = Array.isArray(sub.swatches) && sub.swatches.length > 0 ? sub.swatches.slice(0, 5) : DEFAULT_SWATCHES.slice(0, 3);
      var label = zh ? sub.name || sub.id : sub.nameEn || sub.name || sub.id;
      var badgeLabel = zh ? sub.badge || sub.badgeEn || '' : sub.badgeEn || sub.badge || '';
      var titleDesc = zh ? sub.description || sub.descriptionEn || '' : sub.descriptionEn || sub.description || '';
      var btn = el('button', 'orca-st-subtheme-pill', null, {
        type: 'button',
        'data-subtheme-id': sub.id,
        'data-active': isActive ? '1' : '0',
        'aria-pressed': String(Boolean(isActive)),
        title: titleDesc ? label + ' — ' + titleDesc : label,
      });
      var swatchesWrap = el('span', 'orca-st-subtheme-swatches', null, { 'aria-hidden': 'true' });
      for (var i = 0; i < sw.length; i += 1) {
        var dot = el('span', 'orca-st-subtheme-swatch');
        dot.style.background = sw[i];
        swatchesWrap.appendChild(dot);
      }
      var nameEl = el('span', 'orca-st-subtheme-name', label);
      var badgeEl = el('span', 'orca-st-subtheme-badge', badgeLabel);
      if (!badgeLabel) badgeEl.hidden = true;
      var checkEl = el('span', 'orca-st-subtheme-check', '✓', { 'aria-hidden': 'true' });
      checkEl.hidden = !isActive;

      btn.appendChild(swatchesWrap);
      btn.appendChild(nameEl);
      btn.appendChild(badgeEl);
      btn.appendChild(checkEl);
      return {
        id: sub.id,
        btn: btn,
        nameEl: nameEl,
        badgeEl: badgeEl,
        checkEl: checkEl,
      };
    }

    function computeSubthemeStructSig(activeItem, zh) {
      if (!activeItem || !Array.isArray(activeItem.subthemes) || activeItem.subthemes.length === 0) {
        return 'none';
      }
      var prefix = (zh ? 'zh::' : 'en::') + (activeItem.id || '') + '::';
      var parts = [];
      for (var i = 0; i < activeItem.subthemes.length; i += 1) {
        var s = activeItem.subthemes[i] || {};
        parts.push(
          [
            s.id || '',
            s.name || '',
            s.nameEn || '',
            s.badge || '',
            s.badgeEn || '',
            s.description || '',
            s.descriptionEn || '',
            Array.isArray(s.swatches) ? s.swatches.join(',') : '',
          ].join('|')
        );
      }
      return prefix + parts.join('||');
    }

    function updateSubthemeBarInPlace(activeItem, activeId, activeSubId, zh, str) {
      if (!subthemeBoxEl || !subthemePillsEl) return;
      var subs = activeItem && Array.isArray(activeItem.subthemes) ? activeItem.subthemes : [];
      var hasSubs = subs.length > 0;
      subthemeBoxEl.hidden = !hasSubs;
      setAttrIfChanged(subthemeBoxEl, 'data-visible', hasSubs ? '1' : '0');
      setAttrIfChanged(subthemeBoxEl, 'data-mother-theme', activeId || '');
      if (!hasSubs) {
        lastActiveSubthemeId = null;
        if (lastSubthemeStructSig !== 'none') {
          lastSubthemeStructSig = 'none';
          subthemePillsEl.textContent = '';
          subthemeRefsById = Object.create(null);
        }
        return;
      }

      var resolvedSubId = activeSubId || (activeItem && activeItem.activeSubthemeId) || (subs[0] && subs[0].id) || null;
      lastActiveSubthemeId = resolvedSubId;

      var motherName = activeItem
        ? zh
          ? activeItem.name || activeItem.id
          : activeItem.nameEn || activeItem.name || activeItem.id
        : activeId;
      var sep = isWin ? '\\' : '/';
      var cleanDirBase = themesDirDisplay ? themesDirDisplay.replace(/[\\/]+$/, '') : 'themes';
      var dirHint = str.subthemeDirPrefix + cleanDirBase + sep + 'subthemes' + sep + activeId;

      setAttrIfChanged(subthemeBoxEl, 'aria-label', str.subthemeTitle);
      setTextIfChanged(subthemeTitleEl, str.subthemeTitle);
      setTextIfChanged(subthemeMotherEl, motherName);
      setTextIfChanged(subthemeScopeEl, str.subthemeScope);
      setTextIfChanged(subthemeDirEl, dirHint);

      var sig = computeSubthemeStructSig(activeItem, zh);
      if (sig !== lastSubthemeStructSig) {
        lastSubthemeStructSig = sig;
        subthemePillsEl.textContent = '';
        subthemeRefsById = Object.create(null);
        for (var i = 0; i < subs.length; i += 1) {
          var sub = subs[i];
          if (!sub || !sub.id) continue;
          var rec = buildSubthemePillNode(sub, sub.id === resolvedSubId, zh, str);
          subthemeRefsById[sub.id] = rec;
          subthemePillsEl.appendChild(rec.btn);
        }
      } else {
        for (var j = 0; j < subs.length; j += 1) {
          var s = subs[j];
          if (!s || !s.id) continue;
          var ref = subthemeRefsById[s.id];
          if (!ref || !ref.btn) continue;
          var isAct = s.id === resolvedSubId;
          var lbl = zh ? s.name || s.id : s.nameEn || s.name || s.id;
          var bdg = zh ? s.badge || s.badgeEn || '' : s.badgeEn || s.badge || '';
          setAttrIfChanged(ref.btn, 'data-active', isAct ? '1' : '0');
          setAttrIfChanged(ref.btn, 'aria-pressed', String(isAct));
          setTextIfChanged(ref.nameEl, lbl);
          if (ref.badgeEl) {
            setTextIfChanged(ref.badgeEl, bdg);
            ref.badgeEl.hidden = !bdg;
          }
          if (ref.checkEl) {
            ref.checkEl.hidden = !isAct;
          }
        }
      }
    }

    function updateHeaderAndActiveState(list, activeId, activeSubId, zh, str) {
      lastActiveThemeId = activeId;
      var activeItem = findActiveCatalogItem(list, activeId);
      var activeName = activeItem
        ? zh
          ? activeItem.name || activeItem.id
          : activeItem.nameEn || activeItem.name || activeItem.id
        : activeId;
      var activeIconPath = activeItem && activeItem.exportedIconPath ? activeItem.exportedIconPath : '';

      setAttrIfChanged(cardEl, 'aria-label', str.regionLabel);
      setAttrIfChanged(cardEl, 'data-active-theme', activeId);
      setTextIfChanged(titleEl, str.title);
      setTextIfChanged(descEl, str.desc);
      setTextIfChanged(activePillEl, str.activePrefix + activeName);
      setTextIfChanged(countPillEl, String(list.length) + str.countSuffix);
      updateVersionBarInPlace(zh, str);
      updateQuotaBarInPlace(zh, str);
      updateWallpaperBarInPlace(zh, str);
      updateSubthemeBarInPlace(activeItem, activeId, activeSubId, zh, str);
      setAttrIfChanged(gridEl, 'aria-label', str.gridLabel);
      setTextIfChanged(hintEl, str.hint);
      if (iconBtnEl) {
        var canDirect = Boolean(
          onApplyThemeIcon &&
            typeof (win && win.api && win.api.settings && win.api.settings.set) === 'function' &&
            typeof (win && win.__orcaPrismBridge) === 'function'
        );
        setTextIfChanged(iconBtnEl, canDirect ? str.importIconBtn : str.importIconBtnFallback);
        setAttrIfChanged(iconBtnEl, 'data-icon-path', activeIconPath);
        if (activeIconPath) {
          setAttrIfChanged(iconBtnEl, 'title', activeIconPath);
        } else if (iconBtnEl.hasAttribute?.('title')) {
          iconBtnEl.removeAttribute('title');
        }
      }

      // Update every card IN PLACE — zero DOM removal or node recreation!
      for (var key in cardRefsById) {
        var ref = cardRefsById[key];
        if (!ref || !ref.btn) continue;
        var isAct = key === activeId;
        setAttrIfChanged(ref.btn, 'data-active', isAct ? '1' : '0');
        setAttrIfChanged(ref.btn, 'aria-pressed', String(isAct));
        setAttrIfChanged(ref.statusEl, 'data-active', isAct ? '1' : '0');
        setTextIfChanged(ref.statusLbl, isAct ? str.activeBadge : '');
        setTextIfChanged(ref.statusCheck, isAct ? '✓' : '');
      }
    }

    function buildWallpaperCardNode(id, str) {
      var meta = WALLPAPER_META[id] || WALLPAPER_META[DEFAULT_WALLPAPER];
      var btn = el('button', 'orca-wp-card', null, {
        type: 'button',
        'data-wallpaper-id': id,
        'data-active': '0',
        'aria-pressed': 'false',
      });
      var preview = el('span', 'orca-wp-preview', null, { 'aria-hidden': 'true' });
      preview.style.background = meta.gradient;
      var nameEl = el('span', 'orca-wp-name', str[meta.labelKey] || id);
      var descEl = el('span', 'orca-wp-desc', str[meta.descKey] || '');
      var statusEl = el('span', 'orca-wp-status', str.wallpaperActiveBadge || '');
      statusEl.hidden = true;
      btn.appendChild(preview);
      btn.appendChild(nameEl);
      btn.appendChild(descEl);
      btn.appendChild(statusEl);
      return { btn: btn, nameEl: nameEl, descEl: descEl, statusEl: statusEl };
    }

    function buildQuotaPillNode(key, isHidden, str) {
      var isVisible = !isHidden;
      var label = formatQuotaProviderLabel(key);
      var btn = el('button', 'orca-st-quota-pill', null, {
        type: 'button',
        'data-quota-provider': key,
        'data-visible': isVisible ? '1' : '0',
        'data-hidden': isHidden ? '1' : '0',
        'aria-pressed': String(isVisible),
        title: (isHidden ? str.quotaShowPrefix : str.quotaHidePrefix) + label,
      });
      var dot = el('span', 'orca-st-quota-dot', null, { 'aria-hidden': 'true' });
      var name = el('span', 'orca-st-quota-name', label);
      var badge = el('span', 'orca-st-quota-badge', isHidden ? str.quotaHiddenBadge : '');
      badge.hidden = !isHidden;
      btn.appendChild(dot);
      btn.appendChild(name);
      btn.appendChild(badge);
      return {
        key: key,
        btn: btn,
        nameEl: name,
        badgeEl: badge,
      };
    }

    function collectQuotaProviderKeys(hiddenList) {
      var out = [];
      var seen = new Set();
      function addKey(raw) {
        var norm = normalizeQuotaProviderList([raw])[0] || '';
        if (!norm || seen.has(norm)) return;
        seen.add(norm);
        out.push(norm);
      }
      for (var i = 0; i < BASE_QUOTA_PROVIDERS.length; i += 1) {
        addKey(BASE_QUOTA_PROVIDERS[i]);
      }
      var known = normalizeQuotaProviderList(safe(getKnownQuotaProviders) || []);
      var hiddenSet = new Set(hiddenList);
      for (var j = 0; j < known.length; j += 1) {
        var k = known[j];
        if (k === 'antigravity' && !hiddenSet.has('antigravity')) continue;
        addKey(k);
      }
      for (var h = 0; h < hiddenList.length; h += 1) {
        addKey(hiddenList[h]);
      }
      return out;
    }

    function updateQuotaBarInPlace(zh, str, overrideHidden) {
      if (!quotaBoxEl || !quotaPillsEl) return;
      var hiddenList = normalizeQuotaProviderList(
        overrideHidden !== undefined ? overrideHidden : safe(getHiddenQuotaProviders)
      );
      var hiddenSet = new Set(hiddenList);
      var keys = collectQuotaProviderKeys(hiddenList);
      var sig = (zh ? 'zh::' : 'en::') + keys.join(',');

      setAttrIfChanged(quotaBoxEl, 'aria-label', str.quotaTitle);
      setTextIfChanged(quotaTitleEl, str.quotaTitle);
      setTextIfChanged(quotaHintEl, str.quotaHint);

      if (sig !== lastQuotaSig) {
        lastQuotaSig = sig;
        quotaPillsEl.textContent = '';
        quotaRefsByKey = Object.create(null);
        for (var i = 0; i < keys.length; i += 1) {
          var key = keys[i];
          var rec = buildQuotaPillNode(key, hiddenSet.has(key), str);
          quotaRefsByKey[key] = rec;
          quotaPillsEl.appendChild(rec.btn);
        }
      } else {
        for (var j = 0; j < keys.length; j += 1) {
          var k = keys[j];
          var ref = quotaRefsByKey[k];
          if (!ref || !ref.btn) continue;
          var isHid = hiddenSet.has(k);
          var isVis = !isHid;
          var lbl = formatQuotaProviderLabel(k);
          setAttrIfChanged(ref.btn, 'data-visible', isVis ? '1' : '0');
          setAttrIfChanged(ref.btn, 'data-hidden', isHid ? '1' : '0');
          setAttrIfChanged(ref.btn, 'aria-pressed', String(isVis));
          setAttrIfChanged(ref.btn, 'title', (isHid ? str.quotaShowPrefix : str.quotaHidePrefix) + lbl);
          setTextIfChanged(ref.nameEl, lbl);
          if (ref.badgeEl) {
            setTextIfChanged(ref.badgeEl, isHid ? str.quotaHiddenBadge : '');
            ref.badgeEl.hidden = !isHid;
          }
        }
      }
    }

    function updateFontBarInPlace(zh, str, overrideId) {
      if (!fontBoxEl || !fontPillsEl) return;
      var id = normalizeGlobalFontChoice(overrideId !== undefined ? overrideId : safe(getGlobalFont));
      setAttrIfChanged(fontBoxEl, 'aria-label', str.fontTitle);
      setAttrIfChanged(fontBoxEl, 'data-global-font', id);
      setTextIfChanged(fontTitleEl, str.fontTitle);
      setTextIfChanged(fontHintEl, str.fontHint);
      for (var i = 0; i < FONT_OPTIONS.length; i += 1) {
        var opt = FONT_OPTIONS[i];
        var ref = fontRefsById[opt.id];
        if (!ref || !ref.btn) continue;
        var active = id === opt.id;
        var lbl = str[opt.labelKey] || opt.id;
        var dsc = str[opt.descKey] || '';
        setAttrIfChanged(ref.btn, 'data-visible', active ? '1' : '0');
        setAttrIfChanged(ref.btn, 'aria-pressed', String(active));
        setAttrIfChanged(ref.btn, 'title', lbl + ' · ' + dsc);
        setTextIfChanged(ref.nameEl, lbl);
      }
    }

    function updateWallpaperBarInPlace(zh, str, overrideId) {
      if (!wallpaperBoxEl || !wallpaperGridEl) return;
      var id = normalizeWallpaperChoice(overrideId !== undefined ? overrideId : safe(getWallpaper));
      lastWallpaperId = id;
      setAttrIfChanged(wallpaperBoxEl, 'aria-label', str.wallpaperTitle);
      setAttrIfChanged(wallpaperBoxEl, 'data-wallpaper', id);
      setTextIfChanged(wallpaperTitleEl, str.wallpaperTitle);
      setTextIfChanged(wallpaperHintEl, str.wallpaperHint);
      for (var i = 0; i < WALLPAPER_ORDER.length; i += 1) {
        var wid = WALLPAPER_ORDER[i];
        var ref = wallpaperRefsById[wid];
        if (!ref || !ref.btn) continue;
        var active = id === wid;
        var meta = WALLPAPER_META[wid] || WALLPAPER_META[DEFAULT_WALLPAPER];
        var lbl = str[meta.labelKey] || wid;
        var dsc = str[meta.descKey] || '';
        setAttrIfChanged(ref.btn, 'data-active', active ? '1' : '0');
        setAttrIfChanged(ref.btn, 'aria-pressed', String(active));
        setAttrIfChanged(ref.btn, 'title', lbl + ' — ' + dsc);
        setTextIfChanged(ref.nameEl, lbl);
        setTextIfChanged(ref.descEl, dsc);
        setTextIfChanged(ref.statusEl, active ? str.wallpaperActiveBadge || '' : '');
        ref.statusEl.hidden = !active;
      }
    }

    function reconcileContent(fallbackActiveId, fallbackSubId) {
      if (destroyed || !cardEl || !cardEl.isConnected || !gridEl) return;
      var info = safe(getThemeCatalog) || { activeThemeId: 'obsidian', activeSubthemeId: null, catalog: [] };
      var list = Array.isArray(info.catalog) ? info.catalog : [];
      var activeId = info.activeThemeId || fallbackActiveId || 'obsidian';
      var activeItem = findActiveCatalogItem(list, activeId);
      var activeSubId =
        fallbackSubId !== undefined
          ? fallbackSubId
          : info.activeSubthemeId || (activeItem && activeItem.activeSubthemeId) || null;
      var zh = isZhLocale(doc, win, hostSectionEl);
      var str = getStrings(zh, themesDirDisplay, isWin);
      updateFontBarInPlace(zh, str);
      var nextSig = computeCatalogSignature(list, zh);

      if (nextSig !== lastCatalogSig) {
        lastCatalogSig = nextSig;
        runGuardedMut(function () {
          gridEl.textContent = '';
          cardRefsById = Object.create(null);
          cardCount = 0;
          for (var i = 0; i < list.length; i += 1) {
            var item = list[i];
            if (!item || !item.id) continue;
            var rec = buildCardNode(item, item.id === activeId, zh, str);
            cardRefsById[item.id] = rec;
            cardCount += 1;
            gridEl.appendChild(rec.btn);
          }
          updateHeaderAndActiveState(list, activeId, activeSubId, zh, str);
        });
      } else {
        // Catalog structure unchanged: strictly in-place attribute/text updates ONLY
        runGuardedMut(function () {
          updateHeaderAndActiveState(list, activeId, activeSubId, zh, str);
        });
      }
    }

    function mountIntoSection(section) {
      if (destroyed || !section) return;
      if (cardEl && cardEl.isConnected && hostSectionEl === section && cardEl.parentNode === section) {
        reconcileContent();
        return;
      }

      // Clean up any stale card from a prior Settings mount or duplicate id
      unmountCard(true);
      var stale = doc.getElementById?.(SETTINGS_THEMES_ID);
      if (stale && stale.parentNode) {
        runGuardedMut(function () {
          safe(function () {
            stale.remove();
          });
        });
      }

      var zh = isZhLocale(doc, win, section);
      var str = getStrings(zh, themesDirDisplay, isWin);

      runGuardedMut(function () {
        var rootCard = el('div', 'orca-st-section', null, {
          id: SETTINGS_THEMES_ID,
          'data-orca-prism-owned': '1',
          'data-orca-prism-settings-themes': '1',
          role: 'region',
          'aria-label': str.regionLabel,
        });

        var head = el('div', 'orca-st-head');
        var headCopy = el('div', 'orca-st-head-copy');
        var title = el('h3', 'orca-st-title', str.title);
        var desc = el('p', 'orca-st-desc', str.desc);
        headCopy.appendChild(title);
        headCopy.appendChild(desc);

        var headPills = el('div', 'orca-st-head-pills');
        var activePill = el('span', 'orca-st-active-pill', '');
        var countPill = el('span', 'orca-st-count-pill', '');
        headPills.appendChild(activePill);
        headPills.appendChild(countPill);

        head.appendChild(headCopy);
        head.appendChild(headPills);

        var updateBox = el('div', 'orca-st-update', null, {
          'data-update-status': 'idle',
          'data-has-update': '0',
        });
        var updateRow = el('div', 'orca-st-update-row');
        var updateInfo = el('div', 'orca-st-update-info');
        var versionPill = el('span', 'orca-st-version-pill', 'Orca Prism');
        var updateStatus = el('span', 'orca-st-update-status', str.statusIdle);
        updateInfo.appendChild(versionPill);
        updateInfo.appendChild(updateStatus);

        var updateActions = el('div', 'orca-st-update-actions');
        var updateAutoBtn = el('button', 'orca-st-update-auto', null, {
          type: 'button',
          role: 'switch',
          'aria-checked': 'true',
          'data-active': '1',
          'data-orca-prism-update-auto': '1',
        });
        updateAutoBtn.appendChild(el('span', 'orca-st-update-auto-dot', null, { 'aria-hidden': 'true' }));
        updateAutoBtn.appendChild(el('span', 'orca-st-update-auto-lbl', str.updateAutoLabel));

        var autoBridgeBtn = el('button', 'orca-st-auto-bridge', null, {
          type: 'button',
          role: 'switch',
          'aria-checked': 'true',
          'data-active': '1',
          'data-enabled': '1',
          'data-orca-prism-auto-bridge': '1',
          title: str.autoBridgeTitle,
        });
        autoBridgeBtn.appendChild(el('span', 'orca-st-auto-bridge-dot', null, { 'aria-hidden': 'true', 'data-enabled': '1' }));
        autoBridgeBtn.appendChild(el('span', 'orca-st-auto-bridge-lbl', str.autoBridgeLabel));

        var updateCheckBtn = el('button', 'orca-st-update-btn', str.updateCheckBtn, {
          type: 'button',
          'data-orca-prism-update-check': '1',
        });
        var updateInstallBtn = el('button', 'orca-st-update-install-btn', str.updateInstallBtn, {
          type: 'button',
          'data-orca-prism-update-install': '1',
          'data-visible': '0',
        });
        updateInstallBtn.hidden = true;

        updateActions.appendChild(updateAutoBtn);
        updateActions.appendChild(autoBridgeBtn);
        updateActions.appendChild(updateCheckBtn);
        updateActions.appendChild(updateInstallBtn);

        updateRow.appendChild(updateInfo);
        updateRow.appendChild(updateActions);

        var updateProgress = el('div', 'orca-st-update-progress', null, { 'data-visible': '0' });
        var updateProgressFill = el('div', 'orca-st-update-progress-fill');
        updateProgress.appendChild(updateProgressFill);

        var updateRelease = el('div', 'orca-st-update-release', null, { 'data-visible': '0' });
        var updateNotes = el('div', 'orca-st-update-notes', '');
        var updateLink = el('a', 'orca-st-update-link', str.updateLinkLabel, {
          target: '_blank',
          rel: 'noopener noreferrer',
        });
        updateLink.hidden = true;
        updateRelease.appendChild(updateNotes);
        updateRelease.appendChild(updateLink);

        updateBox.appendChild(updateRow);
        updateBox.appendChild(updateProgress);
        updateBox.appendChild(updateRelease);

        var wallpaperBox = el('div', 'orca-st-wallpaper', null, {
          role: 'group',
          'aria-label': str.wallpaperTitle,
        });
        var wallpaperHead = el('div', 'orca-st-wallpaper-head');
        var wallpaperTitle = el('span', 'orca-st-wallpaper-title', str.wallpaperTitle);
        var wallpaperHint = el('span', 'orca-st-wallpaper-hint', str.wallpaperHint);
        wallpaperHead.appendChild(wallpaperTitle);
        wallpaperHead.appendChild(wallpaperHint);
        var wallpaperGrid = el('div', 'orca-st-wallpaper-grid');
        for (var wpIdx = 0; wpIdx < WALLPAPER_ORDER.length; wpIdx += 1) {
          var wpId = WALLPAPER_ORDER[wpIdx];
          var wpRef = buildWallpaperCardNode(wpId, str);
          wallpaperRefsById[wpId] = wpRef;
          wallpaperGrid.appendChild(wpRef.btn);
        }
        wallpaperBox.appendChild(wallpaperHead);
        wallpaperBox.appendChild(wallpaperGrid);

        var quotaBox = el('div', 'orca-st-quota', null, {
          role: 'group',
          'aria-label': str.quotaTitle,
        });
        var quotaHead = el('div', 'orca-st-quota-head');
        var quotaTitle = el('span', 'orca-st-quota-title', str.quotaTitle);
        var quotaHint = el('span', 'orca-st-quota-hint', str.quotaHint);
        quotaHead.appendChild(quotaTitle);
        quotaHead.appendChild(quotaHint);
        var quotaPills = el('div', 'orca-st-quota-pills');
        quotaBox.appendChild(quotaHead);
        quotaBox.appendChild(quotaPills);

        var fontBox = el('div', 'orca-st-quota orca-st-font', null, {
          role: 'group',
          'aria-label': str.fontTitle,
        });
        var fontHead = el('div', 'orca-st-quota-head');
        var fontTitle = el('span', 'orca-st-quota-title', str.fontTitle);
        var fontHint = el('span', 'orca-st-quota-hint', str.fontHint);
        fontHead.appendChild(fontTitle);
        fontHead.appendChild(fontHint);
        var fontPills = el('div', 'orca-st-quota-pills', null, {
          role: 'group',
          'aria-label': str.fontTitle,
        });
        for (var fIdx = 0; fIdx < FONT_OPTIONS.length; fIdx += 1) {
          var fOpt = FONT_OPTIONS[fIdx];
          var fBtn = el('button', 'orca-st-quota-pill orca-st-font-pill', null, {
            type: 'button',
            'data-font-id': fOpt.id,
            'data-visible': '0',
            'aria-pressed': 'false',
          });
          var fDot = el('span', 'orca-st-quota-dot', null, { 'aria-hidden': 'true' });
          var fName = el('span', 'orca-st-quota-name', str[fOpt.labelKey] || fOpt.id);
          fBtn.appendChild(fDot);
          fBtn.appendChild(fName);
          fontRefsById[fOpt.id] = { btn: fBtn, nameEl: fName };
          fontPills.appendChild(fBtn);
        }
        fontBox.appendChild(fontHead);
        fontBox.appendChild(fontPills);

        var grid = el('div', 'orca-st-grid', null, {
          role: 'group',
          'aria-label': str.gridLabel,
        });

        var subthemeBox = el('div', 'orca-st-subtheme', null, {
          role: 'group',
          'aria-label': str.subthemeTitle,
          'data-visible': '0',
        });
        subthemeBox.hidden = true;
        var subthemeHead = el('div', 'orca-st-subtheme-head');
        var subthemeHeadLeft = el('div', 'orca-st-subtheme-head-left');
        var subthemeTitle = el('span', 'orca-st-subtheme-title', str.subthemeTitle);
        var subthemeMother = el('span', 'orca-st-subtheme-mother', '');
        var subthemeScope = el('span', 'orca-st-subtheme-scope', str.subthemeScope);
        subthemeHeadLeft.appendChild(subthemeTitle);
        subthemeHeadLeft.appendChild(subthemeMother);
        subthemeHeadLeft.appendChild(subthemeScope);
        var subthemeDir = el('span', 'orca-st-subtheme-dir', '');
        subthemeHead.appendChild(subthemeHeadLeft);
        subthemeHead.appendChild(subthemeDir);
        var subthemePills = el('div', 'orca-st-subtheme-pills', null, {
          role: 'group',
          'aria-label': str.subthemeTitle,
        });
        subthemeBox.appendChild(subthemeHead);
        subthemeBox.appendChild(subthemePills);

        var footer = el('div', 'orca-st-footer');
        var footerRow = el('div', 'orca-st-footer-row');
        var hint = el('div', 'orca-st-hint', str.hint);
        var iconBtn = el('button', 'orca-st-icon-btn', str.importIconBtn, {
          type: 'button',
          'data-icon-path': '',
        });
        var feedback = el('div', 'orca-st-icon-feedback', '', {
          role: 'status',
          'aria-live': 'polite',
          'data-visible': '0',
        });

        footerRow.appendChild(hint);
        footerRow.appendChild(iconBtn);
        footer.appendChild(footerRow);
        footer.appendChild(feedback);

        rootCard.appendChild(head);
        rootCard.appendChild(wallpaperBox);
        rootCard.appendChild(updateBox);
        rootCard.appendChild(quotaBox);
        rootCard.appendChild(fontBox);
        rootCard.appendChild(grid);
        rootCard.appendChild(subthemeBox);
        rootCard.appendChild(footer);

        subthemeClickHandler = function (ev) {
          if (destroyed) return;
          var target = ev && ev.target;
          var btn =
            target && typeof target.closest === 'function'
              ? target.closest('button.orca-st-subtheme-pill[data-subtheme-id]')
              : null;
          if (!btn || !subthemePills.contains(btn)) return;
          ev.preventDefault?.();
          ev.stopPropagation?.();
          var subId = btn.getAttribute('data-subtheme-id');
          if (!subId) return;
          var infoNow = safe(getThemeCatalog) || { activeThemeId: lastActiveThemeId, catalog: [] };
          var motherId = infoNow.activeThemeId || lastActiveThemeId || 'obsidian';
          if (onSelectSubtheme) {
            safe(function () {
              onSelectSubtheme(subId, motherId);
            });
          } else if (typeof (win && win.__orcaPrismBridge) === 'function') {
            safe(function () {
              win.__orcaPrismBridge(
                JSON.stringify({ type: 'set-theme-subtheme', themeId: motherId, subthemeId: subId })
              );
            });
          }
          reconcileContent(motherId, subId);
          notifyStateChange();
        };
        subthemePills.addEventListener('click', subthemeClickHandler);

        quotaClickHandler = function (ev) {
          if (destroyed) return;
          var target = ev && ev.target;
          var btn =
            target && typeof target.closest === 'function'
              ? target.closest('button.orca-st-quota-pill[data-quota-provider]')
              : null;
          if (!btn || !quotaPills.contains(btn)) return;
          ev.preventDefault?.();
          ev.stopPropagation?.();
          var provKey = btn.getAttribute('data-quota-provider');
          if (!provKey) return;
          var cur = normalizeQuotaProviderList(safe(getHiddenQuotaProviders));
          var exists = cur.includes(provKey);
          var nextHidden = exists ? cur.filter(function (k) { return k !== provKey; }) : cur.concat([provKey]);
          fallbackHiddenQuotaProviders = nextHidden.slice();
          if (onChangeHiddenQuotaProviders) {
            safe(function () {
              onChangeHiddenQuotaProviders(nextHidden);
            });
          } else if (typeof (win && win.__orcaPrismBridge) === 'function') {
            safe(function () {
              win.__orcaPrismBridge(
                JSON.stringify({ type: 'set-hidden-quota-providers', hiddenQuotaProviders: nextHidden })
              );
            });
          }
          refreshHiddenQuotaProviders(nextHidden);
          notifyStateChange();
        };
        quotaPills.addEventListener('click', quotaClickHandler);

        fontClickHandler = function (ev) {
          if (destroyed) return;
          var target = ev && ev.target;
          var btn =
            target && typeof target.closest === 'function'
              ? target.closest('button.orca-st-font-pill[data-font-id]')
              : null;
          if (!btn || !fontPills.contains(btn)) return;
          ev.preventDefault?.();
          ev.stopPropagation?.();
          var fontId = normalizeGlobalFontChoice(btn.getAttribute('data-font-id'));
          fallbackGlobalFont = fontId;
          if (onChangeGlobalFont) {
            safe(function () {
              onChangeGlobalFont(fontId);
            });
          } else if (typeof (win && win.__orcaPrismBridge) === 'function') {
            safe(function () {
              win.__orcaPrismBridge(JSON.stringify({ type: 'set-global-font', globalFont: fontId }));
            });
          }
          refreshGlobalFont(fontId);
          notifyStateChange();
        };
        fontPills.addEventListener('click', fontClickHandler);

        updateCheckHandler = function (ev) {
          if (destroyed) return;
          ev.preventDefault?.();
          ev.stopPropagation?.();
          if (onCheckUpdates) {
            safe(function () {
              onCheckUpdates();
            });
          }
          refreshUpdateState();
          notifyStateChange();
        };
        updateCheckBtn.addEventListener('click', updateCheckHandler);

        updateInstallHandler = function (ev) {
          if (destroyed) return;
          ev.preventDefault?.();
          ev.stopPropagation?.();
          if (onInstallUpdate) {
            safe(function () {
              onInstallUpdate();
            });
          }
          refreshUpdateState();
          notifyStateChange();
        };
        updateInstallBtn.addEventListener('click', updateInstallHandler);

        updateAutoHandler = function (ev) {
          if (destroyed) return;
          ev.preventDefault?.();
          ev.stopPropagation?.();
          var cur = safe(getUpdateState) || {};
          var nextEnabled = !(cur.autoCheckUpdates !== false);
          if (onToggleAutoCheckUpdates) {
            safe(function () {
              onToggleAutoCheckUpdates(nextEnabled);
            });
          }
          refreshUpdateState({ ...cur, autoCheckUpdates: nextEnabled });
          notifyStateChange();
        };
        updateAutoBtn.addEventListener('click', updateAutoHandler);

        autoBridgeHandler = function (ev) {
          if (destroyed) return;
          ev.preventDefault?.();
          ev.stopPropagation?.();
          var nextEnabled = safe(getAutoBridgeColdLaunch) !== true;
          if (onToggleAutoBridgeColdLaunch) {
            safe(function () {
              onToggleAutoBridgeColdLaunch(nextEnabled);
            });
          }
          refreshAutoBridgeState(nextEnabled);
          notifyStateChange();
        };
        autoBridgeBtn.addEventListener('click', autoBridgeHandler);

        // Single event-delegated click handler on .orca-st-grid
        gridClickHandler = function (ev) {
          if (destroyed) return;
          var target = ev && ev.target;
          var btn =
            target && typeof target.closest === 'function'
              ? target.closest('button.orca-st-card[data-theme-id]')
              : null;
          if (!btn || !grid.contains(btn)) return;
          ev.preventDefault?.();
          ev.stopPropagation?.();
          var themeId = btn.getAttribute('data-theme-id');
          if (!themeId) return;
          if (onSelectTheme) {
            safe(function () {
              onSelectTheme(themeId);
            });
          }
          reconcileContent(themeId);
          notifyStateChange();
        };
        grid.addEventListener('click', gridClickHandler);

        wallpaperClickHandler = function (ev) {
          if (destroyed) return;
          var target = ev && ev.target;
          var btn =
            target && typeof target.closest === 'function'
              ? target.closest('button.orca-wp-card[data-wallpaper-id]')
              : null;
          if (!btn || !wallpaperGrid.contains(btn)) return;
          ev.preventDefault?.();
          ev.stopPropagation?.();
          var next = normalizeWallpaperChoice(btn.getAttribute('data-wallpaper-id'));
          fallbackWallpaper = next;
          if (onChangeWallpaper) {
            safe(function () {
              onChangeWallpaper(next);
            });
          } else if (typeof win.__orcaPrismBridge === 'function') {
            safe(function () {
              win.__orcaPrismBridge(JSON.stringify({ type: 'set-wallpaper', wallpaper: next }));
            });
          }
          refreshWallpaper(next);
          notifyStateChange();
        };
        wallpaperGrid.addEventListener('click', wallpaperClickHandler);

        iconBtnClickHandler = function (ev) {
          if (destroyed) return;
          ev.preventDefault?.();
          ev.stopPropagation?.();
          var zhNow = isZhLocale(doc, win, hostSectionEl);
          var strNow = getStrings(zhNow, themesDirDisplay, isWin);
          var info = safe(getThemeCatalog) || { activeThemeId: lastActiveThemeId, catalog: [] };
          var list = Array.isArray(info.catalog) ? info.catalog : [];
          var actId = info.activeThemeId || lastActiveThemeId || 'obsidian';
          var actItem = findActiveCatalogItem(list, actId);
          var iconPath =
            (actItem && actItem.exportedIconPath) || iconBtn.getAttribute?.('data-icon-path') || '';
          var hasIcon = Boolean(iconPath || (actItem && actItem.appIconPreview));

          if (!hasIcon) {
            setFeedback(strNow.importIconMissing);
            return;
          }

          var settingsSet = win && win.api && win.api.settings && win.api.settings.set;
          var hasBridge = typeof (win && win.__orcaPrismBridge) === 'function';

          // Direct zero-dialog Orca icon apply when settings.set + __orcaPrismBridge are available
          if (onApplyThemeIcon && typeof settingsSet === 'function' && hasBridge) {
            var actName = actItem
              ? zhNow
                ? actItem.name || actItem.id
                : actItem.nameEn || actItem.name || actItem.id
              : actId;
            setFeedback(strNow.importIconApplying);
            Promise.resolve(onApplyThemeIcon(actId))
              .then(function (res) {
                if (destroyed) return;
                if (res && res.ok) {
                  setFeedback(strNow.importIconDirectAppliedPrefix + actName);
                } else {
                  setFeedback(strNow.importIconDirectFailedPrefix + ((res && res.error) || 'unknown'));
                }
              })
              .catch(function (err) {
                if (!destroyed) {
                  setFeedback(strNow.importIconDirectFailedPrefix + ((err && err.message) || 'unknown'));
                }
              });
            return;
          }

          if (!iconPath) {
            setFeedback(strNow.importIconMissing);
            return;
          }

          // Fallback ONLY when settings.set or __orcaPrismBridge is unavailable
          setFeedback(strNow.importIconCopiedPrefix + iconPath + strNow.importIconCopiedSuffix);

          Promise.resolve()
            .then(function () {
              var writeText = win && win.navigator && win.navigator.clipboard && win.navigator.clipboard.writeText;
              if (typeof writeText === 'function') {
                return Promise.resolve(writeText.call(win.navigator.clipboard, iconPath)).catch(function () {});
              }
            })
            .then(function () {
              var importCustom = win && win.api && win.api.appIcon && win.api.appIcon.importCustom;
              if (typeof importCustom !== 'function') return null;
              return importCustom();
            })
            .then(function (res) {
              if (!res || !res.ok || destroyed) return null;
              if (typeof settingsSet === 'function') {
                return Promise.resolve(settingsSet({ appIcon: 'custom' })).then(function () {
                  if (!destroyed) setFeedback(strNow.importIconApplied);
                });
              }
              if (!destroyed) setFeedback(strNow.importIconApplied);
              return null;
            })
            .catch(function () {});
        };
        iconBtn.addEventListener('click', iconBtnClickHandler);

        // React-safe mount right after section's first child (section header)
        var refNode = section.children && section.children.length > 1 ? section.children[1] : null;
        section.insertBefore(rootCard, refNode);

        hostSectionEl = section;
        cardEl = rootCard;
        titleEl = title;
        descEl = desc;
        activePillEl = activePill;
        countPillEl = countPill;
        updateBoxEl = updateBox;
        versionPillEl = versionPill;
        updateStatusEl = updateStatus;
        updateAutoBtnEl = updateAutoBtn;
        autoBridgeBtnEl = autoBridgeBtn;
        updateCheckBtnEl = updateCheckBtn;
        updateInstallBtnEl = updateInstallBtn;
        updateProgressEl = updateProgress;
        updateProgressFillEl = updateProgressFill;
        updateReleaseEl = updateRelease;
        updateNotesEl = updateNotes;
        updateLinkEl = updateLink;
        quotaBoxEl = quotaBox;
        quotaTitleEl = quotaTitle;
        quotaHintEl = quotaHint;
        quotaPillsEl = quotaPills;
        fontBoxEl = fontBox;
        fontTitleEl = fontTitle;
        fontHintEl = fontHint;
        fontPillsEl = fontPills;
        gridEl = grid;
        subthemeBoxEl = subthemeBox;
        subthemeTitleEl = subthemeTitle;
        subthemeMotherEl = subthemeMother;
        subthemeScopeEl = subthemeScope;
        subthemeDirEl = subthemeDir;
        subthemePillsEl = subthemePills;
        hintEl = hint;
        iconBtnEl = iconBtn;
        feedbackEl = feedback;
        wallpaperBoxEl = wallpaperBox;
        wallpaperTitleEl = wallpaperTitle;
        wallpaperHintEl = wallpaperHint;
        wallpaperGridEl = wallpaperGrid;
      });

      reconcileContent();
      notifyStateChange();
    }

    function sync() {
      if (destroyed) return;
      var section = findAppearanceSection(doc);
      if (!section) {
        if (cardEl || hostSectionEl) {
          unmountCard(true);
        }
        return;
      }
      mountIntoSection(section);
    }

    function refreshTheme() {
      if (destroyed) return;
      var section = findAppearanceSection(doc);
      if (!section) {
        if (cardEl || hostSectionEl) {
          unmountCard(true);
        }
        return;
      }
      if (!cardEl || !cardEl.isConnected || hostSectionEl !== section || cardEl.parentNode !== section) {
        mountIntoSection(section);
      } else {
        reconcileContent();
        notifyStateChange();
      }
    }

    function refreshUpdateState(overrideState) {
      if (destroyed || !cardEl || !cardEl.isConnected || !updateBoxEl) return;
      var zh = isZhLocale(doc, win, hostSectionEl);
      var str = getStrings(zh, themesDirDisplay, isWin);
      runGuardedMut(function () {
        updateVersionBarInPlace(zh, str, overrideState);
      });
    }

    function refreshAutoBridgeState(overrideEnabled) {
      if (destroyed || !cardEl || !cardEl.isConnected || !autoBridgeBtnEl) return;
      var zh = isZhLocale(doc, win, hostSectionEl);
      var str = getStrings(zh, themesDirDisplay, isWin);
      runGuardedMut(function () {
        updateAutoBridgeInPlace(str, overrideEnabled);
      });
    }

    function refreshHiddenQuotaProviders(overrideList) {
      if (destroyed || !cardEl || !cardEl.isConnected || !quotaPillsEl) return;
      var zh = isZhLocale(doc, win, hostSectionEl);
      var str = getStrings(zh, themesDirDisplay, isWin);
      runGuardedMut(function () {
        updateQuotaBarInPlace(zh, str, overrideList);
      });
    }

    function refreshGlobalFont(overrideId) {
      if (destroyed || !cardEl || !cardEl.isConnected || !fontPillsEl) return;
      var zh = isZhLocale(doc, win, hostSectionEl);
      var str = getStrings(zh, themesDirDisplay, isWin);
      runGuardedMut(function () {
        updateFontBarInPlace(zh, str, overrideId);
      });
    }

    function refreshWallpaper(overrideId) {
      if (destroyed || !cardEl || !cardEl.isConnected || !wallpaperGridEl) return;
      var zh = isZhLocale(doc, win, hostSectionEl);
      var str = getStrings(zh, themesDirDisplay, isWin);
      runGuardedMut(function () {
        updateWallpaperBarInPlace(zh, str, overrideId);
      });
    }

    function getDebugState() {
      var info = safe(getThemeCatalog) || { activeThemeId: lastActiveThemeId, catalog: [] };
      var mounted = Boolean(cardEl && cardEl.isConnected);
      return {
        mounted: mounted,
        cardCount: mounted ? cardCount : 0,
        activeThemeId: info.activeThemeId || lastActiveThemeId || 'obsidian',
      };
    }

    function getSubthemeDebugState() {
      var info = safe(getThemeCatalog) || { activeThemeId: lastActiveThemeId, activeSubthemeId: lastActiveSubthemeId, catalog: [] };
      var mounted = Boolean(cardEl && cardEl.isConnected);
      var subVisible = Boolean(mounted && subthemeBoxEl && !subthemeBoxEl.hidden);
      var subCount = subVisible ? Object.keys(subthemeRefsById).length : 0;
      return {
        activeSubthemeId: info.activeSubthemeId || lastActiveSubthemeId || null,
        subthemeVisible: subVisible,
        subthemeCount: subCount,
      };
    }

    function dispose() {
      if (destroyed) return;
      destroyed = true;
      unmountCard(true);
    }

    sync();

    return {
      sync: sync,
      refreshTheme: refreshTheme,
      refreshUpdateState: refreshUpdateState,
      refreshAutoBridgeState: refreshAutoBridgeState,
      refreshHiddenQuotaProviders: refreshHiddenQuotaProviders,
      refreshGlobalFont: refreshGlobalFont,
      refreshWallpaper: refreshWallpaper,
      getDebugState: getDebugState,
      getSubthemeDebugState: getSubthemeDebugState,
      dispose: dispose,
    };
  }

  return Object.freeze({
    SETTINGS_THEMES_ID: SETTINGS_THEMES_ID,
    findAppearanceSection: findAppearanceSection,
    createSettingsThemesController: createSettingsThemesController,
  });
});
