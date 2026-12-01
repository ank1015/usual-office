// A page's Data tab and pane (decision 0024): its bindings, each changed as one change
// (`setPageBinding`); the elements that show cells, and what each shows or why it shows nothing;
// and what the running page read and changed.

import type { ComponentBinding, DataRange, Op, Page } from '@usual-office/core';
import { useEffect, useMemo, useRef, useState } from 'react';

import { readDataRange } from '../component/bridge.ts';
import { useEditor } from '../editor.tsx';
import { Button, Group, RibbonTab } from '../ribbon/controls.tsx';
import { Icon } from '../ribbon/Icon.tsx';
import {
  type Activity,
  addBinding,
  setDataPane,
  useDataPane,
  usePageActivity,
} from './pageData.ts';
import { chooseElement, setPageView } from './pageView.ts';
import { namedRange, type PageHost, rangeText } from './pageWrites.ts';
import './data.css';

export function DataTab() {
  const { open } = useDataPane();
  return (
    <RibbonTab label="Data tools">
      <Group name="Data">
        <Button
          label="Data Pane"
          icon="data:queries-connections"
          text
          pressed={open}
          keywords={['bindings', 'data-bind', 'bound elements', 'read', 'changed']}
          onClick={() => setDataPane(!open)}
        />
        <Button
          label="Add Binding"
          icon="data:add"
          text
          keywords={['binding', 'name a range', 'data-bind']}
          onClick={addBinding}
        />
      </Group>
    </RibbonTab>
  );
}

/** An element of the page's HTML with `data-bind`. */
export type BoundElement = { id: string | null; tag: string; bind: string };

/** The elements of a page's HTML that show cells, in the order they come. */
export function boundElements(html: string): BoundElement[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return [...doc.querySelectorAll('[data-bind]')].map((el) => ({
    id: el.getAttribute('data-uid'),
    tag: el.tagName.toLowerCase(),
    bind: el.getAttribute('data-bind') ?? '',
  }));
}

const FIELDS = new Set(['input', 'select', 'textarea']);
/** How much of what an element shows the pane shows. */
const SHOWN = 80;

/** What an element bound to `bind` shows, or why it shows nothing. */
export function showing(
  host: PageHost,
  bindings: readonly ComponentBinding[],
  element: BoundElement,
): { shows: string } | { nothing: string } {
  let source: DataRange;
  if (element.bind.includes('!')) {
    try {
      source = namedRange(host, element.bind);
    } catch {
      return { nothing: "The address names no sheet's cells" };
    }
  } else {
    const binding = bindings.find((b) => b.name === element.bind);
    if (binding === undefined) return { nothing: 'No binding has the name' };
    source = binding.source;
  }
  let cells;
  try {
    cells = readDataRange(host.workbook, source).flat();
  } catch (error) {
    return { nothing: error instanceof Error ? error.message : String(error) };
  }
  const text = FIELDS.has(element.tag)
    ? (cells[0]?.input ?? '')
    : cells.map((cell) => cell.display).join(', ');
  return { shows: text.length > SHOWN ? `${text.slice(0, SHOWN - 1)}…` : text };
}

/** A text box whose value is kept on Enter or on leaving it; Escape puts it back. */
function Kept({
  label,
  value,
  onKeep,
}: {
  label: string;
  value: string;
  /** Whether it was kept: refused, the box keeps what was typed. */
  onKeep: (typed: string) => boolean;
}) {
  const [typed, setTyped] = useState<string>();
  const keep = () => {
    if (typed === undefined || typed === value) setTyped(undefined);
    else if (onKeep(typed)) setTyped(undefined);
  };
  return (
    <input
      aria-label={label}
      spellCheck={false}
      value={typed ?? value}
      onChange={(e) => setTyped(e.currentTarget.value)}
      onBlur={keep}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          keep();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          setTyped(undefined);
        }
      }}
    />
  );
}

/** What a page read or changed, as ranges. */
function describe(host: PageHost, activity: Activity): string {
  const shown = activity.sources.slice(0, 3).map((source) => rangeText(host.sheets, source));
  const more = activity.sources.length - shown.length;
  const text = more > 0 ? `${shown.join(', ')}, +${more}` : shown.join(', ');
  return activity.binding === undefined ? text : `${activity.binding}: ${text}`;
}

