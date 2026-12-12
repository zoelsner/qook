import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useRouter } from 'expo-router';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Check,
  Clock,
  ListChecks,
  Pause,
  Play,
  RotateCcw,
  X,
} from 'lucide-react-native';
import type { Recipe } from '@qook/shared';

import { BodyText, DisplayText, Mono } from '../../components/Text';
import { PolishedButton } from '../../components/PolishedButton';
import { BrushstrokeUnderline } from '../../components/BrushstrokeUnderline';
import { SquareCheckbox } from '../../components/SquareCheckbox';
import { Vignette } from '../../components/Vignette';
import { IconPill } from '../../components/painted';
import { palette, spacing } from '../../design';
import { cookModeLayout, type CookModeLayout } from '../../design/screenLayouts';
import { useLayoutMetrics } from '../../hooks/useLayoutMetrics';
import { useHaptics } from '../../hooks/useHaptics';
import type { SeedMealKey } from '../../lib/assets';
import { api } from '../../services/api';
import { useCookSession } from '../../stores/cookSession';
import { selectedDayServings } from '../../stores/dayPlanSelection';
import { useWeekPlan } from '../../stores/weekPlan';
import { IngredientRow } from '../recipe/IngredientRow';
import { stepAccessibilityLabel } from '../recipe/stepPresentation';
import { todayISO } from '../week/weekDates';
import {
  clampStepIndex,
  cookIngredients,
  flattenCookSteps,
  formatTimerSeconds,
  type CookIngredient,
  type CookStep,
} from './cookSteps';
import {
  addMinute,
  idleTimer,
  pauseTimer,
  resetTimer,
  startTimer,
  type CookTimer,
} from './cookTimer';

const EMPTY_CHECKED: Record<string, boolean> = {};
const EMPTY_TIMERS: Record<number, CookTimer> = {};
const TIMER_TICK_MS = 250;
/** Below this content width the ingredients toggle shows only its count. */
const SHORT_TOGGLE_WIDTH = 400;

/**
 * Full-screen Cooking Mode: one step at a time, scaled step ingredients you
 * can tick off (shared 1:1 with Recipe Detail's checklist), an optional step
 * timer, and "Dinner's served" at the end. On a Duo opened flat in landscape
 * it becomes a countertop spread: ingredients left, the step right.
 */
