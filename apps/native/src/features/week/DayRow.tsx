import type { EnergyTier } from '@qook/shared';
import { ChevronRight, RefreshCw } from 'lucide-react-native';
import React from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';

import { BodyText, DisplayText, Mono } from '../../components/Text';
import { Vignette } from '../../components/Vignette';
import { ProteinChip } from '../../components/ProteinChip';
import { palette } from '../../design';
import { useHaptics } from '../../hooks/useHaptics';
import { useRecipeArt } from '../../hooks/useRecipeArt';
import { activePickFor, canSwapPick, useWeekPlan } from '../../stores/weekPlan';
import { energyTierColors } from '../../types/energy';
import { formatDayShort, isToday, type ISODate } from './weekDates';
import type { SeedMealKey } from '../../lib/assets';

const WEEK_TIERS: { tier: EnergyTier; minutes: number }[] = [
  { tier: 'brain-is-fried', minutes: 15 },
  { tier: 'after-work', minutes: 30 },
  { tier: 'got-energy', minutes: 45 },
];

// Forest numerals on every active tier fill (>= 4.5:1). The stock coral is too
// light for forest (3.8:1) and too dark for cream (3.1:1), so its active chip
// steps up to a lighter coral that clears 5.0:1 with forest ink.
const ACTIVE_CHIP_FILL: Partial<Record<EnergyTier, string>> = {
  'brain-is-fried': '#F08A80',
};

