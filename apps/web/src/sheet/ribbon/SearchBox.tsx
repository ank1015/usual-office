// The top bar's search, as Excel's: it finds the ribbon's commands (every tab's, and the items of
// their menus) by name, and runs the one chosen, on its tab. Option+Q (Alt+Q) puts the keyboard
// in it.

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import { useEditor } from '../editor.tsx';
import { allCommands, type Command, setRibbonTab } from './commands.ts';
import { Icon, type IconRef } from './Icon.tsx';
import { IS_MAC, type MenuItemEntry, searchableItems, shortcutText } from './menu.tsx';

const MOST = 12;

type Result = {
  key: string;
  label: string;
  /** Where it is: "Home › Borders". */
  where: string;
  icon?: IconRef | undefined;
  shortcut?: string | undefined;
  command: Command;
  item?: MenuItemEntry | undefined;
};

const words = (text: string) => text.toLowerCase().split(/\s+/).filter(Boolean);

/** Whether every word typed starts a word of the name (or its keywords), or is in it. */
function matches(query: string[], name: string, keywords: string[] = []) {
  const hay = [name, ...keywords].join(' ').toLowerCase();
  return query.every((w) => hay.includes(w));
}

function search(query: string): Result[] {
  const typed = words(query);
  if (typed.length === 0) return [];
  const results: Result[] = [];
  const seen = new Set<string>();
  const add = (result: Result) => {
    const id = `${result.where}|${result.label}`;
    if (seen.has(id)) return;
    seen.add(id);
    results.push(result);
  };
  const commands = allCommands();
  for (const command of commands) {
    if (command.disabled && command.entries === undefined) continue;
    if (
      matches(typed, command.label, command.keywords) &&
      (command.run !== undefined || command.open !== undefined)
    )
      add({
        key: `${command.tab}|${command.label}`,
        label: command.label,
        where: command.tab,
        icon: command.icon,
        shortcut: command.shortcut,
        command,
      });
  }
  for (const command of commands) {
    if (command.entries === undefined) continue;
    for (const { entry, path } of searchableItems(command.entries())) {
      if (!matches(typed, entry.label, entry.keywords)) continue;
      add({
        key: `${command.tab}|${command.label}|${path.join('|')}|${entry.label}`,
        label: entry.label,
        where: [command.tab, command.label, ...path].join(' › '),
        icon: entry.icon ?? command.icon,
        shortcut: entry.shortcut,
        command,
        item: entry,
      });
    }
  }
  // The names that start with what was typed first.
  const first = typed[0] ?? '';
  return results
    .map((r, i) => ({ r, i, starts: r.label.toLowerCase().startsWith(first) ? 0 : 1 }))
    .sort((a, b) => a.starts - b.starts || a.i - b.i)
    .slice(0, MOST)
    .map(({ r }) => r);
}

export function SearchBox() {
  const editor = useEditor();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  // The commands are read again on each search: they change as the editor does.
  const results = useMemo(() => (open ? search(query) : []), [open, query, editor.version]);

  useEffect(() => {
    // Captured, before the cells take Option+Q as typing (on a Mac it types œ).
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.code !== 'KeyQ') return;
      e.preventDefault();
      e.stopPropagation();
      input.current?.focus();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  function leave() {
    setQuery('');
    setOpen(false);
    editor.focusGrid();
  }

  function run(result: Result) {
    leave();
    const { command, item } = result;
    // On its tab, shown, so that what it opens is under its button.
    flushSync(() => setRibbonTab({ tab: command.tab, collapsed: false }));
    if (item !== undefined) item.run?.();
    else if (command.run !== undefined) command.run();
    else command.open?.();
  }

  const active = results[Math.min(at, results.length - 1)];

  return (
    <div className="x-search" role="search" aria-label="Search" data-open={open && results.length > 0 ? true : undefined}>
      <Icon icon="search" size={16} />
      <input
        ref={input}
        type="search"
        role="combobox"
        aria-label="Search for tools, help, and more"
        aria-expanded={open && results.length > 0}
        aria-controls={`${id}-results`}
        aria-activedescendant={active === undefined ? undefined : `${id}-${results.indexOf(active)}`}
        placeholder={`Search for tools, help, and more (${IS_MAC ? 'Option' : 'Alt'} + Q)`}
        value={query}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onChange={(e) => {
          setQuery(e.currentTarget.value);
          setAt(0);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            leave();
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            const n = results.length;
            if (n > 0) setAt((i) => (Math.min(i, n - 1) + (e.key === 'ArrowDown' ? 1 : n - 1)) % n);
          } else if (e.key === 'Enter') {
            e.preventDefault();
            if (active !== undefined) run(active);
          }
        }}
      />
      {open && results.length > 0 ? (
        <div className="x-search-results" id={`${id}-results`} role="listbox" aria-label="Actions">
          <div className="x-menu-heading" role="presentation">
            Actions
          </div>
          {results.map((result, i) => (
            <div
              key={result.key}
              id={`${id}-${i}`}
              role="option"
              aria-selected={result === active}
              aria-label={result.label}
              className="x-search-result"
              onPointerDown={(e) => e.preventDefault()}
              onPointerEnter={() => setAt(i)}
              onClick={() => run(result)}
            >
              <span className="x-menu-icon">
                {result.icon === undefined ? null : <Icon icon={result.icon} />}
              </span>
              <span className="x-menu-text">{result.label}</span>
              <span className="x-search-where">
                {result.shortcut === undefined
                  ? result.where
                  : `${shortcutText(result.shortcut)} · ${result.where}`}
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
