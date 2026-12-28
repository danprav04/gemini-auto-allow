(function () {
  'use strict';

  const matcher = globalThis.__GAA_MATCHER;
  if (!matcher) return;

  const DEFAULTS = Object.freeze({
    enabled: true,
    delayMs: 250,
    strictMode: false,
  });

  const DEBOUNCE_MS = 120;
  const MAX_WAIT_MS = 400;
  const SAME_PROMPT_COOLDOWN_MS = 5000;

  let settings = { ...DEFAULTS };
  let debounceTimer = null;
  let maxWaitTimer = null;
  let started = false;

  const pendingTimersByButton = new WeakMap();
  const pendingButtons = new Set();
  const clickedButtons = new WeakSet();
  const clickedCards = new WeakMap(); // cardEl -> { fingerprint, at }
  const observedRoots = new WeakSet();

  const observer = new MutationObserver(() => {
    scheduleScan();
  });

  function clearPendingTimers() {
    for (const btn of pendingButtons) {
      const timerId = pendingTimersByButton.get(btn);
      if (timerId !== undefined) {
        clearTimeout(timerId);
        pendingTimersByButton.delete(btn);
      }
    }
    pendingButtons.clear();
  }

  function clearScanTimers() {
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (maxWaitTimer !== null) {
      clearTimeout(maxWaitTimer);
      maxWaitTimer = null;
    }
  }

  function observeRoot(root) {
    if (!root || observedRoots.has(root)) return;
    observedRoots.add(root);
    try {
      observer.observe(root, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['disabled', 'aria-disabled', 'hidden', 'inert', 'class', 'style'],
      });
    } catch {
      // Ignore unobservable roots
    }
  }

  function attachShadowObservers() {
    if (!document.documentElement) return;
    const shadowRoots = matcher.collectOpenShadowRoots(document.documentElement);
    for (let i = 0; i < shadowRoots.length; i++) {
      observeRoot(shadowRoots[i]);
    }
  }

  function reportAllowed(match) {
    const entry = {
      appName: match.appName,
      toolName: match.toolName,
      matchedBy: match.matchedBy,
      timestamp: Date.now(),
    };
    try {
      chrome.runtime.sendMessage({ type: 'RECORD_ALLOW', entry }, () => {
        // Ignore transient messaging errors if the service worker is restarting or context invalidated
        void chrome.runtime.lastError;
      });
    } catch {
      // Extension context may have been reloaded
    }
  }

  function wasCardRecentlyClicked(card, fingerprint, now) {
    const prev = clickedCards.get(card);
    if (!prev) return false;
    return prev.fingerprint === fingerprint && now - prev.at < SAME_PROMPT_COOLDOWN_MS;
  }

  function scheduleClick(match) {
    const { button, card, fingerprint } = match;
    if (clickedButtons.has(button) || pendingButtons.has(button)) return;
    if (wasCardRecentlyClicked(card, fingerprint, Date.now())) return;

    const delay = Number.isFinite(settings.delayMs) && settings.delayMs >= 0 ? settings.delayMs : DEFAULTS.delayMs;

    const executeClick = () => {
      pendingButtons.delete(button);
      pendingTimersByButton.delete(button);

      if (!settings.enabled) return;
      if (!button.isConnected) return;
      if (clickedButtons.has(button)) return;
      if (matcher.isHiddenOrDisabled(button)) return;

      // Re-validate immediately before clicking in case DOM changed during the delay window.
      const recheck = matcher.evaluateAllowCandidate(button, { strictMode: settings.strictMode });
      if (!recheck) return;
      if (wasCardRecentlyClicked(recheck.card, recheck.fingerprint, Date.now())) return;

      clickedButtons.add(button);
      clickedCards.set(recheck.card, {
        fingerprint: recheck.fingerprint,
        at: Date.now(),
      });

      try {
        button.click();
        reportAllowed(recheck);
      } catch {
        // Leave clicked marker in place to avoid looping on throwing click handlers
      }
    };

    if (delay === 0) {
      executeClick();
      return;
    }

    pendingButtons.add(button);
    const timerId = setTimeout(executeClick, delay);
    pendingTimersByButton.set(button, timerId);
  }

  function runScan() {
    clearScanTimers();
    if (!settings.enabled) return;
    if (!document.documentElement) return;

    attachShadowObservers();
    const matches = matcher.findPermissionPrompts(document, {
      strictMode: settings.strictMode,
    });
    for (let i = 0; i < matches.length; i++) {
      scheduleClick(matches[i]);
    }
  }

  function scheduleScan() {
    if (!settings.enabled) return;
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
    }
    debounceTimer = setTimeout(runScan, DEBOUNCE_MS);
    if (maxWaitTimer === null) {
      maxWaitTimer = setTimeout(runScan, MAX_WAIT_MS);
    }
  }

  function applySettings(next) {
    settings = {
      enabled: typeof next.enabled === 'boolean' ? next.enabled : DEFAULTS.enabled,
      delayMs:
        typeof next.delayMs === 'number' && Number.isFinite(next.delayMs) && next.delayMs >= 0
          ? Math.min(next.delayMs, 10000)
          : DEFAULTS.delayMs,
      strictMode: typeof next.strictMode === 'boolean' ? next.strictMode : DEFAULTS.strictMode,
    };

    if (!settings.enabled) {
      clearPendingTimers();
      clearScanTimers();
    } else if (started) {
      runScan();
    }
  }

  function start() {
    if (started) return;
    started = true;

    observeRoot(document.documentElement);
    attachShadowObservers();

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && settings.enabled) {
        scheduleScan();
      }
    });

    window.addEventListener('pagehide', () => {
      clearPendingTimers();
      clearScanTimers();
    });

    try {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== 'local') return;
        if (!changes.enabled && !changes.delayMs && !changes.strictMode) return;
        applySettings({
          enabled: changes.enabled ? changes.enabled.newValue : settings.enabled,
          delayMs: changes.delayMs ? changes.delayMs.newValue : settings.delayMs,
          strictMode: changes.strictMode ? changes.strictMode.newValue : settings.strictMode,
        });
      });

      chrome.storage.local.get(['enabled', 'delayMs', 'strictMode'], (stored) => {
        if (chrome.runtime.lastError) {
          applySettings(DEFAULTS);
          return;
        }
        applySettings({
          enabled: stored.enabled,
          delayMs: stored.delayMs,
          strictMode: stored.strictMode,
        });
      });
    } catch {
      applySettings(DEFAULTS);
    }
  }

  start();
})();
