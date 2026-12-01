// A page's document, as its frame runs it (decision 0021): the page's own HTML, after what the
// frame needs first. In a frame of its own (`sandbox="allow-scripts"`, no same origin), with no
// network (the components' policy), and `window.usual`, its bridge to the workbook. Elements
// with `data-bind="<binding>"` show what the binding's cells show, kept up to date.

import {
  bridgeShim,
  COMPONENT_CSP,
  escapeHtmlAttr,
  escapeJsonForScript,
} from '../component/bridge.ts';

/** What `usual.meta` is in a page. */
export type PageMeta = {
  id: string;
  title: string;
  kind: 'page';
  bindings: string[];
};

/**
 * Fills `[data-bind]` elements from the bindings (or from an address, `Sheet1!B2`): a table gets
 * a row for each of the range's rows, a list an item for each cell, anything else the text of
 * its cell (of its cells, joined by ", "). Elements added later are filled as they come; what
 * filling adds is not.
 */
const BIND = `(function(){
  let shown = null;
  const text = (cell) => (cell ? String(cell.display) : '');
  function fill(el, grid) {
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
  new MutationObserver((records) => {
    const added = records.some((record) => [...record.addedNodes].some((node) =>
      node.nodeType === 1 && (node.matches('[data-bind]') || node.querySelector('[data-bind]'))));
    if (added) bindAll();
  }).observe(document, { childList: true, subtree: true });
})();`;

/** A whole document (`<!doctype`, `<html`, `<head` or `<body`), or a fragment of one. */
function isDocument(html: string): boolean {
  return /^\s*(<!--[\s\S]*?-->\s*)*<(!doctype|html|head|body)[\s>]/i.test(html);
}

/**
 * The page's frame's document. What comes before the page's own `<html>` the parser puts in its
 * head, first: the policy, then the bridge, before any script of the page's runs.
 */
export function buildPageDoc(html: string, meta: PageMeta): string {
  const first = [
    '<meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${COMPONENT_CSP}">`,
    `<script>${bridgeShim(escapeJsonForScript(meta))}</script>`,
    `<script>${BIND}</script>`,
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
