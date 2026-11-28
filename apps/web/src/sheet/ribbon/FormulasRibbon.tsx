import {
  functionCatalog,
  type CalculationMode,
  type DefinedName,
  type FunctionCategory,
  toA1,
} from '@usual-office/core';
import { useMemo, useState } from 'react';

import { useEditor } from '../editor.tsx';
import { insertFunction } from '../formula/FunctionsMenu.tsx';
import { openPanel } from '../panels.ts';
import { MenuItem, PopupTool, Tool } from '../toolbar/tools.tsx';
import { RibbonDialog, RibbonField, RibbonGroup, RibbonTab } from './controls.tsx';

const categories: [FunctionCategory, string][] = [
  ['Financial', 'Financial'],
  ['Logical', 'Logical'],
  ['Text', 'Text'],
  ['Date', 'Date & time'],
  ['Lookup', 'Lookup & reference'],
  ['Math', 'Math & trig'],
  ['Statistical', 'Statistical'],
  ['Engineering', 'Engineering'],
  ['Info', 'Information'],
  ['Array', 'Array'],
];

const common = ['SUM', 'AVERAGE', 'COUNT', 'MAX', 'MIN'];
const modes: [CalculationMode, string][] = [
  ['automatic', 'Automatic'],
  ['automaticExceptForDataTables', 'Automatic except for Data Tables'],
  ['manual', 'Manual'],
];

export function FunctionPicker({ close }: { close: () => void }) {
  const editor = useEditor();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string>();
  const entries = useMemo(() => functionCatalog(), []);
  const words = query.trim().toLowerCase();
  const matches = entries.filter((entry) =>
    `${entry.name} ${entry.description}`.toLowerCase().includes(words),
  );
  const chosen = matches.find((entry) => entry.name === selected) ?? matches[0];
  return (
    <RibbonDialog
      title="Insert Function"
      close={close}
      action="Insert"
      disabled={!chosen}
      submit={() => {
        if (chosen) {
          insertFunction(editor, chosen.name);
          close();
          editor.focusGrid();
        }
      }}
    >
      <RibbonField label="Search functions">
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} />
      </RibbonField>
      <div className="ribbon-list" role="group" aria-label="Functions">
        {matches.map((entry) => (
          <button
            type="button"
            key={entry.name}
            aria-pressed={chosen?.name === entry.name}
            onClick={() => setSelected(entry.name)}
          >
            {entry.name}
          </button>
        ))}
      </div>
      {chosen ? (
        <div>
          <strong>{chosen.syntax}</strong>
          <p className="ribbon-info">{chosen.description}</p>
        </div>
      ) : (
        <p className="ribbon-info">No matching functions.</p>
      )}
    </RibbonDialog>
  );
}

