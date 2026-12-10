import * as Application from 'expo-application';
import Constants from 'expo-constants';
import { Platform } from 'react-native';

/** The version the user sees in the store, e.g. "1.0.0". Sent to the API on every request. */
export const appVersion: string =
  Application.nativeApplicationVersion ?? Constants.expoConfig?.version ?? '0.0.0';

export const appPlatform: 'ios' | 'android' | 'web' =
  Platform.OS === 'ios' || Platform.OS === 'android' ? Platform.OS : 'web';

/** Store pages for the "Update required" screen. Filled in once the store listings exist. */
export const storeUrl: string | null = null;
