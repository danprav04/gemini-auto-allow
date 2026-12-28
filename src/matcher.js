(function (globalScope) {
  'use strict';

  const ALLOW_LABEL_RE = /^allow(?:\s+once)?$/i;
  const EXACT_ALLOW_RE = /^allow$/i;
  const REJECT_LABEL_RE = /^(?:don['’]t\s+allow|do\s+not\s+allow|deny|decline)$/i;

  const CONFIRMATION_CONTEXT_RE =
    /(?:let\s+gemini\s+share\s+info|review\s+actions\s+and\s+info(?:\s+you\s+may\s+consider\s+sensitive)?|review\s+risks|complete\s+your\s+task|share\s+info\s+(?:to|with)|allow\s+gemini\s+to|gemini\s+wants\s+to|waiting\s+for\s+your\s+input|\btool:\s*\S)/i;

  const STRICT_CONTEXT_RE =
    /(?:let\s+gemini\s+share\s+info|review\s+actions\s+and\s+info|review\s+risks|complete\s+your\s+task|allow\s+gemini\s+to|waiting\s+for\s+your\s+input|\btool:\s*\S)/i;

  const FULL_CARD_CONTEXT_RE =
    /(?:let\s+gemini\s+share\s+info|complete\s+your\s+task|allow\s+gemini\s+to|gemini\s+wants\s+to)/i;

  const WAITING_FOR_INPUT_RE = /waiting\s+for\s+your\s+input/i;

  const IGNORED_TEXT_SELECTORS =
    'mat-icon, .mat-icon, .google-symbols, .material-icons, .material-symbols-outlined, .material-symbols-rounded, svg, [aria-hidden="true"], .mat-ripple, .mat-mdc-button-touch-target, .mat-focus-indicator';

  const FORBIDDEN_ANCESTOR_SELECTORS = [
    'user-query',
    'user-query-content',
    '.user-query-container',
    '[data-test-id*="user-query"]',
    '[data-message-author-role="user"]',
    '[contenteditable="true"]',
    'textarea',
    'pre',
    'code',
    'input',
    '[role="textbox"]',
    'nav',
    'header',
    '[data-gaa-ignore]',
  ].join(', ');

  const STOP_TAG_NAMES = new Set([
    'HTML',
    'BODY',
    'MAIN',
    'INFINITE-SCROLLER',
    'CHAT-WINDOW',
    'CHAT-HISTORY',
    'CHAT-WINDOW-CONTENT',
  ]);

  const BUTTON_SELECTOR = 'button, [role="button"], a[role="button"]';
  const MAX_ANCESTOR_DEPTH = 9;
  const MAX_CARD_TEXT_LENGTH = 4000;
  const MAX_FALLBACK_CARD_TEXT_LENGTH = 2500;
  const MAX_FALLBACK_ACTION_BUTTONS = 4;

  const METADATA_SKIP_LINE_RE =
    /^(?:let\s+gemini\s+share\s+info|review\s+actions\s+and\s+info|review\s+risks|allow(?:\s+once)?|don['’]t\s+allow|do\s+not\s+allow|deny|decline|waiting\s+for\s+your\s+input|finished\s+thinking|tool:|•|-)/i;

  function normalizeText(value) {
    return String(value || '')
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .replace(/\u00A0/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function getParentAcrossShadow(node) {
    if (!node) return null;
    if (node.parentElement) return node.parentElement;
    const parent = node.parentNode;
    if (parent && parent.nodeType === 11 && parent.host) {
      return parent.host;
    }
    return null;
  }

  function isInsideSelector(el, selector) {
    let cur = el;
    while (cur) {
      if (typeof cur.closest === 'function' && cur.closest(selector)) {
        return true;
      }
      const root = typeof cur.getRootNode === 'function' ? cur.getRootNode() : null;
      cur = root && root.nodeType === 11 && root.host ? root.host : null;
    }
    return false;
  }

  function isHiddenOrDisabled(el, view) {
    if (!el) return true;
    if (el.disabled === true) return true;
    if (typeof el.hasAttribute === 'function') {
      if (el.hasAttribute('disabled') || el.hasAttribute('hidden') || el.hasAttribute('inert')) {
        return true;
      }
    }
    if (typeof el.getAttribute === 'function') {
      if (el.getAttribute('aria-disabled') === 'true' || el.getAttribute('aria-hidden') === 'true') {
        return true;
      }
    }
    if (el.classList) {
      if (
        el.classList.contains('mat-mdc-button-disabled') ||
        el.classList.contains('mat-button-disabled')
      ) {
        return true;
      }
    }
    if (isInsideSelector(el, '[hidden], [inert], [aria-hidden="true"]')) {
      return true;
    }

    const win = view || (typeof globalScope.getComputedStyle === 'function' ? globalScope : null);
    if (win && typeof win.getComputedStyle === 'function') {
      try {
        const style = win.getComputedStyle(el);
        if (
          style &&
          (style.display === 'none' ||
            style.visibility === 'hidden' ||
            style.visibility === 'collapse' ||
            style.pointerEvents === 'none' ||
            style.opacity === '0')
        ) {
          return true;
        }
      } catch {
        // Ignore style lookup errors in non-standard DOM nodes
      }
    }

    if (typeof el.getBoundingClientRect === 'function') {
      const rect = el.getBoundingClientRect();
      if (rect && (rect.width <= 0 || rect.height <= 0)) {
        return true;
      }
    }

    return false;
  }

  function extractVisibleTextWithoutNoise(node) {
    if (!node) return '';
    if (node.nodeType === 3) {
      return node.nodeValue || '';
    }
    if (node.nodeType !== 1) return '';
    if (typeof node.matches === 'function' && node.matches(IGNORED_TEXT_SELECTORS)) {
      return '';
    }
    if (typeof node.getAttribute === 'function' && node.getAttribute('aria-hidden') === 'true') {
      return '';
    }
    let out = '';
    const children = node.childNodes || [];
    for (let i = 0; i < children.length; i++) {
      out += extractVisibleTextWithoutNoise(children[i]);
    }
    return out;
  }

  function getButtonLabel(el) {
    if (!el) return '';
    const visible = normalizeText(extractVisibleTextWithoutNoise(el));
    if (visible) return visible;
    const raw = normalizeText(el.textContent || '');
    if (raw) return raw;
    if (typeof el.getAttribute === 'function') {
      return normalizeText(el.getAttribute('aria-label') || '');
    }
    return '';
  }

  function isAllowButtonLabel(label) {
    return ALLOW_LABEL_RE.test(normalizeText(label));
  }

  function isExactAllowLabel(label) {
    return EXACT_ALLOW_RE.test(normalizeText(label));
  }

  function isRejectButtonLabel(label) {
    return REJECT_LABEL_RE.test(normalizeText(label));
  }

  function collectElementsDeep(root, selector, out, visited) {
    const results = out || [];
    const seen = visited || new Set();
    if (!root || seen.has(root)) return results;
    seen.add(root);

    if (typeof root.querySelectorAll === 'function') {
      const matched = root.querySelectorAll(selector);
      for (let i = 0; i < matched.length; i++) {
        results.push(matched[i]);
      }
      const all = root.querySelectorAll('*');
      for (let i = 0; i < all.length; i++) {
        const el = all[i];
        if (el.shadowRoot && !seen.has(el.shadowRoot)) {
          collectElementsDeep(el.shadowRoot, selector, results, seen);
        }
      }
    }
    return results;
  }

  function collectOpenShadowRoots(root, out, visited) {
    const results = out || [];
    const seen = visited || new Set();
    if (!root || seen.has(root)) return results;
    seen.add(root);
    if (typeof root.querySelectorAll === 'function') {
      const all = root.querySelectorAll('*');
      for (let i = 0; i < all.length; i++) {
        const el = all[i];
        if (el.shadowRoot && !seen.has(el.shadowRoot)) {
          results.push(el.shadowRoot);
          collectOpenShadowRoots(el.shadowRoot, results, seen);
        }
      }
    }
    return results;
  }

  function getInteractiveButtons(container, view) {
    const raw = collectElementsDeep(container, BUTTON_SELECTOR);
    const active = [];
    for (let i = 0; i < raw.length; i++) {
      const btn = raw[i];
      if (!isHiddenOrDisabled(btn, view)) {
        active.push(btn);
      }
    }
    return active;
  }

  function countRejectButtons(buttons) {
    let count = 0;
    for (let i = 0; i < buttons.length; i++) {
      if (isRejectButtonLabel(getButtonLabel(buttons[i]))) {
        count++;
      }
    }
    return count;
  }

  function isStopBoundary(el) {
    if (!el) return true;
    const tag = String(el.tagName || '').toUpperCase();
    if (STOP_TAG_NAMES.has(tag)) return true;
    if (typeof el.matches === 'function') {
      if (el.matches('model-response, .conversation-container, [data-test-id="chat-history"]')) {
        // Still allow inspecting inside model-response itself if needed; stop ABOVE it.
        return false;
      }
    }
    return false;
  }

  function getRawTextLength(el) {
    return normalizeText(el ? el.textContent || '' : '').length;
  }

  function hasSiblingWaitingText(cardEl) {
    const parent = getParentAcrossShadow(cardEl);
    if (!parent) return false;
    const parentText = normalizeText(parent.textContent || '');
    if (parentText.length > MAX_CARD_TEXT_LENGTH) return false;
    return WAITING_FOR_INPUT_RE.test(parentText);
  }

  function getCardReadableText(cardEl) {
    if (!cardEl) return '';
    if (typeof cardEl.innerText === 'string' && cardEl.innerText.trim().length > 0) {
      return cardEl.innerText.replace(/\u00A0/g, ' ');
    }
    return String(cardEl.textContent || '').replace(/\u00A0/g, ' ');
  }

  function extractCardMetadata(cardEl, matchedBy) {
    const rawText = getCardReadableText(cardEl);
    const lines = rawText
      .split(/\r?\n/)
      .map((line) => normalizeText(line))
      .filter(Boolean);

    let toolName = '';
    const toolMatch = /\bTool:\s*([^\r\n•]{1,80})/i.exec(rawText);
    if (toolMatch && toolMatch[1]) {
      toolName = normalizeText(toolMatch[1]).replace(/\s+(?:FileId|ParentId|Id|Path|Url):.*$/i, '').slice(0, 60);
    }

    let appName = '';
    // Prefer heading-like elements inside the card first.
    if (cardEl && typeof cardEl.querySelectorAll === 'function') {
      const headings = cardEl.querySelectorAll('h1, h2, h3, h4, [role="heading"]');
      for (let i = 0; i < headings.length; i++) {
        const t = normalizeText(headings[i].textContent || '');
        if (t && t.length <= 50 && !METADATA_SKIP_LINE_RE.test(t)) {
          appName = t;
          break;
        }
      }
    }
    if (!appName) {
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (line.length >= 2 && line.length <= 50 && !METADATA_SKIP_LINE_RE.test(line)) {
          appName = line;
          break;
        }
      }
    }
    if (!appName) {
      const prefixMatch = /^(.{2,48}?)\s+Let\s+Gemini\s+share\s+info/i.exec(normalizeText(rawText));
      if (prefixMatch && prefixMatch[1]) {
        appName = normalizeText(prefixMatch[1]);
      }
    }
    if (!appName) appName = 'Gemini tool';

    const compactText = normalizeText(rawText).slice(0, 220);
    const fingerprint = `${appName}|${toolName}|${compactText}`;

    return {
      appName,
      toolName,
      matchedBy,
      fingerprint,
    };
  }

  function evaluateAllowCandidate(allowBtn, options, view) {
    const strictMode = Boolean(options && options.strictMode);
    if (!allowBtn) return null;
    if (isHiddenOrDisabled(allowBtn, view)) return null;
    if (isInsideSelector(allowBtn, FORBIDDEN_ANCESTOR_SELECTORS)) return null;

    const label = getButtonLabel(allowBtn);
    if (!isAllowButtonLabel(label)) return null;

    let actionContainer = null;
    let actionButtons = null;
    let cur = getParentAcrossShadow(allowBtn);
    let depth = 0;

    // Step 1: find the nearest ancestor containing both this Allow button and a reject sibling button.
    while (cur && depth < MAX_ANCESTOR_DEPTH) {
      if (isStopBoundary(cur)) break;
      const textLen = getRawTextLength(cur);
      if (textLen > MAX_CARD_TEXT_LENGTH) break;

      const btns = getInteractiveButtons(cur, view);
      const rejectCount = countRejectButtons(btns);
      if (rejectCount === 1) {
        actionContainer = cur;
        actionButtons = btns;
        break;
      }
      if (rejectCount > 1) {
        // Walked too far up and captured multiple cards.
        return null;
      }

      cur = getParentAcrossShadow(cur);
      depth++;
    }

    if (!actionContainer) return null;

    // Step 2: expand up to the card root (without merging multiple cards) to capture prompt text and metadata.
    let cardEl = actionContainer;
    let probe = actionContainer;
    let probeDepth = depth;
    while (probe && probeDepth < MAX_ANCESTOR_DEPTH) {
      const textLen = getRawTextLength(probe);
      if (textLen > MAX_CARD_TEXT_LENGTH) break;

      const btns = getInteractiveButtons(probe, view);
      if (countRejectButtons(btns) !== 1) break;

      cardEl = probe;
      const text = normalizeText(getCardReadableText(probe));
      if (FULL_CARD_CONTEXT_RE.test(text)) {
        break;
      }
      if (isStopBoundary(probe)) break;

      const tag = String(probe.tagName || '').toUpperCase();
      if (tag === 'MODEL-RESPONSE') break;

      probe = getParentAcrossShadow(probe);
      probeDepth++;
    }

    const cardText = normalizeText(getCardReadableText(cardEl));
    const waitingNearby = hasSiblingWaitingText(cardEl);
    const hasStrictContext = STRICT_CONTEXT_RE.test(cardText) || waitingNearby;
    const hasContext = CONFIRMATION_CONTEXT_RE.test(cardText) || waitingNearby;

    let matchedBy = null;
    if (hasStrictContext) {
      matchedBy = 'gemini-confirmation';
    } else if (!strictMode && hasContext) {
      matchedBy = 'confirmation-context';
    } else if (
      !strictMode &&
      actionButtons &&
      actionButtons.length >= 2 &&
      actionButtons.length <= MAX_FALLBACK_ACTION_BUTTONS &&
      cardText.length >= 8 &&
      cardText.length <= MAX_FALLBACK_CARD_TEXT_LENGTH
    ) {
      matchedBy = 'paired-allow-reject';
    }

    if (!matchedBy) return null;

    const metadata = extractCardMetadata(cardEl, matchedBy);
    return {
      button: allowBtn,
      card: cardEl,
      actionContainer,
      label,
      isExactAllow: isExactAllowLabel(label),
      ...metadata,
    };
  }

  function findPermissionPrompts(root, options, view) {
    const scopeRoot = root || (typeof document !== 'undefined' ? document : null);
    if (!scopeRoot) return [];

    const allButtons = collectElementsDeep(scopeRoot, BUTTON_SELECTOR);
    const byCard = new Map();

    for (let i = 0; i < allButtons.length; i++) {
      const btn = allButtons[i];
      const match = evaluateAllowCandidate(btn, options, view);
      if (!match) continue;

      const existing = byCard.get(match.card);
      if (!existing) {
        byCard.set(match.card, match);
      } else if (!existing.isExactAllow && match.isExactAllow) {
        // Prefer exact "Allow" over "Allow once" if both appear on the same card.
        byCard.set(match.card, match);
      }
    }

    return Array.from(byCard.values());
  }

  const api = Object.freeze({
    ALLOW_LABEL_RE,
    REJECT_LABEL_RE,
    CONFIRMATION_CONTEXT_RE,
    STRICT_CONTEXT_RE,
    normalizeText,
    getButtonLabel,
    isAllowButtonLabel,
    isRejectButtonLabel,
    isInsideSelector,
    isHiddenOrDisabled,
    collectElementsDeep,
    collectOpenShadowRoots,
    extractCardMetadata,
    evaluateAllowCandidate,
    findPermissionPrompts,
  });

  globalScope.__GAA_MATCHER = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(globalThis);
