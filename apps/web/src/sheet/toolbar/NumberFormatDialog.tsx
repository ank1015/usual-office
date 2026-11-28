// The Custom number format dialog: a pattern, a preview of the active cell's value in it, and
// Apply. It is modal, so it takes the keyboard while open and gives it back when it closes.

import {
  formatNumber,
  isValidNumberFormat,
  type NumberFormat,
  numberFormatPattern,
  type Value,
} from '@usual-office/core';
import { useEffect, useRef, useState } from 'react';

/** What the preview shows when the active cell holds no number, as Sheets' does. */
const SAMPLE = 1235.98;

export function NumberFormatDialog({
  format,
  value,
  onApply,
  onClose,
}: {
  format: NumberFormat | undefined;
  value: Value | undefined;
  onApply: (pattern: string) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [pattern, setPattern] = useState(() =>
    format === undefined ? '' : (numberFormatPattern(format) ?? ''),
  );
  const valid = isValidNumberFormat(pattern);
  const number = value?.type === 'number' ? value.value : SAMPLE;
  const preview = valid ? formatNumber(number, { kind: 'custom', pattern }) : undefined;

  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const el = dialog.current;
    if (el !== null && !el.open) el.showModal();
    // The modal would focus its first button, Close: the pattern is what is typed.
    input.current?.focus();
    input.current?.select();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="number-format-dialog"
      aria-labelledby="number-format-title"
      onClose={onClose}
    >
      <form
        method="dialog"
        onSubmit={(e) => {
          e.preventDefault();
          if (!valid) return;
          // Closed first: while it is open, the rest of the page cannot take the focus back.
          dialog.current?.close();
          onApply(pattern);
        }}
      >
        <div className="number-format-head">
          <h2 id="number-format-title">Custom number formats</h2>
          <button
            type="button"
            className="sheet-tool"
            aria-label="Close"
            onClick={() => dialog.current?.close()}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" />
            </svg>
          </button>
        </div>
        <input
          aria-label="Custom number format"
          aria-invalid={pattern !== '' && !valid}
          ref={input}
          value={pattern}
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => setPattern(e.currentTarget.value)}
        />
        <output
          aria-label="Preview"
          style={preview?.color === undefined ? undefined : { color: preview.color }}
        >
          {preview?.text}
        </output>
        <div className="number-format-buttons">
          <button type="submit" className="number-format-apply" disabled={!valid}>
            Apply
          </button>
        </div>
      </form>
    </dialog>
  );
}
