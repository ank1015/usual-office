import { openCommentsPane } from '../../sheet/comments/CommentsPane.tsx';
import { Button, Group, MenuButton, SplitButton } from '../../sheet/ribbon/controls.tsx';
import { closePane, usePaneId } from '../../sheet/ribbon/hosts.tsx';
import { DocGroupBody } from '../DocHome.tsx';
import { setDocView, useDocView } from '../docState.ts';
import { markups, modes, newComment, selectRange } from './actions.ts';
import { adjacent } from './ranges.ts';
import { useReview } from './useReview.ts';

export function ModeMenu({ tracking = false }: { tracking?: boolean }) {
  const { mode } = useDocView();
  const menu = (
    <MenuButton
      label={tracking ? 'Track Changes' : mode}
      text={mode}
      icon={tracking ? undefined : 'review:edit-note'}
      menu={() =>
        modes.map((choice) => ({
          label: choice,
          checked: choice === mode,
          run: () => setDocView({ mode: choice, draft: undefined, pending: undefined }),
        }))
      }
    />
  );
  return tracking ? (
    <div className="doc-markup-choice">
      <span>Track Changes</span>
      {menu}
    </div>
  ) : (
    menu
  );
}
function NewCommentButton() {
  const { mode } = useDocView();
  return (
    <Button
      label="New Comment"
      text
      icon="review:new-comment"
      shortcut="mod+alt+m"
      disabled={mode === 'Viewing'}
      onClick={newComment}
    />
  );
}

export function CommentGroup({ insert = false }: { insert?: boolean }) {
  const { editor, threads, thread, index, view, viewing } = useReview();
  const pane = usePaneId();
  function step(by: 1 | -1) {
    const t = adjacent(index, threads, view.selection, by, thread);
    if (t) {
      selectRange(t);
      setDocView({ activeThread: t.id, draft: undefined });
      editor.focusGrid();
    }
  }
  return (
    <Group name="Comments">
      <DocGroupBody name="Comments">
        <div className="doc-review-tools">
          <NewCommentButton />
          {!insert && (
            <>
              <Button
                label="Previous"
                icon="review:previous-comment"
                text
                disabled={!threads.length}
                onClick={() => step(-1)}
              />
              <Button
                label="Next"
                icon="review:next-comment"
                text
                disabled={!threads.length}
                onClick={() => step(1)}
              />
              <Button
                label="Delete"
                icon="review:delete-comment"
                text
                disabled={!thread || viewing}
                onClick={() => thread && editor.apply({ type: 'deleteComment', id: thread.id })}
              />
              <Button
                label="Show Comments"
                icon="review:show-comments"
                text
                pressed={pane === 'comments'}
                onClick={() => (pane === 'comments' ? closePane() : openCommentsPane())}
              />
            </>
          )}
        </div>
      </DocGroupBody>
    </Group>
  );
}

export function TrackingGroup() {
  const { editor, index, view, changes, current, viewing, decide } = useReview();
  function step(by: 1 | -1) {
    const next = adjacent(index, changes, view.selection, by, current);
    if (next) {
      selectRange(next);
      setDocView({ activeRevision: next.id, markup: 'All Markup' });
      editor.focusGrid();
    }
  }
  return (
    <>
      <Group name="Markup">
        <DocGroupBody name="Markup">
          <label className="doc-markup-choice">
            Markup view
            <select
              value={view.markup}
              onChange={(e) => {
                const markup = markups.find((m) => m === e.target.value);
                if (markup) setDocView({ markup });
                editor.focusGrid();
              }}
            >
              {markups.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </label>
        </DocGroupBody>
      </Group>
      <Group name="Tracking">
        <DocGroupBody name="Tracking">
          <ModeMenu tracking />
          <div className="doc-review-tools">
            {(['Accept', 'Reject'] as const).map((label) => {
              const accept = label === 'Accept';
              const one = () => current && decide(accept, [current.id]);
              return (
                <SplitButton
                  key={label}
                  label={label}
                  icon={accept ? 'review:accept-change' : 'review:delete-note'}
                  text
                  disabled={!current || viewing}
                  arrowDisabled={!changes.length || viewing}
                  onClick={one}
                  menu={() => [
                    { label: label + ' This Change', disabled: !current || viewing, run: one },
                    {
                      label: label + ' All Changes',
                      disabled: !changes.length || viewing,
                      run: () => decide(accept),
                    },
                  ]}
                />
              );
            })}
            <Button
              label="Previous"
              icon="review:previous-note"
              text
              disabled={!changes.length}
              onClick={() => step(-1)}
            />
            <Button
              label="Next"
              icon="review:next-note"
              text
              disabled={!changes.length}
              onClick={() => step(1)}
            />
          </div>
        </DocGroupBody>
      </Group>
    </>
  );
}
