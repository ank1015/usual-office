// A page's ribbon (decision 0021): Code (its HTML beside it, undo and redo, and starting it
// again), View (the width it is shown at, and full screen: the page alone over the window, not
// the browser's full screen, which the status bar's button is) and Review (its changes and the
// workbook's versions). Editing it as it is shown comes with the next kinds of tab.

import { useEditor } from '../editor.tsx';
import { useFileInfo } from '../fileInfo.ts';
import { showChanges } from '../history/request.ts';
import { Button, Group, RibbonTab, SplitButton } from '../ribbon/controls.tsx';
import { reportTo } from '../ribbon/FileMenu.tsx';
import { Ribbon, type RibbonTabSpec } from '../ribbon/WorkbookRibbon.tsx';
import { openVersionHistory } from '../versions/VersionHistory.tsx';
import { type Device, reloadPage, setPageView, usePageView } from './pageView.ts';

function CodeTab() {
  const editor = useEditor();
  const { code } = usePageView();
  return (
    <RibbonTab label="Code tools">
      <Group name="Undo">
        <Button
          label="Undo"
          icon="undo"
          shortcut="mod+z"
          disabled={!editor.canUndo}
          onClick={editor.undo}
        />
        <Button
          label="Redo"
          icon="redo"
          shortcut="mod+y"
          disabled={!editor.canRedo}
          onClick={editor.redo}
        />
      </Group>
      <Group name="Code">
        <Button
          label="Edit HTML"
          icon="page:code"
          text
          pressed={code}
          keywords={['code', 'source', 'html', 'css', 'javascript']}
          onClick={() => setPageView({ code: !code })}
        />
        <Button label="Reload Page" icon="page:reload" text onClick={reloadPage} />
      </Group>
    </RibbonTab>
  );
}

const DEVICES: { device: Device; label: string }[] = [
  { device: 'desktop', label: 'Desktop' },
  { device: 'tablet', label: 'Tablet' },
  { device: 'phone', label: 'Phone' },
];

function ViewTab() {
  const { device } = usePageView();
  return (
    <RibbonTab label="View tools">
      <Group name="Width">
        {DEVICES.map(({ device: each, label }) => (
          <Button
            key={each}
            label={label}
            icon={`page:${each}`}
            text
            pressed={device === each}
            onClick={() => setPageView({ device: each })}
          />
        ))}
      </Group>
      <Group name="Full Screen">
        <Button
          label="Full Screen"
          icon="full-screen"
          text
          keywords={['present', 'focus', 'hide the ribbon']}
          onClick={() => setPageView({ full: true })}
        />
      </Group>
    </RibbonTab>
  );
}

function ReviewTab() {
  const editor = useEditor();
  const file = useFileInfo();
  return (
    <RibbonTab label="Review tools">
      <Group name="Changes">
        <SplitButton
          label="Changes and History"
          icon="review:changes-history"
          text
          onClick={() => showChanges({ scope: 'workbook' })}
          menu={() => [
            {
              label: 'Show Changes',
              icon: 'review:show-changes',
              run: () => showChanges({ scope: 'workbook' }),
            },
            {
              label: 'Version History',
              icon: 'review:version-history',
              disabled: file === undefined,
              run: () => {
                if (file !== undefined)
                  openVersionHistory({
                    fileId: file.id,
                    current: file.current,
                    report: (cause) => reportTo(editor, cause),
                  });
              },
            },
          ]}
        />
      </Group>
    </RibbonTab>
  );
}

const TABS: readonly RibbonTabSpec[] = [
  { name: 'Code', Commands: CodeTab },
  { name: 'View', Commands: ViewTab },
  { name: 'Review', Commands: ReviewTab },
];

export function PageRibbon() {
  return <Ribbon tabs={TABS} />;
}
