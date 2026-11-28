import { type DataAxis, type Range } from '@usual-office/core';
import { useState } from 'react';

import { type Editor, useEditor } from '../editor.tsx';
import { FilterTool } from '../filter/FilterTool.tsx';
import { dataRegion } from '../filter/sheetFilter.ts';
import { sortSheet } from '../menu/sortItems.ts';
import { MenuItem, PopupTool, Tool } from '../toolbar/tools.tsx';
import { RibbonGroup, RibbonTab } from './controls.tsx';
import {
  CustomSort,
  DuplicateCleanup,
  FillPreview,
  SplitText,
  ValidationSetup,
} from './DataDialogs.tsx';

type Action = 'sort' | 'duplicates' | 'split' | 'flash' | 'validation';

function dataRange(editor: Editor): Range {
  const { last, active } = editor.selection;
  return last.startCol !== last.endCol || last.startRow !== last.endRow
    ? last
    : dataRegion(editor.view.cells, active);
}

export function DataRibbon() {
  const editor = useEditor();
  const { sheet, selection } = editor;
  const [dialog, setDialog] = useState<Action>();
  const close = () => setDialog(undefined);
  const filter = editor.workbook.filter(sheet);
  const groups = editor.workbook.outlineGroups(sheet);
  function group(axis: DataAxis) {
    const last = selection.last;
    const [start, end] =
      axis === 'rows' ? [last.startRow, last.endRow] : [last.startCol, last.endCol];
    editor.apply({
      type: 'addOutlineGroup',
      sheet,
      group: { id: crypto.randomUUID(), axis, start, end, collapsed: false },
    });
  }
  function ungroup(axis: DataAxis) {
    const { row, col } = selection.active;
    const at = axis === 'rows' ? row : col;
    const found = groups
      .filter((entry) => entry.axis === axis && entry.start <= at && at <= entry.end)
      .toSorted((a, b) => a.end - a.start - (b.end - b.start))[0];
    if (found) editor.apply({ type: 'removeOutlineGroup', sheet, id: found.id });
  }
  return (
    <RibbonTab>
      <RibbonGroup label="Sort and filter">
        <Tool
          label="Sort Ascending"
          className="ribbon-label"
          onClick={() => sortSheet(editor, true)}
        >
          A → Z
        </Tool>
        <Tool
          label="Sort Descending"
          className="ribbon-label"
          onClick={() => sortSheet(editor, false)}
        >
          Z → A
        </Tool>
        <Tool label="Custom Sort" className="ribbon-label" onClick={() => setDialog('sort')}>
          Custom Sort
        </Tool>
        <FilterTool />
        <Tool
          label="Clear filter"
          className="ribbon-label"
          disabled={filter === null}
          onClick={() => editor.apply({ type: 'clearFilterCriteria', sheet })}
        >
          Clear
        </Tool>
        <Tool
          label="Reapply filter"
          className="ribbon-label"
          disabled={filter === null}
          onClick={() => editor.apply({ type: 'reapplyFilter', sheet })}
        >
          Reapply
        </Tool>
      </RibbonGroup>
      <RibbonGroup label="Data tools">
        <Tool
          label="Data Validation"
          className="ribbon-label"
          onClick={() => setDialog('validation')}
        >
          Data Validation
        </Tool>
        <Tool
          label="Split Text to Columns"
          className="ribbon-label"
          onClick={() => setDialog('split')}
        >
          Split Text to Columns
        </Tool>
        <Tool label="Flash Fill" className="ribbon-label" onClick={() => setDialog('flash')}>
          Flash Fill
        </Tool>
        <Tool
          label="Remove Duplicates"
          className="ribbon-label"
          onClick={() => setDialog('duplicates')}
        >
          Remove Duplicates
        </Tool>
      </RibbonGroup>
      <RibbonGroup label="Outline">
        <PopupTool label="Group" content="Group">
          {({ close: dismiss }) =>
            (['rows', 'columns'] as const).map((axis) => (
              <MenuItem
                key={axis}
                onSelect={() => {
                  group(axis);
                  dismiss();
                }}
              >
                Group {axis}
              </MenuItem>
            ))
          }
        </PopupTool>
        <PopupTool label="Ungroup" content="Ungroup" disabled={groups.length === 0}>
          {({ close: dismiss }) =>
            (['rows', 'columns'] as const).map((axis) => (
              <MenuItem
                key={axis}
                onSelect={() => {
                  ungroup(axis);
                  dismiss();
                }}
              >
                Ungroup {axis}
              </MenuItem>
            ))
          }
        </PopupTool>
        <PopupTool label="Outline groups" content="Outline groups" disabled={groups.length === 0}>
          {({ close: dismiss }) =>
            groups.map((entry) => (
              <MenuItem
                key={entry.id}
                onSelect={() => {
                  editor.apply({
                    type: 'setOutlineCollapsed',
                    sheet,
                    id: entry.id,
                    collapsed: !entry.collapsed,
                  });
                  dismiss();
                }}
              >
                {entry.collapsed ? 'Expand' : 'Collapse'} {entry.axis} {entry.start + 1}–
                {entry.end + 1}
              </MenuItem>
            ))
          }
        </PopupTool>
      </RibbonGroup>
      {dialog === 'sort' ? <CustomSort range={dataRange(editor)} close={close} /> : null}
      {dialog === 'validation' ? <ValidationSetup range={selection.last} close={close} /> : null}
      {dialog === 'split' ? <SplitText range={selection.last} close={close} /> : null}
      {dialog === 'flash' ? <FillPreview range={dataRange(editor)} close={close} /> : null}
      {dialog === 'duplicates' ? (
        <DuplicateCleanup range={dataRange(editor)} close={close} />
      ) : null}
    </RibbonTab>
  );
}