export function CookScreen({ recipeId }: { recipeId: string }) {
  const router = useRouter();
  const { tap, press, select, success } = useHaptics();
  const [surface, setSurface] = useState({ width: 0, height: 0 });
  const metrics = useLayoutMetrics({ containerWidth: surface.width, containerHeight: surface.height });
  const layout = cookModeLayout(metrics);
  const insets = useSafeAreaInsets();

  const { data: recipe, isLoading, refetch } = useQuery({
    queryKey: ['recipe', recipeId],
    queryFn: () => api.getRecipeById(recipeId),
  });

  // Same servings resolution as Recipe Detail, so quantities match exactly.
  const todayPlan = useWeekPlan((s) => s.plan[todayISO()]);
  const markCooked = useWeekPlan((s) => s.markCooked);
  const savedRecipeIds = useWeekPlan((s) => s.savedRecipeIds);
  const toggleSavedRecipe = useWeekPlan((s) => s.toggleSavedRecipe);
  const cookState = useCookSession((s) => s.byRecipe[recipeId]);
  const toggleChecked = useCookSession((s) => s.toggleChecked);
  const savedIndex = useCookSession((s) => s.stepIndexByRecipe[recipeId] ?? 0);
  const setStepIndex = useCookSession((s) => s.setStepIndex);
  const clearCookingProgress = useCookSession((s) => s.clearCookingProgress);
  const timers = useCookSession((s) => s.timersByRecipe[recipeId] ?? EMPTY_TIMERS);
  const setStepTimer = useCookSession((s) => s.setStepTimer);
  const tickRecipeTimers = useCookSession((s) => s.tickRecipeTimers);
  const servings =
    selectedDayServings(todayPlan, recipeId) ?? cookState?.servings ?? recipe?.servings ?? 2;
  const checkedIds = cookState?.checked ?? EMPTY_CHECKED;

  const steps = useMemo(() => (recipe ? flattenCookSteps(recipe, servings) : []), [recipe, servings]);
  const rows = useMemo(() => (recipe ? cookIngredients(recipe, servings) : []), [recipe, servings]);
  const checkedCount = rows.filter((r) => checkedIds[r.rowId]).length;
  const index = clampStepIndex(savedIndex, steps.length);
  const step = steps[index];

  const [finished, setFinished] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Keep the screen awake while actively cooking; let iOS sleep normally once
  // "Dinner's served" appears or Cooking Mode closes.
  const keepAwakeActive = !finished && step != null;
  useEffect(() => {
    if (!keepAwakeActive) return;
    const tag = 'qook-cooking-mode';
    void activateKeepAwakeAsync(tag).catch(() => {});
    return () => {
      void deactivateKeepAwake(tag).catch(() => {});
    };
  }, [keepAwakeActive]);

  // Tick persisted running timers immediately on mount/reopen and every 250 ms
  // while active so closing Cooking Mode never drops a running or paused timer.
  const anyRunning = Object.values(timers).some((t) => t.status === 'running');
  useEffect(() => {
    if (!anyRunning) return;
    tickRecipeTimers(recipeId, Date.now());
    const id = setInterval(() => {
      tickRecipeTimers(recipeId, Date.now());
    }, TIMER_TICK_MS);
    return () => clearInterval(id);
  }, [anyRunning, recipeId, tickRecipeTimers]);
  // One success haptic per finished timer.
  const announced = useRef(new Set<number>());
  useEffect(() => {
    for (const [key, t] of Object.entries(timers)) {
      const k = Number(key);
      if (t.status !== 'done') announced.current.delete(k);
      else if (!announced.current.has(k)) {
        announced.current.add(k);
        void success();
      }
    }
  }, [timers, success]);

  const updateTimer = (s: CookStep, fn: (t: CookTimer, now: number) => CookTimer) => {
    tap();
    const cur = useCookSession.getState().timersByRecipe[recipeId]?.[s.index] ?? idleTimer(s.durationMin ?? 0);
    setStepTimer(recipeId, s.index, fn(cur, Date.now()));
  };

  // Surface running or finished timers from other steps so an off-step timer
  // expiring never goes unnoticed.
  const offStepTimer = useMemo(() => {
    const active = Object.entries(timers)
      .map(([k, t]) => ({ stepIdx: Number(k), timer: t }))
      .filter(
        ({ stepIdx, timer }) =>
          stepIdx !== index &&
          stepIdx >= 0 &&
          stepIdx < steps.length &&
          (timer.status === 'done' || timer.status === 'running'),
      );
    if (active.length === 0) return null;
    active.sort((a, b) => {
      if (a.timer.status === 'done' && b.timer.status !== 'done') return -1;
      if (b.timer.status === 'done' && a.timer.status !== 'done') return 1;
      return a.timer.remainingMs - b.timer.remainingMs;
    });
    return active[0];
  }, [timers, index, steps.length]);

  const close = () => {
    tap();
    router.back();
  };
  const goTo = (i: number) => {
    select();
    setStepIndex(recipeId, i);
  };
  const finish = () => {
    void success();
    markCooked(todayISO(), recipeId);
    clearCookingProgress(recipeId);
    setFinished(true);
  };
  const toggleIngredient = (rowId: string) => {
    select();
    toggleChecked(recipeId, rowId);
  };

  const pad = {
    paddingLeft: metrics.insets.left + 20,
    paddingRight: metrics.insets.right + 20,
  };

  let body: React.ReactNode;
  if (finished && recipe) {
    const saved = savedRecipeIds.includes(recipeId);
    body = (
      <Completion
        recipe={recipe}
        saved={saved}
        compact={metrics.isVeryShort}
        topInset={insets.top}
        bottomInset={insets.bottom}
        width={Math.min(metrics.innerWidth, 360)}
        onToggleSaved={() => {
          press();
          toggleSavedRecipe(recipeId);
        }}
        onDone={() => {
          press();
          router.dismissAll();
        }}
      />
    );
  } else if (!recipe || !step) {
    body = (
      <View style={[styles.empty, pad, { paddingTop: insets.top + spacing.sm }]}>
        <IconPill onPress={close} accessibilityLabel="Close cooking mode">
          <X size={16} color={palette.ink} strokeWidth={2.2} />
        </IconPill>
        <View style={styles.emptyBody}>
          {isLoading ? (
            <Mono>loading recipe</Mono>
          ) : !recipe ? (
            <>
              <BodyText>Couldn’t load this recipe. Check your connection and try again.</BodyText>
              <PolishedButton label="Try again" onPress={() => { void refetch(); }} />
            </>
          ) : (
            <BodyText>This recipe has no steps to cook through yet.</BodyText>
          )}
        </View>
      </View>
    );
  } else {
    const isLast = index === steps.length - 1;
    const stepView = (
      <StepView
        step={step}
        layout={layout}
        checkedIds={checkedIds}
        onToggleIngredient={toggleIngredient}
        scaledNote={
          recipe.servings > 0 && servings !== recipe.servings
            ? `Amounts on the chips serve ${servings}. The step text and timing are written for the original ${recipe.servings}.`
            : null
        }
        timer={step.durationMin ? timers[step.index] ?? idleTimer(step.durationMin) : null}
        onTimer={(fn) => updateTimer(step, fn)}
      />
    );
    const controls = (
      <StepControls
        canGoBack={index > 0}
        isLast={isLast}
        bottomInset={insets.bottom}
        onBack={() => goTo(index - 1)}
        onNext={() => (isLast ? finish() : goTo(index + 1))}
      />
    );
    body = (
      <>
        <TopBar
          title={recipe.title}
          index={index}
          total={steps.length}
          topInset={insets.top}
          pad={pad}
          onClose={close}
          toggle={
            layout.ingredientToggle
              ? {
                  open: drawerOpen,
                  checked: checkedCount,
                  total: rows.length,
                  short: metrics.innerWidth < SHORT_TOGGLE_WIDTH,
                  onPress: () => {
                    tap();
                    setDrawerOpen((o) => !o);
                  },
                }
              : null
          }
        />
        {offStepTimer ? (
          <Pressable
            onPress={() => goTo(offStepTimer.stepIdx)}
            accessibilityRole="button"
            accessibilityLabel={
              offStepTimer.timer.status === 'done'
                ? `Step ${offStepTimer.stepIdx + 1} timer done. Tap to view.`
                : `Step ${offStepTimer.stepIdx + 1} timer: ${formatTimerSeconds(offStepTimer.timer.remainingMs / 1000)} remaining. Tap to view.`
            }
            style={({ pressed }) => [
              styles.offStepBanner,
              pad,
              offStepTimer.timer.status === 'done' ? styles.offStepBannerDone : null,
              pressed ? { opacity: 0.85 } : null,
            ]}
          >
            <View style={styles.offStepBannerLeft}>
              <Clock
                size={14}
                color={offStepTimer.timer.status === 'done' ? palette.surface : palette.primary}
                strokeWidth={2.2}
              />
              <BodyText
                size={13}
                weight="semi"
                color={offStepTimer.timer.status === 'done' ? palette.surface : palette.ink}
              >
                {offStepTimer.timer.status === 'done'
                  ? `Step ${offStepTimer.stepIdx + 1} timer done`
                  : `Step ${offStepTimer.stepIdx + 1} · ${formatTimerSeconds(offStepTimer.timer.remainingMs / 1000)} left`}
              </BodyText>
            </View>
            <Mono
              size={10}
              bold
              color={offStepTimer.timer.status === 'done' ? palette.surface : palette.accentDeep}
            >
              VIEW
            </Mono>
          </Pressable>
        ) : null}
        {layout.split ? (
          <View style={[styles.spread, { paddingLeft: layout.leftStart }]}>
            <View style={{ width: layout.leftPage }}>
              <ScrollView
                showsVerticalScrollIndicator={false}
                contentContainerStyle={{ paddingTop: spacing.md, paddingBottom: insets.bottom + spacing.lg }}
              >
                <DishHeader recipe={recipe} servings={servings} plateSize={layout.plateSize} />
                <ChecklistHeading checked={checkedCount} total={rows.length} />
                <Checklist rows={rows} checkedIds={checkedIds} onToggle={toggleIngredient} />
              </ScrollView>
            </View>
            <View style={[styles.spineSlot, { width: layout.spineGap }]}>
              <View style={styles.spine} />
            </View>
            <View style={{ width: layout.rightPage }}>
              <ScrollView key={step.index} style={styles.flex} showsVerticalScrollIndicator={false}>
                {stepView}
              </ScrollView>
              {controls}
            </View>
          </View>
        ) : (
          <View style={styles.flex}>
            <ScrollView
              key={step.index}
              style={styles.flex}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={[styles.column, { paddingLeft: metrics.insets.left + metrics.gutter, paddingRight: metrics.insets.right + metrics.gutter }]}
            >
              <View style={{ width: layout.stepColumnWidth }}>{stepView}</View>
            </ScrollView>
            <View style={[styles.column, { paddingLeft: metrics.insets.left + metrics.gutter, paddingRight: metrics.insets.right + metrics.gutter }]}>
              <View style={{ width: layout.stepColumnWidth }}>{controls}</View>
            </View>
            {drawerOpen ? (
              <Animated.View
                entering={FadeIn.duration(160)}
                exiting={FadeOut.duration(120)}
                style={styles.drawer}
              >
                <ScrollView
                  contentContainerStyle={[
                    styles.column,
                    {
                      paddingLeft: metrics.insets.left + metrics.gutter,
                      paddingRight: metrics.insets.right + metrics.gutter,
                      paddingBottom: insets.bottom + spacing.lg,
                    },
                  ]}
                >
                  <View style={{ width: layout.stepColumnWidth }}>
                    <ChecklistHeading checked={checkedCount} total={rows.length} />
                    <Checklist rows={rows} checkedIds={checkedIds} onToggle={toggleIngredient} />
                    <PolishedButton
                      label={`Back to step ${index + 1}`}
                      tone="ghost"
                      onPress={() => {
                        tap();
                        setDrawerOpen(false);
                      }}
                      style={styles.drawerDone}
                    />
                  </View>
                </ScrollView>
              </Animated.View>
            ) : null}
          </View>
        )}
      </>
    );
  }

  return (
    <View
      style={styles.root}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        setSurface((prev) => (prev.width === width && prev.height === height ? prev : { width, height }));
      }}
    >
      {body}
    </View>
  );
}

