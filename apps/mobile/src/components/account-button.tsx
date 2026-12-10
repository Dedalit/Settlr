import { useRouter } from 'expo-router';
import { Pressable } from 'react-native';

import { useMe } from '@/features/account/use-me';
import { useAuth } from '@/features/auth/auth-provider';
import { sizes } from '@/theme';

import { Avatar } from './avatar';

/**
 * The signed-in user's avatar in the Home header; opens Account. The name comes from the Settlr
 * profile (GET /api/account), not the sign-in token, so a new name shows right away.
 */
export function AccountButton() {
  const router = useRouter();
  const { session } = useAuth();
  const me = useMe();
  const name = me.data?.full_name?.trim() || session?.user.email || 'Account';

  return (
    <Pressable
      onPress={() => router.push('/account')}
      accessibilityRole="button"
      accessibilityLabel="Account"
      accessibilityHint={me.data?.full_name ? `Signed in as ${me.data.full_name}` : undefined}
      hitSlop={8}
      style={{ minWidth: sizes.minTouch, minHeight: sizes.minTouch, alignItems: 'center', justifyContent: 'center' }}
      testID="account-button"
    >
      <Avatar name={name} imageUrl={me.data?.avatar_url} size={32} />
    </Pressable>
  );
}
