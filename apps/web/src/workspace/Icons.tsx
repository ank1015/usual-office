import type { Kind } from './files.ts';

const fileIcons: Record<Kind, [color: string, path: string]> = {
  spreadsheets: ['#1e7d4f', 'M5.5 6.5h9v8h-9zM5.5 9.25h9M5.5 11.9h9M9 6.5v8'],
  documents: ['#2b62c8', 'M5.5 6.5h9M5.5 9.5h9M5.5 12.5h9M5.5 15.5h5'],
  presentations: ['#c8571b', 'M5.5 7h9v6.5h-9z'],
  'other files': ['#80868b', 'M7 5.5h4l2 2v7H7zM11 5.5v2h2'],
};

export function FileIcon({ kind, size = 20 }: { kind: Kind; size?: number }) {
  const [fill, path] = fileIcons[kind];
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 20 20">
      <rect x="2" y="1" width="16" height="18" rx="2" fill={fill} />
      <path d={path} fill="none" stroke="white" strokeWidth="1.1" />
    </svg>
  );
}

const paths = {
  search: 'M14 8.5a5.5 5.5 0 1 1-11 0 5.5 5.5 0 0 1 11 0Zm-1.5 4 4.5 4.5',
  upload: 'M10 13V4M6 8l4-4 4 4M4 16h12',
  caret: 'm6 8 4 4 4-4',
};

export function Icon({ name, size = 16 }: { name: keyof typeof paths | 'dots'; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 20 20">
      {name === 'dots' ? (
        [4.5, 10, 15.5].map((y) => <circle key={y} cx="10" cy={y} r="1.5" fill="currentColor" />)
      ) : (
        <path
          d={paths[name]}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}
