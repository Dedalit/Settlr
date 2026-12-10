import { QueryClientProvider } from '@tanstack/react-query';
import { Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { KeyboardProvider } from 'react-native-keyboard-controller';

import { useUpdateRequired } from '@/features/app-update/update-required';
import { AuthProvider, useAuth } from '@/features/auth/auth-provider';
import { queryClient, startQueryManagers } from '@/features/query/query-client';
import { useNavigationTheme, useTheme } from '@/theme';
import type { StackScreenOptions } from '@/theme/navigation';

void SplashScreen.preventAutoHideAsync();
startQueryManagers();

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
  const navigationTheme = useNavigationTheme();
  const { colors } = useTheme();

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
        </Stack.Protected>
      </Stack>
      <StatusBar style="auto" />
    </ThemeProvider>
  );
}
