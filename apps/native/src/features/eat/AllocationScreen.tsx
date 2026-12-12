import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronDown, ChevronRight } from 'lucide-react-native';
import type { EnergyTier, Recipe } from '@qook/shared';

import { ScreenShell } from '../../components/ScreenShell';
import { Vignette } from '../../components/Vignette';
import { DisplayText, Mono, BodyText } from '../../components/Text';
import { PolishedButton } from '../../components/PolishedButton';
import { palette, spacing } from '../../design';
import { useHaptics } from '../../hooks/useHaptics';
import { useLayoutMetrics } from '../../hooks/useLayoutMetrics';
import { useGenerationSession } from '../../stores/generationSession';
import { useWeekPlan, activePickFor } from '../../stores/weekPlan';
import {
  allocateKeeps,
  allocationDoneLabel,
  benchNoticeCopy,
  dayChipState,
  partitionDayStates,
  placedCount,
  tierMismatch,
  type DayChipState,
} from './allocation';
import { TIER_MAX_MINUTES } from './weekReset';
import { api } from '../../services/api';
import { addDaysISO, todayISO, type ISODate } from '../week/weekDates';
import type { SeedMealKey } from '../../lib/assets';

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function dayOptions(): { date: ISODate; label: string }[] {
  const today = todayISO();
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDaysISO(today, i);
    const label = i === 0 ? 'Tonight' : WEEKDAY[new Date(`${date}T00:00:00`).getDay()];
    return { date, label };
  });
}

