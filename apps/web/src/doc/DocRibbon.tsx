// A document's ribbon (DOCS-TAB-002): File, the workbook's, then Home (`DocHome.tsx`). Drawn
// in the workbook's ribbon (`sheet/ribbon/WorkbookRibbon.tsx`), inside the editor.

import './doc.css';

import { Ribbon, type RibbonTabSpec } from '../sheet/ribbon/WorkbookRibbon.tsx';
import { DocHome, DocRibbonContext } from './DocHome.tsx';
import type { DocRibbonProps } from './ribbonState.ts';

const TABS: readonly RibbonTabSpec[] = [{ name: 'Home', Commands: DocHome }];

export function DocRibbon(props: DocRibbonProps) {
  return (
    <DocRibbonContext value={props}>
      <Ribbon tabs={TABS} />
    </DocRibbonContext>
  );
}