function TopBar({
  title,
  index,
  total,
  topInset,
  pad,
  toggle,
  onClose,
}: {
  title: string;
  index: number;
  total: number;
  topInset: number;
  pad: { paddingLeft: number; paddingRight: number };
  toggle: { open: boolean; checked: number; total: number; short: boolean; onPress: () => void } | null;
  onClose: () => void;
}) {
  const progress = total > 0 ? (index + 1) / total : 0;
  return (
    <View style={[pad, { paddingTop: topInset + spacing.sm }]}>
      <View style={styles.topBar}>
        <IconPill onPress={onClose} accessibilityLabel="Close cooking mode">
          <X size={16} color={palette.ink} strokeWidth={2.2} />
        </IconPill>
        <View style={styles.topCenter}>
          <Mono size={10} bold color={palette.accentDeep}>
            Step {index + 1} of {total}
          </Mono>
          <BodyText size={14} weight="semi" color={palette.ink} numberOfLines={1}>
            {title}
          </BodyText>
        </View>
        {toggle ? (
          <Pressable
            onPress={toggle.onPress}
            accessibilityRole="button"
            accessibilityState={{ expanded: toggle.open }}
            accessibilityLabel={`Ingredients, ${toggle.checked} of ${toggle.total} checked`}
            hitSlop={6}
            style={({ pressed }) => [
              styles.togglePill,
              toggle.open ? styles.togglePillOpen : null,
              pressed ? styles.pressedScale : null,
            ]}
          >
            <ListChecks size={15} color={toggle.open ? palette.surface : palette.ink} strokeWidth={2} />
            <BodyText size={13} weight="semi" color={toggle.open ? palette.surface : palette.ink}>
              {toggle.short ? `${toggle.checked}/${toggle.total}` : `Ingredients ${toggle.checked}/${toggle.total}`}
            </BodyText>
          </Pressable>
        ) : (
          <View style={styles.topSpacer} />
        )}
      </View>
      <View
        style={styles.progressTrack}
        accessibilityRole="progressbar"
        accessibilityValue={{ min: 1, max: total, now: index + 1 }}
      >
        <View style={[styles.progressFill, { width: `${progress * 100}%` }]} />
      </View>
    </View>
  );
}