export function AllocationScreen() {
  const router = useRouter();
  const { press, select } = useHaptics();
  const deck = useGenerationSession((s) => s.deck);
  const mode = useGenerationSession((s) => s.mode);
  const resetNights = useGenerationSession((s) => s.resetNights);
  const reset = useGenerationSession((s) => s.reset);
  const addToBench = useGenerationSession((s) => s.addToBench);
  const setBenchNotice = useGenerationSession((s) => s.setBenchNotice);
  const appendRecipeAndSelect = useWeekPlan((s) => s.appendRecipeAndSelect);
  const commitSelection = useWeekPlan((s) => s.commitSelection);
  const plan = useWeekPlan((s) => s.plan);
  const leaving = useRef(false);
  const [finishing, setFinishing] = useState(false);
  // Allocation lives inside the (eat) modal stack — measure the sheet itself
  // (like DeckScreen) so Duo half-panes and closed landscape classify accurately.
  const safeInsets = useSafeAreaInsets();
  const [surface, setSurface] = useState({ width: 0, height: 0 });
  const measured = surface.width > 0 && surface.height > 0;
  const metrics = useLayoutMetrics({
    gutter: 24,
    containerWidth: surface.width,
    containerHeight: surface.height,
    insets: measured ? { top: 0, left: 0, right: 0, bottom: safeInsets.bottom } : undefined,
  });
  const dockFooter = !metrics.isVeryShort;

  const kept = deck?.kept ?? [];
  const cookTonightId = deck?.cookTonightId ?? null;
  // Every upcoming day is placeable — extras can land on untagged nights too
  // (Zach 2026-07-13: "why doesn't it show Thu–Sun?"). Tagged reset nights
  // carry their tier so the chip can show the time budget.
  const days = useMemo(() => {
    const base = dayOptions();
    if (mode !== 'week') {
      return base.map((d) => ({ ...d, tier: undefined as EnergyTier | undefined }));
    }
    const tierByDate = new Map(resetNights.map((n) => [n.date, n.tier]));
    return base.map((d) => ({ ...d, tier: tierByDate.get(d.date) }));
  }, [mode, resetNights]);

  // Pre-select "Tonight" for the cooked recipe; others start unassigned.
  // Keyed by POSITION, not recipe id: reconcileKept (deckState.ts) swaps a kept
  // recipe's id in place when a phase-2 fill cache-hits, and that swap can land
  // after this screen has already mounted and seeded choices. Indexes survive
  // the id swap because reconcileKept is order-preserving; a same-render id key
  // would silently lose the "Tonight" pre-selection.
  const [choices, setChoices] = useState<Record<number, ISODate | null>>(() => {
    const seed: Record<number, ISODate | null> = {};
    kept.forEach((r, i) => {
      seed[i] = r.id === cookTonightId ? todayISO() : null;
    });
    return seed;
  });
  // Per-keep "Replace a planned night" disclosure; undefined = default
  // (auto-open only when the keep has no free night left).
  const [expanded, setExpanded] = useState<Record<number, boolean>>({});

  // Nothing to place (opened directly, or all keeps cleared) — bounce home.
  // Side effect lives in an effect, never in render.
  const nothingToPlace = !deck || kept.length === 0;
  useEffect(() => {
    // finish() clears tonight's transient deck before opening the recipe.
    // That intentional clear must not let this fallback redirect win the race.
    if (nothingToPlace && !leaving.current) {
      if (mode !== 'week') reset();
      router.replace(mode === 'week' ? '/(tabs)/week' : '/(tabs)/tonight');
    }
  }, [nothingToPlace, reset, router, mode]);

  const setDay = (index: number, date: ISODate) => {
    select();
    setChoices((c) => ({ ...c, [index]: c[index] === date ? null : date }));
  };

  // Chips carry week state now — a tap on a taken night asks before it steals
  // it, instead of silently bumping another keep or hiding an existing plan
  // pick as an alternate (Zach device feedback 2026-07-17).
  const requestDay = (index: number, date: ISODate, dayLabel: string, state: DayChipState) => {
    if (choices[index] === date) {
      setDay(index, date);
      return;
    }
    if (state.kind === 'claimed') {
      Alert.alert(
        'Already claimed',
        `${dayLabel} has ${state.claimedTitle} from this hand. Move ${kept[index].title} here instead?`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Move it here',
            onPress: () => {
              select();
              setChoices((c) => ({ ...c, [state.claimedIndex]: null, [index]: date }));
            },
          },
        ],
      );
      return;
    }
    if (state.kind === 'planned') {
      Alert.alert(
        `${dayLabel} is taken`,
        `${dayLabel} already has ${state.plannedTitle}. Put this in the spotlight instead? It stays as an alternate.`,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Swap it in', onPress: () => setDay(index, date) },
        ],
      );
      return;
    }
    setDay(index, date);
  };

  const finish = async () => {
    if (leaving.current) return;
    leaving.current = true;
    setFinishing(true);
    press();
    // Read the store directly rather than the render-closure `kept`: a phase-2
    // fill can reconcile (id swap) in the same tick Done is tapped, and we want
    // whichever recipe object is live at write time, keyed by the same indexes
    // `choices` was seeded and toggled with.
    const liveKept = useGenerationSession.getState().deck?.kept ?? kept;
    const dayChoices = liveKept.map((r, i) => ({ recipe: r, date: choices[i] ?? null }));
    const nightDates = mode === 'week' ? days.map((d) => d.date) : [];
    const outcome = allocateKeeps(dayChoices, nightDates);

    for (const w of outcome.placed) {
      // Re-fetch the freshest row so a completed phase-2 fill's ingredients land
      // in the plan (Shop aggregation reads plan recipes' ingredients).
      const fresh = (await api.getRecipeById(w.recipe.id).catch(() => null)) ?? w.recipe;
      // A fill may settle while the fetch above is in flight. Prefer its
      // reconciled full row, including signature-cache ID redirects.
      const settled = useGenerationSession.getState().deck?.kept[liveKept.indexOf(w.recipe)];
      appendRecipeAndSelect(w.date, settled?.contentStatus === 'full' ? settled : fresh);
      commitSelection(w.date);
    }
    if (mode === 'week' && outcome.benched.length) {
      const currentKept = useGenerationSession.getState().deck?.kept ?? liveKept;
      // Completion may have redirected an extra while placed rows were fetched.
      // Indexes are stable across reconciliation, just as for the placed choices.
      const benched = outcome.benched.map((recipe) => currentKept[liveKept.indexOf(recipe)] ?? recipe);
      addToBench(benched);
      setBenchNotice(benchNoticeCopy(outcome.benched.length));
    }

    // Live read, like liveKept above — a reconcile can swap the id between render and Done.
    const cooked = useGenerationSession.getState().deck?.cookTonightId ?? cookTonightId;
    // In week mode, leave the session (and its bench) in place — reset() nulls
    // `deck`, which would wipe the bench the day sheet needs. It clears on the
    // next startWeekReset instead (spec D7).
    if (mode !== 'week') reset();
    if (cooked) {
      router.replace({ pathname: '/(modals)/recipe/[id]', params: { id: cooked } });
    } else {
      router.replace(mode === 'week' ? '/(tabs)/week' : '/(tabs)/tonight');
    }
  };

  const skipAll = () => {
    if (leaving.current) return;
    leaving.current = true;
    press();
    if (mode === 'week') {
      // In week mode keeps were already saved (savedRecipeIds) and passes/
      // over-keeps stay on the bench for the day sheet; leave the session.
      const benching = useGenerationSession.getState().deck?.kept ?? [];
      addToBench(benching);
      if (benching.length) setBenchNotice(benchNoticeCopy(benching.length));
    } else {
      reset();
    }
    router.replace(mode === 'week' ? '/(tabs)/week' : '/(tabs)/tonight');
  };

  if (nothingToPlace) return null;

  const body = (
    <>
      <View style={{ height: spacing.md }} />
      <Mono size={10} bold color={palette.accentDeep}>
        place your keeps
      </Mono>
      <View style={{ height: 6 }} />
      <DisplayText size={30} color={palette.primary} style={styles.title}>
        Which night?
      </DisplayText>
      <View style={{ height: spacing.xs }} />
      <BodyText size={14} color={palette.textSecondary} weight="medium">
        Tap a day to put a keep on the plan. Skip any you just want saved.
      </BodyText>

      <View style={{ height: spacing.lg }} />

      <View>
        {kept.map((r, i) => {
          const dayStates = days.map((d) => {
            const budget = d.tier ? TIER_MAX_MINUTES[d.tier] : null;
            const over = d.tier ? tierMismatch(r.timeMinutes, d.tier) : false;
            const plannedTitle = activePickFor(plan[d.date])?.title ?? null;
            const claimIndex = kept.findIndex((_, j) => j !== i && choices[j] === d.date);
            const claim = claimIndex === -1 ? null : { index: claimIndex, title: kept[claimIndex].title };
            const state = dayChipState({ dayLabel: d.label, budget, over, plannedTitle, claim });
            return { ...state, date: d.date, over, dayLabel: d.label };
          });
          return (
            <AllocationRow
              key={`${r.id}-${i}`}
              recipe={r}
              dayStates={dayStates}
              selected={choices[i] ?? null}
              onSelect={(d, label, state) => requestDay(i, d, label, state)}
              expanded={expanded[i]}
              onToggleExpanded={(next) => {
                select();
                setExpanded((e) => ({ ...e, [i]: next }));
              }}
            />
          );
        })}
        <View style={{ height: spacing.lg }} />
      </View>
    </>
  );

  const actions = (
    <>
      <PolishedButton
        label={allocationDoneLabel(placedCount(choices))}
        tone="forest"
        disabled={finishing}
        onPress={() => void finish()}
      />
      <View style={{ height: spacing.sm }} />
      <Pressable onPress={skipAll} accessibilityRole="button" hitSlop={12} style={styles.skipRow}>
        <BodyText
          size={13}
          weight="medium"
          color={palette.textSecondary}
          maxFontSizeMultiplier={1.35}
        >
          Skip — just save them
        </BodyText>
      </Pressable>
    </>
  );

  const onSurfaceLayout = (e: { nativeEvent: { layout: { width: number; height: number } } }) => {
    const { width, height } = e.nativeEvent.layout;
    setSurface((prev) =>
      Math.abs(prev.width - width) < 1 && Math.abs(prev.height - height) < 1
        ? prev
        : { width, height },
    );
  };

  // Dock Done + Skip below the scrolling rows on normal surfaces so placing
  // 4-5 keeps doesn't push Done off-screen. Very short surfaces (closed
  // landscape, phone landscape) fall back to whole-screen scroll.
  return (
    <View style={styles.root} onLayout={onSurfaceLayout}>
      {dockFooter ? (
        <ScreenShell scrollable={false} horizontalPadding={24} maxWidth="prose">
          <ScrollView
            style={styles.scroll}
            showsVerticalScrollIndicator={false}
          >
            {body}
          </ScrollView>
          <View style={styles.dock}>
            {actions}
          </View>
        </ScreenShell>
      ) : (
        <ScreenShell horizontalPadding={24} maxWidth="prose">
          {body}
          {actions}
          <View style={{ height: spacing.md }} />
        </ScreenShell>
      )}
    </View>
  );
}

