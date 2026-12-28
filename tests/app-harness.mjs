/**
 * BrewCraft headless app loader (zero external dependencies).
 *
 * Loads the real `index.html` script directly into a Node `vm` context backed
 * by a lightweight DOM parsed from `index.html`, so tests execute the actual
 * application functions without duplicating or copying any brewing formulas.
 */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

function decodeBasicEntities(str) {
  return String(str)
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function stripTags(html) {
  return decodeBasicEntities(String(html).replace(/<[^>]*>/g, ''));
}

function camelFromDataAttr(attrName) {
  return attrName
    .slice(5)
    .replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
}

function dataAttrFromCamel(prop) {
  return 'data-' + String(prop).replace(/[A-Z]/g, (ch) => `-${ch.toLowerCase()}`);
}

class MockClassList {
  constructor(el) {
    this._el = el;
  }

  _tokens() {
    return String(this._el._className || '')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
  }

  _save(tokens) {
    this._el._className = tokens.join(' ');
    this._el._attrs.set('class', this._el._className);
  }

  add(...names) {
    const set = new Set(this._tokens());
    for (const name of names) {
      if (name) set.add(name);
    }
    this._save([...set]);
  }

  remove(...names) {
    const drop = new Set(names);
    this._save(this._tokens().filter((t) => !drop.has(t)));
  }

  toggle(name, force) {
    const has = this.contains(name);
    const shouldHave = force === undefined ? !has : Boolean(force);
    if (shouldHave) {
      this.add(name);
    } else {
      this.remove(name);
    }
    return shouldHave;
  }

  contains(name) {
    return this._tokens().includes(name);
  }

  replace(oldToken, newToken) {
    if (!this.contains(oldToken)) return false;
    this.remove(oldToken);
    this.add(newToken);
    return true;
  }
}

class MockElement {
  constructor(tagName, ownerDocument, attrs = {}) {
    this.nodeType = 1;
    this.tagName = String(tagName || 'DIV').toUpperCase();
    this.nodeName = this.tagName;
    this.ownerDocument = ownerDocument;
    this._attrs = new Map();
    this._className = '';
    this._textContent = '';
    this._innerHTML = '';
    this._value = '';
    this.checked = false;
    this.disabled = false;
    this.children = [];
    this.childNodes = this.children;
    this.parentNode = null;
    this.parentElement = null;
    this._listeners = new Map();
    this._styleProps = null;
    this._styleProxy = null;
    this._datasetProxy = null;
    this._classList = null;
    this.scrollLeft = 0;
    this.scrollTop = 0;
    this.scrollWidth = 360;
    this.scrollHeight = 640;
    this.clientWidth = 360;
    this.clientHeight = 640;
    this.offsetWidth = 360;
    this.offsetHeight = 44;
    if (this.tagName === 'DIALOG') {
      this._open = false;
      this.returnValue = '';
    }

    for (const [k, v] of Object.entries(attrs)) {
      this.setAttribute(k, v);
    }
  }

  get classList() {
    if (!this._classList) this._classList = new MockClassList(this);
    return this._classList;
  }

  get style() {
    if (!this._styleProxy) {
      const styleProps = (this._styleProps = new Map());
      this._styleProxy = new Proxy(
        {
          setProperty(prop, val) {
            styleProps.set(String(prop), String(val));
          },
          getPropertyValue(prop) {
            return styleProps.get(String(prop)) || '';
          },
          removeProperty(prop) {
            styleProps.delete(String(prop));
          },
        },
        {
          get(target, prop) {
            if (prop in target) return target[prop];
            return styleProps.get(String(prop)) || '';
          },
          set(target, prop, value) {
            styleProps.set(String(prop), String(value));
            return true;
          },
        }
      );
    }
    return this._styleProxy;
  }

  get dataset() {
    if (!this._datasetProxy) {
      const self = this;
      this._datasetProxy = new Proxy(
        {},
        {
          get(_, prop) {
            if (typeof prop !== 'string') return undefined;
            const attrName = dataAttrFromCamel(prop);
            return self._attrs.has(attrName) ? self._attrs.get(attrName) : undefined;
          },
          set(_, prop, value) {
            const attrName = dataAttrFromCamel(prop);
            self._attrs.set(attrName, String(value));
            return true;
          },
          has(_, prop) {
            return self._attrs.has(dataAttrFromCamel(prop));
          },
          ownKeys() {
            const keys = [];
            for (const k of self._attrs.keys()) {
              if (k.startsWith('data-')) keys.push(camelFromDataAttr(k));
            }
            return keys;
          },
          getOwnPropertyDescriptor(_, prop) {
            const attrName = dataAttrFromCamel(prop);
            if (!self._attrs.has(attrName)) return undefined;
            return {
              enumerable: true,
              configurable: true,
              value: self._attrs.get(attrName),
            };
          },
        }
      );
    }
    return this._datasetProxy;
  }

  get id() {
    return this._attrs.get('id') || '';
  }

  set id(val) {
    this.setAttribute('id', val);
  }

  get className() {
    return this._className;
  }

  set className(val) {
    this._className = String(val || '');
    this._attrs.set('class', this._className);
  }

  get value() {
    return this._value;
  }

  set value(val) {
    this._value = String(val ?? '');
  }

  get textContent() {
    if (this._textContent) return this._textContent;
    if (this.children.length > 0) {
      return this.children.map((c) => c.textContent).join('');
    }
    return '';
  }

  set textContent(val) {
    this._textContent = String(val ?? '');
    this._innerHTML = this._textContent;
    if (this.children.length > 0) {
      if (this.ownerDocument) {
        for (const child of this.children) this.ownerDocument._unregisterSubtree(child);
      }
      this.children.length = 0;
    }
  }

  get innerText() {
    return this.textContent;
  }

  set innerText(val) {
    this.textContent = val;
  }

  get innerHTML() {
    return this._innerHTML;
  }

  set innerHTML(val) {
    const html = String(val ?? '');
    this._innerHTML = html;
    this._textContent = stripTags(html);
    if (this.children.length > 0) {
      if (this.ownerDocument) {
        for (const child of this.children) this.ownerDocument._unregisterSubtree(child);
      }
      this.children.length = 0;
    }
    if (html && html.includes('<') && this.ownerDocument) {
      parseHtmlFragmentInto(html, this.ownerDocument, this);
    }
  }

  get firstChild() {
    return this.children[0] || null;
  }

  get lastChild() {
    return this.children[this.children.length - 1] || null;
  }

  get firstElementChild() {
    return this.children[0] || null;
  }

  get lastElementChild() {
    return this.children[this.children.length - 1] || null;
  }

  get open() {
    if (this.tagName === 'DIALOG' || this.tagName === 'DETAILS') {
      return Boolean(this._open || this._attrs.has('open'));
    }
    return undefined;
  }

  set open(val) {
    if (this.tagName === 'DIALOG' || this.tagName === 'DETAILS') {
      this._open = Boolean(val);
      if (this._open) this._attrs.set('open', '');
      else this._attrs.delete('open');
    }
  }

  showModal() {
    if (this.tagName === 'DIALOG') {
      this._open = true;
      this._attrs.set('open', '');
    }
  }

  show() {
    if (this.tagName === 'DIALOG') {
      this._open = true;
      this._attrs.set('open', '');
    }
  }

  close(returnValue) {
    if (this.tagName === 'DIALOG') {
      this._open = false;
      this._attrs.delete('open');
      if (returnValue !== undefined) this.returnValue = String(returnValue);
      this.dispatchEvent({ type: 'close', target: this, currentTarget: this });
    }
  }

  contains(node) {
    let cur = node;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentNode || cur.parentElement;
    }
    return false;
  }

  setAttribute(name, value) {
    const key = String(name).toLowerCase();
    const val = String(value ?? '');
    this._attrs.set(key, val);
    if (key === 'class') {
      this._className = val;
    } else if (key === 'value') {
      this._value = val;
    } else if (key === 'disabled') {
      this.disabled = val !== 'false';
    } else if (key === 'id' && this.ownerDocument && val) {
      this.ownerDocument._registerId(val, this);
    }
  }

  getAttribute(name) {
    const key = String(name).toLowerCase();
    return this._attrs.has(key) ? this._attrs.get(key) : null;
  }

  hasAttribute(name) {
    return this._attrs.has(String(name).toLowerCase());
  }

  removeAttribute(name) {
    const key = String(name).toLowerCase();
    this._attrs.delete(key);
    if (key === 'class') this._className = '';
    if (key === 'disabled') this.disabled = false;
  }

  appendChild(child) {
    if (!child) return child;
    child.parentNode = this;
    child.parentElement = this;
    this.children.push(child);
    if (this.ownerDocument) {
      this.ownerDocument._registerElement(child);
    }
    return child;
  }

  removeChild(child) {
    const idx = this.children.indexOf(child);
    if (idx >= 0) {
      this.children.splice(idx, 1);
      child.parentNode = null;
      child.parentElement = null;
      if (this.ownerDocument) {
        this.ownerDocument._unregisterSubtree(child);
      }
    }
    return child;
  }

  remove() {
    if (this.parentNode) {
      this.parentNode.removeChild(this);
    }
  }

  insertBefore(newNode, refNode) {
    const idx = refNode ? this.children.indexOf(refNode) : -1;
    newNode.parentNode = this;
    newNode.parentElement = this;
    if (idx >= 0) {
      this.children.splice(idx, 0, newNode);
    } else {
      this.children.push(newNode);
    }
    if (this.ownerDocument) {
      this.ownerDocument._registerElement(newNode);
    }
    return newNode;
  }

  insertAdjacentHTML(_position, html) {
    this._innerHTML += String(html || '');
    this._textContent += stripTags(html || '');
  }

  addEventListener(type, fn) {
    if (!this._listeners.has(type)) this._listeners.set(type, new Set());
    this._listeners.get(type).add(fn);
  }

  removeEventListener(type, fn) {
    this._listeners.get(type)?.delete(fn);
  }

  dispatchEvent(evt) {
    const type = evt && evt.type ? evt.type : String(evt);
    const fns = this._listeners.get(type);
    if (!fns) return true;
    for (const fn of fns) {
      fn.call(this, evt);
    }
    return true;
  }

  focus() {
    if (this.ownerDocument) {
      this.ownerDocument.activeElement = this;
    }
  }
  blur() {
    if (this.ownerDocument && this.ownerDocument.activeElement === this) {
      this.ownerDocument.activeElement = this.ownerDocument.body || null;
    }
  }
  select() {}
  click() {
    this.dispatchEvent({ type: 'click', target: this, currentTarget: this, preventDefault() {}, stopPropagation() {} });
  }
  scrollIntoView() {}
  scrollTo() {}

  getBoundingClientRect() {
    return { top: 0, left: 0, right: this.clientWidth, bottom: this.clientHeight, width: this.clientWidth, height: this.clientHeight };
  }

  getTotalLength() {
    return 100;
  }

  getPointAtLength() {
    return { x: 0, y: 0 };
  }

  closest(selector) {
    let cur = this;
    while (cur) {
      if (matchesSelector(cur, selector)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  matches(selector) {
    return matchesSelector(this, selector);
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }

  querySelectorAll(selector) {
    const out = [];
    const visit = (node) => {
      for (const child of node.children) {
        if (matchesSelector(child, selector)) out.push(child);
        visit(child);
      }
    };
    visit(this);
    return out;
  }
}

function matchesSingleSelector(el, rawSel) {
  const sel = rawSel.trim();
  if (!sel) return false;
  if (sel === '*') return true;

  // Handle simple compound selectors: tag#id.class[attr="val"][attr]
  let rest = sel;

  const attrMatches = [];
  rest = rest.replace(/\[([^\]]+)\]/g, (_, inner) => {
    const eqIdx = inner.indexOf('=');
    if (eqIdx === -1) {
      attrMatches.push({ name: inner.trim().toLowerCase(), value: null });
    } else {
      const name = inner.slice(0, eqIdx).trim().toLowerCase();
      const value = inner.slice(eqIdx + 1).trim().replace(/^['"]|['"]$/g, '');
      attrMatches.push({ name, value });
    }
    return '';
  });

  // Ignore pseudo-classes like :not(...) or :checked only minimally
  rest = rest.replace(/:[a-zA-Z-]+(\([^)]*\))?/g, '');

  const idMatch = rest.match(/#([a-zA-Z0-9_-]+)/);
  if (idMatch) {
    if (el.id !== idMatch[1]) return false;
    rest = rest.replace(idMatch[0], '');
  }

  const classMatches = [...rest.matchAll(/\.([a-zA-Z0-9_-]+)/g)].map((m) => m[1]);
  rest = rest.replace(/\.[a-zA-Z0-9_-]+/g, '');

  const tag = rest.trim().toUpperCase();
  if (tag && el.tagName !== tag) return false;

  for (const cls of classMatches) {
    if (!el.classList.contains(cls)) return false;
  }

  for (const attr of attrMatches) {
    if (!el.hasAttribute(attr.name)) return false;
    if (attr.value !== null && el.getAttribute(attr.name) !== attr.value) return false;
  }

  return true;
}

function matchesSelector(el, selector) {
  if (!el || el.nodeType !== 1 || !selector) return false;
  const parts = String(selector).split(',');
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    // For descendant selectors like "#foo .bar", match the final compound token against el
    const tokens = trimmed.split(/\s+/);
    const leaf = tokens[tokens.length - 1];
    if (matchesSingleSelector(el, leaf)) return true;
  }
  return false;
}

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

function parseHtmlFragmentInto(html, ownerDocument, rootEl) {
  const cleaned = String(html).replace(/<!--[\s\S]*?-->/g, '');
  const stack = [rootEl];
  const tokenRe = /<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)([^>]*?)(\/?)>/g;
  let m;
  while ((m = tokenRe.exec(cleaned)) !== null) {
    const isClose = m[1] === '/';
    const tag = m[2].toLowerCase();
    const rawAttrs = m[3] || '';
    const isSelfClose = m[4] === '/' || VOID_TAGS.has(tag);

    if (isClose) {
      for (let i = stack.length - 1; i >= 1; i--) {
        if (stack[i].tagName.toLowerCase() === tag) {
          stack.length = i;
          break;
        }
      }
      continue;
    }

    const attrs = parseAttributes(rawAttrs);
    const el = new MockElement(tag, ownerDocument, attrs);
    const parent = stack[stack.length - 1];
    parent.appendChild(el);
    if (!isSelfClose) {
      stack.push(el);
    }
  }
}

function parseAttributes(rawAttrStr) {
  const attrs = {};
  if (!rawAttrStr) return attrs;
  const re = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = re.exec(rawAttrStr)) !== null) {
    const name = m[1].toLowerCase();
    const val = m[2] ?? m[3] ?? m[4] ?? '';
    attrs[name] = val;
  }
  return attrs;
}