function StepView({
  step,
  layout,
  checkedIds,
  onToggleIngredient,
  scaledNote,
  timer,
  onTimer,
}: {
  step: CookStep;
  layout: CookModeLayout;
  checkedIds: Record<string, boolean>;
  onToggleIngredient: (rowId: string) => void;
  scaledNote: string | null;
  timer: CookTimer | null;
  onTimer: (fn: (t: CookTimer, now: number) => CookTimer) => void;
}) {
  const rest = step.rest.trim();
  return (
    <Animated.View entering={FadeIn.duration(180)} style={styles.step}>
      <Mono size={11} bold color={palette.accentDeep}>
        {String(step.sectionNumber).padStart(2, '0')} · {step.sectionTitle}
      </Mono>
      <View accessible accessibilityLabel={stepAccessibilityLabel(step.index + 1, step.instruction, step.durationMin)}>
        {step.lead ? (
          <BodyText size={layout.leadSize} weight="semi" color={palette.ink} style={styles.lead}>
            {step.lead}
          </BodyText>
        ) : null}
        {rest ? (
          <BodyText size={layout.restSize} color={palette.ink} style={step.lead ? styles.restAfterLead : null}>
            {rest}
          </BodyText>
        ) : null}
      </View>
      {step.ingredients.length > 0 ? (
        <View style={styles.chips}>
          {step.ingredients.map((ing) => {
            const checked = !!checkedIds[ing.rowId];
            return (
              <Pressable
                key={ing.rowId}
                onPress={() => onToggleIngredient(ing.rowId)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked }}
                accessibilityLabel={[ing.scaledQuantity, ing.name].filter(Boolean).join(' ')}
                style={({ pressed }) => [
                  styles.chip,
                  checked ? styles.chipChecked : null,
                  pressed ? styles.pressedScale : null,
                ]}
              >
                <SquareCheckbox checked={checked} size={16} />
                <BodyText
                  size={14}
                  weight="semi"
                  color={checked ? palette.primary : palette.ink}
                  style={[styles.chipText, checked ? styles.struck : null]}
                >
                  {ing.scaledQuantity ? (
                    <BodyText size={14} weight="medium" color={checked ? palette.primary : palette.textSecondary}>
                      {ing.scaledQuantity}{' '}
                    </BodyText>
                  ) : null}
                  {ing.name}
                </BodyText>
              </Pressable>
            );
          })}
        </View>
      ) : null}
      {scaledNote && step.ingredients.length > 0 ? (
        <BodyText size={13} color={palette.textSecondary}>
          {scaledNote}
        </BodyText>
      ) : null}
      {timer && step.durationMin ? (
        <TimerStrip durationMin={step.durationMin} timer={timer} onTimer={onTimer} />
      ) : null}
    </Animated.View>
  );
}

