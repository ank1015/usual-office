// Insert Function and Function Arguments, as Excel for the web has them (spec/reference/excel,
// 51). Insert Function: a search box, "Select category" (Recently used, All, each category),
// the list, the chosen function's syntax and description; Next opens its Function Arguments,
// Insert with preview starts editing the active cell with it. Function Arguments: a box per
// argument with its value, the function's result, and OK putting the formula in the cell.

import type { FunctionInfo, Value } from '@usual-office/core';
import { type KeyboardEvent, useMemo, useRef, useState } from 'react';

import { type Editor, useEditor } from '../../editor.tsx';
import { insertFunction } from '../../formula/FunctionsMenu.tsx';
import { openPanel } from '../../panels.ts';
import { openDialog, RibbonDialog } from '../controls.tsx';
import { Icon } from '../Icon.tsx';
import { Dropdown, MenuEntries, useDropdown } from '../menu.tsx';
import {
  allFunctions,
  argumentsOf,
  DIALOG_CATEGORIES,
  functionNamed,
  functionsIn,
  recentFunctions,
  searchFunctions,
  used,
} from './functions.ts';

type Choice = 'recent' | 'all' | (typeof DIALOG_CATEGORIES)[number]['id'];

const choiceName = (choice: Choice) =>
  choice === 'recent'
    ? 'Recently used'
    : choice === 'all'
      ? 'All'
      : (DIALOG_CATEGORIES.find((c) => c.id === choice)?.name ?? '');

/** Where Learn more goes: Microsoft's help on the function. */
export function helpLink(name: string) {
  return `https://support.microsoft.com/search?query=${encodeURIComponent(`${name} function`)}`;
}

/**
 * Opens Insert Function: as the formula bar's fx and Home's More Functions do, through the
 * editor's panels (`panels.ts`), so that one is open at a time.
 */
export function openInsertFunction() {
  openPanel('function');
}

/** Opens the function's Function Arguments, for the active cell. */
export function openFunctionArguments(name: string) {
  openDialog((close) => <FunctionArguments name={name} close={close} />);
}

