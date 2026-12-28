import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const matcher = require('../src/matcher.js');

/**
 * Minimal DOM implementation for testing src/matcher.js without external dependencies.
 */
class MockNode {
  constructor(nodeType) {
    this.nodeType = nodeType;
    this.parentNode = null;
    this.parentElement = null;
    this.childNodes = [];
  }
}

class MockText extends MockNode {
  constructor(value) {
    super(3);
    this.nodeValue = value;
  }
  get textContent() {
    return this.nodeValue;
  }
}

function matchesSimpleSelector(el, rawSelector) {
  const parts = rawSelector.split(',').map((s) => s.trim()).filter(Boolean);
  for (const sel of parts) {
    if (matchSingle(el, sel)) return true;
  }
  return false;
}

function matchSingle(el, sel) {
  if (!el || el.nodeType !== 1) return false;
  let rest = sel;

  // Tag name prefix
  const tagMatch = /^([a-zA-Z0-9-]+)/.exec(rest);
  if (tagMatch) {
    if (el.tagName.toLowerCase() !== tagMatch[1].toLowerCase()) return false;
    rest = rest.slice(tagMatch[1].length);
  }

  // Class selectors
  const classRe = /\.([a-zA-Z0-9_-]+)/g;
  let cm;
  while ((cm = classRe.exec(rest)) !== null) {
    if (!el.classList.contains(cm[1])) return false;
  }

  // Attribute selectors
  const attrRe = /\[([^\]=*]+)(?:(\*)?="([^"]*)")?\]/g;
  let am;
  while ((am = attrRe.exec(rest)) !== null) {
    const [, name, op, val] = am;
    const attrVal = el.getAttribute(name);
    if (op === undefined && val === undefined) {
      if (attrVal === null) return false;
    } else if (op === '*') {
      if (attrVal === null || !attrVal.includes(val)) return false;
    } else if (attrVal !== val) {
      return false;
    }
  }

  return true;
}

class MockElement extends MockNode {
  constructor(tagName, attrs = {}, children = []) {
    super(1);
    this.tagName = tagName.toUpperCase();
    this.attrs = new Map();
    this.classes = new Set();
    this.disabled = false;
    this.shadowRoot = null;
    this.rect = { width: 80, height: 36 };
    this.styleMap = {
      display: 'block',
      visibility: 'visible',
      pointerEvents: 'auto',
      opacity: '1',
    };
    this.classList = {
      contains: (c) => this.classes.has(c),
    };

    for (const [k, v] of Object.entries(attrs)) {
      if (v === false || v === undefined || v === null) continue;
      if (k === 'class') {
        String(v)
          .split(/\s+/)
          .filter(Boolean)
          .forEach((c) => this.classes.add(c));
      } else if (k === 'disabled') {
        this.disabled = true;
        this.attrs.set('disabled', '');
      } else if (k === 'rect') {
        this.rect = v;
      } else if (k === 'style') {
        Object.assign(this.styleMap, v);
      } else if (k === 'innerText') {
        this._innerText = v;
      } else {
        this.attrs.set(k, String(v));
      }
    }

    for (const child of children) {
      this.appendChild(child);
    }
  }

  appendChild(child) {
    const node = typeof child === 'string' ? new MockText(child) : child;
    node.parentNode = this;
    node.parentElement = this;
    this.childNodes.push(node);
    return node;
  }

  attachShadow(root) {
    root.nodeType = 11;
    root.host = this;
    this.shadowRoot = root;
    return root;
  }

  getAttribute(name) {
    return this.attrs.has(name) ? this.attrs.get(name) : null;
  }

  hasAttribute(name) {
    return this.attrs.has(name);
  }

  matches(selector) {
    return matchesSimpleSelector(this, selector);
  }

