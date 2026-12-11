import React, { PropsWithChildren } from 'react';
import { View, StyleSheet, ScrollView, ScrollViewProps, Platform } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { screen, palette, spacing } from '../design';
import { MAX_WIDTH, type MaxWidthPreset } from '../design/layoutMetrics';

export interface ScreenShellProps {
  scrollable?: boolean;
  /**
   * One of the four bottom-tab screens. On iOS the native tab bar (bottom
   * capsule or hardware-edge rail) owns vertical clearance through UIKit's
   * automatic content insets; on Android the shell reserves room for the
   * floating JS tab bar.
   */
  tabScreen?: boolean;
  horizontalPadding?: number;
  /** Center content and cap its width on wide (Duo open) surfaces. */
  maxWidth?: MaxWidthPreset;
  scrollProps?: Partial<ScrollViewProps>;
}

// One top pad shared by BOTH branches so every screen's masthead sits at the
// same height below the notch. Historically scrollable screens got spacing.lg
// and non-scrollable (Plan) got 0 — Zach 2026-07-13: meet in the middle.
export const SHELL_TOP_PAD = 12;

// Single inset ownership (iPhone Duo plan §3.2) — every safe-area edge is
// applied exactly once, by exactly one owner:
// - iOS scrollable tab screen: one full-bleed ScrollView with
//   contentInsetAdjustmentBehavior="automatic" (UIKit owns top + bottom
//   capsule/home clearance, minimize-on-scroll, status-bar tap-to-top); the
//   shell pads only the physical left/right insets (Duo rail, landscape notch).
// - Non-scrolling screens: a bounded flex:1 SafeAreaView on all four edges.
// - Everything else (modals, auth, settings, Android tabs): SafeAreaView on
//   top/left/right + bottom inset in the scroll content.
export function ScreenShell({
  scrollable = true,
  tabScreen = false,
  horizontalPadding = screen.horizontal,
  maxWidth = 'none',
  scrollProps,
  children,
}: PropsWithChildren<ScreenShellProps>) {
  const insets = useSafeAreaInsets();
  const nativeTabs = tabScreen && Platform.OS === 'ios';

  const contentStyle = [
    { paddingHorizontal: horizontalPadding },
    maxWidth === 'none'
      ? null
      : {
          width: '100%' as const,
          maxWidth: MAX_WIDTH[maxWidth] + horizontalPadding * 2,
          alignSelf: 'center' as const,
        },
  ];

  if (!scrollable) {
    // Children go directly under a flex:1 view — nesting them in an
    // auto-height wrapper collapses any flex:1 child to zero height
    // (GenerationLoadingScreen rendered no text because of this).
    return (
      <View style={styles.root}>
        <SafeAreaView style={styles.fill} edges={['top', 'bottom', 'left', 'right']}>
          <View style={[styles.fill, contentStyle, { paddingTop: SHELL_TOP_PAD }]}>
            {children}
          </View>
        </SafeAreaView>
      </View>
    );
  }

  if (nativeTabs) {
    return (
      <View style={styles.root}>
        <ScrollView
          contentInsetAdjustmentBehavior="automatic"
          showsVerticalScrollIndicator={false}
          {...scrollProps}
          // Caller styles first, shell-owned insets last — a caller can add
          // to the content container but never erase the inset contract.
          contentContainerStyle={[
            scrollProps?.contentContainerStyle,
            {
              paddingTop: SHELL_TOP_PAD,
              paddingBottom: spacing.lg,
              paddingLeft: insets.left,
              paddingRight: insets.right,
            },
          ]}
        >
          <View style={contentStyle}>{children}</View>
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <SafeAreaView style={styles.fill} edges={['top', 'left', 'right']}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          {...scrollProps}
          contentContainerStyle={[
            scrollProps?.contentContainerStyle,
            {
              paddingTop: SHELL_TOP_PAD,
              // Android tab screens keep clearance for the floating JS bar.
              paddingBottom: (tabScreen ? screen.bottom : spacing.xl) + insets.bottom,
            },
          ]}
        >
          <View style={contentStyle}>{children}</View>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.background },
  fill: { flex: 1 },
});
