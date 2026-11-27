import { SheetEditor } from './sheet/SheetEditor.tsx';
import { useRoute } from './route.ts';
import { Workspace } from './workspace/Workspace.tsx';

export function App() {
  const route = useRoute();
  switch (route.page) {
    case 'sheet':
      // Keyed, so that opening another file starts its editor afresh.
      return <SheetEditor key={route.id} id={route.id} />;
    case 'workspace':
      return <Workspace />;
  }
}
