// Excel's Show Changes: a task pane, "Changes", with ⋯ and ✕. Under the title the filter (funnel
// ⌄) and what it shows; then a card per change, newest first: who (initials and name), when, and
// what, in words, with a cell's new value (◉) and old (•). Pages of 50, more as it scrolls, and
// the newer changes on top as the room places them. Clicking a card selects where it was.
// Only a server file has a history: one only in this browser says so, and nothing else.

import { toA1 } from '@usual-office/core';
import type { HistoryEntry } from '@usual-office/core/history';
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';

import type { Sync } from '../../sync/session.ts';
import { type Editor, useEditor } from '../editor.tsx';
import { Icon } from '../ribbon/Icon.tsx';
import { Dropdown, type MenuEntry, MenuEntries, useDropdown } from '../ribbon/menu.tsx';
import type { Problem } from './api.ts';
import { ChangesFeed, type FeedState } from './feed.ts';
import { DATE_FILTERS, type Filters, filtersFor, pastDate, queryOf, shows } from './filters.ts';
import { cellsOf, changeTime, linesOf, scopeLabel, type Segment, shownValue } from './format.ts';
import { useOpenFile } from './openFile.ts';
import { colorOf, initialsOfAuthor, uniqueAuthors } from './people.ts';
import { placeOf, typedRange } from './places.ts';
import type { ChangesFilter } from './request.ts';
import './changes.css';

/** What the pane says instead of changes, in one line. */
const PROBLEMS: Record<Problem | 'local', string> = {
  local: 'Changes are shown for files saved to your account.',
  signed_out: 'Sign in to see the changes to this file.',
  no_access: "You don't have access to this file's changes.",
  offline: "You're offline. Changes show when you're back online.",
  unavailable: "Changes can't be shown right now.",
};

export function ChangesPane({ initial }: { initial: ChangesFilter }) {
  const open = useOpenFile();
  if (open === undefined) return null;
  if (open.serverId === undefined) return <p className="x-changes-note">{PROBLEMS.local}</p>;
  return <ServerChanges file={open.serverId} sync={open.sync} initial={initial} />;
}

/** The changes for the server's query of `scope`: fetched again only when that changes. */
function useFeed(file: string, scope: ChangesFilter, sync: Sync | undefined) {
  const key = JSON.stringify(queryOf(scope));
  const feed = useMemo(
    () => new ChangesFeed(file, JSON.parse(key) as ReturnType<typeof queryOf>),
    [file, key],
  );
  useEffect(() => {
    void feed.start();
    const stopPlaced = sync?.onPlaced?.(() => void feed.newer());
    const online = () => {
      if (feed.state.problem !== undefined) void feed.start();
    };
    window.addEventListener('online', online);
    return () => {
      feed.stop();
      stopPlaced?.();
      window.removeEventListener('online', online);
    };
  }, [feed, sync]);
  const state: FeedState = useSyncExternalStore(feed.subscribe, () => feed.state);
  return { feed, state };
}

function ServerChanges({
  file,
  sync,
  initial,
}: {
  file: string;
  sync: Sync | undefined;
  initial: ChangesFilter;
}) {
  const editor = useEditor();
  const [filters, setFilters] = useState(() => filtersFor(initial));
  const { feed, state } = useFeed(file, filters.scope, sync);
  const [now] = useState(() => Date.now());

  const { entries } = state;
  const shown = entries.filter((entry) => shows(entry, filters, now));
  const more = state.more && !pastDate(entries, filters, now);

  // More as the end of the list comes into view, and again after each page while it is in view:
  // the end is made again with each page, and an observer reports where it is as it starts.
  const canLoad = more && !state.loading && state.problem === undefined;
  const observeEnd = useCallback(
    (target: HTMLDivElement | null) => {
      if (target === null || !canLoad) return;
      const observer = new IntersectionObserver(
        ([seen]) => {
          if (seen?.isIntersecting === true) void feed.older();
        },
        // In the pane's scrolling body, a little before its end.
        { root: target.closest('.x-pane-body'), rootMargin: '0px 0px 200px 0px' },
      );
      observer.observe(target);
      return () => observer.disconnect();
    },
    [feed, canLoad],
  );

  const sheetName = (id: string) => editor.sheets.find((s) => s.id === id)?.name ?? id;
  const { problem } = state;

  return (
    <div className="x-changes">
      <FilterRow
        filters={filters}
        setFilters={setFilters}
        label={scopeLabel(filters.scope, sheetName)}
        entries={entries}
      />
      {problem !== undefined && entries.length === 0 ? (
        <p className="x-changes-note">{PROBLEMS[problem]}</p>
      ) : (
        <>
          <ul className="x-changes-list" aria-label="Changes" aria-busy={state.loading}>
            {shown.map((entry) => (
              <ChangeCard key={entry.seq} entry={entry} now={now} />
            ))}
          </ul>
          {state.loading ? null : problem !== undefined ? (
            <p className="x-changes-note">{PROBLEMS[problem]}</p>
          ) : more ? null : (
            <p className="x-changes-end">
              {shown.length === 0
                ? "We didn't find any changes."
                : "We didn't find any more changes."}
            </p>
          )}
        </>
      )}
      <div key={entries.length} ref={observeEnd} className="x-changes-sentinel" />
    </div>
  );
}