function TimerStrip({
  durationMin,
  timer,
  onTimer,
}: {
  durationMin: number;
  timer: CookTimer;
  onTimer: (fn: (t: CookTimer, now: number) => CookTimer) => void;
}) {
  if (timer.status === 'idle') {
    return (
      <View style={styles.timer}>
        <View style={styles.timerInfo}>
          <Clock size={16} color={palette.textSecondary} strokeWidth={2} />
          <Mono size={12} color={palette.textSecondary}>~{durationMin} min</Mono>
        </View>
        <TimerButton
          primary
          label={`Start ${formatTimerSeconds(timer.durationMs / 1000)}`}
          icon={<Play size={13} color={palette.surface} fill={palette.surface} strokeWidth={2} />}
          onPress={() => onTimer(startTimer)}
        />
      </View>
    );
  }
  const done = timer.status === 'done';
  return (
    <View style={styles.timer} accessibilityLiveRegion="polite">
      {done ? (
        <View style={styles.doneBadge} accessible accessibilityLabel="Timer done">
          <Check size={14} color={palette.surface} strokeWidth={2.6} />
          <BodyText size={14} weight="semi" color={palette.surface}>Timer done</BodyText>
        </View>
      ) : (
        <Mono
          size={30}
          bold
          color={timer.status === 'paused' ? palette.textSecondary : palette.ink}
          style={styles.countdown}
          accessibilityLabel={`${formatTimerSeconds(timer.remainingMs / 1000)} remaining${timer.status === 'paused' ? ', paused' : ''}`}
        >
          {formatTimerSeconds(timer.remainingMs / 1000)}
        </Mono>
      )}
      <View style={styles.timerActions}>
        {timer.status === 'running' ? (
          <TimerButton
            label="Pause"
            icon={<Pause size={13} color={palette.ink} strokeWidth={2.2} />}
            onPress={() => onTimer(pauseTimer)}
          />
        ) : timer.status === 'paused' ? (
          <TimerButton
            primary
            label="Resume"
            icon={<Play size={13} color={palette.surface} fill={palette.surface} strokeWidth={2} />}
            onPress={() => onTimer(startTimer)}
          />
        ) : null}
        <TimerButton label="+1m" accessibilityLabel="Add one minute" onPress={() => onTimer(addMinute)} />
        <TimerButton
          label="Reset"
          icon={<RotateCcw size={13} color={palette.ink} strokeWidth={2.2} />}
          onPress={() => onTimer((t) => resetTimer(t))}
        />
      </View>
    </View>
  );
}