class MockDocument {
  constructor(htmlSource) {
    this._byId = new Map();
    this._byTag = new Map();
    this._allElements = new Set();
    this._listeners = new Map();
    this.readyState = 'complete';
    this.visibilityState = 'visible';
    this.hidden = false;
    this.documentElement = new MockElement('html', this);
    this.head = new MockElement('head', this);
    this.body = new MockElement('body', this);
    this.documentElement.appendChild(this.head);
    this.documentElement.appendChild(this.body);
    this.activeElement = this.body;

    this._seedFromHtml(htmlSource);
  }

  _registerId(id, el) {
    if (id) this._byId.set(id, el);
  }

  _indexElement(el) {
    this._allElements.add(el);
    let tagSet = this._byTag.get(el.tagName);
    if (!tagSet) {
      tagSet = new Set();
      this._byTag.set(el.tagName, tagSet);
    }
    tagSet.add(el);
    if (el.id) {
      this._byId.set(el.id, el);
    }
  }

  _registerElement(el) {
    if (!el || el.nodeType !== 1) return;
    this._indexElement(el);
    for (const child of el.children) {
      this._registerElement(child);
    }
  }

  _unregisterSubtree(el) {
    if (!el || el.nodeType !== 1) return;
    this._allElements.delete(el);
    this._byTag.get(el.tagName)?.delete(el);
    if (el.id && this._byId.get(el.id) === el) {
      this._byId.delete(el.id);
    }
    for (const child of el.children) {
      this._unregisterSubtree(child);
    }
  }

