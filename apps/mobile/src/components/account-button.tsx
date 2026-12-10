import { useRouter } from 'expo-router';
import { Pressable } from 'react-native';

import { useAuth } from '@/features/auth/auth-provider';
import { sizes } from '@/theme';

import { Avatar } from './avatar';

/** The signed-in user's avatar in the Home header; opens Account. */
export function AccountButton() {
  const router = useRouter();
  const { session } = useAuth();
  const metadata = session?.user.user_metadata as { full_name?: string; avatar_url?: string } | undefined;
  const name = metadata?.full_name || session?.user.email || 'Account';

  return (
    <Pressable
      onPress={() => router.push('/account')}
      accessibilityRole="button"
      accessibilityLabel="Account"
      hitSlop={8}
      style={{ minWidth: sizes.minTouch, minHeight: sizes.minTouch, alignItems: 'center', justifyContent: 'center' }}
    >
      <Avatar name={name} imageUrl={metadata?.avatar_url} size={32} />
    </Pressable>
  );
}
