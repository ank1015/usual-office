import { Fragment, useRef, useState, useSyncExternalStore } from 'react';

import { hrefOf, navigate } from '../route.ts';
import { type FileRecord, lastOpened } from '../storage.ts';
import { Artwork } from './Artwork.tsx';
import { fileSize, localDay, openDates, subscribeToLocalDay } from './display.ts';
import { MenuButton } from './MenuButton.tsx';

export type View = 'list' | 'grid';
export type Sort = 'last opened' | 'name';

type Actions = {
  rename: (file: FileRecord, name: string) => void;
  copy: (file: FileRecord) => void;
  remove: (file: FileRecord) => void;
};

function selectName(input: HTMLInputElement | null) {
  input?.focus();
  input?.select();
}

function FileEntry({
  file,
  view,
  date,
  actions,
}: {
  file: FileRecord;
  view: View;
  date: string;
  actions: Actions;
}) {
  const [renaming, setRenaming] = useState(false);
  const refocus = useRef(false);
  const route = { page: 'sheet', id: file.id } as const;
  const name = renaming ? (
    <input
      ref={selectName}
      className="file-name"
      aria-label="File name"
      defaultValue={file.name}
      onBlur={() => setRenaming(false)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || (e.key !== 'Escape' && e.key !== 'Enter')) return;
        e.preventDefault();
        refocus.current = true;
        setRenaming(false);
        const next = e.currentTarget.value;
        if (e.key === 'Enter' && next.trim() !== '' && next !== file.name)
          actions.rename(file, next);
      }}
    />
  ) : (
    <a
      href={hrefOf(route)}
      ref={(link) => {
        if (link !== null && refocus.current) {
          refocus.current = false;
          link.focus();
        }
      }}
    >
      {file.name}
    </a>
  );
  const menu = (
    <MenuButton
      label={`More actions for ${file.name}`}
      menuLabel={`Actions for ${file.name}`}
      className="icon-button"
      items={[
        { label: 'Open', action: () => navigate(route) },
        { label: 'Rename', action: () => setRenaming(true) },
        { label: 'Make a copy', action: () => actions.copy(file) },
        { label: 'Delete', action: () => actions.remove(file), danger: true },
      ]}
    >
      <Artwork name="dots" size={18} />
    </MenuButton>
  );

  if (view === 'grid') {
    return (
      <li className="file-tile">
        <div className="thumbnail">
          <Artwork name="thumb-sheet" size={160} height={106} />
        </div>
        <div className="tile-details">
          <Artwork name={file.kind} size={18} />
          <div>
            {name}
            <small>{date}</small>
          </div>
          {menu}
        </div>
      </li>
    );
  }

  return (
    <tr>
      <td>
        <div className="row-name">
          <Artwork name={file.kind} />
          {name}
        </div>
      </td>
      <td className="file-detail">{date} </td>
      <td className="file-detail">{fileSize(file.content)} </td>
      <td className="file-actions">{menu}</td>
    </tr>
  );
}

export function FileList({
  files,
  view,
  sort,
  actions,
}: {
  files: FileRecord[];
  view: View;
  sort: Sort;
  actions: Actions;
}) {
  const today = useSyncExternalStore(subscribeToLocalDay, localDay);
  const dates = openDates(new Date(today), navigator.languages);
  function entry(file: FileRecord) {
    return (
      <FileEntry
        key={file.id}
        file={file}
        view={view}
        date={dates.format(lastOpened(file))}
        actions={actions}
      />
    );
  }

  if (view === 'grid')
    return (
      <ul className="file-tiles" role="list" aria-label="Files">
        {files.map(entry)}
      </ul>
    );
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
          const group = dates.group(lastOpened(file));
          const previous = files[i - 1];
          return (
            <Fragment key={file.id}>
              {sort === 'last opened' &&
                (previous === undefined || group !== dates.group(lastOpened(previous))) && (
                  <tr className="file-group">
                    <td colSpan={4}>{group}</td>
                  </tr>
                )}
              {entry(file)}
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
}
