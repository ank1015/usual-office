// A filter column's menu, as Sheets': sort the filter by the column, filter by colour, by
// condition and by values. Sorting and colours apply at once; the condition and the values on
// OK.

import type { ColorFilter, FilterCriteria } from '@usual-office/core';
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';

import { useEditor } from '../editor.tsx';
import { SheetIcon } from '../SheetIcon.tsx';
import { MenuDivider, MenuItem } from '../toolbar/tools.tsx';
import {
  boxesFor,
  boxesOf,
  columnColors,
  columnValues,
  choiceOf,
  CONDITIONS,
  conditionOf,
  type ConditionType,
  DATE_CHOICES,
  type DateChoice,
  hasDateChoice,
} from './filterValues.ts';
import { closeFilterPopup, columnName, useSheetFilter } from './sheetFilter.ts';

/** Keeps a popup inside the window, from where it was asked to open. */
function place(el: HTMLElement, at: { x: number; y: number }) {
  const { width, height } = el.getBoundingClientRect();
  el.style.left = `${Math.max(4, Math.min(at.x, innerWidth - width - 4))}px`;
  el.style.top = `${Math.max(4, Math.min(at.y, innerHeight - height - 4))}px`;
}

export function FilterMenu({ column, at }: { column: number; at: { x: number; y: number } }) {
  const editor = useEditor();
  const { sheet, workbook } = editor;
  const { filter } = useSheetFilter();
  const menu = useRef<HTMLDivElement>(null);
  const saved = filter?.criteria.find((c) => c.column === column)?.criteria;
  // Read once, as the menu opens.
  const [values] = useState(() =>
    filter === null ? [] : columnValues(workbook, sheet, filter, column, editor.view.cells),
  );
  const [unchecked, setUnchecked] = useState(() => new Set(saved?.hiddenValues ?? []));
  const [search, setSearch] = useState('');
  const [type, setType] = useState<ConditionType>(() => choiceOf(saved?.condition).type);
  const [day, setDay] = useState<DateChoice>(() => choiceOf(saved?.condition).date);
  const [boxes, setBoxes] = useState(() => boxesFor(saved?.condition));
  const [conditionOpen, setConditionOpen] = useState(saved?.condition !== undefined);
  const [valuesOpen, setValuesOpen] = useState(saved?.condition === undefined);

  useLayoutEffect(() => {
    const el = menu.current;
    if (el === null) return;
    el.showPopover();
    place(el, at);
    el.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, [at]);

  if (filter === null) return null;
  const name = columnName(column);

  function close() {
    menu.current?.hidePopover();
    closeFilterPopup();
    editor.focusGrid();
  }

  function setCriteria(criteria: FilterCriteria) {
    const empty =
      (criteria.hiddenValues ?? []).length === 0 &&
      criteria.condition === undefined &&
      criteria.color === undefined;
    editor.apply({ type: 'setFilterCriteria', sheet, column, criteria: empty ? null : criteria });
  }

  function sort(ascending: boolean) {
    close();
    editor.apply({ type: 'sortFilter', sheet, column, ascending });
  }

  function byColor(color: ColorFilter | undefined) {
    close();
    const { color: _old, ...rest } = saved ?? {};
    setCriteria(color === undefined ? rest : { ...rest, color });
  }

  const condition = conditionOf(type, boxes[0], boxes[1], day);
  const invalid = condition === undefined;

  function ok() {
    if (condition === undefined) return;
    const hiddenValues = values.filter((v) => unchecked.has(v.text)).map((v) => v.text);
    const next: FilterCriteria = {
      ...(hiddenValues.length > 0 ? { hiddenValues } : {}),
      ...(condition === null ? {} : { condition }),
      ...(saved?.color === undefined ? {} : { color: saved.color }),
    };
    close();
    const same =
      JSON.stringify(next) ===
      JSON.stringify({
        ...(saved?.hiddenValues?.length ? { hiddenValues: saved.hiddenValues } : {}),
        ...(saved?.condition === undefined ? {} : { condition: saved.condition }),
        ...(saved?.color === undefined ? {} : { color: saved.color }),
      });
    if (!same) setCriteria(next);
  }

  const query = search.trim().toLowerCase();
  const listed = values.filter(
    (v) => query === '' || (v.text === '' ? '(blanks)' : v.text.toLowerCase()).includes(query),
  );
  const boxCount = boxesOf(type, day);

  return (
    <div
      ref={menu}
      className="sheet-popup filter-menu"
      role="dialog"
      aria-label={`Filter column ${name}`}
      popover="auto"
      style={{ left: at.x, top: at.y }}
      onToggle={(e) => {
        if (e.newState === 'closed') {
          closeFilterPopup();
          if (!document.activeElement || document.activeElement === document.body) {
            editor.focusGrid();
          }
        }
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          close();
        }
      }}
    >
      <MenuItem onSelect={() => sort(true)}>Sort A → Z</MenuItem>
      <MenuItem onSelect={() => sort(false)}>Sort Z → A</MenuItem>
      <MenuDivider />
      <ColorMenu
        saved={saved?.color}
        colors={(target) => columnColors(filter, column, editor.view.formats, target)}
        onPick={byColor}
      />
      <MenuDivider />
      <SectionToggle open={conditionOpen} onToggle={() => setConditionOpen(!conditionOpen)}>
        Filter by condition
      </SectionToggle>
      {conditionOpen ? (
        <div className="filter-section">
          <select
            aria-label="Condition"
            value={type}
            onChange={(e) => setType(e.currentTarget.value as ConditionType)}
          >
            {CONDITIONS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          {hasDateChoice(type) ? (
            <select
              aria-label="Date"
              value={day}
              onChange={(e) => setDay(e.currentTarget.value as DateChoice)}
            >
              {DATE_CHOICES.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          ) : null}
          {boxCount >= 1 ? (
            <input
              type="text"
              aria-label="Value"
              placeholder="Value or formula"
              aria-invalid={invalid && boxes[0].trim() !== ''}
              value={boxes[0]}
              onChange={(e) => setBoxes([e.currentTarget.value, boxes[1]])}
              onKeyDown={(e) => {
                if (e.key === 'Enter') ok();
              }}
            />
          ) : null}
          {boxCount === 2 ? (
            <input
              type="text"
              aria-label="Second value"
              placeholder="Value or formula"
              aria-invalid={invalid && boxes[1].trim() !== ''}
              value={boxes[1]}
              onChange={(e) => setBoxes([boxes[0], e.currentTarget.value])}
              onKeyDown={(e) => {
                if (e.key === 'Enter') ok();
              }}
            />
          ) : null}
        </div>
      ) : null}
      <SectionToggle open={valuesOpen} onToggle={() => setValuesOpen(!valuesOpen)}>
        Filter by values
      </SectionToggle>
      {valuesOpen ? (
        <div className="filter-section">
          <div className="filter-values-head">
            <button
              type="button"
              onClick={() => {
                const next = new Set(unchecked);
                for (const v of listed) next.delete(v.text);
                setUnchecked(next);
              }}
            >
              {`Select all ${listed.length}`}
            </button>
            <span>-</span>
            <button
              type="button"
              onClick={() => {
                const next = new Set(unchecked);
                for (const v of listed) next.add(v.text);
                setUnchecked(next);
              }}
            >
              Clear
            </button>
            <span className="filter-count">{`Displaying ${listed.length}`}</span>
          </div>
          <input
            type="search"
            aria-label="Search values"
            value={search}
            onChange={(e) => setSearch(e.currentTarget.value)}
          />
          <ul className="filter-values" aria-label="Values">
            {listed.map((v) => (
              <li key={v.text}>
                <label>
                  <input
                    type="checkbox"
                    aria-label={v.text === '' ? '(Blanks)' : v.text}
                    checked={!unchecked.has(v.text)}
                    onChange={(e) => {
                      const next = new Set(unchecked);
                      if (e.currentTarget.checked) next.delete(v.text);
                      else next.add(v.text);
                      setUnchecked(next);
                    }}
                  />
                  <span className="filter-value-text">{v.text === '' ? '(Blanks)' : v.text}</span>
                  <span className="filter-value-count">{v.count}</span>
                </label>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="filter-buttons">
        <button type="button" onClick={close}>
          Cancel
        </button>
        <button type="button" className="primary" disabled={invalid} onClick={ok}>
          OK
        </button>
      </div>
    </div>
  );
}

function SectionToggle({
  open,
  onToggle,
  children,
}: {
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="filter-section-toggle"
      aria-expanded={open}
      onPointerDown={(e) => e.preventDefault()}
      onClick={onToggle}
    >
      <svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true">
        <path d="M3 1.5 7 5 3 8.5z" fill="currentColor" />
      </svg>
      {children}
    </button>
  );
}

/** Filter by colour ▸ Fill colour ▸ / Text colour ▸: the colours the column's cells have. */
function ColorMenu({
  saved,
  colors,
  onPick,
}: {
  saved: ColorFilter | undefined;
  colors: (target: 'fill' | 'text') => string[];
  onPick: (color: ColorFilter | undefined) => void;
}) {
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState<'fill' | 'text'>();
  return (
    <SideMenu label="Filter by colour" open={open} setOpen={setOpen}>
      <MenuItem disabled={saved === undefined} onSelect={() => onPick(undefined)}>
        None
      </MenuItem>
      {(['fill', 'text'] as const).map((t) => {
        const list = colors(t);
        return (
          <SideMenu
            key={t}
            label={t === 'fill' ? 'Fill colour' : 'Text colour'}
            open={target === t}
            setOpen={(shown) => setTarget(shown ? t : undefined)}
            disabled={list.length === 0}
          >
            {list.map((color) => (
              <MenuItem
                key={color}
                label={color}
                checked={saved?.target === t && saved.color === color}
                onSelect={() => onPick({ target: t, color })}
              >
                <span className="filter-swatch" style={{ background: color }} />
              </MenuItem>
            ))}
          </SideMenu>
        );
      })}
    </SideMenu>
  );
}

/** An item that opens more items beside it: on hover, on click, or with the right arrow. */
function SideMenu({
  label,
  open,
  setOpen,
  disabled = false,
  children,
}: {
  label: string;
  open: boolean;
  setOpen: (open: boolean) => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  const item = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = popup.current;
    const box = item.current?.getBoundingClientRect();
    if (el === null || box === undefined) return;
    if (!open) {
      if (el.matches(':popover-open')) el.hidePopover();
      return;
    }
    el.showPopover();
    const { width } = el.getBoundingClientRect();
    const right = box.right + width + 4 <= innerWidth;
    place(el, { x: right ? box.right : Math.max(4, box.left - width), y: box.top - 6 });
  }, [open]);

  return (
    <div
      onPointerLeave={(e) => {
        if (!popup.current?.contains(e.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <button
        ref={item}
        type="button"
        role="menuitem"
        tabIndex={-1}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-disabled={disabled ? 'true' : undefined}
        onPointerDown={(e) => e.preventDefault()}
        onPointerEnter={() => setOpen(!disabled)}
        onClick={() => setOpen(!disabled)}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowRight' || disabled) return;
          e.preventDefault();
          e.stopPropagation();
          setOpen(true);
          requestAnimationFrame(() =>
            popup.current
              ?.querySelector<HTMLElement>('[role^="menuitem"]:not([aria-disabled="true"])')
              ?.focus(),
          );
        }}
      >
        <span className="menu-text">{label}</span>
        <span className="menu-key">
          <SheetIcon name="caret" size={10} />
        </span>
      </button>
      <div
        ref={popup}
        className="sheet-popup grid-menu"
        role="menu"
        aria-label={label}
        popover="manual"
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape' || e.key === 'ArrowLeft') {
            e.preventDefault();
            setOpen(false);
            item.current?.focus();
          }
        }}
      >
        {open ? children : null}
      </div>
    </div>
  );
}