export function InsertFunctionDialog({ close }: { close: () => void }) {
  const editor = useEditor();
  const [query, setQuery] = useState('');
  const [choice, setChoice] = useState<Choice>('recent');
  const [selected, setSelected] = useState<string>();
  const categories = useDropdown();
  const categoryButton = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const searching = query.trim() !== '';
  const shown = useMemo(
    () =>
      searching
        ? searchFunctions(query)
        : choice === 'recent'
          ? recentFunctions()
          : choice === 'all'
            ? allFunctions()
            : functionsIn(choice),
    [query, searching, choice],
  );
  const chosen = shown.find((f) => f.name === selected) ?? shown[0];

  function select(name: string) {
    setSelected(name);
    requestAnimationFrame(() =>
      list.current
        ?.querySelector(`[data-name="${CSS.escape(name)}"]`)
        ?.scrollIntoView({ block: 'nearest' }),
    );
  }

  function next() {
    if (chosen === undefined) return;
    used(chosen.name);
    close();
    openFunctionArguments(chosen.name);
  }

  function preview() {
    if (chosen === undefined) return;
    used(chosen.name);
    close();
    insertFunction(editor, chosen.name);
    editor.focusGrid();
  }

  function onListKey(e: KeyboardEvent) {
    const at = shown.findIndex((f) => f.name === chosen?.name);
    const to =
      e.key === 'ArrowDown'
        ? Math.min(shown.length - 1, at + 1)
        : e.key === 'ArrowUp'
          ? Math.max(0, at - 1)
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? shown.length - 1
              : undefined;
    const target = to === undefined ? undefined : shown[to];
    if (target === undefined) return;
    e.preventDefault();
    select(target.name);
  }

  return (
    <RibbonDialog
      title="Insert function"
      className="x-insert-function"
      close={close}
      action="Next"
      disabled={chosen === undefined}
      submit={next}
      buttons={
        <button type="button" disabled={chosen === undefined} onClick={preview}>
          Insert with preview
        </button>
      }
    >
      <div className="x-function-search">
        <Icon icon="search" size={16} />
        <input
          type="search"
          aria-label="Search for a function"
          placeholder="Search for a function"
          value={query}
          onChange={(e) => {
            setQuery(e.currentTarget.value);
            setSelected(undefined);
          }}
          onKeyDown={onListKey}
        />
      </div>
      <div className="x-function-category">
        <span id="x-function-category-label">Select category</span>
        <button
          ref={categoryButton}
          type="button"
          role="combobox"
          className="x-dialog-select"
          aria-labelledby="x-function-category-label"
          aria-haspopup="menu"
          aria-expanded={categories.open}
          onClick={(e) => categories.toggle(e.currentTarget)}
        >
          <span>{searching ? 'Recommended' : choiceName(choice)}</span>
          <Icon icon="chevron-down" size={16} />
        </button>
        <Dropdown state={categories} label="Select category" className="x-dialog-select-menu">
          {() => (
            <MenuEntries
              entries={(['recent', 'all', ...DIALOG_CATEGORIES.map((c) => c.id)] as Choice[]).map(
                (c) => ({
                  label: choiceName(c),
                  checked: !searching && c === choice,
                  run: () => {
                    setChoice(c);
                    setQuery('');
                    setSelected(undefined);
                    requestAnimationFrame(() => categoryButton.current?.focus());
                  },
                }),
              )}
            />
          )}
        </Dropdown>
      </div>
      <div
        ref={list}
        className="x-function-list"
        role="listbox"
        aria-label="Functions"
        tabIndex={0}
        aria-activedescendant={chosen === undefined ? undefined : `x-function-${chosen.name}`}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            next();
          } else onListKey(e);
        }}
      >
        {shown.map((f) => (
          <div
            key={f.name}
            id={`x-function-${f.name}`}
            data-name={f.name}
            role="option"
            aria-selected={f.name === chosen?.name}
            onPointerDown={() => select(f.name)}
            onDoubleClick={next}
          >
            {f.name}
          </div>
        ))}
        {shown.length === 0 ? <p className="x-function-none">No results found</p> : null}
      </div>
      <FunctionAbout info={chosen} />
    </RibbonDialog>
  );
}

function FunctionAbout({ info }: { info: FunctionInfo | undefined }) {
  if (info === undefined) return <div className="x-function-about" />;
  return (
    <div className="x-function-about" aria-live="polite">
      {/* Written as Excel writes it: `...`, not `…`. */}
      <strong>{info.syntax.replaceAll('…', '...')}</strong>
      <p>
        {info.description}{' '}
        <a href={helpLink(info.name)} target="_blank" rel="noreferrer">
          Learn more
        </a>
      </p>
    </div>
  );
}

function shownOne(value: Value): string {
  switch (value.type) {
    case 'number':
      return String(Number(value.value.toPrecision(15)));
    case 'text':
      return `"${value.value}"`;
    case 'bool':
      return value.value ? 'TRUE' : 'FALSE';
    case 'error':
      return value.value;
    case 'empty':
      return '0';
  }
}

/** How Function Arguments shows a value: `6`, `"text"`, `TRUE`, `{1,2,3}`. */
export function shownValue(values: Value[]): string {
  const [first] = values;
  if (values.length === 1 && first !== undefined) return shownOne(first);
  return `{${values.map(shownOne).join(',')}}`;
}

function evaluate(editor: Editor, input: string): string | undefined {
  try {
    return shownValue(
      editor.workbook.evaluateFormula(editor.sheet, editor.selection.active, input),
    );
  } catch {
    return undefined;
  }
}

