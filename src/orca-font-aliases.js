/*
 * Orca Prism Suite — Localized Font Family Aliases
 * Adds Chinese family aliases for installed Source Han fonts to
 * window.queryLocalFonts() so Orca's font pickers can find them by 思源黑体/思源宋体.
 * Licensed under GPL-3.0-only (see LICENSE and NOTICE).
 */
(function (root, factory) {
  'use strict';
  var api = factory(root);
  if (typeof module === 'object' && module && typeof module.exports === 'object') {
    module.exports = api;
  }
  if (root && typeof root === 'object') {
    root.__orcaPrismFontAliases = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this, function (G) {
  'use strict';

  var ALIASES = {
    'source han sans sc': '思源黑体',
    'source han serif sc': '思源宋体',
    'source han sans cn': '思源黑体 CN',
    'source han serif cn': '思源宋体 CN',
    'noto sans cjk sc': 'Noto Sans CJK SC',
    'noto serif cjk sc': 'Noto Serif CJK SC',
  };

  function aliasFor(family) {
    var key = String(family || '').trim().toLowerCase();
    return ALIASES[key] || '';
  }

  function aliasList(list) {
    var arr = Array.from(list || []);
    var have = new Set();
    for (var i = 0; i < arr.length; i++) {
      var fam = String(arr[i] && arr[i].family || '').trim();
      if (fam) have.add(fam);
    }
    var out = arr.slice();
    for (var j = 0; j < arr.length; j++) {
      var item = arr[j];
      var alias = aliasFor(item && item.family);
      if (!alias || have.has(alias)) continue;
      have.add(alias);
      out.push({
        family: alias,
        fullName: (item.fullName || item.family || '') + ' / ' + alias,
        postscriptName: item.postscriptName || alias,
        style: item.style || 'Regular',
      });
    }
    return out;
  }

  function createFontAliasController(opts) {
    opts = opts || {};
    var win = opts.win || window;
    var orig = win.queryLocalFonts;
    var installed = false;
    var disabled = false;
    var calls = 0;
    var aliasHits = 0;

    if (typeof orig === 'function') {
      try {
        var wrapped = function () {
          var promise = orig.apply(win, arguments);
          if (!promise || typeof promise.then !== 'function') return promise;
          return promise.then(function (fonts) {
            calls++;
            try {
              var out = aliasList(fonts);
              if (out.length > Array.from(fonts || []).length) aliasHits++;
              return out;
            } catch (e) {
              return fonts;
            }
          });
        };
        win.queryLocalFonts = wrapped;
        installed = true;
      } catch (e) {}
    }

    return {
      dispose: function () {
        if (disabled) return;
        disabled = true;
        if (installed) {
          try { win.queryLocalFonts = orig; } catch (e) {}
        }
      },
      getDebugState: function () {
        return { active: !disabled, installed: installed, calls: calls, aliasHits: aliasHits };
      },
    };
  }

  return Object.freeze({
    ALIASES: ALIASES,
    aliasFor: aliasFor,
    aliasList: aliasList,
    createFontAliasController: createFontAliasController,
  });
});
