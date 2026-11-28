import { FilePage } from './file/FilePage.tsx';
import { useRoute } from './route.ts';
import { Workspace } from './workspace/Workspace.tsx';

export function App() {
  const route = useRoute();
  switch (route.page) {
    case 'sheet':
    case 'file':
      // Keyed, so that opening another file starts its editor afresh.
      return <FilePage key={route.id} id={route.id} />;
    case 'workspace':
      return <Workspace />;
  }
}
