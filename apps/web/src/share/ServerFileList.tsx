// The signed-in account's files on the server that this browser does not have: opening one
// brings it here, as a spreadsheet marked as the server's, and opens it.

import { useState } from 'react';

import { navigate } from '../route.ts';
import { keepFromServer, type ServerFile } from '../sync/serverFiles.ts';
import { Artwork } from '../workspace/Artwork.tsx';
import './share.css';

export function ServerFileList({
  files,
  report,
}: {
  files: ServerFile[];
  report: (cause: unknown) => void;
}) {
  const [opening, setOpening] = useState<string>();
  if (files.length === 0) return null;
  return (
    <ul className="server-files" aria-label="On your account">
      {files.map((file) => (
        <li key={file.id}>
          <button
            type="button"
            disabled={opening !== undefined}
            onClick={() => {
              setOpening(file.id);
              void keepFromServer(file, file.role).then(
                (kept) => navigate({ page: 'sheet', id: kept.id }),
                (cause: unknown) => {
                  setOpening(undefined);
                  report(
                    cause instanceof Error && cause.message === 'offline'
                      ? new Error("You're offline. Connect to the internet to open this file.")
                      : cause,
                  );
                },
              );
            }}
          >
            <Artwork name="sheet" size={24} />
            {file.name}
          </button>
        </li>
      ))}
    </ul>
  );
}
