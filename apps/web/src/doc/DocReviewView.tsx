import { useEditor } from '../sheet/editor.tsx';
import { ChangesAndHistory } from '../sheet/ribbon/ChangesAndHistory.tsx';
import { Button, ComboBox, Group, RibbonDialog, RibbonTab } from '../sheet/ribbon/controls.tsx';
import { openDialog } from '../sheet/ribbon/hosts.tsx';
import { Icon } from '../sheet/ribbon/Icon.tsx';
import { DocGroupBody } from './DocHome.tsx';
import { docView, setDocView, setZoom, useDocView, zoomOf } from './docState.ts';
import { toggleNavigation, useFind } from './findState.ts';
import { documentCount } from './words.ts';

import { CommentGroup, TrackingGroup } from './review/ReviewRibbon.tsx';

const ZOOMS = [50, 75, 100, 150, 200];

export function DocViewRibbon() {
  const { sheet, focusGrid } = useEditor();
  const view = useDocView();
  const find = useFind();
  const zoom = zoomOf(view, sheet);
  const options = ZOOMS.includes(zoom) ? ZOOMS : [...ZOOMS, zoom].toSorted((a, b) => a - b);
  return (
    <div className="doc-ribbon doc-view-ribbon">
      <RibbonTab label="Document view">
        <Group name="Document Views">
          <DocGroupBody name="Document Views">
            <Button
              label="Immersive Reader"
              icon="doc:reader"
              text
              onClick={() => {
                docView().finder?.selection();
                setDocView({ reader: true });
              }}
            />
          </DocGroupBody>
        </Group>
        <Group name="Zoom">
          <DocGroupBody name="Zoom">
            <div className="doc-zoom-picker">
              <span aria-hidden="true">
                <Icon icon="find" /> Zoom
              </span>
              <ComboBox
                label="Zoom"
                value={`${zoom}%`}
                width={72}
                menu={() =>
                  options.map((percent) => ({
                    label: `${percent}%`,
                    checked: percent === zoom,
                    run: () => setZoom(sheet, percent),
                  }))
                }
              />
            </div>
            <Button label="100%" icon="doc:actual-size" text onClick={() => setZoom(sheet, 100)} />
            <Button
              label="One Page"
              icon="doc:one-page"
              text
              onClick={() => view.fit?.('height')}
            />
            <Button
              label="Page Width"
              icon="doc:page-width"
              text
              onClick={() => view.fit?.('width')}
            />
          </DocGroupBody>
        </Group>
        <Group name="Show">
          <DocGroupBody name="Show">
            <Button
              label="Ruler"
              icon="doc:ruler"
              text
              pressed={view.ruler}
              onClick={() => setDocView({ ruler: !view.ruler })}
            />
            <Button
              label="Navigation"
              icon="doc:navigation"
              text
              pressed={find.pane}
              onClick={() => {
                toggleNavigation();
                if (find.pane) focusGrid();
              }}
            />
          </DocGroupBody>
        </Group>
      </RibbonTab>
    </div>
  );
}

function WordCount({ close }: { close: () => void }) {
  const view = useDocView();
  const count = documentCount(view.index, view.selection, view.pages, view.pieces);
  const rows = [
    ['Pages', count.pages],
    ['Words', count.words],
    ['Characters (no spaces)', count.characters - count.spaces],
    ['Characters (with spaces)', count.characters],
    ['Paragraphs', count.paragraphs],
  ] as const;
  return (
    <RibbonDialog title="Word Count" className="doc-word-count" close={close} closeLabel="OK">
      <dl>
        {rows.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </RibbonDialog>
  );
}

export function DocReview() {
  return (
    <div className="doc-ribbon doc-view-ribbon">
      <RibbonTab label="Document review">
        <Group name="Proofing">
          <DocGroupBody name="Proofing">
            <Button
              label="Word Count"
              icon="doc:word-count"
              text
              onClick={() => {
                docView().finder?.selection();
                openDialog((close) => <WordCount close={close} />);
              }}
            />
          </DocGroupBody>
        </Group>
        <CommentGroup />
        <TrackingGroup />
        <Group name="Changes">
          <DocGroupBody name="Changes">
            <ChangesAndHistory />
          </DocGroupBody>
        </Group>
      </RibbonTab>
    </div>
  );
}
