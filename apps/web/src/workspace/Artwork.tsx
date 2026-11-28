const icons = [
  'sheet',
  'doc',
  'slides',
  'search',
  'dots',
  'list',
  'tiles',
  'caret',
  'thumb-sheet',
  'thumb-doc',
  'other',
  'upload',
] as const;

export function Artwork({
  name,
  size = 20,
  height = size,
}: {
  name: (typeof icons)[number];
  size?: number;
  height?: number;
}) {
  return (
    <svg width={size} height={height} aria-hidden="true">
      <use href={`/workspace.svg#${name}`} />
    </svg>
  );
}
