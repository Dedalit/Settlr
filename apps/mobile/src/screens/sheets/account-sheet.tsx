import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { Button } from '@/components/button';
import { FormScreen } from '@/components/screen';
import { ListRow, Section } from '@/components/section';
import { SheetHeader } from '@/components/sheet-header';
import { Text } from '@/components/text';
import { useAuth } from '@/features/auth/auth-provider';
import { spacing } from '@/theme';

// Placeholder: name, email, password, delete account and privacy policy come in Milestone 3.
export function AccountSheet() {
  const { session, signOut } = useAuth();
  const [signingOut, setSigningOut] = useState(false);
  const metadata = session?.user.user_metadata as { full_name?: string } | undefined;
  const email = session?.user.email ?? '';
  const name = metadata?.full_name || email;

  function confirmSignOut() {
    Alert.alert('Sign out?', 'You can sign in again at any time.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: async () => {
          setSigningOut(true);
          await signOut();
        },
      },
    ]);
  }

  return (
    <FormScreen plain testID="account-sheet">
      <SheetHeader title="Account" closeTitle="Done" />
      <View style={styles.profile}>
        <Avatar name={name || 'Account'} size={72} />
        <Text variant="title2" align="center">
          {name}
        </Text>
      </View>
      <Section title="Signed in as">
        <ListRow title={email} />
      </Section>
      <Button title="Sign out" variant="destructive" onPress={confirmSignOut} loading={signingOut} block />
    </FormScreen>
  );
}

const styles = StyleSheet.create({
  profile: { alignItems: 'center', gap: spacing.sm },
});
