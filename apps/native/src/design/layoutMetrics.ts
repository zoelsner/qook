// Pure layout classifier for every iPhone pose Qook runs in — standard
// iPhones (portrait + landscape) and iPhone Duo (closed, closed-rotated,
// open portrait, open landscape, Split View panes).
//
// Rules (plan §3.3):
// - Measure the SURFACE (window, or a modal/sheet's own measured box), never
//   a modal's width against the window's height.
// - Measure outside any maxWidth cap: `safeWidth` is the whole safe rect,
//   `innerWidth` is that minus the content gutters.
// - Expanded modes need BOTH axes to be roomy (>= 500 pt safe height), so a
//   standard phone in landscape (852×393) and a rotated closed Duo (678×466)
//   stay `compact`.
// - A modal measured inside its OWN box can be narrower than its window: the
//   open-landscape page sheet is ~652 pt wide in a 951 pt window, and the
//   partially-open sheet sits in a ~440 pt half-pane. Classify that box, not
//   the window.
// No React / RN imports so it unit-tests under `bun test`.

export type FormFactor = 'compact' | 'expandedPortrait' | 'expandedLandscape';
export type RailSide = 'left' | 'right';
export type FoldAxis = 'horizontal' | 'vertical';
export type VerticalBarEdge = 'leading' | 'trailing';
// Mirrors expo-hinge's HingeStatus without importing the native module.
export type HingeStatus = 'closed' | 'partiallyOpen' | 'fullyOpen' | 'unknown';

