import { useCallback, useEffect } from 'react';
import { useWindowDimensions } from 'react-native';
import { Gesture } from 'react-native-gesture-handler';
import {
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import {
  ACTIVE_OFFSET_X,
  FAIL_OFFSET_Y,
  THROW_THRESHOLD,
  resolveSwipe,
  swipeRotation,
  throwTarget,
} from './swipeDecision';

const SNAP = { damping: 30, stiffness: 400, mass: 0.8 };
const THROW_DURATION = 240;

export interface UseSwipeGestureArgs {
  onLike: () => void;
  onPass: () => void;
  onReset?: () => void;
  /** Measured card width (onLayout). Falls back to the window width. */
  cardWidth?: number;
}

export function useSwipeGesture({ onLike, onPass, onReset, cardWidth }: UseSwipeGestureArgs) {
  const { width: windowWidth } = useWindowDimensions();
  const basis = cardWidth && cardWidth > 0 ? cardWidth : windowWidth;
  // Widths live in shared values so a rotate / fold mid-session updates the
  // worklets without rebuilding the gesture.
  const basisWidth = useSharedValue(basis);
  const viewportWidth = useSharedValue(windowWidth);
  const gestureWidth = useSharedValue(basis);
  // One decision per card: a throw in flight ignores further pans. The caller
  // keys the card per recipe, so a fresh card gets a fresh guard.
  const decided = useSharedValue(false);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const rotate = useSharedValue(0);

  useEffect(() => {
    basisWidth.set(basis);
    viewportWidth.set(windowWidth);
  }, [basis, windowWidth, basisWidth, viewportWidth]);

  const fireDecisionHaptic = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
  }, []);

  const pan = Gesture.Pan()
    // Only horizontal drags become swipes — vertical scroll and sheet
    // dismissal keep working on the card.
    .activeOffsetX([-ACTIVE_OFFSET_X, ACTIVE_OFFSET_X])
    .failOffsetY([-FAIL_OFFSET_Y, FAIL_OFFSET_Y])
    .onStart(() => {
      // Freeze the width for this drag so a mid-drag resize can't change the
      // throw threshold under the finger.
      gestureWidth.value = basisWidth.value;
    })
    .onUpdate((e) => {
      if (decided.value) return;
      tx.value = e.translationX;
      ty.value = e.translationY * 0.4;
      rotate.value = swipeRotation(e.translationX, gestureWidth.value);
    })
    .onEnd((e) => {
      if (decided.value) return;
      const dir = resolveSwipe(e.translationX, e.velocityX, gestureWidth.value);
      if (dir) {
        decided.value = true;
        const target = throwTarget(dir, viewportWidth.value, gestureWidth.value);
        const cb = dir === 'like' ? onLike : onPass;
        tx.value = withTiming(target, { duration: THROW_DURATION }, (finished) => {
          if (finished) runOnJS(cb)();
        });
        runOnJS(fireDecisionHaptic)();
        if (onReset) runOnJS(onReset)();
      } else {
        tx.value = withSpring(0, SNAP);
        ty.value = withSpring(0, SNAP);
        rotate.value = withSpring(0, SNAP);
      }
    });

  const cardStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: tx.value },
      { translateY: ty.value },
      { rotate: `${rotate.value}deg` },
    ],
  }));

  const likeOverlayStyle = useAnimatedStyle(() => ({
    opacity: interpolate(tx.value, [0, basisWidth.value * THROW_THRESHOLD], [0, 1], 'clamp'),
  }));

  const passOverlayStyle = useAnimatedStyle(() => ({
    opacity: interpolate(tx.value, [-basisWidth.value * THROW_THRESHOLD, 0], [1, 0], 'clamp'),
  }));

  return { pan, cardStyle, likeOverlayStyle, passOverlayStyle };
}
