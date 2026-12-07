// Pure swipe math shared by the deck and Swipe Night. Every function is a
// worklet so the gesture can call it on the UI thread; no RN imports, so it
// unit-tests under `bun test`.

export type SwipeDirection = 'like' | 'pass';

/** Fraction of the card's width a drag must cover to count as a throw. */
export const THROW_THRESHOLD = 0.25;
export const VELOCITY_THRESHOLD = 800;
/** Horizontal travel before the pan activates — vertical scroll/sheet wins below it. */
export const ACTIVE_OFFSET_X = 12;
export const FAIL_OFFSET_Y = 12;
export const MAX_ROTATION_DEG = 12;

/**
 * Throw decision measured against the card actually on screen (a 460 pt card
 * on an unfolded Duo, not the 951 pt window). Zero/stale widths never throw on
 * distance alone.
 */
export function resolveSwipe(
  translationX: number,
  velocityX: number,
  cardWidth: number,
): SwipeDirection | null {
  'worklet';
  const byDistance = cardWidth > 0 && Math.abs(translationX) / cardWidth > THROW_THRESHOLD;
  const byVelocity = Math.abs(velocityX) > VELOCITY_THRESHOLD;
  if (!byDistance && !byVelocity) return null;
  const sign = byDistance || translationX !== 0 ? translationX : velocityX;
  return sign >= 0 ? 'like' : 'pass';
}

/** Off-screen target: always clears the viewport, whatever the card width. */
export function throwTarget(
  direction: SwipeDirection,
  viewportWidth: number,
  cardWidth: number,
): number {
  'worklet';
  const distance = 1.5 * Math.max(viewportWidth, cardWidth);
  return direction === 'like' ? distance : -distance;
}

export function swipeRotation(translationX: number, cardWidth: number): number {
  'worklet';
  if (cardWidth <= 0) return 0;
  return (translationX / cardWidth) * MAX_ROTATION_DEG;
}
