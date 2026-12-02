// Find (DOCS-FIND-002): Word's Navigation pane, at the pages' left. What is typed in its box is
// found as it is typed, the match at or after the selection selected; Enter and the arrows go
// to the next and previous, round the document; its results are listed, each in its words.
// The keyboard stays in the pane: the selection is put on the match, shown, and is in the text
// when the keyboard goes back to it (Escape, ✕).

import { useLayoutEffect, useMemo, useRef } from 'react';

import { useEditor } from '../sheet/editor.tsx';
import { PanelIcon } from '../sheet/find/icons.tsx';
import { TaskPane } from '../sheet/ribbon/hosts.tsx';
import { Icon } from '../sheet/ribbon/Icon.tsx';
import { useDocView } from './docState.ts';
import {
  contextOf,
  findAll,
  type FindOptions,
  type Found,
  matchAt,
  resultsText,
  selectionOf,
  stepMatch,
} from './find.ts';
import { setFind, useFind } from './findState.ts';
import type { DocIndex } from './model.ts';

/** Past it, the list would take long to draw: the count still has them all. */
const MOST_LISTED = 500;

const keepFocus = (e: { preventDefault: () => void }) => e.preventDefault();

export function FindPane() {
  const editor = useEditor();
  const find = useFind();
  const { index, finder, selection } = useDocView();
  const { query, matchCase, wholeWord, opened } = find;
  const options: FindOptions = { matchCase, wholeWord };

  const matches = useMemo(
    () => (index === undefined ? [] : findAll(index, query, { matchCase, wholeWord })),
    [index, query, matchCase, wholeWord],
  );
  const current =
    index === undefined || selection === undefined ? -1 : matchAt(index, matches, selection);

  /** Selects the next match (or the previous), from the selection as it is now. */
  function go(direction: 1 | -1, inclusive = false, found: readonly Found[] = matches) {
    const now = finder?.current();
    const at = finder?.selection();
    if (now === undefined || at === undefined || finder === undefined) return;
    const i = stepMatch(now, found, now.ordered(at).start, direction, inclusive);
    const match = found[i];
    if (match !== undefined) finder.select(selectionOf(match));
  }

  /** Searched as it is typed, or as an option changes. */
  function search(next: { query?: string } & Partial<FindOptions>) {
    setFind(next);
    const now = finder?.current();
    if (now === undefined) return;
    const found = findAll(now, next.query ?? query, { ...options, ...next });
    go(1, true, found);
  }

  function close() {
    setFind({ pane: false });
    editor.focusGrid();
  }

  return (
    <TaskPane title="Navigation" close={close}>
      <div className="doc-find">
        <SearchBox
          // Made again at each opening (Ctrl+F again), it takes the keyboard.
          key={opened}
          query={query}
          search={(text) => search({ query: text })}
          go={go}
        />
        <label className="x-check">
          <input
            type="checkbox"
            checked={matchCase}
            onChange={(e) => search({ matchCase: e.currentTarget.checked })}
          />
          Match case
        </label>
        <label className="x-check">
          <input
            type="checkbox"
            checked={wholeWord}
            onChange={(e) => search({ wholeWord: e.currentTarget.checked })}
          />
          Whole words only
        </label>
        {query === '' ? null : (
          <div className="doc-find-count">
            <span role="status">{resultsText(current, matches.length)}</span>
            <button
              type="button"
              className="x-pane-button"
              aria-label="Previous result"
              disabled={matches.length === 0}
              onPointerDown={keepFocus}
              onClick={() => go(-1)}
            >
              <PanelIcon name="up" />
            </button>
            <button
              type="button"
              className="x-pane-button"
              aria-label="Next result"
              disabled={matches.length === 0}
              onPointerDown={keepFocus}
              onClick={() => go(1)}
            >
              <PanelIcon name="down" />
            </button>
          </div>
        )}
        {index === undefined || matches.length === 0 ? null : (
          <Results
            index={index}
            matches={matches}
            current={current}
            choose={(m) => finder?.select(selectionOf(m))}
          />
        )}
      </div>
    </TaskPane>
  );
}

function SearchBox({
  query,
  search,
  go,
}: {
  query: string;
  search: (text: string) => void;
  go: (direction: 1 | -1) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  return (
    <div className="doc-find-box">
      <Icon icon="find" />
      <input
        ref={input}
        role="searchbox"
        aria-label="Search document"
        placeholder="Search document"
        spellCheck={false}
        value={query}
        onChange={(e) => search(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
          e.preventDefault();
          go(e.shiftKey ? -1 : 1);
        }}
      />
    </div>
  );
}

function Results({
  index,
  matches,
  current,
  choose,
}: {
  index: DocIndex;
  matches: readonly Found[];
  current: number;
  choose: (match: Found) => void;
}) {
  return (
    <ul className="doc-find-results" aria-label="Results">
      {matches.slice(0, MOST_LISTED).map((m, i) => {
        const { before, match, after } = contextOf(index, m);
        return (
          <li key={`${m.paragraph}:${m.from}`} aria-current={i === current || undefined}>
            <button type="button" onPointerDown={keepFocus} onClick={() => choose(m)}>
              {before}
              <strong>{match}</strong>
              {after}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