export function DayRow({
  date,
  onOpenRecipe,
  onOpenDay,
  stacked = false,
  compact = false,
}: {
  date: ISODate;
  onOpenRecipe: (recipeId: string) => void;
  onOpenDay?: (date: ISODate, tier: EnergyTier) => void;
  /**
   * Narrow column (Duo closed 334 pt, Split View 337 pt, SE): the day label
   * and actions share a top line so the dish title gets the full row instead
   * of the ~52 pt left between label, art, swap and chevron.
   */
  stacked?: boolean;
  /** Tighter vertical padding (12 pt vs 18 pt) for Duo open portrait. */
  compact?: boolean;
}) {
  const { tap, select } = useHaptics();
  const setEnergy = useWeekPlan((state) => state.setEnergy);
  const clearEnergy = useWeekPlan((state) => state.clearEnergy);
  const swapPick = useWeekPlan((state) => state.swapPick);
  const clearDay = useWeekPlan((state) => state.clearDay);
  const day = useWeekPlan((state) => state.plan[date]);

  const today = isToday(date);
  const { weekday } = formatDayShort(date);
  const activeTier = day?.energy;
  const pick = activePickFor(day);
  const canSwap = canSwapPick(day);
  // Hooks can't be conditional — call unconditionally with the day's pick
  // even though only the TODAY row's Vignette below consumes the result.
  const art = useRecipeArt(pick ?? undefined);

  const onClearDay = () => {
    if (!pick) return;
    tap();
    Alert.alert(
      'Clear this day?',
      `Remove "${pick.title}" from ${weekday}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Clear', style: 'destructive', onPress: () => clearDay(date) },
      ],
    );
  };

  const onChipPress = (tier: EnergyTier) => {
    if (activeTier === tier) {
      tap();
      clearEnergy(date);
      return;
    }

    select();
    setEnergy(date, tier);
  };

  if (pick) {
    // PR #19: the today row drops the left day label and carries "TONIGHT"
    // above a 2-line title. Stacked (narrow) rows put it on the top line
    // beside the actions instead.
    const tonightLabel = (
      <View style={styles.tonightLabel}>
        <View style={styles.todayDot} />
        <Mono size={10} bold color={palette.ink}>TONIGHT</Mono>
      </View>
    );
    const label = today ? (
      stacked ? tonightLabel : null
    ) : (
      <View style={styles.dayLabel}>
        <View style={styles.todayDotSpacer} />
        <Mono size={12} bold color={palette.ink}>{weekday}</Mono>
      </View>
    );
    const vignette = today ? (
      <View>
        <Vignette
          size={stacked ? 56 : 70}
          localKey={art?.localImageKey as SeedMealKey | undefined}
          remoteUrl={art?.heroImageUrl}
          blurhash={art?.blurhash}
          imageStatus={art?.imageStatus}
          title={pick.title}
        />
        {pick.nutritionalEstimate?.proteinG != null ? (
          <ProteinChip
            proteinG={pick.nutritionalEstimate.proteinG}
            size="mini"
            style={styles.todayProtein}
          />
        ) : null}
      </View>
    ) : null;
    const pickArea = (
      <View style={styles.pickArea}>
        {today && !stacked ? tonightLabel : null}
        <BodyText
          size={14}
          weight="semi"
          color={palette.ink}
          numberOfLines={2}
        >
          {pick.title}
        </BodyText>
        <Mono size={10} color={palette.textSecondary} numberOfLines={1}>
          {pick.cuisine} · {pick.timeMinutes} min
        </Mono>
      </View>
    );
    const actions = (
      <>
        {canSwap ? (
          <Pressable
            onPress={(event) => {
              event.stopPropagation();
              select();
              swapPick(date);
            }}
            hitSlop={10}
            style={styles.swapBtn}
            accessibilityRole="button"
            accessibilityLabel="Swap to another pick for this day"
          >
            <RefreshCw size={16} color={palette.accentDeep} strokeWidth={2} />
          </Pressable>
        ) : null}
        <ChevronRight size={16} color={palette.textTertiary} strokeWidth={2} />
      </>
    );
    return (
      <Pressable
        onPress={() => onOpenRecipe(pick.id)}
        onLongPress={onClearDay}
        delayLongPress={400}
        style={[
          styles.row,
          compact && !stacked ? styles.rowCompact : null,
          stacked ? styles.rowStacked : null,
          today ? styles.todayRow : null,
        ]}
        accessibilityRole="button"
        accessibilityLabel={`${weekday}: ${pick.title}. Long-press to clear.`}
      >
        {stacked ? (
          <>
            <View style={styles.stackedTop}>
              {label}
              <View style={styles.stackedActions}>{actions}</View>
            </View>
            <View style={styles.stackedBody}>
              {vignette}
              {pickArea}
            </View>
          </>
        ) : (
          <>
            {label}
            {vignette}
            {pickArea}
            {actions}
          </>
        )}
      </Pressable>
    );
  }

  return (
    <Pressable
      style={[
        styles.row,
        compact ? styles.rowCompact : null,
        today && styles.todayEmptyRow,
      ]}
      onPress={() => {
        if (activeTier && onOpenDay) onOpenDay(date, activeTier);
      }}
      accessibilityRole="button"
      accessibilityLabel={`Open ${weekday} — pick from your bench or deal fresh ideas`}
    >
      <View style={styles.dayLabel}>
        {today ? <View style={styles.todayDot} /> : <View style={styles.todayDotSpacer} />}
        <Mono size={12} bold color={palette.ink}>
          {weekday}
        </Mono>
      </View>
      <View style={styles.chips}>
        {WEEK_TIERS.map(({ tier, minutes }) => {
          const active = activeTier === tier;
          const fill = ACTIVE_CHIP_FILL[tier] ?? energyTierColors(tier).text;
          return (
            <Pressable
              key={tier}
              onPress={() => onChipPress(tier)}
              style={[
                styles.chip,
                active
                  ? { backgroundColor: fill, borderColor: fill }
                  : styles.chipInactive,
              ]}
              accessibilityRole="button"
              accessibilityLabel={`${minutes} minutes`}
              accessibilityState={{ selected: active }}
            >
              <DisplayText
                size={19}
                color={active ? palette.primary : palette.textSecondary}
                style={styles.chipNumber}
              >
                {minutes}
              </DisplayText>
            </Pressable>
          );
        })}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 18,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(42, 58, 38, 0.08)',
  },
  rowCompact: {
    paddingVertical: 12,
  },
  rowStacked: {
    flexDirection: 'column',
    alignItems: 'stretch',
    gap: 10,
    paddingVertical: 14,
  },
  stackedTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  stackedActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  stackedBody: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  todayRow: {
    backgroundColor: palette.well,
    borderRadius: 16,
    paddingHorizontal: 12,
    borderBottomWidth: 0,
    marginVertical: 4,
  },
  todayEmptyRow: {
    paddingHorizontal: 18,
  },
  tonightLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dayLabel: {
    width: 56,
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  todayDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: palette.accent,
  },
  todayDotSpacer: {
    width: 6,
    height: 6,
  },
  chips: {
    flexDirection: 'row',
    gap: 6,
    flexShrink: 0,
  },
  chip: {
    width: 66,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
  chipInactive: {
    backgroundColor: palette.surface,
    borderColor: palette.glassBorder,
  },
  chipNumber: {
    letterSpacing: -0.4,
    lineHeight: 22,
  },
  pickArea: {
    flex: 1,
    gap: 2,
  },
  todayProtein: {
    position: 'absolute',
    left: -8,
    bottom: -8,
    transform: [{ rotate: '-6deg' }],
  },
  swapBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.surfaceTranslucent,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.glassBorder,
  },
});
