// The document tabs use the workbook’s ribbon and File menu.

import './doc.css';

import { Ribbon, type RibbonTabSpec } from '../sheet/ribbon/WorkbookRibbon.tsx';
import { DocHome, DocRibbonContext } from './DocHome.tsx';
import { DocReview, DocViewRibbon } from './DocReviewView.tsx';
import type { DocRibbonProps } from './ribbonState.ts';

const TABS: readonly RibbonTabSpec[] = [
  { name: 'Home', Commands: DocHome },
  { name: 'Review', Commands: DocReview },
  { name: 'View', Commands: DocViewRibbon },
];

export function DocRibbon(props: DocRibbonProps) {
  return (
    <DocRibbonContext value={props}>
      <Ribbon tabs={TABS} />
    </DocRibbonContext>
  );
}
