import { Linking } from 'react-native';

import { Screen } from '@/components/screen';
import { EmptyState } from '@/components/states';
import { storeUrl } from '@/features/config/app-info';

/** Shown instead of the whole app when the API says this version is no longer supported (426). */
export function UpdateRequiredScreen() {
  const store = process.env.EXPO_OS === 'ios' ? 'the App Store' : 'Google Play';
  return (
    <Screen plain contentStyle={{ flexGrow: 1, justifyContent: 'center' }} testID="update-required-screen">
      <EmptyState
        icon={{ ios: 'arrow.down.app', android: 'system_update' }}
        title="Update required"
        message={`This version of Settlr is no longer supported. Update the app from ${store} to keep using it.`}
        actionTitle={storeUrl ? 'Update Settlr' : undefined}
        onAction={storeUrl ? () => void Linking.openURL(storeUrl!) : undefined}
      />
    </Screen>
  );
}
