// The comment card beside a cell, as in Sheets. It shows the thread of the cell hovered, or else
// of the active cell; Insert comment opens it on the active cell to write a new thread, or a
// reply to the cell's open one. Escape closes it and gives the keyboard back to the cells.

import { type CellRef, type CommentThread, fromA1, toA1 } from '@usual-office/core';
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { type Editor, useEditor } from '../editor.tsx';
import type { Selection } from '../gridSelection.ts';
import { SheetIcon } from '../SheetIcon.tsx';
import { currentAuthor } from './author.ts';
import { closeCommentRequest, openThreadAt, threadsOf, useCommentRequest } from './threads.ts';
import { commentTime } from './time.ts';
import './comments.css';

/** How long a hovered cell's card stays once the pointer leaves it, to reach the card. */
const HOVER_GRACE = 300;
/** The gap between the cell and its card. */
const GAP = 6;
/** The least space kept between the card and the window's edges. */
const MARGIN = 8;

const sameCell = (a: CellRef | undefined, b: CellRef | undefined) =>
  a !== undefined && b !== undefined && a.row === b.row && a.col === b.col;

/** A cell of the grid under the pointer, read from the cell drawn there. */
function cellUnder(target: EventTarget | null): CellRef | undefined {
  if (!(target instanceof Element)) return;
  const label = target.closest('.grid [role="gridcell"]')?.getAttribute('aria-label');
  return label ? fromA1(label) : undefined;
}

/** Puts the card beside its cell: on the right if it fits, else on the left; hidden when the
 * cell is out of the grid's view. */
function place(card: HTMLElement, at: CellRef) {
  const grid = document.querySelector<HTMLElement>('[role="grid"]');
  const label = toA1(at.row, at.col);
  const cell = grid?.querySelector<HTMLElement>(`[role="gridcell"][aria-label="${label}"]`);
  const view = grid?.getBoundingClientRect();
  const rect = cell?.getBoundingClientRect();
  if (
    rect === undefined ||
    view === undefined ||
    rect.bottom <= view.top ||
    rect.top >= view.bottom ||
    rect.right <= view.left ||
    rect.left >= view.right
  ) {
    card.style.visibility = 'hidden';
    return;
  }
  const { width, height } = card.getBoundingClientRect();
  const right = rect.right + GAP;
  const left =
    right + width <= innerWidth - MARGIN ? right : Math.max(MARGIN, rect.left - GAP - width);
  const top = Math.max(MARGIN, Math.min(rect.top, innerHeight - MARGIN - height));
  card.style.left = `${left}px`;
  card.style.top = `${top}px`;
  card.style.visibility = '';
}

export function CommentCard() {
  const editor = useEditor();
  const { active } = editor.selection;
  const request = useCommentRequest();
  const threads = threadsOf(editor);
  const card = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<CellRef>();
  // The cell whose card has the keyboard: it stays while the keyboard is in it.
  const [pinned, setPinned] = useState<CellRef>();
  // The selection whose card Escape closed: selecting again shows it again.
  const [dismissed, setDismissed] = useState<Selection>();
  // Another sheet shown: the cell hovered or pinned was on the one before, and is not this
  // sheet's cell of the same place.
  const [sheetOf, setSheetOf] = useState(editor.sheet);
  if (sheetOf !== editor.sheet) {
    setSheetOf(editor.sheet);
    setHover(undefined);
    setPinned(undefined);
  }
  // For the handlers below, which are set up once.
  const threadsNow = useRef(threads);
  const targetNow = useRef<CellRef>(undefined);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onMove = (e: PointerEvent) => {
      clearTimeout(timer);
      if (e.target instanceof Element && card.current?.contains(e.target)) return;
      const at = cellUnder(e.target);
      if (at !== undefined && openThreadAt(threadsNow.current, at.row, at.col)) {
        setHover((was) => (sameCell(was, at) ? was : at));
        return;
      }
      timer = setTimeout(() => setHover(undefined), HOVER_GRACE);
    };
    // The grid's scroll, and the window's size, move the cell.
    const replace = () => {
      if (card.current !== null && targetNow.current !== undefined) {
        place(card.current, targetNow.current);
      }
    };
    document.addEventListener('pointermove', onMove);
    document.addEventListener('scroll', replace, true);
    window.addEventListener('resize', replace);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('scroll', replace, true);
      window.removeEventListener('resize', replace);
    };
  }, [card, threadsNow, targetNow]);

  // A request holds while the selection it was made on does.
  const requested = request?.selection === editor.selection ? request : undefined;
  const hasThread = (at: CellRef | undefined) =>
    at !== undefined && openThreadAt(threads, at.row, at.col) !== undefined;
  const target: CellRef | undefined =
    requested ??
    (hasThread(pinned) ? pinned : undefined) ??
    (hasThread(hover) ? hover : undefined) ??
    (hasThread(active) && dismissed !== editor.selection ? active : undefined);
  const thread = target && openThreadAt(threads, target.row, target.col);

  useLayoutEffect(() => {
    threadsNow.current = threads;
    targetNow.current = target;
    if (card.current !== null && target !== undefined) place(card.current, target);
  });

  if (target === undefined) return null;

  function close() {
    closeCommentRequest();
    setPinned(undefined);
    setHover(undefined);
    setDismissed(editor.selection);
    editor.focusGrid();
  }

  /** After posting: the card shows the cell's thread, and the cells have the keyboard. */
  function done() {
    closeCommentRequest();
    setPinned(undefined);
    editor.focusGrid();
  }

  return (
    <div
      ref={card}
      className="comment-card"
      role="dialog"
      aria-label="Comment"
      onFocus={() => setPinned(target)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setPinned(undefined);
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.defaultPrevented) return;
        e.preventDefault();
        close();
      }}
    >
      {thread === undefined ? (
        <NewComment
          key={`new:${target.row}:${target.col}`}
          editor={editor}
          at={target}
          onDone={done}
          onCancel={close}
        />
      ) : (
        <Thread
          key={thread.id}
          editor={editor}
          thread={thread}
          focusReply={requested?.n}
          onDone={done}
          onCancel={() => (requested === undefined ? editor.focusGrid() : close())}
        />
      )}
    </div>
  );
}

