import { type ReactNode, useId, useRef, useState } from 'react';

type Item = { label: string; run: () => void; danger?: boolean };

export function Menu({
  label,
  name,
  children,
  items,
  icons = false,
}: {
  label: string;
  name: string;
  children: ReactNode;
  items: Item[];
  icons?: boolean;
}) {
  const id = useId();
  const menu = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [expanded, setExpanded] = useState(false);
  const buttons = () => [...(menu.current?.querySelectorAll('button') ?? [])];

  return (
    <>
      <button
        type="button"
        ref={trigger}
        className={icons ? 'icon-button' : 'text-button'}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={expanded}
        popoverTarget={id}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
          e.preventDefault();
          if (!menu.current?.matches(':popover-open')) e.currentTarget.click();
          buttons()
            .at(e.key === 'ArrowDown' ? 0 : -1)
            ?.focus();
        }}
      >
        {children}
      </button>
      <div
        id={id}
        ref={menu}
        className="file-menu"
        popover="auto"
        role="menu"
        aria-label={name}
        onToggle={(e) => {
          const open = e.newState === 'open';
          setExpanded(open);
          if (open && !e.currentTarget.contains(document.activeElement)) buttons()[0]?.focus();
        }}
        onKeyDown={(e) => {
          const choices = buttons();
          const i = choices.findIndex((item) => item === document.activeElement);
          let next: number;
          if (e.key === 'Home') next = 0;
          else if (e.key === 'End') next = choices.length - 1;
          else if (e.key === 'ArrowDown') next = (i + 1) % choices.length;
          else if (e.key === 'ArrowUp') next = i <= 0 ? choices.length - 1 : i - 1;
          else if (e.key === 'Tab') {
            menu.current?.hidePopover();
            return;
          } else return;
          e.preventDefault();
          choices[next]?.focus();
        }}
      >
        {items.map(({ label: caption, run, danger }) => (
          <button
            key={caption}
            role="menuitem"
            type="button"
            className={danger ? 'danger' : undefined}
            onClick={() => {
              menu.current?.hidePopover();
              trigger.current?.focus();
              run();
            }}
          >
            {caption}
          </button>
        ))}
      </div>
    </>
  );
}
