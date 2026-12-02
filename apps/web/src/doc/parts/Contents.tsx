import type { Toc } from '@usual-office/core';
import { columnStyle } from '../columns.ts';
import { pageOf, type PageLayout } from '../Piece.tsx';
import type { PartCommands } from './commands.ts';

// Synthetic layout keys are separate from engine paragraph IDs.
export const tocRow = (toc: Toc, row: number) => JSON.stringify(['contents', toc.id, row]);

export function Contents({
  toc,
  layout,
  commands,
  printPage,
}: {
  toc: Toc;
  layout: PageLayout;
  commands?: PartCommands | undefined;
  printPage?: number;
}) {
  return (
    <nav aria-label="Table of Contents" className="doc-contents" contentEditable={false}>
      {[undefined, ...(toc.entries ?? [])].map((entry, i) => {
        const key = tocRow(toc, i);
        const piece = layout.pieces.get(key)?.[0];
        if (printPage !== undefined && printPage !== (piece?.page ?? 0)) return null;
        const style = {
          ...columnStyle(piece ?? {}),
          marginTop: printPage === undefined && piece?.column === undefined ? piece?.margin : 0,
        };
        if (!entry)
          return (
            <h2 key={key} data-toc-row={key} style={style}>
              Contents
            </h2>
          );
        const place = { paragraph: entry.paragraph, at: 0 };
        const page = pageOf(layout.pieces, place) + 1;
        return (
          <a
            key={key}
            href={'#' + entry.paragraph}
            aria-label={entry.text + ' ' + page}
            data-toc-row={key}
            style={{ ...style, paddingLeft: (entry.level - 1) * 16 }}
            onClick={(e) => {
              e.preventDefault();
              commands?.go(place);
            }}
          >
            <span>{entry.text}</span>
            <span className="doc-dots" />
            <span>{page}</span>
          </a>
        );
      })}
    </nav>
  );
}
