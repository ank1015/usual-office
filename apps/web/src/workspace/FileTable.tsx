import { Fragment, useState } from 'react';

import { downloadFile } from '../file/transfer.ts';
import { hrefOf, navigate } from '../route.ts';
import type { FileRecord } from '../storage.ts';
import { dateOf, groupOf, kindOf, lastOpened, sizeOf } from './files.ts';
import { FileIcon, Icon } from './Icons.tsx';
import { Menu } from './Menu.tsx';

type Props = {
  files: FileRecord[];
  grouped: boolean;
  renaming: string | undefined;
  onRename: (file: FileRecord) => void;
  onName: (file: FileRecord, name?: string) => void;
  onCopy: (file: FileRecord) => void;
  onDelete: (file: FileRecord) => void;
};

export function FileTable({ files, grouped, renaming, onRename, onName, onCopy, onDelete }: Props) {
  const [now] = useState(() => new Date());
  const groups = files.map((file) => groupOf(lastOpened(file), now));
  return (
    <table className="files" aria-label="Files">
      <thead>
        <tr>
          <th>Name</th>
          <th>Last opened</th>
          <th>Size</th>
          <th>
            <span className="hidden">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {files.map((file, i) => {
          const group = groups[i] ?? '';
          const route = { page: file.kind === 'sheet' ? 'sheet' : 'file', id: file.id } as const;
          return (
            <Fragment key={file.id}>
              {grouped && group !== groups[i - 1] && (
                <tr className="group">
                  <td colSpan={4}>{group}</td>
                </tr>
              )}
              <tr>
                <td className="file-name">
                  {renaming === file.id ? (
                    <input
                      aria-label="File name"
                      defaultValue={file.name}
                      autoFocus
                      onFocus={(e) => e.currentTarget.select()}
                      onBlur={() => onName(file)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') onName(file);
                        if (e.key === 'Enter') onName(file, e.currentTarget.value);
                      }}
                    />
                  ) : (
                    <a href={hrefOf(route)}>
                      <FileIcon kind={kindOf(file)} />
                      {file.name}
                    </a>
                  )}
                </td>
                <td className="secondary">{dateOf(lastOpened(file), now, group)}</td>
                <td className="secondary">{sizeOf(file)}</td>
                <td className="actions">
                  <Menu
                    name={`Actions for ${file.name}`}
                    label={`More actions for ${file.name}`}
                    icons
                    items={[
                      { label: 'Open', run: () => navigate(route) },
                      { label: 'Rename', run: () => onRename(file) },
                      { label: 'Make a copy', run: () => onCopy(file) },
                      { label: 'Download', run: () => downloadFile(file) },
                      { label: 'Delete', run: () => onDelete(file), danger: true },
                    ]}
                  >
                    <Icon name="dots" size={18} />
                  </Menu>
                </td>
              </tr>
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
}
