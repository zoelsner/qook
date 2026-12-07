import { useMemo } from 'react';
import { I18nManager, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useVerticalBarEdgeIOS } from 'expo-status-bar';
import { useHinge } from 'expo-hinge';
import {
  computeLayoutMetrics,
  type EdgeInsets,
  type LayoutMetrics,
} from '../design/layoutMetrics';

export interface UseLayoutMetricsOptions {
  /** Measured surface (e.g. a modal's onLayout). Falls back to the window. */
  containerWidth?: number;
  containerHeight?: number;
  /** Content gutter per side; defaults to the classifier's 24 pt. */
  gutter?: number;
  /** Override safe-area insets (e.g. zero for a surface that already excludes them). */
  insets?: EdgeInsets;
}

// Live layout metrics for the current pose. Both native hooks are null-safe:
// expo-status-bar / expo-hinge return null when the OS (< iOS 27.1), the
// build, or the device has no vertical bar / hinge, so this degrades to plain
// window + inset math everywhere else.
export function useLayoutMetrics(options: UseLayoutMetricsOptions = {}): LayoutMetrics {
  const window = useWindowDimensions();
  const safeInsets = useSafeAreaInsets();
  const verticalBarEdge = useVerticalBarEdgeIOS();
  const hinge = useHinge();
  const { containerWidth, containerHeight, gutter, insets } = options;

  const width = containerWidth && containerWidth > 0 ? containerWidth : window.width;
  const height = containerHeight && containerHeight > 0 ? containerHeight : window.height;
  const top = insets?.top ?? safeInsets.top;
  const bottom = insets?.bottom ?? safeInsets.bottom;
  const left = insets?.left ?? safeInsets.left;
  const right = insets?.right ?? safeInsets.right;
  const hingeStatus = hinge?.status ?? null;

  return useMemo(
    () =>
      computeLayoutMetrics({
        width,
        height,
        insets: { top, bottom, left, right },
        gutter,
        verticalBarEdge,
        hingeStatus,
        isRTL: I18nManager.isRTL,
      }),
    [width, height, top, bottom, left, right, gutter, verticalBarEdge, hingeStatus],
  );
}
