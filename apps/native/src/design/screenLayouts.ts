// Pure per-screen sizing derived from LayoutMetrics (no RN imports so it
// unit-tests under `bun test`). Keeps the pose rules out of JSX.
import { cappedWidth, type LayoutMetrics, type MaxWidthPreset } from './layoutMetrics';

/** Equal-width Upcoming cards need at least this much row width (3 × ~132 + gaps). */
export const UPCOMING_GRID_MIN_WIDTH = 420;

export interface TonightLayout {
  split: boolean;
  /** Width of the hero column (left pane when split). */
  heroColumnWidth: number;
  /** Width of the secondary column (right pane when split, else the hero column). */
  sideColumnWidth: number;
  heroPlate: number;
  /** The hero plate may bleed into the right gutter (never toward a rail or the fold). */
  heroBleed: number;
  heroUnderline: number;
  brandUnderline: number;
  morePicksColumns: 1 | 2;
  /** 0 = horizontal scroller; 3 = equal-width row. */
  upcomingColumns: 0 | 3;
}

export function tonightLayout(m: LayoutMetrics): TonightLayout {
  const split = m.formFactor === 'expandedLandscape' && m.paneWidths != null;
  const heroColumnWidth = split ? m.paneWidths!.left : m.innerWidth;
  const sideColumnWidth = split ? m.paneWidths!.right : m.innerWidth;
  const heroBleed = m.hasVerticalRail || split ? 0 : 20;
  // Without the bleed a narrow column (Duo closed 334, Split View 337) would
  // squeeze the display title, so the plate steps down instead.
  const heroPlate =
    m.formFactor !== 'compact' ? 208 : m.isNarrowColumn && heroBleed === 0 ? 136 : 190;
  const titleColumn = Math.max(0, heroColumnWidth + heroBleed - heroPlate - 8);
  return {
    split,
    heroColumnWidth,
    sideColumnWidth,
    heroPlate,
    heroBleed,
    heroUnderline: Math.round(Math.min(200, titleColumn)),
    brandUnderline: Math.round(Math.min(180, heroColumnWidth * 0.5)),
    morePicksColumns: m.formFactor === 'expandedPortrait' ? 2 : 1,
    upcomingColumns:
      m.formFactor === 'expandedPortrait' && sideColumnWidth >= UPCOMING_GRID_MIN_WIDTH ? 3 : 0,
  };
}

export interface WeekLayout {
  /** Two panes: header/today/CTA left, remaining days right. */
  split: boolean;
  /** Safe height too short for a bounded list — scroll the whole screen. */
  scrollWholeScreen: boolean;
  /** Stack populated day rows so dish titles get the full row. */
  stackedRows: boolean;
}

export function weekLayout(m: LayoutMetrics): WeekLayout {
  return {
    split: m.formFactor === 'expandedLandscape' && m.paneWidths != null,
    scrollWholeScreen: m.isVeryShort,
    stackedRows: m.isNarrowColumn,
  };
}

/**
 * Horizontal gutter between centered (maxWidth-capped) content and the safe
 * edge. Edge-bleeding scrollers use it so they reach the safe rect's edge —
 * never past it into a rail — whether or not the content is centered.
 */
export function centeredGutter(m: LayoutMetrics, maxWidth: MaxWidthPreset): number {
  return m.gutter + (m.innerWidth - cappedWidth(m.innerWidth, maxWidth)) / 2;
}
