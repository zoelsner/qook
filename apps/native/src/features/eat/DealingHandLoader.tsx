import React, { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from 'react-native';

import { DisplayText, Mono } from '../../components/Text';
import { palette, radius, spacing } from '../../design';
import { useLayoutMetrics } from '../../hooks/useLayoutMetrics';

const CARD_W = 92;
const CARD_H = 128;
// Full fan footprint: ±132 pt offsets + a rotated 92 pt card.
const FAN_WIDTH = 356;
// Final fan offsets (x, rotation) for the five dealt cards, centered.
// Each card carries a watercolor wash — stronger than the palette.wash*
// atmosphere tints so they actually read against the cream ground.
const FAN = [
  { x: -132, rot: -16, tint: 'rgba(154, 174, 128, 0.34)' }, // sage
  { x: -66, rot: -8, tint: 'rgba(226, 186, 124, 0.32)' }, // ochre
  { x: 0, rot: 0, tint: 'rgba(255, 252, 246, 0)' }, // center: paints itself
  { x: 66, rot: 8, tint: 'rgba(61, 84, 105, 0.22)' }, // prussian
  { x: 132, rot: 16, tint: 'rgba(154, 174, 128, 0.34)' }, // sage
];

// "Dealing the hand" (spec Loading screen): five face-down cards deal into a fan
// with an overshoot settle; the center card paints itself; the hand holds, then
// re-deals. One unhurried ~7s cycle, looping while phase-1 runs. Copy changes
// exactly once (driven by the `phase` prop). Reduced-motion → static dealt fan.
export function DealingHandLoader({ phase }: { phase: 'thinking' | 'coming-up' }) {
  const [progress] = useState(() => new Animated.Value(0));
  const [reduceMotion, setReduceMotion] = useState(false);
  // Shrink the whole fan to fit the column (Duo closed is 334 pt) instead of
  // clipping the outer cards. Purely visual — the generation request lives in
  // the parent and never restarts on a resize.
  const { innerWidth } = useLayoutMetrics();
  const fanScale = innerWidth > 0 ? Math.min(FAN_WIDTH, innerWidth) / FAN_WIDTH : 1;

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled().then((v) => {
      if (mounted) setReduceMotion(v);
    });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (reduceMotion) return;
    const loop = Animated.loop(
      Animated.timing(progress, {
        toValue: 1,
        duration: 7000,
        easing: Easing.inOut(Easing.ease),
        useNativeDriver: true,
      })
    );
    loop.start();
    return () => loop.stop();
  }, [progress, reduceMotion]);

  return (
    <View style={styles.wrap}>
      <View style={[styles.stage, { transform: [{ scale: fanScale }] }]}>
        {FAN.map((fan, i) => {
          if (reduceMotion) {
            return (
              <View
                key={i}
                style={[
                  styles.card,
                  i === 2 ? styles.centerCard : null,
                  { transform: [{ translateX: fan.x }, { rotate: `${fan.rot}deg` }] },
                ]}
              >
                <View
                  style={[
                    styles.cardWash,
                    { backgroundColor: i === 2 ? palette.washRust : fan.tint },
                  ]}
                />
              </View>
            );
          }
          // Stagger each card's deal across the first ~60% of the cycle, hold,
          // then sweep out over the last ~15%.
          const dealStart = 0.05 + i * 0.09;
          const dealEnd = dealStart + 0.16;
          const tx = progress.interpolate({
            inputRange: [dealStart, dealEnd, 0.85, 1],
            outputRange: [0, fan.x, fan.x, fan.x * 1.4],
            extrapolate: 'clamp',
          });
          const rot = progress.interpolate({
            inputRange: [dealStart, dealEnd, 1],
            outputRange: ['0deg', `${fan.rot}deg`, `${fan.rot}deg`],
            extrapolate: 'clamp',
          });
          const opacity = progress.interpolate({
            inputRange: [dealStart, dealEnd, 0.85, 1],
            outputRange: [0, 1, 1, 0],
            extrapolate: 'clamp',
          });
          // Center card "paints": a wash fades in after it lands.
          const paint =
            i === 2
              ? progress.interpolate({
                  inputRange: [dealEnd, 0.6, 0.85],
                  outputRange: [0, 1, 1],
                  extrapolate: 'clamp',
                })
              : undefined;
          return (
            <Animated.View
              key={i}
              style={[
                styles.card,
                i === 2 ? styles.centerCard : null,
                { opacity, transform: [{ translateX: tx }, { rotate: rot }] },
              ]}
            >
              <View style={[styles.cardWash, { backgroundColor: fan.tint }]} />
              {i === 2 && paint ? (
                <Animated.View style={[styles.paintWash, { opacity: paint }]} />
              ) : null}
            </Animated.View>
          );
        })}
      </View>

      <View style={{ height: spacing.xl }} />
      <Mono size={10} bold color={palette.accentDeep}>
        dealing your hand
      </Mono>
      <View style={{ height: spacing.sm }} />
      <DisplayText size={30} color={palette.primary} style={styles.copy}>
        {phase === 'thinking' ? 'The kitchen is thinking' : 'Five dinner ideas, coming up'}
      </DisplayText>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stage: {
    width: '100%',
    height: CARD_H + 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    position: 'absolute',
    width: CARD_W,
    height: CARD_H,
    borderRadius: radius.card,
    backgroundColor: palette.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.glassBorder,
  },
  centerCard: {
    backgroundColor: palette.surface,
    zIndex: 5,
  },
  cardWash: {
    ...StyleSheet.absoluteFill,
    borderRadius: radius.card,
  },
  // The center card's "paint" moment — a rust wash strong enough to read
  // as the card coming to life, not just a shadow shift.
  paintWash: {
    ...StyleSheet.absoluteFill,
    borderRadius: radius.card,
    backgroundColor: 'rgba(195, 106, 72, 0.30)',
  },
  copy: {
    letterSpacing: -0.6,
    lineHeight: 34,
    textAlign: 'center',
    paddingHorizontal: spacing.lg,
  },
});
