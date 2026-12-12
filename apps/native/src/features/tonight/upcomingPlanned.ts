import type { Recipe } from '@qook/shared';
import type { DayPlan } from '../../stores/weekPlan';
import { activePickFor } from '../../stores/dayPlanSelection';
import { upcomingDays, type ISODate } from '../week/weekDates';

export interface UpcomingPlannedDay {
  date: ISODate;
  pick: Recipe;
}

export type UpcomingPresentation = 'none' | 'list' | 'grid' | 'scroll';

/**
 * Populated upcoming meal days across the rest of the rolling 7-day week
 * (excluding today). Empty and tagged-only days are omitted so Tonight's
 * UPCOMING section only surfaces planned dinners.
 */
export function populatedUpcomingDays(
  plan: Record<ISODate, DayPlan>,
  today: ISODate,
): UpcomingPlannedDay[] {
  const result: UpcomingPlannedDay[] = [];
  for (const date of upcomingDays(7, today).slice(1)) {
    const pick = activePickFor(plan[date]);
    if (pick) {
      result.push({ date, pick });
    }
  }
  return result;
}

/**
 * Choose how Tonight's populated upcoming days render for the current layout:
 * - 0 days: hidden
 * - split spread (columns === 1) or a single populated day: editorial list row(s)
 *   so 1 day never looks like a lone stub or stretches across a wide portrait pane
 * - wide portrait (columns === 3) with 2–3 days: equal-width row
 * - compact strip with 2+ days or wide portrait with 4+ days: horizontal scroller
 */
export function upcomingPresentation(
  columns: 0 | 1 | 3,
  count: number,
): UpcomingPresentation {
  if (count <= 0) return 'none';
  if (columns === 1 || count === 1) return 'list';
  if (columns === 3 && count <= 3) return 'grid';
  return 'scroll';
}