export interface EdgeInsets {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface LayoutInput {
  /** Surface width (window, or the measured modal/sheet). */
  width: number;
  /** Surface height (window, or the measured modal/sheet). */
  height: number;
  insets: EdgeInsets;
  /** Horizontal content gutter on each side. Defaults to DEFAULT_GUTTER. */
  gutter?: number;
  /** `useVerticalBarEdgeIOS()` — where UIKit put the vertical system bar. */
  verticalBarEdge?: VerticalBarEdge | null;
  /** `useHinge()?.status` — only decides the fold band, never the form factor. */
  hingeStatus?: HingeStatus | null;
  isRTL?: boolean;
}

export interface PaneWidths {
  /** x where the left pane's content starts (surface coordinates). */
  leftStart: number;
  left: number;
  /** x where the right pane's content starts (surface coordinates). */
  rightStart: number;
  right: number;
  /** Space between the panes, centered on the fold. */
  gap: number;
}

export interface LayoutMetrics {
  width: number;
  height: number;
  insets: EdgeInsets;
  gutter: number;
  safeWidth: number;
  safeHeight: number;
  innerWidth: number;
  formFactor: FormFactor;
  isNarrowColumn: boolean;
  isShort: boolean;
  isVeryShort: boolean;
  hasVerticalRail: boolean;
  railSide: RailSide | null;
  foldAxis: FoldAxis | null;
  /**
   * Two panes around the surface's center — set for any landscape spread
   * (>= SPREAD_MIN_WIDTH wide, >= EXPANDED_MIN_HEIGHT tall). That covers
   * every `expandedLandscape` window plus the ~652 pt open-landscape page
   * sheet, which iOS centers over the fold.
   */
  paneWidths: PaneWidths | null;
}

export const DEFAULT_GUTTER = 24;
export const EXPANDED_MIN_HEIGHT = 500;
export const EXPANDED_PORTRAIT_MIN_WIDTH = 540;
export const EXPANDED_LANDSCAPE_MIN_WIDTH = 700;
/** Narrowest landscape surface that still gets two side-by-side panes. */
export const SPREAD_MIN_WIDTH = 600;
// Duo closed column is 334, Split View 337; iPhone 16 Pro is 345.
export const NARROW_COLUMN_MAX = 338;
export const SHORT_MAX = 650;
// A system rail inset is 84 pt; the landscape notch inset is 59 pt.
export const RAIL_MIN_INSET = 60;
/** Half the fold band when bent (or unknown) — 40 pt total. */
export const FOLD_HALF_BAND_BENT = 20;
/** Half the fold gutter when the Duo lies flat — 24 pt total. */
export const FOLD_HALF_BAND_FLAT = 12;

export const MAX_WIDTH = {
  /** Auth / short forms. */
  form: 520,
  prose: 620,
  wide: 960,
} as const;
export type MaxWidthPreset = keyof typeof MAX_WIDTH | 'none';

function finite(n: number): number {
  return Number.isFinite(n) ? n : 0;
}

export function classifyFormFactor(safeWidth: number, safeHeight: number): FormFactor {
  if (
    safeWidth >= EXPANDED_LANDSCAPE_MIN_WIDTH &&
    safeHeight >= EXPANDED_MIN_HEIGHT &&
    safeWidth > safeHeight
  ) {
    return 'expandedLandscape';
  }
  if (
    safeWidth >= EXPANDED_PORTRAIT_MIN_WIDTH &&
    safeHeight >= EXPANDED_MIN_HEIGHT &&
    safeHeight >= safeWidth
  ) {
    return 'expandedPortrait';
  }
  return 'compact';
}

function resolveRailSide(
  insets: EdgeInsets,
  verticalBarEdge: VerticalBarEdge | null | undefined,
  isRTL: boolean,
): RailSide | null {
  // Physical insets win — they are what actually needs padding.
  if (insets.right >= RAIL_MIN_INSET && insets.right >= insets.left) return 'right';
  if (insets.left >= RAIL_MIN_INSET) return 'left';
  if (verticalBarEdge === 'leading') return isRTL ? 'right' : 'left';
  if (verticalBarEdge === 'trailing') return isRTL ? 'left' : 'right';
  return null;
}

function computePanes(
  width: number,
  insets: EdgeInsets,
  gutter: number,
  hingeStatus: HingeStatus | null | undefined,
): PaneWidths {
  const foldX = width / 2;
  const half = hingeStatus === 'fullyOpen' ? FOLD_HALF_BAND_FLAT : FOLD_HALF_BAND_BENT;
  const leftStart = insets.left + gutter;
  const rightEnd = width - insets.right - gutter;
  const left = Math.max(0, foldX - half - leftStart);
  const rightStart = foldX + half;
  const right = Math.max(0, rightEnd - rightStart);
  return { leftStart, left, rightStart, right, gap: half * 2 };
}

export function computeLayoutMetrics(input: LayoutInput): LayoutMetrics {
  const width = Math.max(0, finite(input.width));
  const height = Math.max(0, finite(input.height));
  const insets: EdgeInsets = {
    top: Math.max(0, finite(input.insets.top)),
    bottom: Math.max(0, finite(input.insets.bottom)),
    left: Math.max(0, finite(input.insets.left)),
    right: Math.max(0, finite(input.insets.right)),
  };
  const gutter = input.gutter ?? DEFAULT_GUTTER;
  const safeWidth = Math.max(0, width - insets.left - insets.right);
  const safeHeight = Math.max(0, height - insets.top - insets.bottom);
  const innerWidth = Math.max(0, safeWidth - 2 * gutter);
  const formFactor = classifyFormFactor(safeWidth, safeHeight);
  const railSide = resolveRailSide(insets, input.verticalBarEdge, input.isRTL ?? false);
  const hasVerticalRail = railSide != null;
  const isLandscapeSpread =
    safeWidth >= SPREAD_MIN_WIDTH && safeHeight >= EXPANDED_MIN_HEIGHT && safeWidth > safeHeight;

  let foldAxis: FoldAxis | null = null;
  if (input.hingeStatus !== 'closed') {
    if (formFactor === 'expandedLandscape') foldAxis = 'vertical';
    else if (formFactor === 'expandedPortrait') foldAxis = 'horizontal';
  }

  return {
    width,
    height,
    insets,
    gutter,
    safeWidth,
    safeHeight,
    innerWidth,
    formFactor,
    isNarrowColumn: innerWidth <= NARROW_COLUMN_MAX,
    isShort: safeHeight < SHORT_MAX,
    isVeryShort: safeHeight < EXPANDED_MIN_HEIGHT,
    hasVerticalRail,
    railSide,
    foldAxis,
    paneWidths: isLandscapeSpread
      ? computePanes(width, insets, gutter, input.hingeStatus)
      : null,
  };
}

/** Width of centered content after an optional maxWidth cap. */
export function cappedWidth(innerWidth: number, maxWidth: MaxWidthPreset | number): number {
  if (maxWidth === 'none') return innerWidth;
  const cap = typeof maxWidth === 'number' ? maxWidth : MAX_WIDTH[maxWidth];
  return Math.min(innerWidth, cap);
}