function Words({ segments }: { segments: Segment[] }) {
  return segments.map((segment, i) =>
    segment.chip ? (
      <strong key={i} className="x-change-chip">
        {segment.text}
      </strong>
    ) : segment.strong ? (
      <strong key={i}>{segment.text}</strong>
    ) : (
      segment.text
    ),
  );
}

/** Selects where a change was, on its sheet, as following a link to a place does. */
function goTo(editor: Editor, entry: HistoryEntry) {
  const place = placeOf(entry);
  if (place === undefined || !editor.sheets.some((s) => s.id === place.sheet)) return;
  const { range } = place;
  const active = { row: range.startRow, col: range.startCol };
  const select = () => {
    editor.goToCell.current?.(active);
    editor.setSelection({ active, prior: [], last: range });
  };
  if (place.sheet === editor.sheet) {
    select();
    editor.focusGrid();
    return;
  }
  editor.openSheet(place.sheet);
  editor.setSelection({ active, prior: [], last: range });
  // The sheet's grid is made afresh: it scrolls once it is there.
  requestAnimationFrame(select);
}

function ChangeCard({ entry, now }: { entry: HistoryEntry; now: number }) {
  const editor = useEditor();
  const lines = linesOf(entry);
  return (
    <li>
      <button
        type="button"
        className="x-change"
        onPointerDown={(e) => e.preventDefault()}
        onClick={() => goTo(editor, entry)}
      >
        <span className="x-change-head">
          <span
            className="x-change-badge"
            aria-hidden="true"
            style={{ background: colorOf(entry.author) }}
          >
            {initialsOfAuthor(entry.author)}
          </span>
          <span className="x-change-who">{entry.author.name}</span>
          <span className="x-change-time">{changeTime(entry.at, { now })}</span>
        </span>
        {lines.map((line, i) => (
          <span key={i} className="x-change-line">
            <Icon icon={line.icon} size={16} />
            <span>
              <Words segments={line.segments} />
            </span>
          </span>
        ))}
        {entry.items.map((item, i) => {
          if (item.kind !== 'cells') return null;
          const { cells, more } = cellsOf(item);
          return (
            <span key={`cells${i}`} className="x-change-cells">
              {cells.map((cell) => (
                <span
                  key={cell.address}
                  className="x-change-cell"
                  data-many={item.count > 1 || undefined}
                >
                  {item.count > 1 ? <span className="x-change-address">{cell.address}</span> : null}
                  <span className="x-change-value" data-value="new">
                    {shownValue(cell.after)}
                  </span>
                  <span className="x-change-value" data-value="old">
                    {shownValue(cell.before)}
                  </span>
                </span>
              ))}
              {more === undefined ? null : <span className="x-change-more">{more}</span>}
            </span>
          );
        })}
      </button>
    </li>
  );
}

