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
  /** The hero plate may bleed into the right gutter (never toward a rail, fold, or open portrait edge). */
  heroBleed: number;
  heroUnderline: number;
  brandUnderline: number;
  /** True when the title column beside the plate is too narrow (<200 pt) for the italic hook. */
  fullWidthHook: boolean;
  /** True on very-short wide surfaces (Duo closed landscape) to keep Cook above the fold. */
  compactSpacing: boolean;
  morePicksColumns: 1 | 2;
  /** 0 = horizontal scroller; 1 = vertical editorial list (split spread); 3 = equal-width row. */
  upcomingColumns: 0 | 1 | 3;
}

export function tonightLayout(
  m: LayoutMetrics,
  opts?: { hasSecondary?: boolean },
): TonightLayout {
  const split =
    m.formFactor === 'expandedLandscape' &&
    m.paneWidths != null &&
    (opts?.hasSecondary ?? true);
  const heroColumnWidth = split
    ? m.paneWidths!.left
    : m.formFactor === 'expandedLandscape'
      ? cappedWidth(m.innerWidth, 'prose')
      : m.innerWidth;
  const sideColumnWidth = split ? m.paneWidths!.right : heroColumnWidth;
  const heroBleed =
    m.hasVerticalRail || split || m.formFactor !== 'compact' ? 0 : 20;
  const isShortLandscape = m.isVeryShort && m.safeWidth > m.safeHeight;
  // Without the bleed a narrow column (Duo closed 334, Split View 337) would
  // squeeze the display title, so the plate steps down instead. On a split
  // spread with the Duo rail on the hero side (347.5 pt), scale the plate to
  // 42% of the hero column so the 33 pt display title keeps readable width.
  const heroPlate = split
    ? Math.min(208, Math.round(heroColumnWidth * 0.42))
    : m.formFactor === 'expandedLandscape'
      ? 208
      : m.formFactor === 'expandedPortrait'
        ? 184
        : isShortLandscape
          ? 144
          : m.isNarrowColumn && heroBleed === 0
            ? 136
            : 190;
  const titleColumn = Math.max(0, heroColumnWidth + heroBleed - heroPlate - 8);
  return {
    split,
    heroColumnWidth,
    sideColumnWidth,
    heroPlate,
    heroBleed,
    heroUnderline: Math.round(Math.min(200, titleColumn)),
    brandUnderline: Math.round(Math.min(180, heroColumnWidth * 0.5)),
    fullWidthHook: titleColumn > 0 && titleColumn < 200,
    compactSpacing: isShortLandscape,
    morePicksColumns: m.formFactor === 'expandedPortrait' ? 2 : 1,
    upcomingColumns: split
      ? 1
      : m.formFactor === 'expandedPortrait' && sideColumnWidth >= UPCOMING_GRID_MIN_WIDTH
        ? 3
        : 0,
  };
}

export interface WeekLayout {
  /** Two panes: header/today/CTA left, remaining days right. */
  split: boolean;
  /** Safe height too short for a bounded list — scroll the whole screen. */
  scrollWholeScreen: boolean;
  /** Stack populated day rows so dish titles get the full row. */
  stackedRows: boolean;
  /** Tighter vertical row padding on expanded portrait so all remaining days stay clear. */
  compactRowPadding: boolean;
}

