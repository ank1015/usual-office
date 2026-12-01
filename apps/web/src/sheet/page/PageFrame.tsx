// A page, running in its frame (decision 0021): it reads the workbook's sheets through
// `window.usual`, over a port of its port, and is sent what its bindings and the ranges it read
// show each time they change. Changing cells from a page comes later: it is refused.

import type { DataRange, Page, Workbook } from '@usual-office/core';
import { useCallback, useEffect, useMemo, useRef } from 'react';

import {
  type BridgeRequest,
  type CellSnapshot,
  type HostMessage,
  readCellByAddress,
  readDataRange,
  resolveRangeAddress,
} from '../component/bridge.ts';
import { useEditor } from '../editor.tsx';
import { buildPageDoc, type PageMeta } from './pageDoc.ts';
import { setPageView } from './pageView.ts';

/** What the page's bindings show, and a digest of those and of the ranges it read. */
function snapshot(workbook: Workbook, page: Page, watched: Map<string, DataRange>) {
  const bindings: Record<string, CellSnapshot[][]> = {};
  for (const binding of page.bindings ?? []) {
    try {
      bindings[binding.name] = readDataRange(workbook, binding.source);
    } catch {
      // A range too big to send is not sent; reading it says why.
    }
  }
  const read: Record<string, unknown> = {};
  for (const [key, data] of watched) {
    try {
      read[key] = readDataRange(workbook, data);
    } catch {
      read[key] = null;
    }
  }
  return { bindings, digest: JSON.stringify({ bindings, read }) };
}

const NOT_YET = "A page can't change cells yet.";

/** An address a page reads names its sheet: a page has no cells of its own. */
function named(address: string): string {
  if (!address.includes('!')) {
    throw new Error(`Name the sheet, as in Sheet1!${address}: a page has no cells`);
  }
  return address;
}

export function PageFrame({ id, title, page }: { id: string; title: string; page: Page }) {
  const editor = useEditor();
  const { workbook, version } = editor;
  const frame = useRef<HTMLIFrameElement>(null);
  const portRef = useRef<MessagePort | null>(null);
  const watched = useRef(new Map<string, DataRange>());
  const sent = useRef<string | undefined>(undefined);
  const latest = useRef({ editor, page });
  useEffect(() => {
    latest.current = { editor, page };
  });

  const meta = useMemo<PageMeta>(
    () => ({ id, title, kind: 'page', bindings: (page.bindings ?? []).map((b) => b.name) }),
    [id, title, page.bindings],
  );
  // Made again (and the page started again) only when its HTML or name changes: what its cells
  // show reaches it over the port.
  const doc = useMemo(() => buildPageDoc(page.html, meta), [page.html, meta]);

  // After each change: what changed of what it shows.
  useEffect(() => {
    const port = portRef.current;
    if (port === null) return;
    const { bindings, digest } = snapshot(workbook, page, watched.current);
    if (digest === sent.current) return;
    sent.current = digest;
    port.postMessage({ kind: 'change', version, bindings } satisfies HostMessage);
  }, [workbook, version, page]);

  useEffect(
    () => () => {
      portRef.current?.close();
      portRef.current = null;
    },
    [],
  );

  const loaded = useCallback(() => {
    const window = frame.current?.contentWindow;
    if (window == null) return;
    portRef.current?.close();
    watched.current.clear();
    const channel = new MessageChannel();
    const port = channel.port1;
    portRef.current = port;
    port.addEventListener('message', (event: MessageEvent<BridgeRequest>) => {
      const message = event.data;
      if (typeof message !== 'object' || message === null) return;
      // Escape in the page: at full screen, back to the editor.
      if (message.kind === 'blur') setPageView({ full: false });
      if (message.kind !== 'request') return;
      const reply = (result: { ok: true; value: unknown } | { ok: false; error: string }) =>
        port.postMessage({ kind: 'response', id: message.id, ...result } satisfies HostMessage);
      const { editor: now, page: current } = latest.current;
      // An address names its sheet: a page has no cells of its port.
      const host = { workbook: now.workbook, sheet: '', sheets: now.sheets };
      try {
        switch (message.method) {
          case 'getBinding': {
            const binding = (current.bindings ?? []).find((b) => b.name === message.name);
            if (binding === undefined) throw new Error(`No binding is named "${message.name}"`);
            reply({ ok: true, value: readDataRange(now.workbook, binding.source) });
            return;
          }
          case 'getCell': {
            const { snapshot: cell, source } = readCellByAddress(host, named(message.address));
            watched.current.set(JSON.stringify(source), source);
            reply({ ok: true, value: cell });
            return;
          }
          case 'getRange': {
            const source = resolveRangeAddress(host, named(message.address));
            const cells = readDataRange(now.workbook, source);
            watched.current.set(JSON.stringify(source), source);
            reply({ ok: true, value: cells });
            return;
          }
          case 'setCell':
          case 'setCells':
          case 'clearRange':
            reply({ ok: false, error: NOT_YET });
            return;
        }
      } catch (error) {
        reply({ ok: false, error: error instanceof Error ? error.message : String(error) });
      }
    });
    port.start();
    window.postMessage({ type: 'usual:init' }, '*', [channel.port2]);
    const { editor: now, page: current } = latest.current;
    const { bindings, digest } = snapshot(now.workbook, current, watched.current);
    sent.current = digest;
    port.postMessage({ kind: 'change', version: now.version, bindings } satisfies HostMessage);
  }, []);

  return (
    <iframe
      key={doc}
      ref={frame}
      className="page-frame"
      title={title}
      sandbox="allow-scripts"
      srcDoc={doc}
      onLoad={loaded}
    />
  );
}
