// A page's document, as its frame runs it (decision 0021): the page's own HTML, after what the
// frame needs first. In a frame of its own (`sandbox="allow-scripts"`, no same origin), with no
// network but the sites the workbook allows (decision 0023), and `window.usual`, its bridge to
// the workbook. Elements
// with `data-bind="<binding>"` show what the binding's cells show, kept up to date; an input bound
// to one cell changes it (decision 0024).

import {
  bridgeShim,
  COMPONENT_CSP,
  escapeHtmlAttr,
  escapeJsonForScript,
} from '../component/bridge.ts';
import { PAGE_REPORT } from './pageReport.ts';

/** What `usual.meta` is in a page. */
export type PageMeta = {
  id: string;
  title: string;
  kind: 'page';
  bindings: string[];
};

/**
 * Fills `[data-bind]` elements from the bindings (or from an address, `Sheet1!B2`): a table gets
 * a row for each of the range's rows, a list an item for each cell, an input, select or textarea
 * the input of its first cell, anything else the text of its cell (of its cells, joined by ", ").
 * Elements added later are filled as they come; what filling adds is not. An input bound to one
 * cell, changed by the person, changes the cell (`setBound`); one bound to more changes nothing.
 * It runs inside the bridge, with its `call`.
 */
const BIND = `(function(){
  let shown = null;
  const text = (cell) => (cell ? String(cell.display) : '');
  const isField = (el) => el instanceof Element && el.hasAttribute('data-bind') &&
    (el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA');
  // How many cells each field shows, and the fields whose change is being made.
  const counts = new WeakMap();
  const changing = new Set();
  function show(el, cells) {
    counts.set(el, cells.length);
    // What the person is typing stays until they leave it.
    if (el === document.activeElement) return;
    const first = cells[0];
    const input = first ? String(first.input) : '';
    if (el.type === 'checkbox') {
      el.checked = first && first.value.type === 'bool' ? first.value.value : /^true$/i.test(input);
    } else if (el.type === 'radio') {
      el.checked = el.value === input;
    } else if (el.value !== input) {
      el.value = input;
    }
  }
  function fill(el, grid) {
    if (isField(el)) {
      show(el, grid.flat());
      return;
    }
    if (el.tagName === 'TABLE') {
      const body = el.tBodies[0] || el.createTBody();
      body.replaceChildren(...grid.map((row) => {
        const tr = document.createElement('tr');
        for (const cell of row) {
          const td = document.createElement('td');
          td.textContent = text(cell);
          tr.append(td);
        }
        return tr;
      }));
      return;
    }
    const cells = grid.flat();
    if (el.tagName === 'UL' || el.tagName === 'OL') {
      el.replaceChildren(...cells.map((cell) => {
        const li = document.createElement('li');
        li.textContent = text(cell);
        return li;
      }));
      return;
    }
    el.textContent = cells.map(text).join(', ');
  }
  function bindAll() {
    if (shown === null) return;
    for (const el of document.querySelectorAll('[data-bind]')) {
      const bound = el.getAttribute('data-bind');
      const grid = shown[bound];
      if (grid) fill(el, grid);
      // An address: read as it is now (it does not follow rows inserted, as a binding does).
      else if (bound.includes('!')) {
        window.usual.getRange(bound).then((cells) => fill(el, cells), (error) => {
          el.textContent = '';
          window.usual.reportError(error);
        });
      }
    }
  }
  window.usual.onChange((change) => {
    shown = change.bindings;
    bindAll();
  });
  // Elements changed in place (Edit mode) show what they are bound to again.
  window.addEventListener('usual:patched', bindAll);
  // The person acting in the page (a click, a key), which the host must know of to let it change
  // cells: heard first, before any of the page's own listeners.
  for (const type of ['keydown', 'mousedown', 'pointerdown', 'pointerup', 'touchend']) {
    window.addEventListener(type, (e) => { if (e.isTrusted) post({ kind: 'acted' }); }, true);
  }
  document.addEventListener('change', (e) => {
    const el = e.target;
    if (!isField(el) || counts.get(el) !== 1 || (el.type === 'radio' && !el.checked)) return;
    const input = el.type === 'checkbox' ? (el.checked ? 'TRUE' : 'FALSE') : String(el.value);
    changing.add(el);
    call({ method: 'setBound', bind: el.getAttribute('data-bind'), input }).then(
      () => changing.delete(el),
      (error) => {
        // Refused: it shows its cell again.
        changing.delete(el);
        bindAll();
        window.usual.reportError(error);
      },
    );
  }, true);
  // Left unchanged, a field shows its cell as it is now: it may have changed meanwhile.
  document.addEventListener('focusout', (e) => {
    if (isField(e.target) && !changing.has(e.target)) queueMicrotask(bindAll);
  }, true);
  new MutationObserver((records) => {
    const added = records.some((record) => [...record.addedNodes].some((node) =>
      node.nodeType === 1 && (node.matches('[data-bind]') || node.querySelector('[data-bind]'))));
    if (added) bindAll();
  }).observe(document, { childList: true, subtree: true });
})();`;

