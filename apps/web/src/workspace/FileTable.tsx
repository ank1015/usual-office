import { useState } from 'react';

import { hrefOf, navigate } from '../route.ts';
import type { FileRecord } from '../storage.ts';
import { kindOf, lastOpened, sizeOf } from './files.ts';
import { FileIcon, Icon } from './Icons.tsx';
import { Menu } from './Menu.tsx';

type Actions = {
  onRename: (id: string, name: string) => void;
  onCopy: (id: string) => void;
  onDownload: (id: string) => void;
  onDelete: (file: FileRecord) => void;
};

export function FileTable({
  files,
  onRename,
  onCopy,
  onDownload,
  onDelete,
}: Actions & { files: FileRecord[] }) {
  const [renaming, setRenaming] = useState<string>();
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
        {files.map((file) => {
          const { id, name } = file;
          const route = { page: file.kind === 'sheet' ? 'sheet' : 'file', id } as const;
          return (
            <tr key={id}>
              <td>
                <div className="file-name">
                  <FileIcon kind={kindOf(file)} />
                  {renaming === id ? (
                    <input
                      aria-label="File name"
                      defaultValue={name}
                      autoFocus
                      onFocus={(e) => e.currentTarget.select()}
                      onBlur={() => setRenaming(undefined)}
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing || !['Enter', 'Escape'].includes(e.key))
                          return;
                        const trimmed = e.currentTarget.value.trim();
                        if (e.key === 'Enter' && trimmed !== '' && trimmed !== name)
                          onRename(id, trimmed);
                        setRenaming(undefined);
                      }}
                    />
                  ) : (
                    <a href={hrefOf(route)}>{name}</a>
                  )}
                </div>
              </td>
              <td className="secondary">{new Date(lastOpened(file)).toLocaleString()}</td>
              <td className="secondary">{sizeOf(file)}</td>
              <td className="actions">
                <Menu
                  name={`Actions for ${name}`}
                  label={`More actions for ${name}`}
                  icons
                  items={[
                    { label: 'Open', run: () => navigate(route) },
                    { label: 'Rename', run: () => setRenaming(id) },
                    { label: 'Make a copy', run: () => onCopy(id) },
                    { label: 'Download', run: () => onDownload(id) },
                    { label: 'Delete', run: () => onDelete(file), danger: true },
                  ]}
                >
                  <Icon name="dots" size={18} />
                </Menu>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
