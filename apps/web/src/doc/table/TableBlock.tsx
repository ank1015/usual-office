import './table.css';
import type { DocTableStyle } from '@usual-office/core';
import { cellLayoutKey, type CellValues } from '../insert/cellValues.ts';
import { columnStyle } from '../columns.ts';
import { Piece } from '../Piece.tsx';
import { collapsed, type DocSelection, lengthOf, styleOf, type Styles } from '../model.ts';
import { type TableGrid, cellsBetween } from './grid.ts';
import { cellLook } from './borders.ts';
import { ColumnBorder } from './ColumnBorder.tsx';
import { headerCount, type tablePages } from './pagination.ts';

export function TableBlock({
  grid,
  part,
  styles,
  look,
  redrawn,
  selected,
  cellValues,
  print = false,
  linked,
  linkedSelected,
  selectLinked,
}: {
  grid: TableGrid;
  part: ReturnType<typeof tablePages>[number];
  styles: Styles;
  look: DocTableStyle | undefined;
  redrawn?: ReadonlyMap<string, number> | undefined;
  selected?: DocSelection | undefined;
  cellValues: CellValues;
  print?: boolean;
  linked?: string | undefined;
  linkedSelected?: boolean;
  selectLinked?: (() => void) | undefined;
}) {
  const { table } = grid;
  const first =
    selected &&
    grid.cells.find((p) => p.cell.paragraphs.some((q) => q.id === selected.anchor.paragraph));
  const last =
    selected &&
    grid.cells.find((p) => p.cell.paragraphs.some((q) => q.id === selected.focus.paragraph));
  const shaded = new Set(first && last && first !== last ? cellsBetween(grid, first, last) : []);
  const width = table.columns.reduce((a, b) => a + b, 0);
  function rows(start: number, end: number, replica: boolean) {
    return table.rows.slice(start, end).map((row, i) => {
      const r = start + i;
      // Continue a vertical span with an empty cell when its origin is on the preceding page.
      const cells =
        r === start && start > 0
          ? grid.cells.filter((p) => p.row <= r && p.bottom > r).toSorted((a, b) => a.col - b.col)
          : row.cells.flatMap((c) => grid.byId.get(c.id) ?? []);
      return (
        <tr
          key={row.id}
          data-doc-row={replica ? undefined : row.id}
          style={{ height: row.height && row.height + 'pt' }}
        >
          {cells.map((p) => {
            const { cell } = p;
            return (
              <td
                key={cell.id}
                colSpan={p.right - p.col}
                rowSpan={Math.min(end, p.bottom) - r}
                data-doc-cell={!linked && !replica && !print ? cell.id : undefined}
                data-selected={shaded.has(p) || undefined}
                style={cellLook(cell, r, look)}
              >
                {p.row === r &&
                  cell.paragraphs.map((paragraph) => {
                    const style = styleOf(styles, paragraph);
                    const headerStyle =
                      r === 0 && look?.headerColor && paragraph.style === 'Normal'
                        ? { ...style, color: look.headerColor, bold: true }
                        : style;
                    return (
                      <Piece
                        key={paragraph.id + ':' + (redrawn?.get(paragraph.id) ?? 0)}
                        paragraph={paragraph}
                        json={JSON.stringify(paragraph) + cellLayoutKey(paragraph, cellValues)}
                        cellValues={cellValues}
                        cellCaret={
                          !replica &&
                          selected?.focus.paragraph === paragraph.id &&
                          collapsed(selected)
                            ? selected.focus.at
                            : undefined
                        }
                        style={headerStyle}
                        from={0}
                        to={lengthOf(paragraph)}
                        first
                        last
                        margin={0}
                        replica={replica || !!linked}
                      />
                    );
                  })}
                {!linked && !print && !replica && (
                  <ColumnBorder table={table} column={p.right - 1} />
                )}
              </td>
            );
          })}
        </tr>
      );
    });
  }
  return (
    <div style={columnStyle(part)}>
      <table
        className="doc-table"
        aria-label={linked ? 'Sheet Table ' + linked : 'Document table'}
        contentEditable={linked ? false : undefined}
        data-sheet-table={linked ? table.id : undefined}
        data-linked-selected={(linked && linkedSelected) || undefined}
        tabIndex={linked ? 0 : undefined}
        onMouseDown={
          linked
            ? (e) => {
                e.preventDefault();
                e.currentTarget.focus({ preventScroll: true });
              }
            : undefined
        }
        onFocus={linked ? selectLinked : undefined}
        onClick={linked ? selectLinked : undefined}
        onPasteCapture={
          linked
            ? (e) => {
                e.preventDefault();
                e.stopPropagation();
              }
            : undefined
        }
        onCutCapture={
          linked
            ? (e) => {
                e.preventDefault();
                e.stopPropagation();
              }
            : undefined
        }
        onKeyDownCapture={
          linked
            ? (e) => {
                if (
                  e.key !== 'Tab' &&
                  !((e.metaKey || e.ctrlKey) && ['z', 'y'].includes(e.key.toLowerCase()))
                ) {
                  e.preventDefault();
                  e.stopPropagation();
                }
              }
            : undefined
        }
        style={{
          width: width + 'pt',
          maxWidth: 'var(--doc-table-max-width)',
          marginTop: print || part.column !== undefined ? 0 : part.margin,
          marginLeft:
            table.align === 'center' || table.align === 'right'
              ? 'auto'
              : (table.indent ?? 0) + 'pt',
          marginRight: table.align === 'center' ? 'auto' : undefined,
        }}
      >
        <colgroup>
          {table.columns.map((w, i) => (
            <col key={i} style={{ width: (w / width) * 100 + '%' }} />
          ))}
        </colgroup>
        {part.repeat && (
          <thead contentEditable={false} aria-label="Repeated header rows">
            {rows(0, headerCount(table), true)}
          </thead>
        )}
        <tbody>{rows(part.start, part.end, false)}</tbody>
      </table>
    </div>
  );
}
