import type { CSSProperties, ReactNode } from 'react';

import { externalAddress } from './linkAddress.ts';

export function RunLink({
  address,
  at,
  style,
  children,
}: {
  address: string;
  at?: number;
  style: CSSProperties;
  children: ReactNode;
}) {
  const href = externalAddress(address);
  return (
    <a
      className="doc-link"
      data-at={at}
      role="link"
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      tabIndex={-1}
      style={style}
      onAuxClick={(e) => e.preventDefault()}
      onClick={(e) => {
        e.preventDefault();
        if ((e.ctrlKey || e.metaKey) && href !== undefined)
          window.open(href, '_blank', 'noopener,noreferrer');
      }}
    >
      {children}
    </a>
  );
}