/**
 * Edit mode, inside the bridge (decision 0022). While it is on, a click selects the element with
 * an ID it is in, instead of acting on the page; a double click on one with no elements in it
 * edits its text in place (Enter keeps it, Escape does not); Delete takes the selected one out.
 * Marks drawn over the page, in a layer of their own, outline what the pointer is over, what is
 * selected and what each other person has selected. It is sent the changes to elements' attributes
 * and text, which it makes in place: the page's scripts and what they made stay. In Edit mode and
 * out of it, the layer marks each element with an open comment thread at its top right; the mark,
 * and the selected element's Comment, open its thread (decision 0024).
 */
const EDIT = `
  const ID = 'data-uid';
  const STYLES = ['color', 'background-color', 'font-family', 'font-size', 'font-weight',
    'font-style', 'text-decoration-line', 'text-align', 'padding-top', 'padding-right',
    'padding-bottom', 'padding-left', 'margin-top', 'margin-bottom', 'border-radius',
    'border-top-width', 'border-top-color', 'width', 'max-width'];
  let editing = false;
  let hovered = null;
  let selected = null;
  let typing = null;
  let peers = [];
  let commented = [];
  let layer = null;
  let layerHost = null;
  const marks = new Map();
  const pins = new Map();
  const inLayer = (e) => layerHost !== null && e.target === layerHost;
  const byId = (id) => document.querySelector('[' + ID + '="' + CSS.escape(id) + '"]');
  const owner = (node) => {
    let el = node && node.nodeType === 1 ? node : node && node.parentElement;
    return el ? el.closest('[' + ID + ']') : null;
  };
  function ensureLayer() {
    if (layer !== null) return;
    layerHost = document.createElement('usual-marks');
    layerHost.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647;';
    layer = layerHost.attachShadow({ mode: 'open' });
    document.documentElement.append(layerHost);
  }
  function mark(key, color, label, dashed) {
    ensureLayer();
    let box = marks.get(key);
    if (!box) {
      box = document.createElement('div');
      box.style.cssText = 'position:fixed;box-sizing:border-box;pointer-events:none;display:none;';
      const tag = document.createElement('span');
      tag.style.cssText = 'position:absolute;left:-2px;bottom:100%;padding:1px 6px;border-radius:3px 3px 0 0;font:600 11px/16px system-ui,sans-serif;color:#fff;white-space:nowrap;';
      tag.append(document.createElement('span'));
      box.append(tag);
      layer.append(box);
      marks.set(key, box);
    }
    box.style.border = (dashed ? '1px dashed ' : '2px solid ') + color;
    const tag = box.firstChild;
    tag.firstChild.textContent = label || '';
    tag.style.display = label ? 'block' : 'none';
    tag.style.background = color;
    return box;
  }
  function place(box, el) {
    if (!el || !el.isConnected) { box.style.display = 'none'; return; }
    const r = el.getBoundingClientRect();
    box.style.display = 'block';
    box.style.left = r.left + 'px';
    box.style.top = r.top + 'px';
    box.style.width = Math.max(r.width, 2) + 'px';
    box.style.height = Math.max(r.height, 2) + 'px';
    // A label that would be off the top goes inside.
    box.firstChild.style.bottom = r.top < 18 ? 'auto' : '100%';
    box.firstChild.style.top = r.top < 18 ? '0' : 'auto';
  }
  // The selected element's Comment, in its label.
  function commentAction(box) {
    const tag = box.firstChild;
    if (tag.childNodes.length > 1) return;
    const action = document.createElement('button');
    action.type = 'button';
    action.textContent = 'Comment';
    action.style.cssText = 'pointer-events:auto;margin:0 -4px 0 6px;padding:0 4px;border:0;border-radius:2px;background:rgba(255,255,255,.22);color:inherit;font:inherit;cursor:pointer;';
    action.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (selected) post({ kind: 'comment', id: selected.getAttribute(ID) });
    });
    tag.append(action);
  }
  // An element's comment mark: a speech bubble, which opens its thread.
  function pin(entry) {
    ensureLayer();
    let button = pins.get(entry.id);
    if (!button) {
      button = document.createElement('button');
      button.type = 'button';
      button.style.cssText = 'position:fixed;width:20px;height:20px;padding:0;border:0;border-radius:10px 10px 10px 2px;background:#f29900;box-shadow:0 1px 3px rgba(0,0,0,.3);pointer-events:auto;cursor:pointer;display:none;';
      button.innerHTML = '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" style="display:block;margin:auto"><path d="M2 3h8M2 6h8M2 9h5" stroke="#fff" stroke-width="1.5" stroke-linecap="round"/></svg>';
      const id = entry.id;
      button.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        post({ kind: 'comment', id });
      });
      layer.append(button);
      pins.set(entry.id, button);
    }
    button.setAttribute('aria-label', entry.label);
    button.title = entry.label;
    return button;
  }
  function placePin(button, el) {
    const r = el && el.isConnected ? el.getBoundingClientRect() : null;
    if (!r || r.bottom <= 0 || r.top >= innerHeight || (r.width === 0 && r.height === 0)) {
      button.style.display = 'none';
      return;
    }
    const width = document.documentElement.clientWidth;
    button.style.display = 'block';
    button.style.left = Math.max(0, Math.min(r.right - 10, width - 20)) + 'px';
    button.style.top = Math.max(0, r.top - 10) + 'px';
  }
  function draw() {
    const shown = new Set();
    if (editing && hovered && hovered !== selected) {
      place(mark('hover', '#2b88d8', '', true), hovered);
      shown.add('hover');
    }
    if (editing && selected) {
      const box = mark('selected', '#0f6cbd', selected.tagName.toLowerCase());
      commentAction(box);
      place(box, selected);
      shown.add('selected');
    }
    for (const peer of peers) {
      const key = 'peer:' + peer.who;
      place(mark(key, peer.color, peer.name), byId(peer.id));
      shown.add(key);
    }
    for (const [key, box] of marks) if (!shown.has(key)) box.style.display = 'none';
    const pinned = new Set();
    for (const entry of commented) {
      placePin(pin(entry), byId(entry.id));
      pinned.add(entry.id);
    }
    for (const [id, button] of pins) {
      if (!pinned.has(id)) { button.remove(); pins.delete(id); }
    }
  }
  let drawing = false;
  function loop() {
    draw();
    if (editing || peers.length > 0 || commented.length > 0) requestAnimationFrame(loop);
    else drawing = false;
  }
  function redraw() {
    if (!drawing) { drawing = true; requestAnimationFrame(loop); }
  }
  function describe(el) {
    if (!el) return null;
    const computed = getComputedStyle(el);
    const styles = {};
    for (const name of STYLES) styles[name] = computed.getPropertyValue(name);
    const parent = el.parentElement ? el.parentElement.closest('[' + ID + ']') : null;
    let next = el.nextElementSibling;
    while (next && !next.hasAttribute(ID)) next = next.nextElementSibling;
    return {
      id: el.getAttribute(ID),
      tag: el.tagName.toLowerCase(),
      text: el.children.length === 0 ? el.textContent : null,
      styles,
      parent: parent ? parent.getAttribute(ID) : null,
      next: next ? next.getAttribute(ID) : null,
    };
  }
  function select(el) {
    selected = el;
    post({ kind: 'selected', selected: describe(el) });
    redraw();
  }
  function stopTyping(keep) {
    const el = typing;
    if (!el) return;
    typing = null;
    el.removeAttribute('contenteditable');
    if (keep && el.textContent !== el.dataset.usualWas) {
      post({ kind: 'text', id: el.getAttribute(ID), text: el.textContent });
    } else {
      el.textContent = el.dataset.usualWas;
    }
    delete el.dataset.usualWas;
  }
  function startTyping(el) {
    if (el.children.length > 0) return;
    typing = el;
    el.dataset.usualWas = el.textContent;
    el.setAttribute('contenteditable', 'plaintext-only');
    el.focus();
    const range = document.createRange();
    range.selectNodeContents(el);
    const chosen = getSelection();
    chosen.removeAllRanges();
    chosen.addRange(range);
    el.addEventListener('blur', () => stopTyping(true), { once: true });
  }
  const swallowed = ['click', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'auxclick',
    'contextmenu', 'submit', 'touchstart', 'touchend'];
  for (const type of swallowed) {
    window.addEventListener(type, (e) => {
      if (!editing || inLayer(e) || (typing && typing.contains(e.target))) return;
      e.preventDefault();
      e.stopPropagation();
      if (type === 'click') {
        const el = owner(e.target);
        if (el && el !== selected) select(el);
      }
    }, true);
  }
  window.addEventListener('dblclick', (e) => {
    if (!editing || typing || inLayer(e)) return;
    e.preventDefault();
    e.stopPropagation();
    const el = owner(e.target);
    if (el) { if (el !== selected) select(el); startTyping(el); }
  }, true);
  window.addEventListener('mousemove', (e) => {
    if (!editing) return;
    const el = owner(e.target);
    if (el !== hovered) { hovered = el; redraw(); }
  }, true);
  document.addEventListener('mouseleave', () => { hovered = null; redraw(); });
  window.addEventListener('keydown', (e) => {
    if (!editing) return;
    if (typing) {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); typing.blur(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); stopTyping(false); }
      return;
    }
    if (!selected) return;
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      e.stopPropagation();
      post({ kind: 'delete', id: selected.getAttribute(ID) });
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      select(null);
    }
  }, true);
  window.addEventListener('scroll', redraw, true);
  window.addEventListener('resize', redraw);
  onHost((msg) => {
    if (msg.kind === 'edit') {
      editing = msg.on;
      if (!editing) { stopTyping(true); hovered = null; if (selected) select(null); }
      document.documentElement.style.cursor = editing ? 'default' : '';
      redraw();
    } else if (msg.kind === 'select') {
      const el = msg.id === null ? null : byId(msg.id);
      if (el && msg.reveal) el.scrollIntoView({ block: 'nearest' });
      select(el);
    } else if (msg.kind === 'patch') {
      for (const change of msg.changes) {
        const el = byId(change.id);
        if (!el || el === typing) continue;
        for (const attribute of [...el.attributes]) {
          if (attribute.name !== ID && !(attribute.name in change.attributes)) el.removeAttribute(attribute.name);
        }
        for (const [name, value] of Object.entries(change.attributes)) {
          if (el.getAttribute(name) !== value) el.setAttribute(name, value);
        }
        if (change.text !== undefined && el.textContent !== change.text) el.textContent = change.text;
      }
      window.dispatchEvent(new Event('usual:patched'));
      if (selected) {
        if (!selected.isConnected) select(null);
        else post({ kind: 'selected', selected: describe(selected) });
      }
      redraw();
    } else if (msg.kind === 'peers') {
      peers = msg.marks;
      redraw();
    } else if (msg.kind === 'comments') {
      commented = msg.marks;
      redraw();
    }
  });
`;