function NewComment({
  editor,
  at,
  onDone,
  onCancel,
}: {
  editor: Editor;
  at: CellRef;
  onDone: () => void;
  onCancel: () => void;
}) {
  const author = currentAuthor();
  return (
    <div className="comment-message">
      <Byline author={author} />
      <Composer
        label="Comment"
        submit="Comment"
        focus={1}
        onCancel={onCancel}
        onSubmit={(text) => {
          const applied = editor.apply({
            type: 'addComment',
            sheet: editor.sheet,
            row: at.row,
            col: at.col,
            id: crypto.randomUUID(),
            author,
            text,
            at: Date.now(),
          });
          if (applied) onDone();
        }}
      />
    </div>
  );
}

function Thread({
  editor,
  thread,
  focusReply,
  onDone,
  onCancel,
}: {
  editor: Editor;
  thread: CommentThread;
  /** Set when Insert comment asked to reply: the reply box takes the keyboard. */
  focusReply: number | undefined;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      {thread.messages.map((message, i) => (
        <Message
          key={message.id}
          editor={editor}
          message={message}
          first={i === 0}
          onResolve={() => {
            if (editor.apply({ type: 'resolveThread', thread: thread.id, resolved: true })) {
              onDone();
            }
          }}
          onDelete={() => {
            if (i === 0) setConfirming(true);
            else {
              editor.apply({ type: 'deleteComment', id: message.id });
              editor.focusGrid();
            }
          }}
        />
      ))}
      <div className="comment-reply">
        <Composer
          label="Reply"
          submit="Reply"
          collapsed
          focus={focusReply}
          onCancel={onCancel}
          onSubmit={(text) => {
            const applied = editor.apply({
              type: 'replyComment',
              thread: thread.id,
              id: crypto.randomUUID(),
              author: currentAuthor(),
              text,
              at: Date.now(),
            });
            if (applied) onDone();
          }}
        />
      </div>
      {confirming ? (
        <ConfirmDelete
          onClose={(remove) => {
            setConfirming(false);
            if (remove) editor.apply({ type: 'deleteComment', id: thread.id });
            editor.focusGrid();
          }}
        />
      ) : null}
    </>
  );
}

function Byline({ author, children }: { author: string; children?: ReactNode }) {
  return (
    <div className="comment-byline">
      <span className="comment-avatar" aria-hidden="true">
        {author.charAt(0).toLocaleUpperCase()}
      </span>
      <span className="comment-who">
        <span className="comment-author">{author}</span>
        {children}
      </span>
    </div>
  );
}

