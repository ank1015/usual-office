import type { CSSProperties } from 'react';

import { RunLink } from './RunLink.tsx';

export function CellValue({
  at,
  reference,
  value,
  active,
  style,
  link,
}: {
  at: number;
  reference: string;
  value: string;
  active: boolean;
  style: CSSProperties;
  link?: string | undefined;
}) {
  return (
    <span
      className="doc-cell-value"
      role="group"
      aria-label={`Cell value ${reference}`}
      data-at={at}
      data-doc-object="cell"
      data-active={active || undefined}
      style={style}
      contentEditable={false}
    >
      {link === undefined ? (
        value
      ) : (
        <RunLink address={link} style={style}>
          {value}
        </RunLink>
      )}
    </span>
  );
}