export function weekLayout(m: LayoutMetrics): WeekLayout {
  return {
    split: m.formFactor === 'expandedLandscape' && m.paneWidths != null,
    scrollWholeScreen: m.isVeryShort,
    stackedRows: m.isNarrowColumn,
    compactRowPadding: m.formFactor === 'expandedPortrait',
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

export interface RecipeDetailLayout {
  /**
   * Cookbook spread (Duo open landscape — full window or the ~652 pt page
   * sheet — finished recipes only).
   */
  split: boolean;
  /** Page widths for the spread, each including its own 24 pt gutter. */
  leftPage: number;
  rightPage: number;
  spineGap: number;
  /** Plate + title header instead of the full-bleed hero. */
  compactHeader: boolean;
  heroHeight: number;
  ingredientColumns: 1 | 2;
  /** Dish title size; steps down on narrow spread pages (~652 pt sheet). */
  titleSize: number;
  titleUnderline: number;
  /** Tighter vertical spacing on narrow spread pages so ingredients show on entry. */
  compactSectionGap: boolean;
}

/** Spread pages narrower than this get the smaller dish title. */
export const NARROW_SPREAD_PAGE = 400;

export function recipeDetailLayout(m: LayoutMetrics, isProposal: boolean): RecipeDetailLayout {
  // Any landscape spread surface, so the ~652 pt open-landscape page sheet
  // (just under the 700 pt expandedLandscape cut) still gets two pages.
  const panes = m.paneWidths;
  // Unfinished (proposal) recipes keep a single column so the completion
  // panel stays full width.
  const split = panes != null && !isProposal;
  const narrowSpread = split && panes.left + m.gutter < NARROW_SPREAD_PAGE;
  return {
    split,
    leftPage: split ? panes.left + m.gutter : 0,
    rightPage: split ? panes.right + m.gutter : 0,
    spineGap: split ? panes.gap : 0,
    compactHeader: m.formFactor !== 'compact',
    heroHeight: narrowSpread ? 104 : m.isVeryShort ? 170 : m.isShort ? 220 : 340,
    ingredientColumns: m.formFactor === 'expandedPortrait' && !isProposal ? 2 : 1,
    titleSize: narrowSpread ? 28 : 34,
    titleUnderline: narrowSpread ? 160 : 200,
    compactSectionGap: narrowSpread,
  };
}

export interface CookModeLayout {
  /**
   * Countertop spread (any landscape spread surface): ingredients on the left
   * page, the active step on the right, meeting at the fold.
   */
  split: boolean;
  /** Spread page geometry in surface coordinates (0 when not split). */
  leftStart: number;
  leftPage: number;
  rightPage: number;
  spineGap: number;
  /** Width of the step column (right page when split, centered prose column otherwise). */
  stepColumnWidth: number;
  /** Ingredients live behind a top-bar toggle when there is no left page. */
  ingredientToggle: boolean;
  leadSize: number;
  restSize: number;
  plateSize: number;
}

export function cookModeLayout(m: LayoutMetrics): CookModeLayout {
  const panes = m.paneWidths;
  const split = panes != null;
  // Short landscape (closed Duo rotated, phone landscape) steps the type
  // down so the step, chips and timer clear the pinned Back / Next bar.
  const short = m.isVeryShort;
  return {
    split,
    leftStart: split ? panes.leftStart : 0,
    leftPage: split ? panes.left : 0,
    rightPage: split ? panes.right : 0,
    spineGap: split ? panes.gap : 0,
    stepColumnWidth: split
      ? panes.right
      : m.formFactor === 'expandedPortrait'
        ? cappedWidth(m.innerWidth, 'prose')
        : m.innerWidth,
    ingredientToggle: !split,
    leadSize: short ? 22 : split ? 24 : m.formFactor === 'expandedPortrait' ? 28 : 26,
    restSize: short ? 18 : split ? 20 : m.formFactor === 'expandedPortrait' ? 24 : 21,
    plateSize: split && panes.left < 360 ? 100 : 112,
  };
}

/** Vertical chrome around the landscape split card: masthead, tray, hints, action row. */
export const DECK_CHROME_HEIGHT = 260;

// Fixed heights stacked above the fold on the deck (DeckScreen styles).
/** Shell top pad 12 + 40 pt close pill + 16 pt gap above the card. */
export const DECK_MASTHEAD_HEIGHT = 68;
/** SwipeHints row under the card. */
export const DECK_HINTS_HEIGHT = 32;
export const DECK_BUTTON_HEIGHT = 54;
export const DECK_ACTION_GAP = 8;
/** Vertical card copy: padding, kicker, 2-line title, 1-line hook, stat row. */
export const DECK_VERTICAL_COPY_HEIGHT = 154;
/** Compact very-short surfaces this wide get the side-by-side card. */
export const DECK_SHORT_SPLIT_MIN_WIDTH = 480;
/** Short split card height bounds. */
export const DECK_SHORT_SPLIT_MIN = 140;
export const DECK_SHORT_SPLIT_MAX = 220;
/**
 * Flex weights of the one-row Toss / Save for later / Cook this tonight
 * actions: the long cook label gets the widest share so "→" never orphans.
 */
export const DECK_INLINE_ACTION_FLEX = { toss: 0.8, keep: 1, cook: 1.3 } as const;

// Split-card copy line metrics (DeckCard body styles).
const SPLIT_COPY_BASE = 72; // 2 × 16 padding + kicker 14 + 4 + stat gap 8 + stat 14
const SPLIT_TITLE_LINE = 30;
const SPLIT_HOOK_GAP = 4;
const SPLIT_HOOK_LINE = 21;

export interface DeckCardLayout {
  orientation: 'vertical' | 'horizontal';
  /** Centered card cap; undefined = full column width. */
  maxWidth: number | undefined;
  artHeight: number;
  /** Fixed card height for the horizontal split card. */
  cardHeight: number | undefined;
  /** Toss / Save / Cook on one row (roomy spread) instead of two rows. */
  inlineActions: boolean;
  titleLines: number;
  /** undefined = unbounded. */
  hookLines: number | undefined;
}

/** Title / hook line caps that fit a fixed-height split card's copy column. */
function splitCopyLines(cardHeight: number): { titleLines: number; hookLines: number } {
  let room = cardHeight - SPLIT_COPY_BASE - 2 * SPLIT_TITLE_LINE;
  let hookLines = 0;
  while (hookLines < 2 && room >= SPLIT_HOOK_GAP + (hookLines + 1) * SPLIT_HOOK_LINE) hookLines++;
  if (hookLines > 0) room -= SPLIT_HOOK_GAP + hookLines * SPLIT_HOOK_LINE;
  return { titleLines: room >= SPLIT_TITLE_LINE ? 3 : 2, hookLines };
}

/** Estimated height of a split card's copy column at its line caps. */
export function deckSplitCopyHeight(l: DeckCardLayout): number {
  const hook = l.hookLines ? SPLIT_HOOK_GAP + l.hookLines * SPLIT_HOOK_LINE : 0;
  return SPLIT_COPY_BASE + l.titleLines * SPLIT_TITLE_LINE + hook;
}

/** Masthead → card → hints → every action button, as stacked on entry. */
export function deckStackHeight(l: DeckCardLayout): number {
  const card = l.cardHeight ?? l.artHeight + DECK_VERTICAL_COPY_HEIGHT;
  const actions = l.inlineActions
    ? DECK_BUTTON_HEIGHT
    : 2 * DECK_BUTTON_HEIGHT + DECK_ACTION_GAP;
  return DECK_MASTHEAD_HEIGHT + card + DECK_HINTS_HEIGHT + actions;
}

/**
 * Pass the deck's OWN measured surface (the modal sheet), not the window: in
 * the partially-open Duo the sheet is a ~440 pt half-pane of a 951 pt window.
 */
export function deckCardLayout(m: LayoutMetrics): DeckCardLayout {
  if (m.paneWidths != null) {
    // Landscape spread (open window or ~652 pt page sheet). 170 pt for
    // masthead + kept tray (plan) + 90 pt for the swipe hints and the
    // one-row Toss / Save / Cook actions, so the whole deck fits the safe
    // height without scrolling (Duo open landscape: 635 → 375).
    const cardHeight = Math.max(340, Math.min(430, m.safeHeight - DECK_CHROME_HEIGHT));
    return {
      orientation: 'horizontal',
      maxWidth: Math.min(780, m.innerWidth),
      artHeight: cardHeight,
      cardHeight,
      inlineActions: true,
      titleLines: 3,
      hookLines: undefined,
    };
  }
  if (m.formFactor === 'expandedPortrait') {
    return {
      orientation: 'vertical',
      maxWidth: 460,
      artHeight: 330,
      cardHeight: undefined,
      inlineActions: false,
      titleLines: 2,
      hookLines: undefined,
    };
  }
  if (
    m.isVeryShort &&
    m.safeWidth > m.safeHeight &&
    m.innerWidth >= DECK_SHORT_SPLIT_MIN_WIDTH
  ) {
    // Closed Duo rotated (678×466) / phone landscape: a vertical card's art
    // alone pushes both action rows below the fold. Side-by-side art + copy
    // sized to what's left once every button sits above the home indicator.
    // + 8 pt slack under the last button.
    const chrome =
      DECK_MASTHEAD_HEIGHT + DECK_HINTS_HEIGHT + 2 * DECK_BUTTON_HEIGHT + DECK_ACTION_GAP;
    const cardHeight = Math.max(
      DECK_SHORT_SPLIT_MIN,
      Math.min(DECK_SHORT_SPLIT_MAX, m.safeHeight - chrome - DECK_ACTION_GAP),
    );
    return {
      orientation: 'horizontal',
      maxWidth: Math.min(640, m.innerWidth),
      artHeight: cardHeight,
      cardHeight,
      inlineActions: false,
      ...splitCopyLines(cardHeight),
    };
  }
  // Standard tall iPhones keep the original 300 pt art.
  const artHeight = m.isVeryShort ? 160 : m.isShort ? 205 : 300;
  return {
    orientation: 'vertical',
    maxWidth: undefined,
    artHeight,
    cardHeight: undefined,
    inlineActions: false,
    titleLines: 2,
    hookLines: undefined,
  };
}
