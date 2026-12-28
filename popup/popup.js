(function () {
  'use strict';

  const DEFAULTS = Object.freeze({
    enabled: true,
    delayMs: 250,
    strictMode: false,
    totalAllowed: 0,
    recentLogs: [],
  });

  const versionBadge = document.getElementById('version-badge');
  const statusPill = document.getElementById('status-pill');
  const saveStatus = document.getElementById('save-status');
  const toggleEnabled = document.getElementById('toggle-enabled');
  const toggleStrict = document.getElementById('toggle-strict');
  const delayButtons = Array.from(document.querySelectorAll('.delay-btn'));
  const totalCountEl = document.getElementById('total-count');
  const logListEl = document.getElementById('log-list');
  const emptyStateEl = document.getElementById('empty-state');
  const clearLogsBtn = document.getElementById('clear-logs-btn');

  let statusTimer = null;

  function flashSaved(text) {
    saveStatus.textContent = text || 'Saved';
    if (statusTimer !== null) clearTimeout(statusTimer);
    statusTimer = setTimeout(() => {
      saveStatus.textContent = 'Saved locally';
      statusTimer = null;
    }, 1200);
  }

  function formatTime(timestamp) {
    if (!Number.isFinite(timestamp)) return '';
    try {
      return new Date(timestamp).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    } catch {
      return '';
    }
  }

  function renderStatus(enabled) {
    statusPill.textContent = enabled ? 'Active' : 'Paused';
    statusPill.classList.toggle('is-on', enabled);
    statusPill.classList.toggle('is-off', !enabled);
  }

  function renderDelay(delayMs) {
    for (const btn of delayButtons) {
      const value = Number(btn.dataset.delay);
      const active = value === delayMs;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
  }

  function renderLogs(totalAllowed, recentLogs) {
    const count = Number.isFinite(totalAllowed) ? totalAllowed : 0;
    const logs = Array.isArray(recentLogs) ? recentLogs : [];

    totalCountEl.textContent = String(count);
    clearLogsBtn.disabled = count === 0 && logs.length === 0;

    logListEl.textContent = '';
    if (logs.length === 0) {
      logListEl.classList.add('hidden');
      emptyStateEl.classList.remove('hidden');
      return;
    }

    logListEl.classList.remove('hidden');
    emptyStateEl.classList.add('hidden');

    for (const item of logs) {
      const li = document.createElement('li');
      li.className = 'log-item';

      const main = document.createElement('div');
      main.className = 'log-main';

      const app = document.createElement('span');
      app.className = 'log-app';
      app.textContent = String((item && item.appName) || 'Gemini tool');
      main.appendChild(app);

      if (item && item.toolName) {
        const tool = document.createElement('span');
        tool.className = 'log-tool';
        tool.textContent = `Tool: ${String(item.toolName)}`;
        main.appendChild(tool);
      }

      const time = document.createElement('span');
      time.className = 'log-time';
      time.textContent = formatTime(item && item.timestamp);

      li.appendChild(main);
      li.appendChild(time);
      logListEl.appendChild(li);
    }
  }

  function renderAll(stored) {
    const enabled = typeof stored.enabled === 'boolean' ? stored.enabled : DEFAULTS.enabled;
    const delayMs = typeof stored.delayMs === 'number' ? stored.delayMs : DEFAULTS.delayMs;
    const strictMode =
      typeof stored.strictMode === 'boolean' ? stored.strictMode : DEFAULTS.strictMode;
    const totalAllowed =
      typeof stored.totalAllowed === 'number' ? stored.totalAllowed : DEFAULTS.totalAllowed;
    const recentLogs = Array.isArray(stored.recentLogs) ? stored.recentLogs : DEFAULTS.recentLogs;

    toggleEnabled.checked = enabled;
    toggleStrict.checked = strictMode;
    renderStatus(enabled);
    renderDelay(delayMs);
    renderLogs(totalAllowed, recentLogs);
  }

  function init() {
    const manifest = chrome.runtime.getManifest();
    versionBadge.textContent = `v${manifest.version}`;

    chrome.storage.local.get(Object.keys(DEFAULTS), (stored) => {
      if (chrome.runtime.lastError) {
        renderAll(DEFAULTS);
        return;
      }
      renderAll(stored);
    });

    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'local') return;
      chrome.storage.local.get(Object.keys(DEFAULTS), (stored) => {
        if (!chrome.runtime.lastError) {
          renderAll(stored);
        }
      });
    });

    toggleEnabled.addEventListener('change', () => {
      const enabled = toggleEnabled.checked;
      renderStatus(enabled);
      chrome.storage.local.set({ enabled }, () => flashSaved(enabled ? 'Enabled' : 'Paused'));
    });

    toggleStrict.addEventListener('change', () => {
      const strictMode = toggleStrict.checked;
      chrome.storage.local.set({ strictMode }, () => flashSaved('Updated'));
    });

    for (const btn of delayButtons) {
      btn.addEventListener('click', () => {
        const delayMs = Number(btn.dataset.delay);
        if (!Number.isFinite(delayMs)) return;
        renderDelay(delayMs);
        chrome.storage.local.set({ delayMs }, () => flashSaved('Updated'));
      });
    }

    clearLogsBtn.addEventListener('click', () => {
      chrome.storage.local.set({ totalAllowed: 0, recentLogs: [] }, () => flashSaved('Cleared'));
    });
  }

  init();
})();