  closest(selector) {
    let cur = this;
    while (cur && cur.nodeType === 1) {
      if (cur.matches(selector)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  getRootNode() {
    let cur = this;
    while (cur.parentNode) cur = cur.parentNode;
    return cur;
  }

  getBoundingClientRect() {
    return this.rect;
  }

  querySelectorAll(selector) {
    const out = [];
    const walk = (node) => {
      for (const child of node.childNodes) {
        if (child.nodeType === 1) {
          if (child.matches(selector)) out.push(child);
          walk(child);
        }
      }
    };
    walk(this);
    return out;
  }

  get textContent() {
    return this.childNodes.map((c) => c.textContent).join('');
  }

  get innerText() {
    if (this._innerText !== undefined) return this._innerText;
    return this.childNodes.map((c) => (c.nodeType === 1 ? c.innerText : c.nodeValue)).join('\n');
  }
}

class MockShadowRoot {
  constructor(children = []) {
    this.nodeType = 11;
    this.host = null;
    this.childNodes = [];
    for (const child of children) {
      const node = typeof child === 'string' ? new MockText(child) : child;
      node.parentNode = this;
      node.parentElement = null;
      this.childNodes.push(node);
    }
  }
  querySelectorAll(selector) {
    const out = [];
    const walk = (node) => {
      for (const child of node.childNodes) {
        if (child.nodeType === 1) {
          if (child.matches(selector)) out.push(child);
          walk(child);
        }
      }
    };
    walk(this);
    return out;
  }
}

const el = (tag, attrs, children) => new MockElement(tag, attrs, children);
const mockView = {
  getComputedStyle: (node) => node.styleMap,
};

function makeShareInfoCard({
  appName = 'Google Drive',
  heading = 'Let Gemini share info to complete your task?',
  tool = 'Update file',
  rejectLabel = "Don't allow",
  allowLabel = 'Allow',
  extraAllowBtn = null,
  includeWaitingSibling = true,
  allowChildren = null,
  buttonAttrs = {},
} = {}) {
  const allowBtn = el(
    'button',
    { ...buttonAttrs },
    allowChildren || [el('span', { class: 'mat-mdc-button-label' }, [allowLabel])],
  );
  const rejectBtn = el('button', {}, [el('span', {}, [rejectLabel])]);
  const actionChildren = extraAllowBtn ? [rejectBtn, extraAllowBtn, allowBtn] : [rejectBtn, allowBtn];

  const card = el('div', { class: 'confirmation-card' }, [
    el('div', { class: 'card-header' }, [el('span', {}, [appName])]),
    el('div', { class: 'card-title' }, [heading]),
    el('ul', { class: 'tool-details' }, [
      el('li', {}, [`Tool: ${tool}`]),
      el('li', {}, ['FileId: 1ztq2-example']),
    ]),
    el('div', { class: 'card-footer' }, [
      el('span', {}, ['Review actions and info you may consider sensitive. Review risks']),
      el('div', { class: 'actions' }, actionChildren),
    ]),
  ]);

  const wrapperChildren = [card];
  if (includeWaitingSibling) {
    wrapperChildren.push(el('div', { class: 'status-row' }, ['Waiting for your input']));
  }
  const wrapper = el('div', { class: 'response-block' }, wrapperChildren);
  return { wrapper, card, allowBtn, rejectBtn };
}

test('matches exact Google Drive share-info screenshot card and ignores user bubble', () => {
  const userQuery = el('user-query', {}, [
    el('div', { class: 'user-bubble' }, ['Allow']),
    el('button', {}, ['Allow']), // even a button inside user-query must be ignored
  ]);
  const { wrapper, card, allowBtn } = makeShareInfoCard();
  const root = el('body', {}, [userQuery, el('model-response', {}, [wrapper])]);

  const matches = matcher.findPermissionPrompts(root, { strictMode: true }, mockView);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].button, allowBtn);
  assert.equal(matches[0].card, card);
  assert.equal(matches[0].appName, 'Google Drive');
  assert.equal(matches[0].toolName, 'Update file');
  assert.equal(matches[0].matchedBy, 'gemini-confirmation');
});

test('matches any connector app and curly apostrophe reject label', () => {
  const { wrapper, allowBtn } = makeShareInfoCard({
    appName: 'Gmail',
    tool: 'Send email',
    rejectLabel: 'Don’t allow',
  });
  const root = el('body', {}, [el('model-response', {}, [wrapper])]);

  const matches = matcher.findPermissionPrompts(root, { strictMode: false }, mockView);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].button, allowBtn);
  assert.equal(matches[0].appName, 'Gmail');
  assert.equal(matches[0].toolName, 'Send email');
});

test('ignores mat-icon ligature and aria-hidden noise inside Allow button', () => {
  const { wrapper, allowBtn } = makeShareInfoCard({
    allowChildren: [
      el('mat-icon', { 'aria-hidden': 'true' }, ['check_circle']),
      el('span', { class: 'mdc-button__label' }, [' Allow ']),
      el('span', { class: 'mat-ripple', 'aria-hidden': 'true' }, ['ripple']),
    ],
  });
  const root = el('body', {}, [wrapper]);

  const matches = matcher.findPermissionPrompts(root, { strictMode: true }, mockView);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].button, allowBtn);
  assert.equal(matches[0].label, 'Allow');
});