function Message({
  editor,
  message,
  first,
  onResolve,
  onDelete,
}: {
  editor: Editor;
  message: CommentThread['messages'][number];
  first: boolean;
  onResolve: () => void;
  onDelete: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const shown = new Date(message.at);
  return (
    <div className="comment-message" role="article">
      <div className="comment-head">
        <Byline author={message.author}>
          <time className="comment-time" dateTime={shown.toISOString()}>
            {commentTime(message.at)}
          </time>
        </Byline>
        <div className="comment-actions">
          {first ? (
            <button type="button" className="comment-icon" aria-label="Resolve" onClick={onResolve}>
              <SheetIcon name="check" size={18} />
            </button>
          ) : null}
          <MoreMenu onEdit={() => setEditing(true)} onDelete={onDelete} />
        </div>
      </div>
      {editing ? (
        <Composer
          label="Edit comment"
          submit="Save"
          initial={message.text}
          focus={1}
          onCancel={() => setEditing(false)}
          onSubmit={(text) => {
            const applied =
              text === message.text ||
              editor.apply({ type: 'editComment', id: message.id, text, at: Date.now() });
            if (applied) {
              setEditing(false);
              editor.focusGrid();
            }
          }}
        />
      ) : (
        <p className="comment-text">{message.text}</p>
      )}
    </div>
  );
}

function MoreMenu({ onEdit, onDelete }: { onEdit: () => void; onDelete: () => void }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (open) menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, [open]);

  function choose(run: () => void) {
    setOpen(false);
    run();
  }

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]'));
    const at = items.findIndex((item) => item === document.activeElement);
    if (e.key === 'Escape') {
      // The menu closes; the card stays.
      e.preventDefault();
      setOpen(false);
      button.current?.focus();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      items[(at + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
    }
  }

  return (
    <div
      className="comment-more"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={button}
        type="button"
        className="comment-icon"
        aria-label="More options"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((was) => !was)}
      >
        <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
          <circle cx="9" cy="4" r="1.5" fill="currentColor" />
          <circle cx="9" cy="9" r="1.5" fill="currentColor" />
          <circle cx="9" cy="14" r="1.5" fill="currentColor" />
        </svg>
      </button>
      {open ? (
        <div
          ref={menu}
          className="comment-menu"
          role="menu"
          aria-label="More options"
          onKeyDown={onKey}
        >
          <button type="button" role="menuitem" tabIndex={-1} onClick={() => choose(onEdit)}>
            Edit
          </button>
          <button type="button" role="menuitem" tabIndex={-1} onClick={() => choose(onDelete)}>
            Delete
          </button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * A text box with its buttons. `collapsed` (the reply box) shows the buttons only while it has
 * the keyboard or some text. A new value of `focus` gives it the keyboard.
 */
function Composer({
  label,
  submit,
  initial = '',
  collapsed = false,
  focus,
  onSubmit,
  onCancel,
}: {
  label: string;
  submit: string;
  initial?: string;
  collapsed?: boolean;
  focus?: number | undefined;
  onSubmit: (text: string) => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState(initial);
  const [focused, setFocused] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const empty = text.trim() === '';

  // After the card is placed: a card out of sight cannot take the keyboard.
  useEffect(() => {
    if (focus === undefined) return;
    const el = box.current;
    el?.focus();
    el?.setSelectionRange(el.value.length, el.value.length);
  }, [focus]);

  function post() {
    if (empty) return;
    onSubmit(text.trim());
    setText('');
  }

  return (
    <div
      className="comment-composer"
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false);
      }}
    >
      <textarea
        ref={box}
        aria-label={label}
        placeholder={label}
        rows={1}
        value={text}
        onChange={(e) => setText(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            post();
          }
        }}
      />
      {collapsed && !focused && empty ? null : (
        <div className="comment-buttons">
          <button
            type="button"
            onClick={() => {
              setText(initial);
              onCancel();
            }}
          >
            Cancel
          </button>
          <button type="button" className="primary" disabled={empty} onClick={post}>
            {submit}
          </button>
        </div>
      )}
    </div>
  );
}

function ConfirmDelete({ onClose }: { onClose: (remove: boolean) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const answer = useRef(false);

  useLayoutEffect(() => {
    dialog.current?.showModal();
  }, []);

  function close(remove: boolean) {
    answer.current = remove;
    dialog.current?.close();
  }

  return (
    <dialog
      ref={dialog}
      className="sheet-dialog comment-confirm"
      aria-label="Delete comment thread"
      // Its keys are its own: Escape cancels it, not the card around it.
      onKeyDown={(e) => e.stopPropagation()}
      onClose={() => onClose(answer.current)}
    >
      <p>Delete this comment thread?</p>
      <div className="sheet-dialog-actions">
        <button type="button" onClick={() => close(false)}>
          Cancel
        </button>
        <button type="button" className="primary" autoFocus onClick={() => close(true)}>
          Delete
        </button>
      </div>
    </dialog>
  );
}
