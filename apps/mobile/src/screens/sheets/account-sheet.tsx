import * as Application from 'expo-application';
import { useCallback, useState } from 'react';
import { Alert, Linking, StyleSheet, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { Button } from '@/components/button';
import { Icon } from '@/components/icon';
import { FormScreen } from '@/components/screen';
import { ListRow, Section } from '@/components/section';
import { SheetHeader } from '@/components/sheet-header';
import { Text } from '@/components/text';
import { useMe } from '@/features/account/use-me';
import { errorMessage } from '@/features/api/errors';
import { useAuth } from '@/features/auth/auth-provider';
import { appVersion } from '@/features/config/app-info';
import { env } from '@/features/config/env';
import { ChangePasswordPage } from '@/screens/account/change-password-page';
import { DeleteAccountPage } from '@/screens/account/delete-account-page';
import { EditNamePage } from '@/screens/account/edit-name-page';
import { NotificationsSection } from '@/screens/account/notifications-section';
import { ReceiptScanningRow } from '@/screens/receipts/receipt-scanning-row';
import { spacing, useTheme } from '@/theme';

type Page = 'account' | 'name' | 'password' | 'delete';

const PRIVACY_URL = `${env.apiUrl}/privacy`;
const SUPPORT_URL = `${env.apiUrl}/support`;

/** Your account: name, username, email, password, sign out, delete account, links and version. */
export function AccountSheet() {
  const { session } = useAuth();
  const me = useMe();
  const [page, setPage] = useState<Page>('account');
  const back = useCallback(() => setPage('account'), []);
  // The sign-in email is the one to re-check the password with.
  const email = session?.user.email ?? me.data?.email ?? '';

  switch (page) {
    case 'name':
      return <EditNamePage currentName={me.data?.full_name ?? ''} onBack={back} />;
    case 'password':
      return <ChangePasswordPage email={email} onBack={back} />;
    case 'delete':
      return <DeleteAccountPage email={email} onBack={back} />;
    default:
      return <AccountPage email={email} onOpen={setPage} />;
  }
}

function AccountPage({ email, onOpen }: { email: string; onOpen: (page: Page) => void }) {
  const { signOut } = useAuth();
  const me = useMe();
  const { colors } = useTheme();
  const [signingOut, setSigningOut] = useState(false);

  const user = me.data;
  const name = user?.full_name?.trim() || email || 'Your account';
  const username = user?.username ? `@${user.username}` : null;
  const build = Application.nativeBuildVersion;
  const version = build && build !== appVersion ? `${appVersion} (${build})` : appVersion;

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

  function open(url: string) {
    Linking.openURL(url).catch(() => Alert.alert("Couldn't open the page", url));
  }

  const external = <Icon ios="arrow.up.right" android="open_in_new" size={14} color={colors.tertiaryText} />;

  return (
    <FormScreen testID="account-sheet">
      <SheetHeader title="Account" closeTitle="Done" />
      <View style={styles.profile} accessible accessibilityLabel={[name, username].filter(Boolean).join(', ')}>
        <Avatar name={name} imageUrl={user?.avatar_url} size={72} />
        <Text variant="title2" align="center" testID="account-name">
          {name}
        </Text>
        {username ? (
          <Text tone="secondary" align="center">
            {username}
          </Text>
        ) : null}
      </View>

      {me.error && !user ? (
        <View style={styles.notice} accessibilityRole="alert">
          <Text variant="footnote" tone="secondary" align="center">
            {`Couldn't load your profile: ${errorMessage(me.error)}`}
          </Text>
          <Button title="Try again" variant="plain" onPress={() => void me.refetch()} loading={me.isFetching} />
        </View>
      ) : null}

      <Section title="Profile">
        <ListRow
          title="Name"
          value={user ? (user.full_name ?? 'Not set') : '…'}
          onPress={() => onOpen('name')}
          disabled={!user}
          accessibilityHint="Change your name"
          testID="account-edit-name"
        />
        <ListRow title="Username" value={username ?? (user ? 'Not set' : '…')} testID="account-username" />
        <ListRow title="Email" value={email} testID="account-email" />
      </Section>

      <NotificationsSection />

      <Section title="Security">
        <ListRow title="Change password" onPress={() => onOpen('password')} testID="account-change-password" />
      </Section>

      <Section title="Privacy" footer="Receipt photos are read by Anthropic's AI. Settlr asks before the first one.">
        <ReceiptScanningRow />
      </Section>

      <Section title="About">
        <ListRow
          title="Privacy policy"
          trailing={external}
          chevron={false}
          onPress={() => open(PRIVACY_URL)}
          accessibilityHint="Opens the website"
          testID="account-privacy"
        />
        <ListRow
          title="Support"
          trailing={external}
          chevron={false}
          onPress={() => open(SUPPORT_URL)}
          accessibilityHint="Opens the website"
          testID="account-support"
        />
        <ListRow title="Version" value={version} testID="account-version" />
      </Section>

      <Button
        title="Sign out"
        variant="destructive"
        onPress={confirmSignOut}
        loading={signingOut}
        block
        testID="account-sign-out"
      />

      <Section footer="Removes your profile and your friends. Shared expenses stay for the others.">
        <ListRow
          title="Delete account"
          destructive
          onPress={() => onOpen('delete')}
          accessibilityHint="Explains what happens before anything is deleted"
          testID="account-delete"
        />
      </Section>
    </FormScreen>
  );
}

const styles = StyleSheet.create({
  profile: { alignItems: 'center', gap: spacing.xs },
  notice: { alignItems: 'center', gap: spacing.xs },
});