  _seedFromHtml(htmlSource) {
    // Strip <script>, <style>, and comments before indexing HTML elements.
    const markupOnly = String(htmlSource)
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
      .replace(/<!--[\s\S]*?-->/g, '');

    const tagRe = /<([a-zA-Z][a-zA-Z0-9-]*)([^>]*?)>/g;
    let m;
    while ((m = tagRe.exec(markupOnly)) !== null) {
      const tag = m[1].toLowerCase();
      if (tag === 'html' || tag === 'head' || tag === 'body' || tag === 'meta' || tag === 'link' || tag === 'title') {
        continue;
      }
      const rawAttrs = m[2] || '';
      if (!/(?:\bid=|\bdata-|\bclass=|\bname=)/.test(rawAttrs) && !['input', 'select', 'textarea', 'button', 'canvas', 'svg'].includes(tag)) {
        continue;
      }
      const attrs = parseAttributes(rawAttrs);
      const el = new MockElement(tag, this, attrs);
      this._indexElement(el);
    }
  }

  createElement(tag) {
    return new MockElement(tag, this);
  }

  createElementNS(_ns, tag) {
    return new MockElement(tag, this);
  }

  createTextNode(text) {
    return { nodeType: 3, textContent: String(text ?? '') };
  }

  getElementById(id) {
    return this._byId.get(String(id)) || null;
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }

  querySelectorAll(selector) {
    const trimmed = String(selector || '').trim();
    if (/^#[a-zA-Z0-9_-]+$/.test(trimmed)) {
      const el = this.getElementById(trimmed.slice(1));
      return el ? [el] : [];
    }
    // Fast path: single selector starting with a tag name (e.g. button[data-roast])
    let pool = this._allElements;
    if (!trimmed.includes(',') && !trimmed.includes(' ')) {
      const tagMatch = trimmed.match(/^([a-zA-Z][a-zA-Z0-9-]*)/);
      if (tagMatch) {
        pool = this._byTag.get(tagMatch[1].toUpperCase()) || [];
      }
    }
    const out = [];
    for (const el of pool) {
      if (matchesSelector(el, trimmed)) out.push(el);
    }
    return out;
  }

  addEventListener(type, fn) {
    if (!this._listeners.has(type)) this._listeners.set(type, new Set());
    this._listeners.get(type).add(fn);
  }

  removeEventListener(type, fn) {
    this._listeners.get(type)?.delete(fn);
  }

  dispatchEvent(evt) {
    const type = evt && evt.type ? evt.type : String(evt);
    const fns = this._listeners.get(type);
    if (!fns) return true;
    for (const fn of fns) {
      fn.call(this, evt);
    }
    return true;
  }