/**
 * The frame's policy: the components' (no network), and the sites the workbook allows, over
 * https, for scripts, styles, fonts, images, media, frames and requests (decision 0023). A site
 * is as the engine keeps it, `example.com` or `*.example.com`: a policy's own words for both.
 */
export function pagePolicy(domains: readonly string[]): string {
  if (domains.length === 0) return COMPONENT_CSP;
  const sites = domains.map((domain) => `https://${domain}`).join(' ');
  return [
    "default-src 'none'",
    `script-src 'unsafe-inline' blob: ${sites}`,
    `style-src 'unsafe-inline' blob: ${sites}`,
    `img-src data: blob: ${sites}`,
    `font-src data: blob: ${sites}`,
    `media-src data: blob: ${sites}`,
    `frame-src ${sites}`,
    `connect-src ${sites}`,
  ]
    .join('; ')
    .concat(';');
}

/** A whole document (`<!doctype`, `<html`, `<head` or `<body`), or a fragment of one. */
function isDocument(html: string): boolean {
  return /^\s*(<!--[\s\S]*?-->\s*)*<(!doctype|html|head|body)[\s>]/i.test(html);
}

/**
 * The page's frame's document. What comes before the page's own `<html>` the parser puts in its
 * head, first: the policy, then the bridge, before any script of the page's runs.
 */
export function buildPageDoc(
  html: string,
  meta: PageMeta,
  domains: readonly string[] = [],
): string {
  const first = [
    '<meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${escapeHtmlAttr(pagePolicy(domains))}">`,
    `<script>${bridgeShim(escapeJsonForScript(meta), `${EDIT}\n${BIND}\n${PAGE_REPORT}`)}</script>`,
  ];
  if (!/<title[\s>]/i.test(html)) first.push(`<title>${escapeHtmlAttr(meta.title)}</title>`);
  if (!isDocument(html)) {
    first.push(
      '<style>body { font-family: system-ui, -apple-system, "Segoe UI", sans-serif; }</style>',
    );
  }
  const own = html.replace(/^\s*<!doctype[^>]*>/i, '');
  return `<!doctype html>\n${first.join('\n')}\n${own}`;
}
