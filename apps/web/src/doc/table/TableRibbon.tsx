import type { DocTableStyle } from '@usual-office/core';
import { type ReactNode, useMemo, useState } from 'react';
import { useEditor } from '../../sheet/editor.tsx';
import {
  Button,
  Group,
  MenuButton,
  openDialog,
  RibbonDialog,
  RibbonTab,
} from '../../sheet/ribbon/controls.tsx';
import { colorEntries } from '../../sheet/ribbon/home/colors.tsx';
import { DocGroupBody } from '../DocHome.tsx';
import { useDocView } from '../docState.ts';
import { runTable } from './actions.ts';
import {
  canMerge,
  cellSettings,
  deleteBand,
  insertBand,
  mergeCells,
  repeatHeaders,
  splitCells,
  tableSelection,
  tableStyle,
} from './commands.ts';
import { borders, setBorders } from './borders.ts';

function useTable() {
  const { selection, index } = useDocView();
  return selection && index && tableSelection(index, selection);
}

function TableGroup({ name, children }: { name: string; children: ReactNode }) {
  return (
    <Group name={name}>
      <DocGroupBody name={name}>{children}</DocGroupBody>
    </Group>
  );
}
function Tile({ look }: { look: DocTableStyle }) {
  return (
    <span className="doc-table-tile" aria-hidden="true">
      {Array.from({ length: 16 }, (_, i) => {
        const row = Math.floor(i / 4);
        return (
          <i
            key={i}
            style={{
              background: row === 0 ? look.headerFill : row % 2 === 1 ? look.bandFill : undefined,
              color: row === 0 ? look.headerColor : '#555',
              outline: look.borderColor && '1px solid ' + look.borderColor,
            }}
          />
        );
      })}
    </span>
  );
}

export function TableDesign() {
  const selected = useTable();
  const { workbook, focusGrid } = useEditor();
  const looks = useMemo(() => workbook.docTableStyles(), [workbook]);
  if (!selected) return null;
  const current = selected.grid.table.style ?? 'Table Grid';
  return (
    <div className="doc-ribbon">
      <RibbonTab label="Table Design">
        <TableGroup name="Table Styles">
          <div className="doc-table-gallery" role="radiogroup" aria-label="Table styles">
            {looks.map((look) => (
              <button
                key={look.name}
                type="button"
                role="radio"
                aria-checked={look.name === current}
                aria-label={look.name}
                data-tip={look.name}
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => {
                  runTable(tableStyle(look.name));
                  focusGrid();
                }}
              >
                <Tile look={look} />
              </button>
            ))}
          </div>
        </TableGroup>
        <TableGroup name="Formatting">
          <MenuButton
            label="Shading"
            icon="fill-color"
            text
            menu={() =>
              colorEntries({
                value: selected.last.cell.shading,
                none: 'No Fill',
                onPick: (shading) => {
                  runTable(cellSettings({ shading }));
                  focusGrid();
                },
              })
            }
          />
          <MenuButton
            label="Borders"
            icon="border-all"
            text
            menu={() =>
              borders.map((mode) => ({ label: mode, run: () => runTable(setBorders(mode)) }))
            }
          />
        </TableGroup>
      </RibbonTab>
    </div>
  );
}

function DeleteCells({ close }: { close: () => void }) {
  const [what, setWhat] = useState<'Columns' | 'Rows'>('Columns');
  const { focusGrid } = useEditor();
  return (
    <RibbonDialog
      title="Delete Cells"
      action="OK"
      close={close}
      submit={() => {
        close();
        runTable(deleteBand(what));
        focusGrid();
      }}
    >
      {(['Columns', 'Rows'] as const).map((option) => (
        <label key={option}>
          <input
            type="radio"
            name="delete-cells"
            checked={what === option}
            onChange={() => setWhat(option)}
          />{' '}
          Delete {option}
        </label>
      ))}
    </RibbonDialog>
  );
}

export function TableLayout() {
  const selected = useTable();
  if (!selected) return null;
  const { last, bounds, grid } = selected;
  return (
    <div className="doc-ribbon">
      <RibbonTab label="Table Layout">
        <TableGroup name="Rows and Columns">
          <MenuButton
            label="Delete"
            icon="insert:delete"
            text
            menu={() => [
              {
                label: 'Delete Cells…',
                run: () => openDialog((close) => <DeleteCells close={close} />),
              },
              ...(['Columns', 'Rows', 'Table'] as const).map((what) => ({
                label: 'Delete ' + what,
                run: () => runTable(deleteBand(what)),
              })),
            ]}
          />
          {(
            [
              ['Above', 'Below'],
              ['Left', 'Right'],
            ] as const
          ).map((pair) => (
            <div key={pair[0]} className="doc-rows">
              {pair.map((side) => (
                <Button
                  key={side}
                  label={'Insert ' + side}
                  text
                  onClick={() => runTable(insertBand(side))}
                />
              ))}
            </div>
          ))}
        </TableGroup>
        <TableGroup name="Merge">
          <div className="doc-rows">
            <Button
              label="Merge Cells"
              text
              disabled={!canMerge(selected)}
              onClick={() => runTable(mergeCells)}
            />
            <Button
              label="Split Cells"
              text
              disabled={
                selected.cells.length !== 1 ||
                (last.cell.span ?? 1) * (last.cell.rowSpan ?? 1) === 1
              }
              onClick={() => runTable(splitCells)}
            />
          </div>
        </TableGroup>
        <TableGroup name="Alignment">
          {(
            [
              ['top', 'Align Top', 'align-top'],
              ['middle', 'Align Center', 'align-middle'],
              ['bottom', 'Align Bottom', 'align-bottom'],
            ] as const
          ).map(([v, label, icon]) => (
            <Button
              key={v}
              label={label}
              icon={icon}
              pressed={selected.cells.every((p) => (p.cell.vAlign ?? 'top') === v)}
              onClick={() => runTable(cellSettings({ vAlign: v }))}
            />
          ))}
        </TableGroup>
        <TableGroup name="Data">
          <Button
            label="Repeat Header Rows"
            text
            disabled={
              bounds.top > 0 && !grid.table.rows.slice(0, bounds.top).every((r) => r.header)
            }
            pressed={grid.table.rows.slice(0, bounds.bottom).every((r) => r.header)}
            onClick={() => runTable(repeatHeaders)}
          />
        </TableGroup>
      </RibbonTab>
    </div>
  );
}
