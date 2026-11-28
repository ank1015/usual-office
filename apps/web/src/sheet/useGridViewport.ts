import { useCallback, useLayoutEffect, useRef, useState } from 'react';

import {
  ADD_ROWS_HEIGHT,
  clamp,
  COLUMN_HEADER,
  MAX_SCROLL_EXTENT,
  ROW_HEADER,
} from './gridGeometry.ts';

type ScrollAxis = {
  native: number;
  logical: number;
  size: number;
  nativeMax: number;
  logicalMax: number;
};

function readAxis(
  native: number,
  size: number,
  extent: number,
  total: number,
  anchor?: ScrollAxis,
) {
  const nativeMax = Math.max(0, extent - size);
  const logicalMax = Math.max(0, total - size);
  const anchored =
    anchor?.native === native && anchor.nativeMax === nativeMax && anchor.logicalMax === logicalMax;
  const logical = anchored
    ? anchor.logical
    : nativeMax === logicalMax
      ? native
      : Math.round((native * logicalMax) / (nativeMax || 1));
  return { native, logical, size, nativeMax, logicalMax };
}

function scrollAxis(axis: ScrollAxis, target: number) {
  const logical = clamp(target, 0, axis.logicalMax);
  const native =
    axis.nativeMax === axis.logicalMax
      ? logical
      : Math.round((logical * axis.nativeMax) / (axis.logicalMax || 1));
  return { ...axis, logical, native };
}

function sameAxis(a: ScrollAxis, b: ScrollAxis) {
  return (
    a.native === b.native &&
    a.logical === b.logical &&
    a.size === b.size &&
    a.nativeMax === b.nativeMax &&
    a.logicalMax === b.logicalMax
  );
}

const emptyAxis: ScrollAxis = { native: 0, logical: 0, size: 0, nativeMax: 0, logicalMax: 0 };

/**
 * The grid's scrolling, in the grid's own pixels: at a zoom other than 1 the stage is drawn
 * scaled (CSS `zoom`), and the scroll offsets and the view's size are divided by it here, so that
 * everything else measures the grid unscaled.
 */
export function useGridViewport(rowPixels: number, columnPixels: number, zoom = 1) {
  const ref = useRef<HTMLDivElement>(null);
  const anchors = useRef<{ x?: ScrollAxis; y?: ScrollAxis }>({});
  const [view, setView] = useState({ x: emptyAxis, y: emptyAxis });
  const width = ROW_HEADER + columnPixels;
  const height = COLUMN_HEADER + rowPixels + ADD_ROWS_HEIGHT;
  // Scaled, the stage must still fit the browser's limits.
  const stageWidth = Math.min(Math.floor(MAX_SCROLL_EXTENT / zoom), width);
  const stageHeight = Math.min(Math.floor(MAX_SCROLL_EXTENT / zoom), height);
  const zoomed = useRef(zoom);

  const read = useCallback(() => {
    const grid = ref.current;
    if (!grid) return { x: emptyAxis, y: emptyAxis };
    const a = anchors.current;
    const w = grid.clientWidth / zoom;
    const h = grid.clientHeight / zoom;
    return {
      x: readAxis(grid.scrollLeft / zoom, w, Math.max(stageWidth, w), width, a.x),
      y: readAxis(grid.scrollTop / zoom, h, Math.max(stageHeight, h), height, a.y),
    };
  }, [width, height, stageWidth, stageHeight, zoom]);

  const sync = useCallback(() => {
    const next = read();
    // Once the native scrollbar has moved independently, its old exact target no longer applies.
    const { x, y } = anchors.current;
    if (x && !sameAxis(x, next.x)) delete anchors.current.x;
    if (y && !sameAxis(y, next.y)) delete anchors.current.y;
    setView((previous) =>
      sameAxis(previous.x, next.x) && sameAxis(previous.y, next.y) ? previous : next,
    );
  }, [read]);

  // A new zoom keeps the same cells at the top left.
  useLayoutEffect(() => {
    const grid = ref.current;
    const was = zoomed.current;
    zoomed.current = zoom;
    if (!grid || was === zoom) return;
    anchors.current = {};
    grid.scrollTo((grid.scrollLeft / was) * zoom, (grid.scrollTop / was) * zoom);
  }, [zoom]);

  useLayoutEffect(() => {
    const grid = ref.current;
    if (!grid) return;
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(grid);
    return () => observer.disconnect();
  }, [sync]);

  function scrollTo(left: number, top: number) {
    const grid = ref.current;
    if (!grid) return;
    const current = read();
    const x = scrollAxis(current.x, left);
    const y = scrollAxis(current.y, top);
    if (x.logical === current.x.logical && y.logical === current.y.logical) return;
    grid.scrollTo(x.native * zoom, y.native * zoom);
    // One native pixel can span several logical pixels. Remember the exact keyboard target.
    anchors.current = {
      x: { ...x, native: grid.scrollLeft / zoom },
      y: { ...y, native: grid.scrollTop / zoom },
    };
    sync();
  }

  return {
    ref,
    view,
    read,
    sync,
    scrollTo,
    zoom,
    stageWidth,
    stageHeight,
  };
}