  execCommand() {
    return false;
  }
}

class MockStorage {
  constructor() {
    this._map = new Map();
  }
  get length() {
    return this._map.size;
  }
  key(i) {
    return [...this._map.keys()][i] ?? null;
  }
  getItem(k) {
    const key = String(k);
    return this._map.has(key) ? this._map.get(key) : null;
  }
  setItem(k, v) {
    this._map.set(String(k), String(v));
  }
  removeItem(k) {
    this._map.delete(String(k));
  }
  clear() {
    this._map.clear();
  }
}

/**
 * Extract all inline <script> blocks from index.html along with their starting line numbers.
 */
export function extractInlineScripts(htmlSource) {
  const scripts = [];
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = re.exec(htmlSource)) !== null) {
    const attrs = match[1] || '';
    if (/\bsrc\s*=/.test(attrs)) continue;
    const prefix = htmlSource.slice(0, match.index + match[0].indexOf('>') + 1);
    const lineOffset = prefix.split('\n').length - 1;
    scripts.push({
      code: match[2],
      lineOffset,
    });
  }
  return scripts;
}

/**
 * Load the real BrewCraft `index.html` into an isolated headless VM context.
 */
export function loadBrewCraftApp({
  htmlPath = path.resolve(process.cwd(), 'index.html'),
  reducedMotion = true,
  clock = null,
} = {}) {
  const htmlSource = fs.readFileSync(htmlPath, 'utf8');
  const scripts = extractInlineScripts(htmlSource);
  if (scripts.length === 0) {
    throw new Error(`No inline <script> blocks found in ${htmlPath}`);
  }

  const document = new MockDocument(htmlSource);
  const localStorage = new MockStorage();
  const sessionStorage = new MockStorage();
  const errors = [];
  const warnings = [];
  const windowListeners = new Map();

  let timerSeq = 1;
  const scheduledTimers = new Set();
  let reducedMotionMatches = Boolean(reducedMotion);
  const reducedMotionListeners = new Set();

  const windowObj = {
    document,
    localStorage,
    sessionStorage,
    innerWidth: 390,
    innerHeight: 844,
    devicePixelRatio: 2,
    location: {
      href: 'http://localhost:3000/index.html',
      origin: 'http://localhost:3000',
      protocol: 'http:',
      host: 'localhost:3000',
      pathname: '/index.html',
      search: '',
      hash: '',
      reload() {},
    },
    history: {
      replaceState() {},
      pushState() {},
    },
    navigator: {
      userAgent: 'BrewCraft-Headless-QA/1.0',
      language: 'zh-TW',
      onLine: true,
      clipboard: null,
    },
    performance: {
      now: () => (clock && typeof clock.now === 'function' ? clock.now() : Date.now()),
    },
    matchMedia: (query) => {
      const q = String(query);
      const isRmQuery = /prefers-reduced-motion:\s*reduce/.test(q);
      return {
        get matches() {
          return isRmQuery ? reducedMotionMatches : false;
        },
        media: q,
        addEventListener(type, fn) {
          if (isRmQuery && type === 'change' && typeof fn === 'function') {
            reducedMotionListeners.add(fn);
          }
        },
        removeEventListener(type, fn) {
          if (isRmQuery && type === 'change') {
            reducedMotionListeners.delete(fn);
          }
        },
        addListener(fn) {
          if (isRmQuery && typeof fn === 'function') reducedMotionListeners.add(fn);
        },
        removeListener(fn) {
          if (isRmQuery) reducedMotionListeners.delete(fn);
        },
      };
    },
    getComputedStyle: () => ({
      getPropertyValue: () => '',
    }),
    addEventListener(type, fn) {
      if (!windowListeners.has(type)) windowListeners.set(type, new Set());
      windowListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      windowListeners.get(type)?.delete(fn);
    },
    dispatchEvent(evt) {
      const type = evt && evt.type ? evt.type : String(evt);
      const fns = windowListeners.get(type);
      if (!fns) return true;
      for (const fn of fns) {
        try {
          fn.call(windowObj, evt);
        } catch (err) {
          errors.push(`Event(${type}): ${err && err.stack ? err.stack : String(err)}`);
        }
      }
      return true;
    },
    requestAnimationFrame(cb) {
      if (clock && typeof clock.requestAnimationFrame === 'function') {
        return clock.requestAnimationFrame(cb);
      }
      const id = timerSeq++;
      scheduledTimers.add(id);
      return id;
    },
    cancelAnimationFrame(id) {
      if (clock && typeof clock.cancelAnimationFrame === 'function') {
        return clock.cancelAnimationFrame(id);
      }
      scheduledTimers.delete(id);
    },
    setTimeout(cb, ms) {
      if (clock && typeof clock.setTimeout === 'function') {
        return clock.setTimeout(cb, ms);
      }
      const id = timerSeq++;
      scheduledTimers.add(id);
      return id;
    },
    clearTimeout(id) {
      if (clock && typeof clock.clearTimeout === 'function') {
        return clock.clearTimeout(id);
      }
      scheduledTimers.delete(id);
    },
    setInterval(cb, ms) {
      if (clock && typeof clock.setInterval === 'function') {
        return clock.setInterval(cb, ms);
      }
      const id = timerSeq++;
      scheduledTimers.add(id);
      return id;
    },
    clearInterval(id) {
      if (clock && typeof clock.clearInterval === 'function') {
        return clock.clearInterval(id);
      }
      scheduledTimers.delete(id);
    },
    scrollTo() {},
    ResizeObserver: class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
    IntersectionObserver: class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
    Event: class {
      constructor(type, init = {}) {
        this.type = type;
        Object.assign(this, init);
      }
      preventDefault() {}
      stopPropagation() {}
    },
    CustomEvent: class {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
      }
      preventDefault() {}
      stopPropagation() {}
    },
    URL: globalThis.URL,
    URLSearchParams: globalThis.URLSearchParams,
    Blob: globalThis.Blob,
    console: {
      log() {},
      info() {},
      debug() {},
      warn(...args) {
        warnings.push(args.map((a) => String(a)).join(' '));
      },
      error(...args) {
        errors.push(`console.error: ${args.map((a) => String(a)).join(' ')}`);
      },
    },
  };

  windowObj.window = windowObj;
  windowObj.self = windowObj;
  windowObj.globalThis = windowObj;

  const ctx = vm.createContext(windowObj);

  for (const script of scripts) {
    try {
      vm.runInContext(script.code, ctx, {
        filename: path.basename(htmlPath),
        lineOffset: script.lineOffset,
      });
    } catch (err) {
      errors.push(`ScriptEval: ${err && err.stack ? err.stack : String(err)}`);
    }
  }

  // Trigger real app boot lifecycle (DOMContentLoaded)
  windowObj.dispatchEvent({ type: 'DOMContentLoaded' });

  /**
   * Drive real app selectors and read the computed recipe snapshot.
   *
   * Selector order: selectRoast -> selectMethod -> selectBrewMode -> onDoseCommit.
   * Setting roast before method matches `applyOriginalMethodConfig()` canonical
   * defaults (e.g. four_six sets fourSixBackPours=2 for dark, 3 otherwise),
   * making every combination completely order-independent.
   */
  function evaluateCombination({ method, roast, dose, brewMode }) {
    const payload = JSON.stringify({ method, roast, dose, brewMode });
    return vm.runInContext(
      `(() => {
        const c = ${payload};
        state.flavor = 'balance';
        state.dripper = 'conical';
        state.tempAdjust = 0;
        state.ratioAdjust = 0;
        state.customTemp = null;
        state.customRatio = null;
        state.customGrind = null;
        state.customTotalTimeSec = null;
        state.isCustomSteps = false;
        state.isEditingSteps = false;
        state.customStepsData = null;
        state.currentIceWeight = 0;

        selectRoast(c.roast);
        selectMethod(c.method);
        selectBrewMode(c.brewMode);
        onDoseCommit(c.dose);

        const tempText = (document.getElementById('param-temp')?.textContent || '').trim();
        const ratioText = (document.getElementById('param-ratio')?.textContent || '').trim();
        const waterText = (document.getElementById('param-water')?.textContent || '').trim();

        const waterTemp = parseFloat(tempText.replace(/[^\\d.]/g, ''));
        const ratio = parseFloat(ratioText.replace(/^1:/, ''));
        const totalWater = parseFloat(waterText.replace(/[^\\d.]/g, ''));
        const iceWeight = state.brewMode === 'iced' ? (Number(state.currentIceWeight) || 0) : 0;
        const totalLiquidMass = totalWater + iceWeight;

        const steps = (currentStepsCache || []).map((st, i) => ({
          index: i + 1,
          name: st.name,
          amount: st.amount,
          cumulative: st.cumulative,
          startSec: st.startSec,
          endSec: st.endSec,
          durationSec: st.durationSec,
          pourDurationSec: getStepPourDuration(st),
          flowType: st.flowType,
          flowRateGps: getStepWrittenFlowRate(st),
        }));

        return {
          method: state.method,
          roast: state.roast,
          dose: state.dose,
          brewMode: state.brewMode,
          waterTemp,
          ratio,
          ratioLabel: ratioText,
          grind: state.effectiveGrind,
          totalWater,
          iceWeight,
          totalLiquidMass,
          totalDurationSec: totalBrewSeconds,
          domCheck: { tempText, ratioText, waterText },
          steps,
        };
      })()`,
      ctx
    );
  }

  function getAppVersion() {
    return vm.runInContext(
      `typeof APP_VERSION !== 'undefined' ? APP_VERSION : null`,
      ctx
    );
  }

  function getMatrixMetadata() {
    return vm.runInContext(
      `({
        methods: Object.keys(METHOD_CONFIGS),
        roasts: Object.keys(ROAST_CONFIGS),
        appVersion: typeof APP_VERSION !== 'undefined' ? APP_VERSION : null,
      })`,
      ctx
    );
  }

  function setReducedMotion(nextVal) {
    reducedMotionMatches = Boolean(nextVal);
    for (const fn of reducedMotionListeners) {
      try {
        fn({ matches: reducedMotionMatches, media: '(prefers-reduced-motion: reduce)' });
      } catch (err) {
        errors.push(`ReducedMotionChange: ${err && err.stack ? err.stack : String(err)}`);
      }
    }
  }

  function destroy() {
    scheduledTimers.clear();
    windowListeners.clear();
    reducedMotionListeners.clear();
  }

  return {
    ctx,
    document,
    errors,
    warnings,
    evaluateCombination,
    getAppVersion,
    getMatrixMetadata,
    setReducedMotion,
    destroy,
  };
}