export function FormulasRibbon() {
  const editor = useEditor();
  const entries = useMemo(() => functionCatalog(), []);
  const [names, setNames] = useState(false);
  const mode = editor.workbook.calculationMode();
  function choose(name: string, close: () => void) {
    close();
    insertFunction(editor, name);
  }
  return (
    <RibbonTab>
      <RibbonGroup label="Function library">
        <Tool
          label="Insert Function"
          icon="sigma"
          className="ribbon-label"
          onClick={() => openPanel('function')}
        >
          Insert Function
        </Tool>
        <PopupTool label="AutoSum" content="AutoSum">
          {({ close }) =>
            common.map((name) => (
              <MenuItem key={name} onSelect={() => choose(name, close)}>
                {name}
              </MenuItem>
            ))
          }
        </PopupTool>
        {categories.slice(0, 6).map(([category, label]) => (
          <PopupTool
            key={category}
            label={label}
            content={label}
            popupClassName="ribbon-function-menu"
          >
            {({ close }) =>
              entries
                .filter((entry) => entry.category === category)
                .map((entry) => (
                  <MenuItem key={entry.name} onSelect={() => choose(entry.name, close)}>
                    {entry.name}
                  </MenuItem>
                ))
            }
          </PopupTool>
        ))}
        <PopupTool
          label="More functions"
          content="More functions"
          popupClassName="ribbon-function-menu"
        >
          {({ close }) =>
            categories.slice(6).map(([category, label]) => (
              <div key={category}>
                <div className="ribbon-menu-heading">{label}</div>
                {entries
                  .filter((entry) => entry.category === category)
                  .map((entry) => (
                    <MenuItem key={entry.name} onSelect={() => choose(entry.name, close)}>
                      {entry.name}
                    </MenuItem>
                  ))}
              </div>
            ))
          }
        </PopupTool>
      </RibbonGroup>
      <RibbonGroup label="Defined names">
        <Tool label="Name Manager" className="ribbon-label" onClick={() => setNames(true)}>
          Name Manager
        </Tool>
      </RibbonGroup>
      <RibbonGroup label="Calculation">
        <Tool
          label="Show Formulas"
          className="ribbon-label"
          pressed={editor.showFormulas}
          onClick={() => editor.setShowFormulas(!editor.showFormulas)}
        >
          Show Formulas
        </Tool>
        <PopupTool label="Calculation Options" content="Calculation Options">
          {({ close }) =>
            modes.map(([value, label]) => (
              <MenuItem
                key={value}
                checked={mode === value}
                onSelect={() => {
                  editor.apply({ type: 'setCalculationMode', mode: value });
                  close();
                }}
              >
                {label}
              </MenuItem>
            ))
          }
        </PopupTool>
        <Tool
          label="Calculate Workbook"
          className="ribbon-label"
          onClick={() => editor.apply({ type: 'calculateWorkbook' })}
        >
          Calculate Workbook
        </Tool>
        <Tool
          label="Calculate Sheet"
          className="ribbon-label"
          onClick={() => editor.apply({ type: 'calculateSheet', sheet: editor.sheet })}
        >
          Calculate Sheet
        </Tool>
      </RibbonGroup>
      {names ? <NameManager close={() => setNames(false)} /> : null}
    </RibbonTab>
  );
}

function NameManager({ close }: { close: () => void }) {
  const editor = useEditor();
  const names = editor.workbook.definedNames();
  const fresh = (): DefinedName => ({
    id: crypto.randomUUID(),
    name: '',
    sheet: editor.sheet,
    refersTo: `=${toA1(editor.selection.active.row, editor.selection.active.col)}`,
  });
  const [draft, setDraft] = useState(fresh);
  const exists = names.some((entry) => entry.id === draft.id);

  function save() {
    if (editor.apply({ type: 'setDefinedName', definition: draft })) close();
  }

  return (
    <RibbonDialog
      title="Name Manager"
      close={close}
      submit={save}
      action="Save name"
      disabled={draft.name.trim() === '' || !draft.refersTo.startsWith('=')}
    >
      <div className="ribbon-list" role="group" aria-label="Workbook names">
        {names.map((entry) => (
          <button
            key={entry.id}
            type="button"
            aria-pressed={draft.id === entry.id}
            onClick={() => setDraft(entry)}
          >
            {entry.name} · {entry.refersTo}
          </button>
        ))}
      </div>
      <div className="ribbon-checks">
        <button type="button" onClick={() => setDraft(fresh())}>
          New name
        </button>
        {exists ? (
          <button
            type="button"
            onClick={() => {
              if (editor.apply({ type: 'removeDefinedName', id: draft.id })) setDraft(fresh());
            }}
          >
            Remove name
          </button>
        ) : null}
      </div>
      <RibbonField label="Name">
        <input
          value={draft.name}
          maxLength={255}
          onChange={(event) => setDraft({ ...draft, name: event.target.value })}
        />
      </RibbonField>
      <RibbonField label="Refers to">
        <input
          value={draft.refersTo}
          onChange={(event) => setDraft({ ...draft, refersTo: event.target.value })}
        />
      </RibbonField>
      <RibbonField label="Sheet context">
        <select
          value={draft.sheet}
          onChange={(event) => setDraft({ ...draft, sheet: event.target.value })}
        >
          {editor.sheets.map((sheet) => (
            <option key={sheet.id} value={sheet.id}>
              {sheet.name}
            </option>
          ))}
        </select>
      </RibbonField>
      <RibbonField label="Comment">
        <textarea
          maxLength={255}
          value={draft.comment ?? ''}
          onChange={(event) => setDraft({ ...draft, comment: event.target.value })}
        />
      </RibbonField>
    </RibbonDialog>
  );
}
