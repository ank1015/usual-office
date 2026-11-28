// The toolbar's Insert comment button.

import { useEditor } from '../editor.tsx';
import { Tool } from '../toolbar/tools.tsx';
import { insertComment } from './threads.ts';

export function CommentTool() {
  const editor = useEditor();
  return <Tool label="Insert comment" icon="comment" onClick={() => insertComment(editor)} />;
}
