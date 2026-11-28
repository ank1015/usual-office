// Links in the grid: the insert link box, the chip a selected link shows (as Sheets' link
// preview: the link, Copy, Edit and Remove), and Ctrl/⌘+click opening a link.

import { fromA1 } from '@usual-office/core';
import { useEffect, useRef, useSyncExternalStore } from 'react';

import { cellKey, type Editor, useEditor } from '../editor.tsx';
import { LinkIcon } from './icons.tsx';
import { LinkBox } from './LinkBox.tsx';
import { hrefOf, linkLabel } from './linkUrl.ts';
import {
  closeLinkBox,
  followLink,
  isOneCell,
  linksOf,
  openLinkBox,
  useLinkBox,
  useLinks,
} from './links.ts';
import { useCellAnchor } from './useCellAnchor.ts';
import './links.css';

const keepFocus = (e: { preventDefault: () => void }) => e.preventDefault();

/** Shown while one cell with a link is selected, and not edited. */
function LinkChip() {
  const editor = useEditor();
  const session = useSyncExternalStore(editor.edit.subscribe, editor.edit.get);
  const links = useLinks();
  const { active } = editor.selection;
  const url = links.get(cellKey(active.row, active.col));
  const shown =
    url !== undefined &&
    session === undefined &&
    editor.contextMenu === undefined &&
    isOneCell(editor.selection, editor.view.merges);
  const chip = useCellAnchor<HTMLDivElement>(
    shown ? { sheet: editor.sheet, ...active } : undefined,
    editor.sheet,
  );
  if (!shown) return null;

  const inside = url.startsWith('#');
  const label = linkLabel(editor.workbook, editor.sheets, editor.sheet, url);
  return (
    <div ref={chip} className="link-chip" role="group" aria-label="Link">
      {inside ? (
        <button
          type="button"
          className="link-chip-url"
          onPointerDown={keepFocus}
          onClick={() => followLink(editor, url)}
        >
          <LinkIcon name={url.includes('range=') ? 'range' : 'sheet'} size={16} />
          <span>{label}</span>
        </button>
      ) : (
        <a
          className="link-chip-url"
          href={hrefOf(url)}
          target="_blank"
          rel="noopener noreferrer"
          onPointerDown={keepFocus}
        >
          <span>{label}</span>
        </a>
      )}
      <button
        type="button"
        className="sheet-tool"
        aria-label="Copy link"
        onPointerDown={keepFocus}
        onClick={() => void navigator.clipboard?.writeText(inside ? url : hrefOf(url))}
      >
        <LinkIcon name="copy" />
      </button>
      <button
        type="button"
        className="sheet-tool"
        aria-label="Edit link"
        onPointerDown={keepFocus}
        onClick={() => openLinkBox(editor)}
      >
        <LinkIcon name="edit" />
      </button>
      <button
        type="button"
        className="sheet-tool"
        aria-label="Remove link"
        onPointerDown={keepFocus}
        onClick={() => editor.apply({ type: 'setLink', sheet: editor.sheet, ...active, url: null })}
      >
        <LinkIcon name="unlink" />
      </button>
    </div>
  );
}

/** Ctrl/⌘+click on a linked cell opens its link, in place of adding the cell to the selection. */
function useOpenOnModClick(editor: Editor) {
  const latest = useRef(editor);
  useEffect(() => {
    latest.current = editor;
  });
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.button !== 0) return;
      const now = latest.current;
      if (now.edit.get() !== undefined) return;
      const cell = e.target instanceof Element ? e.target.closest('.grid [role="gridcell"]') : null;
      const name = cell?.getAttribute('aria-label');
      if (name === null || name === undefined) return;
      const { row, col } = fromA1(name);
      const url = linksOf(now).get(cellKey(row, col));
      if (url === undefined) return;
      // Before the grid's own handler, which would add the cell to the selection.
      e.preventDefault();
      e.stopPropagation();
      followLink(now, url);
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, []);
}

export function LinkLayer() {
  const editor = useEditor();
  const { at, opened } = useLinkBox();
  useOpenOnModClick(editor);
  // The box is this editor's: it does not stay open for the next one.
  useEffect(() => closeLinkBox, []);
  return at === undefined ? <LinkChip /> : <LinkBox key={opened} at={at} />;
}
