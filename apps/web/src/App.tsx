import { useSyncExternalStore } from 'react';

import { SheetEditor } from './sheet/SheetEditor.tsx';
import { useRoute } from './route.ts';
import { isUpgradeBlocked, subscribeToUpgrade } from './storage.ts';
import { Workspace } from './workspace/Workspace.tsx';

export function App() {
  const route = useRoute();
  const blocked = useSyncExternalStore(subscribeToUpgrade, isUpgradeBlocked);
  return (
    <>
      {blocked && (
        <p role="alert" className="error">
          Close or reload other Usual Office tabs and installed app windows to finish updating. This
          page will continue automatically.
        </p>
      )}
      {route.page === 'sheet' ? (
        // Keyed, so that opening another file starts its editor afresh.
        <SheetEditor key={route.id} id={route.id} />
      ) : (
        <Workspace blocked={blocked} />
      )}
    </>
  );
}
