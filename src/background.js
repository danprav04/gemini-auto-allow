'use strict';

const DEFAULTS = Object.freeze({
  enabled: true,
  delayMs: 250,
  strictMode: false,
  totalAllowed: 0,
  recentLogs: [],
});

const MAX_RECENT_LOGS = 8;

let writeQueue = Promise.resolve();

function formatBadgeCount(count) {
  if (!Number.isFinite(count) || count <= 0) return '';
  if (count > 999) return '999+';
  return String(Math.floor(count));
}

function updateBadge(state) {
  const enabled = state.enabled !== false;
  const totalAllowed = Number.isFinite(state.totalAllowed) ? state.totalAllowed : 0;

  if (!enabled) {
    chrome.action.setBadgeText({ text: 'OFF' });
    chrome.action.setBadgeBackgroundColor({ color: '#475569' });
    chrome.action.setTitle({ title: 'Gemini Auto Allow (Paused)' });
  } else {
    chrome.action.setBadgeText({ text: formatBadgeCount(totalAllowed) });
    chrome.action.setBadgeBackgroundColor({ color: '#15803d' });
    chrome.action.setTitle({
      title:
        totalAllowed > 0
          ? `Gemini Auto Allow (Active · ${totalAllowed} allowed)`
          : 'Gemini Auto Allow (Active)',
    });
  }

  if (typeof chrome.action.setBadgeTextColor === 'function') {
    chrome.action.setBadgeTextColor({ color: '#f8fafc' });
  }
}

function syncBadgeFromStorage() {
  chrome.storage.local.get(['enabled', 'totalAllowed'], (stored) => {
    if (chrome.runtime.lastError) return;
    updateBadge({
      enabled: typeof stored.enabled === 'boolean' ? stored.enabled : DEFAULTS.enabled,
      totalAllowed: typeof stored.totalAllowed === 'number' ? stored.totalAllowed : DEFAULTS.totalAllowed,
    });
  });
}

function ensureDefaults() {
  chrome.storage.local.get(Object.keys(DEFAULTS), (stored) => {
    if (chrome.runtime.lastError) return;
    const patch = {};
    for (const [key, fallback] of Object.entries(DEFAULTS)) {
      if (stored[key] === undefined) {
        patch[key] = fallback;
      }
    }
    if (Object.keys(patch).length > 0) {
      chrome.storage.local.set(patch, syncBadgeFromStorage);
    } else {
      syncBadgeFromStorage();
    }
  });
}

function sanitizeEntry(raw) {
  const appName = String((raw && raw.appName) || 'Gemini tool').trim().slice(0, 60) || 'Gemini tool';
  const toolName = String((raw && raw.toolName) || '').trim().slice(0, 60);
  const timestamp =
    raw && typeof raw.timestamp === 'number' && Number.isFinite(raw.timestamp)
      ? raw.timestamp
      : Date.now();
  return { appName, toolName, timestamp };
}

function recordAllowEntry(rawEntry) {
  const entry = sanitizeEntry(rawEntry);
  writeQueue = writeQueue.then(
    () =>
      new Promise((resolve) => {
        chrome.storage.local.get(['totalAllowed', 'recentLogs', 'enabled'], (stored) => {
          if (chrome.runtime.lastError) {
            resolve();
            return;
          }
          const prevCount =
            typeof stored.totalAllowed === 'number' && Number.isFinite(stored.totalAllowed)
              ? stored.totalAllowed
              : 0;
          const prevLogs = Array.isArray(stored.recentLogs) ? stored.recentLogs : [];
          const nextCount = prevCount + 1;
          const nextLogs = [entry, ...prevLogs].slice(0, MAX_RECENT_LOGS);
          chrome.storage.local.set(
            {
              totalAllowed: nextCount,
              recentLogs: nextLogs,
            },
            () => {
              updateBadge({
                enabled: typeof stored.enabled === 'boolean' ? stored.enabled : DEFAULTS.enabled,
                totalAllowed: nextCount,
              });
              resolve();
            },
          );
        });
      }),
  );
  return writeQueue;
}

chrome.runtime.onInstalled.addListener(() => {
  ensureDefaults();
});

chrome.runtime.onStartup.addListener(() => {
  syncBadgeFromStorage();
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local') return;
  if (changes.enabled || changes.totalAllowed) {
    syncBadgeFromStorage();
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message && message.type === 'RECORD_ALLOW') {
    recordAllowEntry(message.entry).then(() => sendResponse({ ok: true }));
    return true;
  }
  return false;
});
