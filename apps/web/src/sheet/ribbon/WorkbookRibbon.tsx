import { type KeyboardEvent, useId, useRef, useState } from 'react';

import { useEditor } from '../editor.tsx';
import { SheetIcon } from '../SheetIcon.tsx';
import { HomeToolbar } from '../toolbar/Toolbar.tsx';
import { DataRibbon } from './DataRibbon.tsx';
import { FormulasRibbon } from './FormulasRibbon.tsx';
import { InsertRibbon } from './InsertRibbon.tsx';
import { LayoutRibbon } from './LayoutRibbon.tsx';

const tabs = ['Home', 'Insert', 'Page Layout', 'Formulas', 'Data'] as const;
type Tab = (typeof tabs)[number];
const tools = {
  Home: HomeToolbar,
  Insert: InsertRibbon,
  'Page Layout': LayoutRibbon,
  Formulas: FormulasRibbon,
  Data: DataRibbon,
};

export function WorkbookRibbon() {
  const { focusGrid } = useEditor();
  const [active, setActive] = useState<Tab>('Home');
  const [shown, setShown] = useState(true);
  const id = useId();
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const Commands = tools[active];

  function select(next: Tab) {
    setActive(next);
    setShown(true);
  }

  function onTabKey(event: KeyboardEvent, index: number) {
    const next =
      event.key === 'ArrowRight'
        ? (index + 1) % tabs.length
        : event.key === 'ArrowLeft'
          ? (index + tabs.length - 1) % tabs.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? tabs.length - 1
              : undefined;
    const tab = next === undefined ? undefined : tabs[next];
    if (tab === undefined || next === undefined) return;
    event.preventDefault();
    select(tab);
    buttons.current[next]?.focus();
  }

  return (
    <div className="workbook-ribbon">
      <div className="ribbon-tab-row">
        <div className="ribbon-tabs" role="tablist" aria-label="Workbook commands">
          {tabs.map((tab, index) => (
            <button
              key={tab}
              ref={(button) => {
                buttons.current[index] = button;
              }}
              type="button"
              id={`${id}-tab-${index}`}
              role="tab"
              aria-selected={active === tab}
              aria-controls={active === tab && shown ? `${id}-commands` : undefined}
              tabIndex={active === tab ? 0 : -1}
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => {
                select(tab);
                focusGrid();
              }}
              onKeyDown={(event) => onTabKey(event, index)}
            >
              {tab}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="sheet-tool ribbon-collapse"
          aria-label={shown ? 'Hide the toolbar' : 'Show the toolbar'}
          aria-expanded={shown}
          data-collapsed={!shown}
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => {
            setShown(!shown);
            focusGrid();
          }}
        >
          <SheetIcon name="chev-up" />
        </button>
      </div>
      {shown ? (
        <div
          className="ribbon-panel"
          id={`${id}-commands`}
          role="tabpanel"
          aria-labelledby={`${id}-tab-${tabs.indexOf(active)}`}
        >
          <div
            key={active}
            className="formatting-toolbar ribbon-commands"
            role="toolbar"
            aria-label={active === 'Home' ? 'Formatting' : `${active} tools`}
          >
            <Commands />
          </div>
        </div>
      ) : null}
    </div>
  );
}
