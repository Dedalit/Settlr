import { Stack } from 'expo-router';

import { useAuth } from '@/features/auth/auth-provider';
import { useStackScreenOptions } from '@/theme/navigation';

export default function AuthLayout() {
  const { session, recoveryPending } = useAuth();
  const screenOptions = useStackScreenOptions();

  return (
    <Stack screenOptions={screenOptions}>
      <Stack.Protected guard={!session}>
        <Stack.Screen name="sign-in" options={{ title: 'Settlr' }} />
        <Stack.Screen name="sign-up" options={{ title: 'Create account' }} />
        <Stack.Screen name="verify-email" options={{ title: 'Confirm email' }} />
        <Stack.Screen name="forgot-password" options={{ title: 'Reset password' }} />
        <Stack.Screen name="reset-code" options={{ title: 'Enter code' }} />
      </Stack.Protected>

      {/* After a password-reset code: signed in, but the app stays closed until a new password is set. */}
      <Stack.Protected guard={!!session && recoveryPending}>
        <Stack.Screen
          name="new-password"
          options={{ title: 'New password', headerBackVisible: false, gestureEnabled: false }}
        />
      </Stack.Protected>
    </Stack>
  );
}
