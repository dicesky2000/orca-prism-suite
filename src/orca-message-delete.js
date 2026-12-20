/*
 * Orca Prism Suite — Per-Message Delete Button for Native Chat
 * Injects a trash button into each message action bar and hides deleted rows
 * locally (persisted in localStorage). Never mutates Orca's session store.
 * Licensed under GPL-3.0-only (see LICENSE and NOTICE).
 */
(function (root, factory) {
  'use strict';
  var api = factory(root);
  if (typeof module === 'object' && module && typeof module.exports === 'object') {
    module.exports = api;
  }
  if (root && typeof root === 'object') {
    root.__orcaPrismMessageDelete = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this, function (G) {
  'use strict';

  var STORAGE_KEY = 'orca-prism:deleted-chat-rows:v1';
  var BTN_CLASS = 'orca-prism-msg-delete';
  var HIDDEN_ATTR = 'data-orca-prism-msg-hidden';
  var DELETE_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-trash-2 size-3.5" aria-hidden="true">' +
    '<path d="M3 6h18"></path><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"></path>' +
    '<path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"></path>' +
    '<line x1="10" x2="10" y1="11" y2="17"></line><line x1="14" x2="14" y1="11" y2="17"></line></svg>';

  function createMessageDeleteController(opts) {
    opts = opts || {};
    var doc = opts.doc || document;
    var win = opts.win || window;
    var destroyed = false;
    var hiddenKeys = loadHidden();
    var observer = null;
    var timer = 0;

    function loadHidden() {
      try {
        var arr = JSON.parse(win.localStorage.getItem(STORAGE_KEY) || '[]');
        return new Set(Array.isArray(arr) ? arr.filter(function (x) { return typeof x === 'string' && x; }) : []);
      } catch (e) {
        return new Set();
      }
    }

    function saveHidden() {
      try {
        win.localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(hiddenKeys).slice(-1000)));
      } catch (e) {}
    }

    function rowKey(rowEl, msgEl) {
      return (rowEl && rowEl.getAttribute('data-native-chat-row-key')) ||
        (msgEl && msgEl.getAttribute('data-native-chat-message-id')) || '';
    }

    function ensureButton(bar, key, author) {
      var existing = bar.querySelector(':scope > .' + BTN_CLASS);
      if (existing) {
        if (existing.getAttribute('data-orca-prism-msg-key') === key) return;
        existing.remove();
      }
      var btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = BTN_CLASS + ' flex size-6 shrink-0 items-center justify-center rounded-md text-chat-foreground-faint transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
      btn.setAttribute('aria-label', '删除消息');
      btn.setAttribute('title', '删除消息');
      btn.setAttribute('data-orca-prism-msg-key', key);
      btn.setAttribute('data-orca-prism-msg-author', author);
      btn.innerHTML = DELETE_SVG;
      var armed = false;
      var resetTimer = 0;
      function resetConfirm() {
        armed = false;
        if (resetTimer) {
          clearTimeout(resetTimer);
          resetTimer = 0;
        }
        if (destroyed || !btn.isConnected) return;
        btn.classList.remove('is-confirming');
        btn.setAttribute('aria-label', '删除消息');
        btn.setAttribute('title', '删除消息');
      }
      btn.addEventListener('click', function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        if (destroyed || !key) return;
        if (!armed) {
          armed = true;
          btn.classList.add('is-confirming');
          btn.setAttribute('aria-label', '再次点击确认删除');
          btn.setAttribute('title', '再次点击确认删除');
          resetTimer = setTimeout(resetConfirm, 3000);
          return;
        }
        resetConfirm();
        hiddenKeys.add(key);
        saveHidden();
        sync();
      });
      bar.appendChild(btn);
    }

    function sync() {
      if (destroyed) return;

      var rows = doc.querySelectorAll('[data-native-chat-row-key]');
      for (var r = 0; r < rows.length; r++) {
        var row = rows[r];
        var rk = row.getAttribute('data-native-chat-row-key') || '';
        if (rk && hiddenKeys.has(rk)) {
          if (row.getAttribute(HIDDEN_ATTR) !== '1') row.setAttribute(HIDDEN_ATTR, '1');
        } else if (row.hasAttribute(HIDDEN_ATTR)) {
          row.removeAttribute(HIDDEN_ATTR);
        }
      }

      var msgs = doc.querySelectorAll('[data-native-chat-message-author]');
      for (var i = 0; i < msgs.length; i++) {
        var msg = msgs[i];
        var rowEl = msg.closest('[data-native-chat-row-key]');
        var key = rowKey(rowEl, msg);
        if (!key) continue;
        if (!rowEl) {
          if (hiddenKeys.has(key)) msg.setAttribute(HIDDEN_ATTR, '1');
          else if (msg.hasAttribute(HIDDEN_ATTR)) msg.removeAttribute(HIDDEN_ATTR);
        }
        if (hiddenKeys.has(key)) continue;

        var author = msg.getAttribute('data-native-chat-message-author') || '';
        var bar = author === 'user'
          ? msg.querySelector(':scope > div[data-native-chat-find-skip="true"]')
          : (rowEl ? rowEl.querySelector('[data-native-chat-reply-actions]') : null);
        if (!bar) continue;
        ensureButton(bar, key, author);
      }
    }

    function scheduleSync() {
      if (destroyed || timer) return;
      timer = setTimeout(function () {
        timer = 0;
        sync();
      }, 80);
    }

    if (typeof MutationObserver === 'function') {
      observer = new MutationObserver(scheduleSync);
      observer.observe(doc.body || doc.documentElement, { childList: true, subtree: true });
    }
    sync();

    function dispose() {
      if (destroyed) return;
      destroyed = true;
      if (timer) {
        clearTimeout(timer);
        timer = 0;
      }
      if (observer) {
        observer.disconnect();
        observer = null;
      }
      var btns = doc.querySelectorAll('.' + BTN_CLASS);
      for (var i = 0; i < btns.length; i++) btns[i].remove();
      var hidden = doc.querySelectorAll('[' + HIDDEN_ATTR + ']');
      for (var j = 0; j < hidden.length; j++) hidden[j].removeAttribute(HIDDEN_ATTR);
    }

    return {
      sync: sync,
      dispose: dispose,
      getDebugState: function () {
        return {
          buttonCount: doc.querySelectorAll('.' + BTN_CLASS).length,
          hiddenCount: hiddenKeys.size,
          active: !destroyed,
        };
      },
    };
  }

  return Object.freeze({
    STORAGE_KEY: STORAGE_KEY,
    createMessageDeleteController: createMessageDeleteController,
  });
});
