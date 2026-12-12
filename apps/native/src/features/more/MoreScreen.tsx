import React, { useEffect, useState } from 'react';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { Alert, Linking, Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react-native';

import { ScreenShell } from '../../components/ScreenShell';
import { BodyText, DisplayText, Mono } from '../../components/Text';
import { palette, spacing } from '../../design';
import { useHaptics } from '../../hooks/useHaptics';
import { useWeekPlan } from '../../stores/weekPlan';
import { usePrefs } from '../../stores/prefs';
import { localAccount } from '../../services/localAccount';
import { completeSignIn } from '../../services/completeSignIn';
import { todayISO } from '../week/weekDates';
import {
  supabase,
  signInWithApple,
  requestAppleAuthorizationCode,
} from '../../services/supabase';
import { hasAppleIdentity } from '../../services/appleIdentity';
import { clearAuthFlags } from '../../lib/storage';

interface MoreRow {
  label: string;
  subtitle: string;
  kicker: string;
  onPress: () => void;
  destructive?: boolean;
  disabled?: boolean;
}

type OtaStatus = 'idle' | 'checking' | 'downloading' | 'ready' | 'current' | 'error';

const OTA_SUBTITLE: Record<OtaStatus, string> = {
  idle: 'Check for the latest polish',
  checking: 'Checking…',
  downloading: 'Downloading update…',
  ready: 'Update ready — tap to restart',
  current: 'Up to date',
  error: 'Couldn’t check right now — tap to try again',
};

interface MoreGroup {
  title: string;
  rows: MoreRow[];
}

export function MoreScreen() {
  const router = useRouter();
  const { tap, press, select } = useHaptics();
  const queryClient = useQueryClient();

  // The live session is authoritative for the account rows — the authMode flag
  // only records which door the user came through, so it can't tell a guest
  // from a real account.
  const [account, setAccount] = useState<{ isAnonymous: boolean; email: string | null }>({
    isAnonymous: true,
    email: null,
  });
  const [accountBusy, setAccountBusy] = useState(false);

  useEffect(() => {
    // INITIAL_SESSION fires on subscribe, so this covers the mount read; the
    // later events keep the row honest when the email screen or the Apple
    // upgrade swaps the session while this tab stays mounted underneath.
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      const user = session?.user;
      setAccount({
        isAnonymous: !user || user.is_anonymous === true,
        email: user?.email ?? null,
      });
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const plan = useWeekPlan((s) => s.plan);
  const clearDay = useWeekPlan((s) => s.clearDay);
  const clearFuture = useWeekPlan((s) => s.clearFuture);
  const clearAll = useWeekPlan((s) => s.clearAll);

  const cuisineGroups = usePrefs((s) => s.cuisineGroups);
  const proteins = usePrefs((s) => s.proteins);
  const avoidList = usePrefs((s) => s.avoidList);
  const servings = usePrefs((s) => s.servings);
  const defaultTier = usePrefs((s) => s.defaultTier);

  const today = todayISO();
  const todayHasPlan = plan[today]?.recipes?.length || plan[today]?.energy;
  const futureCount = Object.keys(plan).filter((d) => d > today).length;
  const totalCount = Object.keys(plan).length;

  const confirm = (
    title: string,
    message: string,
    onConfirm: () => void,
    confirmLabel = 'Reset',
  ) => {
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: confirmLabel,
        style: 'destructive',
        onPress: () => {
          select();
          onConfirm();
        },
      },
    ]);
  };

  // One-tap OTA: check → download → offer a restart. Dev clients and
  // simulator builds have updates disabled, so the row just says where it works.
  const [ota, setOta] = useState<OtaStatus>('idle');
  const promptRestart = () => {
    Alert.alert('Update ready', 'Restart Qook now to apply the latest update.', [
      { text: 'Later', style: 'cancel' },
      { text: 'Restart', onPress: () => { void Updates.reloadAsync().catch(() => setOta('error')); } },
    ]);
  };
  const checkForUpdate = async () => {
    if (!Updates.isEnabled || ota === 'checking' || ota === 'downloading') return;
    if (ota === 'ready') {
      promptRestart();
      return;
    }
    setOta('checking');
    try {
      const result = await Updates.checkForUpdateAsync();
      if (!result.isAvailable) {
        setOta('current');
        return;
      }
      setOta('downloading');
      await Updates.fetchUpdateAsync();
      setOta('ready');
      promptRestart();
    } catch {
      setOta('error');
    }
  };

  const openLink = (url: string) => {
    tap();
    void Linking.openURL(url).catch(() => {
      Alert.alert('Cannot open link', `Visit ${url.replace('https://', '')} in your browser.`);
    });
  };

  const handleAppleUpgrade = async () => {
    if (accountBusy) return;
    setAccountBusy(true);
    try {
      const result = await signInWithApple();
      if (result === 'ok') {
        // The account row updates itself off onAuthStateChange above.
        await completeSignIn('apple');
        queryClient.clear();
      }
    } catch (e) {
      if (__DEV__) console.warn('[account] apple sign-in', e);
      Alert.alert('Sign-in failed', 'Could not sign in with Apple. Please try again.');
    } finally {
      setAccountBusy(false);
    }
  };

  const handleSignOut = () => {
    confirm(
      'Sign out?',
      'Signing out clears your saved plans, recipes, and preferences on this device.',
      async () => {
        if (accountBusy) return;
        setAccountBusy(true);
        try {
          const { error } = await supabase.auth.signOut();
          if (error) throw error;
          try {
            await localAccount.clear();
          } catch (e) {
            if (__DEV__) console.warn('[account] sign-out cleanup failed', e);
            Alert.alert('Signed out', 'Device cleanup could not finish. Qook will retry when you sign in.');
          } finally {
            // The auth session has already ended. A new sign-in will retry
            // interrupted cleanup before allowing access to any local data.
            await clearAuthFlags();
            router.replace('/(auth)/sign-in');
          }
        } catch (e) {
          if (__DEV__) console.warn('[account] sign out failed', e);
          Alert.alert('Could not sign out', 'Please try again.');
        } finally {
          setAccountBusy(false);
        }
      },
      'Sign out',
    );
  };

  const deleteAccount = () => {
    Alert.alert(
      'Delete account?',
      'This permanently deletes your account and clears your saved plans and preferences on this device. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            if (accountBusy) return;
            setAccountBusy(true);
            try {
              const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
              if (sessionError) throw sessionError;
              if (!sessionData.session) throw new Error('no_session');
              const { data: liveUserData, error: liveUserError } = await supabase.auth.getUser();
              if (liveUserError) throw liveUserError;
              const liveUser = liveUserData?.user ?? sessionData.session.user;
              let appleAuthorizationCode: string | undefined;
              if (hasAppleIdentity(liveUser)) {
                const appleConfirm = await requestAppleAuthorizationCode();
                if (appleConfirm.status === 'canceled') {
                  setAccountBusy(false);
                  return;
                }
                appleAuthorizationCode = appleConfirm.authorizationCode;
              }
              const { error } = await supabase.functions.invoke('delete-account', {
                body: appleAuthorizationCode ? { appleAuthorizationCode } : undefined,
              });
              if (error) {
                let serverMessage: string | null = null;
                try {
                  const ctx = (error as { context?: { json?: () => Promise<unknown> } }).context;
                  if (ctx && typeof ctx.json === 'function') {
                    const payload = (await ctx.json()) as { code?: unknown; message?: unknown };
                    if (
                      typeof payload?.message === 'string' &&
                      payload.message.trim() &&
                      (payload.code === 'apple_identity_mismatch' ||
                        payload.code === 'invalid_apple_id_token' ||
                        payload.code === 'apple_identity_unavailable')
                    ) {
                      serverMessage = payload.message.trim();
                    }
                  }
                } catch {
                  // Fall back to generic deletion alert when error body is unreadable.
                }
                if (serverMessage) {
                  setAccountBusy(false);
                  Alert.alert('Could not delete', serverMessage);
                  return;
                }
                throw error;
              }
            } catch (e) {
              setAccountBusy(false);
              if (__DEV__) console.warn('[account] delete failed', e);
              Alert.alert(
                'Could not delete',
                'We couldn’t confirm that your account was deleted. Please try again. Your saved data on this device has been kept.',
              );
              return; // Keep local state when the session read or server call fails.
            }
            // Deletion succeeded — clear app data even if logout needs a retry.
            const finishSignOut = async () => {
              setAccountBusy(true);
              try {
                await localAccount.clear();
                const { error } = await supabase.auth.signOut();
                if (error) throw error;
                await clearAuthFlags();
                router.replace('/(auth)/sign-in');
              } catch (e) {
                if (__DEV__) console.warn('[account] post-delete sign out failed', e);
                Alert.alert(
                  'Account deleted',
                  'Retry to finish signing out and clearing this device.',
                  [
                    { text: 'Later', style: 'cancel' },
                    { text: 'Retry', onPress: finishSignOut },
                  ],
                );
              } finally {
                setAccountBusy(false);
              }
            };
            await finishSignOut();
          },
        },
      ],
    );
  };

  // Short summary lines under each taste row, so the user sees their current
  // state without opening the detail screen.
  const preferencesSummary = (() => {
    const bits: string[] = [];
    if (cuisineGroups.length) bits.push(`${cuisineGroups.length} cuisine group${cuisineGroups.length === 1 ? '' : 's'}`);
    if (proteins.length) bits.push(`${proteins.length} protein${proteins.length === 1 ? '' : 's'}`);
    if (avoidList.length) bits.push(`${avoidList.length} avoid`);
    return bits.length ? bits.join(' · ') : 'No filters set — draft everything';
  })();

  const householdSummary = (() => {
    return `${servings} ${servings === 1 ? 'person' : 'people'}`;
  })();

  const generationSummary = defaultTier
    ? `Default: ${defaultTier.replace(/-/g, ' ')}`
    : 'Ask every time';

  const groups: MoreGroup[] = [
    {
      title: 'taste',
      rows: [
        {
          label: 'Preferences',
          subtitle: preferencesSummary,
          kicker: 'you',
          onPress: () => {
            press();
            router.push('/preferences');
          },
        },
        {
          label: 'Household',
          subtitle: householdSummary,
          kicker: 'who',
          onPress: () => {
            press();
            router.push('/household');
          },
        },
        {
          label: 'Generation',
          subtitle: generationSummary,
          kicker: 'when',
          onPress: () => {
            press();
            router.push('/generation');
          },
        },
        {
          label: 'Saved recipes',
          subtitle: "Recipes you've bookmarked",
          kicker: 'saved',
          onPress: () => {
            press();
            router.push('/saved');
          },
        },
      ],
    },
    {
      title: 'plan',
      rows: [
        {
          label: 'Reset today',
          subtitle: todayHasPlan
            ? "Clear tonight's pick and energy tag"
            : 'Nothing planned for today yet',
          kicker: 'now',
          disabled: !todayHasPlan,
          onPress: () => {
            press();
            confirm(
              'Reset today?',
              "This clears tonight's spotlight pick and energy tag. Future days stay.",
              () => clearDay(today),
              'Reset today',
            );
          },
        },
        {
          label: 'Reset future days',
          subtitle:
            futureCount > 0
              ? `Clear ${futureCount} day${futureCount === 1 ? '' : 's'} after today`
              : 'No future days planned',
          kicker: 'plan',
          disabled: futureCount === 0,
          onPress: () => {
            press();
            confirm(
              'Reset future days?',
              `This clears ${futureCount} day${futureCount === 1 ? '' : 's'} after today. Today and past cooks stay.`,
              () => clearFuture(),
              'Reset future',
            );
          },
        },
        {
          label: 'Reset everything',
          subtitle:
            totalCount > 0
              ? `Wipe ${totalCount} day${totalCount === 1 ? '' : 's'} including history`
              : 'Nothing to reset',
          kicker: 'all',
          destructive: true,
          disabled: totalCount === 0,
          onPress: () => {
            press();
            confirm(
              'Reset everything?',
              'This wipes all picks, energy tags, and cook history. Cannot be undone. Your preferences stay.',
              () => clearAll(),
              'Wipe all',
            );
          },
        },
      ],
    },
    {
      title: 'account',
      rows: [
        ...(account.isAnonymous
          ? [
              {
                label: 'Sign in with Apple',
                subtitle: 'Secure your account with your Apple ID',
                kicker: 'id',
                onPress: () => {
                  tap();
                  void handleAppleUpgrade();
                },
              },
              {
                label: 'Sign in or create account',
                subtitle: 'Secure your account — Apple or email',
                kicker: 'mail',
                onPress: () => {
                  tap();
                  router.push('/(auth)/email');
                },
              },
            ]
          : [
              {
                label: 'Sign out',
                subtitle: account.email ?? 'Signed in with Apple',
                kicker: 'id',
                onPress: () => {
                  tap();
                  handleSignOut();
                },
              },
            ]),
        {
          label: 'Delete account',
          subtitle: 'Permanently remove your data',
          kicker: 'gone',
          destructive: true,
          onPress: () => {
            tap();
            deleteAccount();
          },
        },
      ],
    },
    {
      title: 'about',
      rows: [
        {
          label: 'Privacy policy',
          subtitle: 'How Qook handles your data',
          kicker: 'read',
          onPress: () => openLink('https://zachoelsner.com/qook/privacy'),
        },
        {
          label: 'Terms of service',
          subtitle: 'The rules for using Qook',
          kicker: 'read',
          onPress: () => openLink('https://zachoelsner.com/qook/terms'),
        },
        {
          label: 'Support & feedback',
          subtitle: 'Get help or tell us what to fix',
          kicker: 'talk',
          onPress: () => openLink('https://zachoelsner.com/qook/support'),
        },
        {
          label: 'Check for update',
          subtitle: Updates.isEnabled ? OTA_SUBTITLE[ota] : 'Available in TestFlight builds',
          kicker: 'ota',
          disabled: !Updates.isEnabled,
          onPress: () => {
            tap();
            void checkForUpdate();
          },
        },
      ],
    },
  ];

  const version = Constants.expoConfig?.version ?? '0.0.0';
  const build =
    Constants.platform?.ios?.buildNumber ??
    Constants.nativeBuildVersion ??
    Constants.expoConfig?.ios?.buildNumber;
  // Which JS is running: the OTA update id, or the bundle embedded in the build.
  const bundle = Updates.updateId ? Updates.updateId.slice(0, 8) : 'embedded';
  const apiMode = (Constants.expoConfig?.extra?.apiMode as string) ?? 'mock';

  return (
    <ScreenShell tabScreen horizontalPadding={24} maxWidth="prose">
      <View style={styles.masthead}>
        <DisplayText size={20} color={palette.ink}>qook</DisplayText>
        <Mono size={10} color={palette.textSecondary}>
          settings · account · about
        </Mono>
      </View>
      <View style={styles.mastheadRule} />

      <View style={{ height: spacing.md + 2 }} />
      <DisplayText size={34} color={palette.primary} style={styles.displayTitle}>
        Settings
      </DisplayText>

      {groups.map((group) => (
        <View key={group.title} style={{ marginTop: spacing.md }}>
          <View style={styles.sectionDivider}>
            <View style={styles.sectionRule} />
            <Mono size={10} bold color={palette.accentDeep}>
              {group.title}
            </Mono>
            <View style={styles.sectionRule} />
          </View>
          {group.rows.map((row, idx) => (
            <MoreRowView key={row.label} row={row} showDivider={idx > 0} />
          ))}
        </View>
      ))}

      <View style={styles.footer}>
        <Mono size={10} color={palette.textSecondary} style={styles.footerText}>
          Qook {version}
          {build ? ` (${build})` : null} · {bundle}
          {__DEV__ ? ` · ${apiMode}` : null}
        </Mono>
      </View>

    </ScreenShell>
  );
}