function TimerButton({
  label,
  icon,
  onPress,
  primary = false,
  accessibilityLabel,
}: {
  label: string;
  icon?: React.ReactNode;
  onPress: () => void;
  primary?: boolean;
  accessibilityLabel?: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      hitSlop={4}
      style={({ pressed }) => [
        styles.timerButton,
        primary ? styles.timerButtonPrimary : null,
        pressed ? styles.pressedScale : null,
      ]}
    >
      {icon}
      <BodyText size={13} weight="semi" color={primary ? palette.surface : palette.ink}>
        {label}
      </BodyText>
    </Pressable>
  );
}

function StepControls({
  canGoBack,
  isLast,
  bottomInset,
  onBack,
  onNext,
}: {
  canGoBack: boolean;
  isLast: boolean;
  bottomInset: number;
  onBack: () => void;
  onNext: () => void;
}) {
  return (
    <View style={[styles.controls, { paddingBottom: Math.max(bottomInset, spacing.sm) + spacing.sm }]}>
      <PolishedButton
        label="Back"
        tone="ghost"
        disabled={!canGoBack}
        onPress={onBack}
        leadingIcon={<ArrowLeft size={15} color={palette.primary} strokeWidth={2.4} />}
        style={styles.backButton}
      />
      <PolishedButton
        label={isLast ? 'Finish cooking' : 'Next step'}
        tone="forest"
        onPress={onNext}
        trailingIcon={
          isLast ? (
            <Check size={15} color={palette.surface} strokeWidth={2.6} />
          ) : (
            <ArrowRight size={15} color={palette.surface} strokeWidth={2.4} />
          )
        }
        style={styles.nextButton}
      />
    </View>
  );
}