/** The filter button, funnel ⌄, its menu, and what the pane shows. */
function FilterRow({
  filters,
  setFilters,
  label,
  entries,
}: {
  filters: Filters;
  setFilters: (filters: Filters) => void;
  label: string;
  entries: readonly HistoryEntry[];
}) {
  const editor = useEditor();
  const menu = useDropdown();
  const set = (next: Partial<Filters>) => setFilters({ ...filters, ...next });
  const scope = filters.scope;
  const selected = editor.ranges.at(-1);
  const selection =
    selected === undefined
      ? undefined
      : selected.startRow === selected.endRow && selected.startCol === selected.endCol
        ? toA1(selected.startRow, selected.startCol)
        : `${toA1(selected.startRow, selected.startCol)}:${toA1(selected.endRow, selected.endCol)}`;
  const editors = uniqueAuthors(entries.map((e) => e.author));

  const entriesOf = (): MenuEntry[] => [
    {
      type: 'custom',
      label: 'Filter changes',
      render: (close) => (
        <div className="x-changes-menu-head">
          <span>Filter changes</span>
          <button
            type="button"
            className="x-changes-clear"
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => {
              setFilters(filtersFor({ scope: 'workbook' }));
              close();
            }}
          >
            Clear all
          </button>
        </div>
      ),
    },
    {
      label: 'Edited by agents',
      icon: 'insert:component',
      checked: filters.agents,
      run: () => set({ agents: !filters.agents }),
    },
    {
      label: 'Range',
      icon: 'insert:table',
      submenu: () => [
        ...(selection === undefined
          ? []
          : [
              {
                label: 'Selected range',
                note: selection,
                checked:
                  scope.scope === 'range' &&
                  scope.sheet === editor.sheet &&
                  scope.range === selection,
                run: () =>
                  set({ scope: { scope: 'range', sheet: editor.sheet, range: selection } }),
              },
            ]),
        {
          type: 'custom',
          label: 'Enter a range',
          render: (close) => (
            <RangeInput
              initial={scope.scope === 'range' ? scope.range : ''}
              choose={(typed) => {
                const found = typedRange(typed, editor.sheets, editor.sheet);
                if (found === undefined) return false;
                set({ scope: { scope: 'range', ...found } });
                close();
                return true;
              }}
            />
          ),
        },
      ],
    },
    {
      label: 'Sheet',
      icon: 'all-sheets',
      submenu: () =>
        editor.sheets.map((sheet) => ({
          label: sheet.name,
          checked: scope.scope === 'sheet' && scope.sheet === sheet.id,
          run: () => set({ scope: { scope: 'sheet', sheet: sheet.id } }),
        })),
    },
    {
      label: 'Editor',
      icon: 'layout:share',
      disabled: editors.length === 0,
      submenu: () =>
        editors.map((author) => {
          const chosen = filters.editors.includes(author.id);
          return {
            label: author.name,
            checked: chosen,
            keepOpen: true,
            run: () =>
              set({
                editors: chosen
                  ? filters.editors.filter((id) => id !== author.id)
                  : [...filters.editors, author.id],
              }),
          };
        }),
    },
    {
      label: 'Date',
      icon: 'nf-short-date',
      submenu: () =>
        DATE_FILTERS.map(({ date, label: name }) => ({
          label: name,
          checked: filters.date === date,
          run: () => set({ date }),
        })),
    },
  ];

  return (
    <div className="x-changes-filter">
      <button
        type="button"
        className="x-changes-funnel"
        aria-label="Filter changes"
        aria-haspopup="menu"
        aria-expanded={menu.open}
        onPointerDown={(e) => e.preventDefault()}
        onClick={(e) => menu.toggle(e.currentTarget)}
      >
        <Icon icon="filter" size={16} />
        <Icon icon="chevron-down" size={12} />
      </button>
      <span className="x-changes-scope">{label}</span>
      <Dropdown state={menu} label="Filter changes">
        {() => <MenuEntries entries={entriesOf()} />}
      </Dropdown>
    </div>
  );
}

/** Where a range is typed: Enter filters to it, when it is one. */
function RangeInput({ initial, choose }: { initial: string; choose: (typed: string) => boolean }) {
  const [text, setText] = useState(initial);
  const [wrong, setWrong] = useState(false);
  return (
    <div className="x-changes-range">
      <input
        aria-label="Range"
        placeholder="Enter a range"
        value={text}
        aria-invalid={wrong || undefined}
        onChange={(e) => {
          setText(e.target.value);
          setWrong(false);
        }}
        onKeyDown={(e) => {
          // The menu's keys move among its items: in the box, they are the box's.
          if (e.key !== 'Escape' && e.key !== 'Tab') e.stopPropagation();
          if (e.key === 'Enter') {
            e.preventDefault();
            setWrong(!choose(text));
          }
        }}
      />
    </div>
  );
}
