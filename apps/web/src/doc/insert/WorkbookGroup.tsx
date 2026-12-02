import { Button, Group } from '../../sheet/ribbon/controls.tsx';
import { openCellValue } from './CellValueDialog.tsx';

export function WorkbookGroup() {
  return (
    <Group name="Workbook">
      <Button label="Cell Value" icon="doc:cell-value" text onClick={openCellValue} />
    </Group>
  );
}
