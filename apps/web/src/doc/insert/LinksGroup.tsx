import { Button, Group } from '../../sheet/ribbon/controls.tsx';
import { DocGroupBody } from '../DocHome.tsx';
import { openDocLink } from './LinkDialog.tsx';

export function LinksGroup() {
  return (
    <Group name="Links">
      <DocGroupBody name="Links">
        <div className="doc-insert-control">
          <Button label="Link" icon="insert:link" text shortcut="mod+k" onClick={openDocLink} />
        </div>
      </DocGroupBody>
    </Group>
  );
}