function MoreRowView({
  row,
  showDivider,
}: {
  row: MoreRow;
  showDivider: boolean;
}) {
  const labelColor = row.disabled
    ? palette.textTertiary
    : row.destructive
      ? palette.accentDeep
      : palette.ink;
  const kickerColor = row.disabled ? palette.textTertiary : palette.accent;

  return (
    <Pressable
      onPress={row.onPress}
      disabled={row.disabled}
      style={({ pressed }) => [
        styles.row,
        showDivider ? styles.rowDivider : null,
        pressed ? { opacity: 0.85 } : null,
      ]}
      accessibilityRole="button"
      accessibilityLabel={`${row.label}. ${row.subtitle}`}
      accessibilityState={{ disabled: row.disabled }}
    >
      <View style={styles.rowKickerWrap}>
        <Mono size={10} bold color={kickerColor}>
          {row.kicker}
        </Mono>
      </View>
      <View style={{ flex: 1 }}>
        <BodyText size={16} weight="semi" color={labelColor}>
          {row.label}
        </BodyText>
        <View style={{ height: 2 }} />
        <BodyText size={12} color={palette.textSecondary} weight="medium">
          {row.subtitle}
        </BodyText>
      </View>
      {row.disabled ? null : (
        <ChevronRight size={16} color={palette.textTertiary} strokeWidth={2} />
      )}
    </Pressable>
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
  displayTitle: {
    letterSpacing: -0.8,
    lineHeight: 40,
  },
  sectionDivider: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 4,
  },
  sectionRule: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
    backgroundColor: palette.statRuleColor,
  },
  // Menu lines on the cream ground — no card chrome.
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md - 2,
  },
  rowDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(42, 58, 38, 0.08)',
  },
  rowKickerWrap: {
    width: 40,
  },
  footer: {
    marginTop: spacing.xl,
    alignItems: 'center',
    paddingVertical: spacing.sm,
  },
  // Case-faithful: the OTA id is a hex hash, not a kicker.
  footerText: {
    textTransform: 'none',
  },
});
