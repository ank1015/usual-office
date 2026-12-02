import { Button, Group } from '../../sheet/ribbon/controls.tsx';
import { DocGroupBody } from '../DocHome.tsx';
import { openCellValue } from './CellValueDialog.tsx';

export function WorkbookGroup() {
  return (
    <Group name="Workbook">
      <DocGroupBody name="Workbook">
        <div className="doc-insert-control">
          <Button label="Cell Value" icon="doc:cell-value" text onClick={openCellValue} />
        </div>
      </DocGroupBody>
    </Group>
  );
}