type RowDayState = DayChipState & { date: ISODate; over: boolean; dayLabel: string };

function AllocationRow({
  recipe,
  dayStates,
  selected,
  onSelect,
  expanded,
  onToggleExpanded,
}: {
  recipe: Recipe;
  dayStates: RowDayState[];
  selected: ISODate | null;
  onSelect: (date: ISODate, dayLabel: string, state: DayChipState) => void;
  expanded: boolean | undefined;
  onToggleExpanded: (next: boolean) => void;
}) {
  const { open, replace } = partitionDayStates(dayStates, selected);
  const hasFreeNight = dayStates.some((d) => d.kind === 'free');
  const showReplace = expanded ?? !hasFreeNight;
  const Chevron = showReplace ? ChevronDown : ChevronRight;
  return (
    <View style={styles.row}>
      <View style={styles.rowHead}>
        <Vignette
          size={44}
          localKey={recipe.localImageKey as SeedMealKey | undefined}
          remoteUrl={recipe.heroImageUrl}
          imageStatus={recipe.imageStatus}
          title={recipe.title}
        />
        <DisplayText size={16} color={palette.ink} numberOfLines={2} style={styles.rowTitle}>
          {recipe.title}
        </DisplayText>
      </View>
      {open.length > 0 ? (
        <View style={styles.chipRow}>
          {open.map((d) => {
            const active = selected === d.date;
            const over = d.kind === 'free' && d.over;
            return (
              <Pressable
                key={d.date}
                onPress={() => onSelect(d.date, d.dayLabel, d)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={d.kind === 'free' ? d.label : d.dayLabel}
                style={({ pressed }) => [
                  styles.chip,
                  active ? styles.chipActive : null,
                  over && !active ? styles.chipOver : null,
                  pressed ? { opacity: 0.8 } : null,
                ]}
              >
                <BodyText
                  size={14}
                  weight="semi"
                  color={active ? palette.surface : over ? palette.utility : palette.ink}
                  maxFontSizeMultiplier={1.35}
                >
                  {d.kind === 'free' ? d.label : d.dayLabel}
                </BodyText>
              </Pressable>
            );
          })}
        </View>
      ) : null}
      {replace.length > 0 ? (
        <>
          <Pressable
            onPress={() => onToggleExpanded(!showReplace)}
            accessibilityRole="button"
            accessibilityState={{ expanded: showReplace }}
            style={styles.disclosure}
          >
            <Chevron size={14} color={palette.textSecondary} strokeWidth={2.2} />
            <BodyText size={13} weight="medium" color={palette.textSecondary}>
              Replace a planned night
            </BodyText>
          </Pressable>
          {showReplace ? (
            <View style={styles.replaceList}>
              {replace.map((d, idx) => {
                const title =
                  d.kind === 'planned' ? d.plannedTitle : d.kind === 'claimed' ? d.claimedTitle : '';
                return (
                  <Pressable
                    key={d.date}
                    onPress={() => onSelect(d.date, d.dayLabel, d)}
                    accessibilityRole="button"
                    accessibilityLabel={`Replace ${d.dayLabel}: ${title}`}
                    style={({ pressed }) => [
                      styles.replaceRow,
                      idx === replace.length - 1 ? styles.replaceRowLast : null,
                      pressed ? { opacity: 0.7 } : null,
                    ]}
                  >
                    <View style={styles.replaceDay}>
                      <Mono size={10} bold color={palette.ink}>
                        {d.dayLabel}
                      </Mono>
                    </View>
                    <View style={styles.replaceCopy}>
                      <BodyText size={14} color={palette.textSecondary} numberOfLines={2}>
                        {title}
                      </BodyText>
                      {d.kind === 'claimed' ? (
                        <Mono size={9} color={palette.textSecondary}>
                          from this hand
                        </Mono>
                      ) : null}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  dock: {
    paddingTop: spacing.sm + 2,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.statRuleColor,
  },
  title: {
    letterSpacing: -0.6,
    lineHeight: 34,
  },
  row: {
    paddingVertical: spacing.sm + 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: palette.statRuleColor,
  },
  rowHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  rowTitle: {
    flex: 1,
    letterSpacing: -0.2,
    lineHeight: 20,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: spacing.sm,
  },
  chip: {
    minHeight: 44,
    minWidth: 64,
    paddingHorizontal: 16,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(42, 58, 38, 0.28)',
    backgroundColor: palette.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipActive: {
    backgroundColor: palette.primary,
    borderColor: palette.primary,
  },
  chipOver: {
    borderColor: palette.utility,
  },
  disclosure: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    minHeight: 44,
    marginTop: spacing.xs,
  },
  replaceList: {
    borderRadius: 14,
    backgroundColor: palette.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.glassBorder,
    paddingHorizontal: spacing.sm + 2,
  },
  replaceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 44,
    paddingVertical: spacing.xs + 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: palette.ingredientRowBorder,
  },
  replaceRowLast: {
    borderBottomWidth: 0,
  },
  replaceDay: {
    width: 64,
  },
  replaceCopy: {
    flex: 1,
    gap: 2,
  },
  skipRow: {
    alignSelf: 'center',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
  },
});
