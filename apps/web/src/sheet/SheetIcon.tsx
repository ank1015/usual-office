const icons = [
  'caret',
  'search',
  'undo',
  'redo',
  'print',
  'paint',
  'pct',
  'bold',
  'italic',
  'strike',
  'textcolor',
  'fill',
  'borders',
  'merge',
  'align-left',
  'valign',
  'overflow',
  'rotate',
  'link',
  'comment',
  'chart',
  'filter',
  'table',
  'sigma',
  'plus',
  'minus',
  'list',
  'chev-up',
] as const;

export type SheetIconName = (typeof icons)[number];

export function SheetIcon({ name, size = 18 }: { name: SheetIconName; size?: number }) {
  return (
    <svg width={size} height={size} aria-hidden="true">
      <use href={`/sheet.svg#${name}`} />
    </svg>
  );
}