test('prefers exact Allow over Allow once when both exist in the same card', () => {
  const allowOnceBtn = el('button', {}, ['Allow once']);
  const { wrapper, allowBtn } = makeShareInfoCard({ extraAllowBtn: allowOnceBtn });
  const root = el('body', {}, [wrapper]);

  const matches = matcher.findPermissionPrompts(root, { strictMode: false }, mockView);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].button, allowBtn);
});

test('matches compact paired Allow/Dont allow card in Smart mode but skips in Strict mode', () => {
  const allowBtn = el('button', {}, ['Allow']);
  const card = el('div', { class: 'custom-card' }, [
    el('div', {}, ['Calendar']),
    el('div', {}, ['Create an event?']),
    el('div', { class: 'actions' }, [el('button', {}, ["Don't allow"]), allowBtn]),
  ]);
  const root = el('body', {}, [card]);

  const smartMatches = matcher.findPermissionPrompts(root, { strictMode: false }, mockView);
  assert.equal(smartMatches.length, 1);
  assert.equal(smartMatches[0].button, allowBtn);
  assert.equal(smartMatches[0].matchedBy, 'paired-allow-reject');

  const strictMatches = matcher.findPermissionPrompts(root, { strictMode: true }, mockView);
  assert.equal(strictMatches.length, 0);
});

test('matches two separate cards independently without merging', () => {
  const first = makeShareInfoCard({ appName: 'Google Drive', tool: 'Update file' });
  const second = makeShareInfoCard({ appName: 'Google Calendar', tool: 'Create event' });
  const root = el('body', {}, [el('model-response', {}, [first.wrapper, second.wrapper])]);

  const matches = matcher.findPermissionPrompts(root, { strictMode: true }, mockView);
  assert.equal(matches.length, 2);
  assert.deepEqual(
    matches.map((m) => m.appName),
    ['Google Drive', 'Google Calendar'],
  );
  assert.deepEqual(
    matches.map((m) => m.button),
    [first.allowBtn, second.allowBtn],
  );
});

test('rejects disabled, hidden, standalone, wrong-pair, and forbidden-context buttons', () => {
  const disabledCard = makeShareInfoCard({ buttonAttrs: { disabled: true } });
  const ariaDisabledCard = makeShareInfoCard({ buttonAttrs: { 'aria-disabled': 'true' } });
  const hiddenCard = makeShareInfoCard({ buttonAttrs: { style: { display: 'none' } } });
  const standalone = el('div', {}, ['Let Gemini share info', el('button', {}, ['Allow'])]);
  const wrongPair = el('div', {}, [
    'Review risks',
    el('button', {}, ['Save']),
    el('button', {}, ['Allow']),
  ]);
  const insideCode = el('pre', {}, [el('code', {}, [makeShareInfoCard().card])]);
  const insideEditor = el('div', { contenteditable: 'true' }, [makeShareInfoCard().card]);

  const root = el('body', {}, [
    disabledCard.wrapper,
    ariaDisabledCard.wrapper,
    hiddenCard.wrapper,
    standalone,
    wrongPair,
    insideCode,
    insideEditor,
  ]);

  const matches = matcher.findPermissionPrompts(root, { strictMode: false }, mockView);
  assert.equal(matches.length, 0);
});

test('detects confirmation card inside an open ShadowRoot', () => {
  const { wrapper, allowBtn } = makeShareInfoCard({
    appName: 'Google Docs',
    tool: 'Edit document',
  });
  const host = el('gemini-tool-consent', {});
  host.attachShadow(new MockShadowRoot([wrapper]));
  const root = el('body', {}, [el('model-response', {}, [host])]);

  const matches = matcher.findPermissionPrompts(root, { strictMode: true }, mockView);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].button, allowBtn);
  assert.equal(matches[0].appName, 'Google Docs');
  assert.equal(matches[0].toolName, 'Edit document');
});

test('matches Waiting for your input sibling even when card wording changes', () => {
  const allowBtn = el('button', {}, ['Allow']);
  const card = el('div', { class: 'card' }, [
    el('div', {}, ['Sheets']),
    el('div', {}, ['Proceed with update?']),
    el('div', { class: 'actions' }, [el('button', {}, ["Don't allow"]), allowBtn]),
  ]);
  const wrapper = el('div', {}, [card, el('div', {}, ['Waiting for your input'])]);
  const root = el('body', {}, [wrapper]);

  const matches = matcher.findPermissionPrompts(root, { strictMode: true }, mockView);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].button, allowBtn);
  assert.equal(matches[0].matchedBy, 'gemini-confirmation');
});
