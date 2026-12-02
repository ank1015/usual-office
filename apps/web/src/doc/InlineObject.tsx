import type { DocObject, Marks } from '@usual-office/core';
import type { CSSProperties } from 'react';

import { CellValue } from './insert/CellValue.tsx';
import type { CellValues } from './insert/cellValues.ts';
import { OBJECT_CHARACTER } from './model.ts';

export function InlineObject({
  object,
  marks,
  at,
  style,
  cellValues,
  cellCaret,
}: {
  object: DocObject;
  marks: Marks;
  at: number;
  style: CSSProperties;
  cellValues?: CellValues | undefined;
  cellCaret?: number | undefined;
}) {
  switch (object.kind) {
    case 'cell':
      return (
        <CellValue
          at={at}
          reference={object.ref}
          value={cellValues?.get(object.ref) ?? '#REF!'}
          active={cellCaret === at || cellCaret === at + 1}
          style={style}
          link={marks.link}
        />
      );
    default:
      return (
        <span data-at={at} data-doc-object={object.kind} contentEditable={false} style={style}>
          {OBJECT_CHARACTER}
        </span>
      );
  }
}
