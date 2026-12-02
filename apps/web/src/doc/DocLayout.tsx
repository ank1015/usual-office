// A document's Layout tab (DOCS-LAYOUT-001 to 003). Nothing yet.

import { RibbonTab } from '../sheet/ribbon/controls.tsx';

export function DocLayout() {
  return (
    <div className="doc-ribbon">
      <RibbonTab label="Layout">{null}</RibbonTab>
    </div>
  );
}
