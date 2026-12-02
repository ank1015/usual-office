import type { Paragraph } from '@usual-office/core';
import { cellLayoutKey, type CellValues } from '../insert/cellValues.ts';
import { collapsed, type DocSelection, lengthOf, type Styles, styleOf } from '../model.ts';
import { type PageLayout, Piece, piecesOf } from '../Piece.tsx';
import { FieldPage } from './Fields.tsx';

export function ParagraphPieces({
  paragraph,
  cellValues,
  selected,
  styles,
  layout,
  page = 0,
  again = 0,
  printPage,
}: {
  paragraph: Paragraph;
  cellValues: CellValues;
  selected?: DocSelection | undefined;
  styles: Styles;
  layout?: PageLayout | undefined;
  page?: number;
  again?: number;
  printPage?: number;
}) {
  const json = JSON.stringify(paragraph) + cellLayoutKey(paragraph, cellValues);
  const pieces = layout
    ? piecesOf(paragraph, layout, json)
    : [{ from: 0, to: lengthOf(paragraph), first: true, last: true, page, margin: 0 }];
  return pieces
    .filter((piece) => printPage === undefined || piece.page === printPage)
    .map((piece) => (
      <FieldPage key={piece.from + ':' + again} value={piece.page}>
        <Piece
          paragraph={paragraph}
          style={styleOf(styles, paragraph)}
          json={json}
          cellValues={cellValues}
          cellCaret={
            selected?.focus.paragraph === paragraph.id && collapsed(selected)
              ? selected.focus.at
              : undefined
          }
          {...piece}
          margin={printPage === undefined ? piece.margin : 0}
        />
      </FieldPage>
    ));
}
