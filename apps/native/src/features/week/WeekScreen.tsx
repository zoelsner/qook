import { useToday } from '../../hooks/useToday';
import { ArrowRight, X } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import type { EnergyTier } from '@qook/shared';

import { PolishedButton } from '../../components/PolishedButton';
import { BrushstrokeUnderline } from '../../components/BrushstrokeUnderline';
import { ScreenShell } from '../../components/ScreenShell';
import { BodyText, DisplayText, ItalicText, Mono } from '../../components/Text';
import { palette, screen, spacing } from '../../design';
import { useHaptics } from '../../hooks/useHaptics';
import { useLayoutMetrics } from '../../hooks/useLayoutMetrics';
import { weekLayout } from '../../design/screenLayouts';
import { useGenerationSession } from '../../stores/generationSession';
import { taggedFutureOrTodayDays, useWeekPlan } from '../../stores/weekPlan';
import type { ResetNight } from '../eat/weekReset';
import { DaySheet } from './DaySheet';
import { DayRow } from './DayRow';
import { formatDayShort, upcomingDays, type ISODate } from './weekDates';
import { weekSummaryLine } from './weekSummary';

const BENCH_NOTICE_TIMEOUT_MS = 8000;

export function WeekScreen() {
  const router = useRouter();
  const metrics = useLayoutMetrics();
  const layout = weekLayout(metrics);
  const { press, tap } = useHaptics();
  const plan = useWeekPlan((state) => state.plan);
  const hasHydrated = useWeekPlan((state) => state.hasHydrated);
  const clearFuture = useWeekPlan((state) => state.clearFuture);
  const startWeekReset = useGenerationSession((state) => state.startWeekReset);
  const benchNotice = useGenerationSession((state) => state.benchNotice);
  const setBenchNotice = useGenerationSession((state) => state.setBenchNotice);
  const [sheet, setSheet] = useState<{ date: ISODate; tier: EnergyTier } | null>(null);
  const [listHeight, setListHeight] = useState(0);
  const [listContentHeight, setListContentHeight] = useState(0);
  const [listAtEnd, setListAtEnd] = useState(false);
  const listOverflows =
    !layout.scrollWholeScreen && listHeight > 0 && listContentHeight > listHeight + 4;

  useEffect(() => {
    if (!benchNotice) return;
    const id = setTimeout(() => setBenchNotice(null), BENCH_NOTICE_TIMEOUT_MS);
    return () => clearTimeout(id);
  }, [benchNotice, setBenchNotice]);

  const today = useToday();
  const days = upcomingDays(7, today);
  const tagged = taggedFutureOrTodayDays(plan, today);
  const weekSummary = weekSummaryLine(plan, days);

  const first = formatDayShort(days[0]);
  const second = formatDayShort(days[1]);
  const last = formatDayShort(days[days.length - 1]);
  const rangeKicker = `${first.month} ${first.day} — ${last.month} ${last.day}`;
  const comingUpKicker = `COMING UP · ${second.weekday} — ${last.weekday}`;

  const onPlanWeek = () => {
    if (!hasHydrated || tagged.length === 0) return;
    press();
    const nights: ResetNight[] = tagged
      .map((date) => {
        const tier = plan[date]?.energy;
        return tier ? { date, tier } : null;
      })
      .filter((n): n is ResetNight => n !== null);
    if (nights.length === 0) return;
    startWeekReset(nights);
    router.push('/(eat)/context');
  };

  const onOpenRecipe = (recipeId: string) => {
    press();
    router.push({ pathname: '/(modals)/recipe/[id]', params: { id: recipeId } });
  };

  const onClearFuture = () => {
    tap();
    clearFuture();
  };

  const onOpenDay = (date: ISODate, tier: EnergyTier) => {
    press();
    setSheet({ date, tier });
  };

  const masthead = (
    <>
      <View style={styles.masthead}>
        <DisplayText size={20} color={palette.ink}>qook</DisplayText>
        <Mono size={10} color={palette.textSecondary}>
          {rangeKicker}
        </Mono>
      </View>
      <View style={styles.mastheadRule} />
    </>
  );

  const headerBody = (
    <>
      {layout.split ? (
        <>
          <Mono size={10} bold color={palette.accentDeep}>
            WEEKLY PLAN
          </Mono>
          <View style={{ height: 6 }} />
        </>
      ) : (
        <View style={{ height: spacing.md + 2 }} />
      )}
      <View style={styles.titleWrap}>
        <DisplayText size={38} color={palette.primary} style={styles.title}>
          This week.
        </DisplayText>
        <BrushstrokeUnderline
          width={Math.min(
            200,
            Math.round(
              (layout.split && metrics.paneWidths ? metrics.paneWidths.left : metrics.innerWidth) *
                0.55,
            ),
          )}
          color={palette.accent}
          strokeWidth={2.4}
          style={styles.displayUnderline}
        />
      </View>

      <View style={{ height: spacing.md }} />
      <BodyText size={15} color={palette.textSecondary} weight="medium">
        {weekSummary}
      </BodyText>

      {benchNotice ? (
        <>
          <View style={{ height: spacing.xs }} />
          <View style={styles.benchNoticeRow}>
            <ItalicText size={14} color={palette.accent} style={styles.benchNoticeText}>
              {benchNotice}
            </ItalicText>
            <Pressable
              onPress={() => setBenchNotice(null)}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Dismiss"
            >
              <X size={14} color={palette.accent} strokeWidth={2.2} />
            </Pressable>
          </View>
        </>
      ) : null}

      <View style={{ height: spacing.lg }} />

      <DayRow
        date={days[0]}
        onOpenRecipe={onOpenRecipe}
        onOpenDay={onOpenDay}
        stacked={layout.stackedRows}
      />
      {/* Keep scrolled rows from kissing Today's pinned well. */}
      {!layout.split && !layout.scrollWholeScreen ? <View style={{ height: spacing.sm }} /> : null}
    </>
  );

  const header = (
    <>
      {masthead}
      {headerBody}
    </>
  );

  const restRows = days.slice(1).map((date) => (
    <DayRow
      key={date}
      date={date}
      onOpenRecipe={onOpenRecipe}
      onOpenDay={onOpenDay}
      stacked={layout.stackedRows}
      compact={layout.compactRowPadding}
    />
  ));

  const listContentStyle = [
    styles.cardContent,
    layout.split ? styles.cardContentSplit : null,
  ];

  // Bounded list that scrolls inside the screen. On a very short surface
  // (phone landscape, rotated closed Duo) a bounded list would collapse to
  // nothing, so the whole screen scrolls and the rows render inline.
  const dayList = layout.scrollWholeScreen ? (
    <View style={listContentStyle}>{restRows}</View>
  ) : (
    <View
      style={styles.card}
      onLayout={(e) => {
        const h = Math.round(e.nativeEvent.layout.height);
        setListHeight((prev) => (prev === h ? prev : h));
      }}
    >
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={listContentStyle}
        scrollEventThrottle={64}
        onScroll={(e) => {
          const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent;
          // Only re-render when the hint should flip, not on every scroll tick.
          const atEnd = contentOffset.y + layoutMeasurement.height >= contentSize.height - 8;
          setListAtEnd((prev) => (prev === atEnd ? prev : atEnd));
        }}
        onContentSizeChange={(_, h) => {
          const rounded = Math.round(h);
          setListContentHeight((prev) => (prev === rounded ? prev : rounded));
        }}
      >
        {restRows}
      </ScrollView>
    </View>
  );

  const footer = (
    <>
      <View style={{ height: spacing.sm }} />

      <View style={styles.summary}>
        <View style={styles.summaryLeft}>
          {listOverflows && !listAtEnd ? (
            <Mono size={10} color={palette.textSecondary}>
              scroll for more
            </Mono>
          ) : null}
        </View>
        <Pressable hitSlop={6} onPress={onClearFuture}>
          <BodyText size={12} weight="medium" color={palette.accentDeep}>
            Clear future nights
          </BodyText>
        </Pressable>
      </View>

      <View style={{ height: spacing.sm }} />

      {!hasHydrated ? (
        <PolishedButton label="Loading..." tone="forest" onPress={() => undefined} disabled />
      ) : (
        <PolishedButton
          label={tagged.length === 0 ? 'Tag a night to start' : 'Plan my week'}
          tone="forest"
          onPress={onPlanWeek}
          disabled={tagged.length === 0}
          trailingIcon={
            tagged.length > 0 ? <ArrowRight size={14} color={palette.surface} /> : undefined
          }
        />
      )}

      <View style={{ height: spacing.xs + 2 }} />
      <BodyText
        size={11}
        weight="medium"
        color={palette.textTertiary}
        style={styles.footerHelper}
      >
        Swipe a hand of ideas, place your keeps
      </BodyText>
    </>
  );

  const sheetNode = sheet ? (
    <DaySheet
      date={sheet.date}
      tier={sheet.tier}
      visible={sheet != null}
      onClose={() => setSheet(null)}
    />
  ) : null;

  // iOS: the native tab bar (capsule or Duo rail) is already inside the
  // shell's safe area. Android: clear the floating JS tab bar.
  const androidTabClearance =
    Platform.OS === 'android' ? <View style={{ height: screen.tabBarHeight + spacing.sm }} /> : null;

  if (layout.split && metrics.paneWidths) {
    // Duo open landscape: full-width pinned masthead over a two-page spread
    // around the physical fold. Left page scrolls Today while pinning the CTA
    // to the bottom; right page scrolls Sat–Thu under a matching y=0 kicker.
    return (
      <ScreenShell tabScreen horizontalPadding={24} scrollable={false}>
        {masthead}
        <View style={{ height: spacing.lg }} />
        <View style={styles.spread}>
          <View style={{ width: metrics.paneWidths.left }}>
            <ScrollView
              style={styles.splitLeftScroll}
              showsVerticalScrollIndicator={false}
            >
              {headerBody}
              <View style={{ height: spacing.md }} />
            </ScrollView>
            {footer}
          </View>
          <View style={[styles.spine, { width: metrics.paneWidths.gap }]}>
            <View style={styles.spineRule} />
          </View>
          <View style={{ width: metrics.paneWidths.right }}>
            <Mono size={10} bold color={palette.accentDeep}>
              {comingUpKicker}
            </Mono>
            <View style={{ height: spacing.xs }} />
            {dayList}
          </View>
        </View>
        {sheetNode}
        {androidTabClearance}
      </ScreenShell>
    );
  }

  if (layout.scrollWholeScreen) {
    return (
      <ScreenShell tabScreen horizontalPadding={24}>
        {header}
        {dayList}
        {footer}
        {sheetNode}
      </ScreenShell>
    );
  }

  return (
    <ScreenShell tabScreen horizontalPadding={24} scrollable={false}>
      {header}
      {dayList}
      {footer}
      {sheetNode}
      {androidTabClearance}
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  masthead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
  },
  mastheadRule: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: palette.statRuleColor,
    marginTop: spacing.sm,
  },
  benchNoticeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  benchNoticeText: {
    flex: 1,
  },
  titleWrap: {
    position: 'relative',
    alignSelf: 'flex-start',
  },
  title: {
    letterSpacing: -1.2,
    lineHeight: 42,
  },
  displayUnderline: {
    position: 'absolute',
    left: -6,
    bottom: -8,
  },
  card: {
    flex: 1,
    borderRadius: 22,
  },
  cardContent: {
    paddingHorizontal: 18,
    paddingVertical: 4,
  },
  cardContentSplit: {
    paddingHorizontal: 4,
    paddingTop: 0,
  },
  footerHelper: {
    textAlign: 'center',
    paddingBottom: 12,
  },
  spread: {
    flex: 1,
    flexDirection: 'row',
  },
  splitLeftScroll: {
    flex: 1,
  },
  spine: {
    alignItems: 'center',
  },
  spineRule: {
    width: StyleSheet.hairlineWidth,
    flex: 1,
    backgroundColor: palette.statRuleColor,
  },
  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  summaryLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
});
