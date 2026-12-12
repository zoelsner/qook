import { activePickFor } from '../../stores/dayPlanSelection';
import type { DayPlan } from '../../stores/weekPlan';
import type { ISODate } from './weekDates';

// One vocabulary for the visible days: planned (has a pick), tagged (energy
// set, no pick yet), open (neither). Pure — bun-testable.
export function weekSummaryLine(plan: Record<ISODate, DayPlan>, days: ISODate[]): string {
  let planned = 0;
  let tagged = 0;
  for (const date of days) {
    if (activePickFor(plan[date])) planned += 1;
    else if (plan[date]?.energy) tagged += 1;
  }
  if (planned === 0 && tagged === 0) return "Tap a time on the nights you'll cook.";
  const open = days.length - planned - tagged;
  return `${planned} planned · ${tagged} tagged · ${open} open`;
}