/** The arguments of a call `=NAME(a, b)` that is the whole input, as written. */
function writtenArguments(input: string, name: string): string[] | undefined {
  const head = `=${name}(`;
  if (!input.toUpperCase().startsWith(head) || !input.endsWith(')')) return undefined;
  const inner = input.slice(head.length, -1);
  const args: string[] = [];
  let depth = 0;
  let quoted = false;
  let current = '';
  for (const c of inner) {
    if (c === '"') quoted = !quoted;
    if (!quoted && (c === '(' || c === '{')) depth++;
    if (!quoted && (c === ')' || c === '}')) depth--;
    if (depth < 0) return undefined;
    if (c === ',' && depth === 0 && !quoted) {
      args.push(current.trim());
      current = '';
    } else current += c;
  }
  if (depth !== 0 || quoted) return undefined;
  if (current.trim() !== '' || args.length > 0) args.push(current.trim());
  return args;
}

/** The boxes to show: the fixed arguments, then more of a repeating group as each fills. */
function boxesFor(info: FunctionInfo, values: string[]) {
  const { fixed, repeat } = argumentsOf(info.syntax);
  const boxes = [...fixed];
  if (repeat !== undefined && repeat.length > 0) {
    const first = fixed.length - repeat.length;
    const start = Number(/\d+$/.exec(fixed[first]?.name ?? '')?.[0] ?? 2);
    // Excel adds the next group once the last one is begun, up to its 255 arguments.
    for (let group = 1; boxes.length < 255; group++) {
      const from = boxes.length - repeat.length;
      const begun = repeat.some((_, i) => (values[from + i] ?? '').trim() !== '');
      if (!begun) break;
      for (const base of repeat) boxes.push({ name: `${base}${start + group}`, optional: true });
    }
  }
  return boxes;
}

const caption = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);

export function FunctionArguments({ name, close }: { name: string; close: () => void }) {
  const editor = useEditor();
  const info = functionNamed(name);
  const { active } = editor.selection;
  const [values, setValues] = useState<string[]>(() => {
    const input =
      editor.view.cells.find((c) => c.row === active.row && c.col === active.col)?.input ?? '';
    return writtenArguments(input, name) ?? [];
  });
  if (info === undefined) return null;
  const boxes = boxesFor(info, values);
  const last = boxes.reduce((n, _, i) => ((values[i] ?? '').trim() !== '' ? i + 1 : n), 0);
  const formula = `=${name}(${boxes
    .slice(0, last)
    .map((_, i) => (values[i] ?? '').trim())
    .join(',')})`;
  const missing = boxes.some((box, i) => !box.optional && (values[i] ?? '').trim() === '');
  const result = missing ? undefined : evaluate(editor, formula);

  function ok() {
    editor.edit.set(undefined);
    if (
      editor.apply({
        type: 'setCell',
        sheet: editor.sheet,
        row: active.row,
        col: active.col,
        input: formula,
      })
    ) {
      used(name);
      close();
      editor.focusGrid();
    }
  }

  return (
    <RibbonDialog
      title="Function Arguments"
      className="x-function-arguments"
      close={close}
      action="OK"
      submit={ok}
    >
      <h3 className="x-arguments-name">{name}</h3>
      <div className="x-arguments">
        {boxes.map((box, i) => {
          const text = (values[i] ?? '').trim();
          const shown = text === '' ? undefined : evaluate(editor, `=${text}`);
          return (
            <label key={box.name} className="x-argument">
              <span data-required={!box.optional || undefined}>{caption(box.name)}</span>
              <input
                aria-label={caption(box.name)}
                value={values[i] ?? ''}
                onChange={(e) => {
                  const next = [...values];
                  next[i] = e.currentTarget.value;
                  setValues(next);
                }}
              />
              <output>{text === '' ? '' : `= ${shown ?? '#ERROR!'}`}</output>
            </label>
          );
        })}
      </div>
      <p className="x-arguments-description">{info.description}</p>
      <p className="x-arguments-result">
        Formula result = <output aria-label="Formula result">{result ?? ''}</output>
      </p>
      <a className="x-arguments-help" href={helpLink(name)} target="_blank" rel="noreferrer">
        Help on this function
      </a>
    </RibbonDialog>
  );
}