export function DataPane({ id, page }: { id: string; page: Page }) {
  const editor = useEditor();
  const { adding } = useDataPane();
  const host: PageHost = { workbook: editor.workbook, sheets: editor.sheets };
  const bindings = page.bindings ?? [];
  const elements = useMemo(() => boundElements(page.html), [page.html]);
  const { reads, changes } = usePageActivity(id);
  const [name, setName] = useState('');
  const [range, setRange] = useState('');
  const nameBox = useRef<HTMLInputElement>(null);
  // What the app refuses before the engine sees it (a range that names no sheet); the engine's
  // refusals are said here too, not under the sheet.
  const [problem, setProblem] = useState<string>();
  const refused = editor.error?.operation === 'setPageBinding' ? editor.error.message : undefined;
  const error = problem ?? refused;
  const clear = () => {
    setProblem(undefined);
    if (refused !== undefined) editor.setError(undefined);
  };

  useEffect(() => {
    if (adding > 0) nameBox.current?.focus();
  }, [adding]);

  /** Applies a change to the bindings: true when made. */
  function change(ops: Op[]): boolean {
    clear();
    return editor.apply(ops);
  }

  /** The range typed, or (said) none. */
  function rangeOf(typed: string): DataRange | undefined {
    try {
      return namedRange(host, typed.trim());
    } catch (cause) {
      editor.setError(undefined);
      setProblem(cause instanceof Error ? cause.message : String(cause));
      return undefined;
    }
  }

  function add() {
    const source = rangeOf(range);
    if (source === undefined) return;
    if (change([{ type: 'setPageBinding', sheet: id, name: name.trim(), source }])) {
      setName('');
      setRange('');
    }
  }

  function rename(binding: ComponentBinding, to: string): boolean {
    const ops: Op[] = [
      { type: 'setPageBinding', sheet: id, name: binding.name, source: null },
      { type: 'setPageBinding', sheet: id, name: to.trim(), source: binding.source },
    ];
    for (const element of elements) {
      if (element.bind !== binding.name || element.id === null) continue;
      ops.push({
        type: 'setElementAttribute',
        sheet: id,
        element: element.id,
        name: 'data-bind',
        value: to.trim(),
      });
    }
    return change(ops);
  }

  function reRange(binding: ComponentBinding, typed: string): boolean {
    const source = rangeOf(typed);
    if (source === undefined) return false;
    return change([{ type: 'setPageBinding', sheet: id, name: binding.name, source }]);
  }

  return (
    <aside className="x-pane page-data" aria-label="Data">
      <header className="x-pane-header">
        <h2>Data</h2>
        <button
          type="button"
          className="x-pane-button"
          aria-label="Close data"
          data-tip="Close"
          onClick={() => setDataPane(false)}
        >
          <Icon icon="dismiss" size={16} />
        </button>
      </header>
      <div className="x-pane-body">
        <section aria-label="Bindings">
          <h3>Bindings</h3>
          {bindings.length === 0 ? (
            <p className="x-pane-empty">None</p>
          ) : (
            <ul className="page-data-bindings" aria-label="Bindings">
              {bindings.map((binding) => {
                const count = elements.filter((e) => e.bind === binding.name).length;
                return (
                  <li key={binding.name}>
                    <Kept
                      label={`Name of ${binding.name}`}
                      value={binding.name}
                      onKeep={(to) => rename(binding, to)}
                    />
                    <Kept
                      label={`Range of ${binding.name}`}
                      value={rangeText(editor.sheets, binding.source)}
                      onKeep={(typed) => reRange(binding, typed)}
                    />
                    <span
                      className="page-data-count"
                      aria-label={`Shown by ${count} element${count === 1 ? '' : 's'}`}
                      data-tip="Elements that show it"
                    >
                      {count}
                    </span>
                    <button
                      type="button"
                      className="x-pane-button"
                      aria-label={`Remove ${binding.name}`}
                      data-tip="Remove"
                      onClick={() =>
                        change([
                          { type: 'setPageBinding', sheet: id, name: binding.name, source: null },
                        ])
                      }
                    >
                      <Icon icon="dismiss" size={16} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <form
            className="page-data-add"
            aria-label="New binding"
            onSubmit={(e) => {
              e.preventDefault();
              add();
            }}
          >
            <input
              ref={nameBox}
              aria-label="Binding name"
              placeholder="Name"
              spellCheck={false}
              value={name}
              onChange={(e) => {
                setName(e.currentTarget.value);
                clear();
              }}
            />
            <input
              aria-label="Binding range"
              placeholder="Sheet1!A1:B9"
              spellCheck={false}
              value={range}
              onChange={(e) => {
                setRange(e.currentTarget.value);
                clear();
              }}
            />
            <button type="submit" disabled={name.trim() === '' || range.trim() === ''}>
              Add
            </button>
          </form>
          {error !== undefined && (
            <p className="page-data-error" role="alert">
              {error}
            </p>
          )}
        </section>
        <section aria-label="Bound elements">
          <h3>Bound elements</h3>
          {elements.length === 0 ? (
            <p className="x-pane-empty">None</p>
          ) : (
            <ul className="page-data-elements" aria-label="Bound elements">
              {elements.map((element, index) => {
                const shown = showing(host, bindings, element);
                const nothing = 'nothing' in shown ? shown.nothing : undefined;
                return (
                  <li key={element.id ?? `#${index}`}>
                    <button
                      type="button"
                      aria-label={`${element.tag}: ${element.bind}`}
                      data-nothing={nothing === undefined ? undefined : ''}
                      disabled={element.id === null}
                      onClick={() => {
                        if (element.id === null) return;
                        setPageView({ edit: true });
                        chooseElement(element.id);
                      }}
                    >
                      <span className="page-data-tag">{element.tag}</span>
                      <span className="page-data-bind">{element.bind}</span>
                      <span className="page-data-shows">
                        {'shows' in shown ? shown.shows : shown.nothing}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
        <section aria-label="Read">
          <h3>Read</h3>
          {reads.length === 0 ? (
            <p className="x-pane-empty">None</p>
          ) : (
            <ul className="page-data-seen" aria-label="Read">
              {reads.map((read) => (
                <li key={read.key}>{describe(host, read)}</li>
              ))}
            </ul>
          )}
        </section>
        <section aria-label="Changed">
          <h3>Changed</h3>
          {changes.length === 0 ? (
            <p className="x-pane-empty">None</p>
          ) : (
            <ul className="page-data-seen" aria-label="Changed">
              {changes.map((made) => (
                <li key={made.key}>{describe(host, made)}</li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </aside>
  );
}
