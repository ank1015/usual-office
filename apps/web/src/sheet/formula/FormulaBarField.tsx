// The formula bar's input, with a formula being edited shown in colour: an input cannot colour
// parts of its text, so its text is made transparent over a copy of it that is coloured, scrolled
// as the input is.

import { type ReactNode, useLayoutEffect, useRef } from 'react';

import { FormulaText } from './FormulaText.tsx';
import { isFormula } from './tokens.ts';

export function FormulaBarField({
  text,
  children,
}: {
  text: string | undefined;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const mirror = useRef<HTMLDivElement>(null);
  const coloured = isFormula(text);

  useLayoutEffect(() => {
    const input = box.current?.querySelector('input');
    if (!coloured || input == null) return;
    const sync = () => {
      if (mirror.current !== null) mirror.current.scrollLeft = input.scrollLeft;
    };
    sync();
    // The input scrolls as the caret moves along it: after typing, clicking, keys.
    const events = ['scroll', 'input', 'keyup', 'select', 'pointerup'] as const;
    for (const event of events) input.addEventListener(event, sync);
    document.addEventListener('selectionchange', sync);
    return () => {
      for (const event of events) input.removeEventListener(event, sync);
      document.removeEventListener('selectionchange', sync);
    };
  });

  return (
    <div ref={box} className={coloured ? 'cell-input-box coloured' : 'cell-input-box'}>
      {isFormula(text) ? (
        <div ref={mirror} className="cell-input-mirror" aria-hidden="true">
          <FormulaText text={text} />
        </div>
      ) : null}
      {children}
    </div>
  );
}
