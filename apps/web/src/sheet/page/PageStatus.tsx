// A page's status bar: the width it is shown at, and full screen.

import { useEffect, useState } from 'react';

import { Icon } from '../ribbon/Icon.tsx';
import { DEVICE_WIDTHS, usePageView } from './pageView.ts';

function useFullScreen() {
  const [on, setOn] = useState(() => document.fullscreenElement !== null);
  useEffect(() => {
    const sync = () => setOn(document.fullscreenElement !== null);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);
  return on;
}

export function PageStatus() {
  const { device } = usePageView();
  const fullScreen = useFullScreen();
  const width = DEVICE_WIDTHS[device];
  return (
    <div className="workbook-status x-status-bar" role="group" aria-label="Page status">
      <span className="status-spacer" />
      <span className="x-status-text">
        {width === undefined ? 'Full width' : `${width} px wide`}
      </span>
      <button
        type="button"
        className="x-bar-button"
        aria-label={fullScreen ? 'Exit Full Screen' : 'Full Screen'}
        aria-pressed={fullScreen}
        data-tip={fullScreen ? 'Exit Full Screen' : 'Full Screen'}
        onPointerDown={(e) => e.preventDefault()}
        onClick={() => {
          if (document.fullscreenElement !== null) void document.exitFullscreen();
          else void document.documentElement.requestFullscreen?.().catch(() => undefined);
        }}
      >
        <Icon icon={fullScreen ? 'full-screen-exit' : 'full-screen'} size={16} />
      </button>
    </div>
  );
}
