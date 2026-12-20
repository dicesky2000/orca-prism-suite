/*
 * Orca Prism Suite — Turn Completion Desktop Notification
 * Watches native chat `data-native-chat-working` transitions and dispatches a
 * Windows/macOS native notification through Orca's notification service when
 * an agent reply finishes. Licensed under GPL-3.0-only (see LICENSE and NOTICE).
 */
(function (root, factory) {
  'use strict';
  var api = factory(root);
  if (typeof module === 'object' && module && typeof module.exports === 'object') {
    module.exports = api;
  }
  if (root && typeof root === 'object') {
    root.__orcaPrismTurnNotify = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this, function (G) {
  'use strict';

  function createTurnNotifyController(opts) {
    opts = opts || {};
    var doc = opts.doc || document;
    var win = opts.win || window;
    var destroyed = false;
    var rootStates = new WeakMap();
    var observer = null;
    var timer = 0;
    var lastNotifiedAt = 0;
    var lastResult = null;

    function readLastAssistantPreview(chatRoot) {
      var msgs = chatRoot.querySelectorAll('[data-native-chat-message-author="agent"], [data-native-chat-message-author="assistant"]');
      var last = msgs[msgs.length - 1];
      if (!last) return '';
      var text = String(last.innerText || last.textContent || '').replace(/\s+/g, ' ').trim();
      return text.slice(0, 160);
    }

    function readWorktreeLabel() {
      var card = doc.querySelector('[data-worktree-card-surface][data-worktree-card-active="primary"], [data-worktree-card-surface][data-worktree-card-active="true"]');
      var titleEl = card ? card.querySelector('[data-worktree-title-inline-rename]') : null;
      var text = titleEl ? String(titleEl.textContent || '').trim() : '';
      return text.slice(0, 80);
    }

    function notifyTurnDone(chatRoot) {
      var now = Date.now();
      if (now - lastNotifiedAt < 1500) return;
      lastNotifiedAt = now;
      var preview = readLastAssistantPreview(chatRoot);
      var worktreeLabel = readWorktreeLabel();
      var payload = {
        source: 'agent-task-complete',
        isActiveWorktree: false,
        agentState: 'done',
        agentTurnOutcome: 'success',
        agentType: '对话',
        agentLastAssistantMessage: preview || '对话已完成',
        notificationId: 'orca-prism-turn-' + now,
      };
      if (worktreeLabel) payload.worktreeLabel = worktreeLabel;
      try {
        var api = win.api && win.api.notifications;
        if (api && typeof api.dispatch === 'function') {
          var ret = api.dispatch(payload);
          if (ret && typeof ret.then === 'function') {
            ret.then(function (r) { lastResult = r || null; }, function (e) { lastResult = { error: String(e) }; });
          } else {
            lastResult = ret || null;
          }
          return;
        }
        if (typeof win.Notification === 'function' && win.Notification.permission === 'granted') {
          new win.Notification('Orca 对话已完成', { body: preview || '对话已完成' });
          lastResult = { delivered: true, fallback: 'web' };
        }
      } catch (e) {
        lastResult = { error: String(e) };
      }
    }

    function sync() {
      if (destroyed) return;
      var roots = doc.querySelectorAll('[data-native-chat-root]');
      for (var i = 0; i < roots.length; i++) {
        var rootEl = roots[i];
        var working = rootEl.getAttribute('data-native-chat-working') === 'true';
        var prev = rootStates.get(rootEl);
        if (prev === undefined) {
          rootStates.set(rootEl, working);
          continue;
        }
        if (prev === true && !working) {
          rootStates.set(rootEl, false);
          if (rootEl.isConnected) notifyTurnDone(rootEl);
        } else if (prev !== working) {
          rootStates.set(rootEl, working);
        }
      }
    }

    function scheduleSync() {
      if (destroyed || timer) return;
      timer = setTimeout(function () {
        timer = 0;
        sync();
      }, 90);
    }

    if (typeof MutationObserver === 'function') {
      observer = new MutationObserver(scheduleSync);
      observer.observe(doc.body || doc.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['data-native-chat-working'],
      });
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
    }

    return {
      sync: sync,
      dispose: dispose,
      getDebugState: function () {
        return {
          active: !destroyed,
          lastNotifiedAt: lastNotifiedAt || null,
          lastResult: lastResult,
          working: Boolean(doc.querySelector('[data-native-chat-root][data-native-chat-working="true"]')),
        };
      },
    };
  }

  return Object.freeze({
    createTurnNotifyController: createTurnNotifyController,
  });
});
