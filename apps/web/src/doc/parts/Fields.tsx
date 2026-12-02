import type { DocObject } from '@usual-office/core';
import { createContext, type CSSProperties, useContext } from 'react';
import { noteName, partsOf } from './indexes.ts';
import { type DocIndex } from '../model.ts';
import type { PartCommands } from './commands.ts';

export const DocumentFields = createContext<{
  body: DocIndex;
  pages: number;
  commands?: PartCommands;
} | null>(null);
export const FieldPage = createContext(0);

/** The visible field may have several digits. Its place in the engine is one character. */
export function Field({
  object,
  at,
  style,
}: {
  object: DocObject;
  at: number;
  style: CSSProperties;
}) {
  const doc = useContext(DocumentFields);
  const page = useContext(FieldPage);
  const note = object.kind === 'note' && doc ? partsOf(doc.body).notes.get(object.note) : undefined;
  const label =
    object.kind === 'page' ? page + 1 : object.kind === 'pages' ? doc?.pages : note?.label;
  return (
    <span
      data-at={at}
      data-doc-object={object.kind}
      contentEditable={false}
      style={style}
      className={note ? 'doc-note-mark' : undefined}
      aria-label={note && noteName(note)}
      onDoubleClick={
        note && doc?.commands
          ? (e) => {
              e.preventDefault();
              doc.commands?.toNote(note.id);
            }
          : undefined
      }
    >
      {label ?? '\uFFFC'}
    </span>
  );
}