function DishHeader({ recipe, servings, plateSize }: { recipe: Recipe; servings: number; plateSize: number }) {
  return (
    <View style={styles.dishHeader}>
      <Vignette
        size={plateSize}
        localKey={recipe.localImageKey as SeedMealKey | undefined}
        remoteUrl={recipe.heroImageUrl}
        blurhash={recipe.blurhash}
        imageStatus={recipe.imageStatus}
        title={recipe.title}
      />
      <View style={styles.dishHeaderText}>
        <Mono size={10} bold color={palette.accentDeep}>tonight</Mono>
        <DisplayText size={24} style={styles.dishTitle} numberOfLines={3}>
          {recipe.title}
        </DisplayText>
        <View style={styles.servesPill}>
          <Mono size={10} bold color={palette.ink}>Serves {servings}</Mono>
        </View>
      </View>
    </View>
  );
}

function ChecklistHeading({ checked, total }: { checked: number; total: number }) {
  return (
    <View style={styles.checklistHeading}>
      <Mono size={10} bold color={palette.accentDeep}>ingredients</Mono>
      <Mono size={10} color={palette.textSecondary}>
        {checked} of {total} ready
      </Mono>
    </View>
  );
}

function Checklist({
  rows,
  checkedIds,
  onToggle,
}: {
  rows: CookIngredient[];
  checkedIds: Record<string, boolean>;
  onToggle: (rowId: string) => void;
}) {
  return (
    <View>
      {rows.map((row) => (
        <IngredientRow
          key={row.rowId}
          id={row.rowId}
          name={row.name}
          quantity={row.scaledQuantity}
          notes={row.notes}
          checked={!!checkedIds[row.rowId]}
          onToggle={onToggle}
        />
      ))}
    </View>
  );
}

