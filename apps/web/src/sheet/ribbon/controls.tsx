import { type FormEvent, type ReactNode, useLayoutEffect, useRef } from 'react';

import { useEditor } from '../editor.tsx';

export function RibbonGroup({
  label,
  children,
  width,
}: {
  label: string;
  children: ReactNode;
  width?: number;
}) {
  return (
    <div
      className="ribbon-group"
      role="group"
      aria-label={label}
      data-wrapped={width !== undefined}
      style={{ width }}
    >
      <div className="ribbon-buttons">{children}</div>
      <div className="ribbon-group-caption" aria-hidden="true">
        {label}
      </div>
    </div>
  );
}

export function RibbonDialog({
  title,
  children,
  close,
  submit,
  action = 'Apply',
  disabled,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  submit?: () => void;
  action?: string;
  disabled?: boolean;
}) {
  const { focusGrid } = useEditor();
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, []);

  function dismiss() {
    ref.current?.close();
    close();
    focusGrid();
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!disabled) submit?.();
  }

  return (
    <dialog
      className="sheet-dialog ribbon-dialog"
      ref={ref}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
    >
      <form onSubmit={onSubmit}>
        <h2>{title}</h2>
        <div className="ribbon-dialog-fields">{children}</div>
        <div className="sheet-dialog-buttons ribbon-dialog-actions">
          <button type="button" onClick={dismiss}>
            {submit === undefined ? 'Close' : 'Cancel'}
          </button>
          {submit === undefined ? null : (
            <button type="submit" className="primary" disabled={disabled}>
              {action}
            </button>
          )}
        </div>
      </form>
    </dialog>
  );
}

export function RibbonField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="ribbon-field">
      <span>{label}</span>
      {children}
    </label>
  );
}
