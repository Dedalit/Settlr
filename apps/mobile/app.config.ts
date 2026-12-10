import type { ConfigContext, ExpoConfig } from 'expo/config';

// Public configuration only. Secrets never go here or in EXPO_PUBLIC_* variables:
// everything in this file and in those variables ends up inside the app binary.
export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'Settlr',
  slug: 'settlr',
  scheme: 'settlr',
  version: '1.0.0',
  // iPad and resizable windows need every orientation; layouts follow the window width.
  orientation: 'default',
  icon: './assets/images/icon.png',
  userInterfaceStyle: 'automatic',
  ios: {
    bundleIdentifier: 'com.dedalit.settlr',
    supportsTablet: true,
    // Built-in since SDK 56 (expo-build-properties' ios.deploymentTarget is deprecated).
    deploymentTarget: '26.0',
    config: {
      // Sets ITSAppUsesNonExemptEncryption = false (only standard HTTPS/OS encryption).
      usesNonExemptEncryption: false,
    },
  },
  android: {
    package: 'com.dedalit.settlr',
    adaptiveIcon: {
      backgroundColor: '#E6F4FE',
      foregroundImage: './assets/images/android-icon-foreground.png',
      backgroundImage: './assets/images/android-icon-background.png',
      monochromeImage: './assets/images/android-icon-monochrome.png',
    },
    predictiveBackGestureEnabled: false,
    // Receipts are picked with the system photo picker / document scanner, which need no
    // media permissions, and the app never records audio.
    blockedPermissions: [
      'android.permission.READ_MEDIA_IMAGES',
      'android.permission.READ_MEDIA_VIDEO',
      'android.permission.RECORD_AUDIO',
    ],
  },
  plugins: [
    'expo-router',
    [
      'expo-splash-screen',
      {
        image: './assets/images/splash-icon.png',
        imageWidth: 76,
        backgroundColor: '#ffffff',
        dark: { backgroundColor: '#000000' },
      },
    ],
    'expo-secure-store',
    'expo-localization',
    'expo-image',
    'expo-status-bar',
  ],
  experiments: {
    typedRoutes: true,
    reactCompiler: true,
  },
});
