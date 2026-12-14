import { QueryClientProvider } from '@tanstack/react-query';
import { Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Platform, useWindowDimensions } from 'react-native';
import { KeyboardProvider } from 'react-native-keyboard-controller';

import { useUpdateRequired } from '@/features/app-update/update-required';
import { AuthProvider, useAuth } from '@/features/auth/auth-provider';
import { startNotifications } from '@/features/notifications/start';
import { queryClient, startQueryManagers } from '@/features/query/query-client';
import { forgetReceiptConsent } from '@/features/receipts/forget-consent';
import { useBalanceWidget } from '@/features/widget/use-balance-widget';
import { useNavigationTheme, useTheme } from '@/theme';
import type { StackScreenOptions } from '@/theme/navigation';

void SplashScreen.preventAutoHideAsync();
startQueryManagers();
startNotifications();
void forgetReceiptConsent();

export default function RootLayout() {
  return (
    <KeyboardProvider>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <RootNavigator />
        </AuthProvider>
      </QueryClientProvider>
    </KeyboardProvider>
  );
}

function RootNavigator() {
  const { status, recoveryPending } = useAuth();
  const updateRequired = useUpdateRequired();
  useBalanceWidget();
  const navigationTheme = useNavigationTheme();
  const { colors } = useTheme();
  const { fontScale, height } = useWindowDimensions();

  useEffect(() => {
    if (status !== 'loading') SplashScreen.hide();
  }, [status]);

  // Keep the splash screen up until the stored session has been read.
  if (status === 'loading') return null;

  const signedIn = status === 'signedIn';
  const sheet: StackScreenOptions = {
    presentation: 'formSheet',
    sheetAllowedDetents: [1],
    sheetGrabberVisible: true,
    headerShown: false,
    contentStyle: { backgroundColor: colors.background },
  };
  // Long forms: a page sheet on iOS is the same full-height card on iPhone but much larger than a
  // form sheet on iPad, so the whole form fits. Android keeps its bottom sheet.
  const longSheet: StackScreenOptions = Platform.OS === 'ios' ? { ...sheet, presentation: 'pageSheet' } : sheet;

  // A few lines of text: as much of the screen as they need, all of it for large text.
  const shortHeight = (530 * fontScale) / height;
  const shortSheet: StackScreenOptions = { ...sheet, sheetAllowedDetents: shortHeight < 1 ? [shortHeight, 1] : [1] };

  return (
    <ThemeProvider value={navigationTheme}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Protected guard={updateRequired}>
          <Stack.Screen name="update-required" />
        </Stack.Protected>

        <Stack.Protected guard={!updateRequired && (!signedIn || recoveryPending)}>
          <Stack.Screen name="(auth)" />
        </Stack.Protected>

        <Stack.Protected guard={!updateRequired && signedIn && !recoveryPending}>
          <Stack.Screen name="(app)" />
          <Stack.Screen name="add-expense" options={longSheet} />
          <Stack.Screen name="settle-up" options={sheet} />
          <Stack.Screen name="create-group" options={sheet} />
          <Stack.Screen name="rename-group" options={sheet} />
          <Stack.Screen name="invite" options={sheet} />
          <Stack.Screen name="add-friend" options={sheet} />
          <Stack.Screen name="account" options={sheet} />
          <Stack.Screen name="turn-on-notifications" options={shortSheet} />
        </Stack.Protected>
      </Stack>
      <StatusBar style="auto" />
    </ThemeProvider>
  );
}