function Completion({
  recipe,
  saved,
  compact,
  topInset,
  bottomInset,
  width,
  onToggleSaved,
  onDone,
}: {
  recipe: Recipe;
  saved: boolean;
  compact: boolean;
  topInset: number;
  bottomInset: number;
  width: number;
  onToggleSaved: () => void;
  onDone: () => void;
}) {
  return (
    <ScrollView
      contentContainerStyle={[
        styles.completion,
        { paddingTop: topInset + spacing.lg, paddingBottom: bottomInset + spacing.lg },
      ]}
    >
      <Animated.View entering={FadeIn.duration(320)} style={styles.completionInner}>
        <Vignette
          size={compact ? 120 : 160}
          localKey={recipe.localImageKey as SeedMealKey | undefined}
          remoteUrl={recipe.heroImageUrl}
          blurhash={recipe.blurhash}
          imageStatus={recipe.imageStatus}
          title={recipe.title}
        />
        <View style={styles.completionTitle}>
          <DisplayText size={compact ? 34 : 40} style={styles.centerText} accessibilityRole="header">
            Dinner’s served.
          </DisplayText>
          <BrushstrokeUnderline width={180} color={palette.accent} strokeWidth={2.6} />
        </View>
        <BodyText size={17} weight="medium" color={palette.textSecondary} style={styles.centerText}>
          {recipe.title}
        </BodyText>
        <View style={[styles.completionActions, { width }]}>
          <PolishedButton
            label="Back to Tonight"
            tone="forest"
            onPress={onDone}
            trailingIcon={<ArrowRight size={15} color={palette.surface} strokeWidth={2.4} />}
          />
          <PolishedButton
            label={saved ? 'Bookmarked' : 'Bookmark this recipe'}
            tone="ghost"
            onPress={onToggleSaved}
            accessibilityState={{ selected: saved }}
            leadingIcon={
              <Bookmark
                size={15}
                color={palette.primary}
                fill={saved ? palette.primary : 'transparent'}
                strokeWidth={2}
              />
            }
          />
        </View>
      </Animated.View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.background },
  flex: { flex: 1 },
  empty: { flex: 1 },
  emptyBody: { marginTop: spacing.xl, gap: spacing.md },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + 4,
  },
  topCenter: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  topSpacer: { width: 40 },
  togglePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 40,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: palette.well,
  },
  togglePillOpen: {
    backgroundColor: palette.primary,
  },
  pressedScale: {
    transform: [{ scale: 0.96 }],
  },
  progressTrack: {
    height: 3,
    borderRadius: 2,
    marginTop: spacing.sm + 4,
    backgroundColor: palette.well,
    overflow: 'hidden',
  },
  progressFill: {
    height: 3,
    borderRadius: 2,
    backgroundColor: palette.accent,
  },
  spread: {
    flex: 1,
    flexDirection: 'row',
  },
  spineSlot: {
    alignItems: 'center',
  },
  spine: {
    flex: 1,
    width: StyleSheet.hairlineWidth,
    marginVertical: spacing.lg,
    backgroundColor: palette.statRuleColor,
  },
  column: {
    alignItems: 'center',
  },
  step: {
    paddingTop: spacing.md + 4,
    paddingBottom: spacing.md + 4,
    gap: spacing.md,
  },
  offStepBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    backgroundColor: palette.well,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: palette.statRuleColor,
  },
  offStepBannerDone: {
    backgroundColor: palette.accent,
    borderBottomColor: palette.accent,
  },
  offStepBannerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  lead: {
    letterSpacing: -0.3,
  },
  restAfterLead: {
    marginTop: spacing.sm,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    maxWidth: '100%',
    paddingVertical: 8,
    paddingLeft: 10,
    paddingRight: 14,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.statRuleColor,
    backgroundColor: palette.surface,
  },
  chipChecked: {
    backgroundColor: palette.well,
    borderColor: 'transparent',
  },
  chipText: {
    flexShrink: 1,
  },
  struck: {
    textDecorationLine: 'line-through',
  },
  timer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm + 4,
    padding: 14,
    borderRadius: 14,
    backgroundColor: palette.well,
  },
  timerInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  timerActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  countdown: {
    letterSpacing: 1,
    fontVariant: ['tabular-nums'],
  },
  timerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: palette.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.statRuleColor,
  },
  timerButtonPrimary: {
    backgroundColor: palette.primary,
    borderColor: palette.primary,
  },
  doneBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: palette.accent,
  },
  controls: {
    flexDirection: 'row',
    gap: 10,
    paddingTop: spacing.sm + 4,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.ingredientRowBorder,
    backgroundColor: palette.background,
  },
  backButton: { flex: 1 },
  nextButton: { flex: 1.6 },
  drawer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: palette.background,
  },
  drawerDone: { marginTop: spacing.lg },
  dishHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  dishHeaderText: {
    flex: 1,
    gap: 6,
  },
  dishTitle: {
    letterSpacing: -0.6,
    lineHeight: 28,
  },
  servesPill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: palette.well,
  },
  checklistHeading: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    marginTop: spacing.lg,
    marginBottom: spacing.xs,
  },
  completion: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
  },
  completionInner: {
    alignItems: 'center',
    gap: spacing.md,
  },
  completionTitle: {
    alignItems: 'center',
    gap: 6,
    marginTop: spacing.sm,
  },
  completionActions: {
    gap: 12,
    marginTop: spacing.md,
  },
  centerText: {
    textAlign: 'center',
  },
});
