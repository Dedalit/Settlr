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
      'android.permission.READ_MEDIA_AUDIO',
      'android.permission.READ_MEDIA_VISUAL_USER_SELECTED',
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
    // No Face ID text: the session key is stored without asking for Face ID.
    ['expo-secure-store', { faceIDPermission: false }],
    'expo-localization',
    'expo-image',
    'expo-status-bar',
    [
      'expo-notifications',
      {
        // Android only: the icon is drawn as a white silhouette, tinted with the brand colour.
        icon: './assets/images/android-icon-monochrome.png',
        color: '#6366f1',
      },
    ],
    [
      'expo-image-picker',
      {
        // Also the text for the document scanner, which uses the same camera permission.
        cameraPermission:
          'Settlr uses the camera to photograph receipts, so it can fill in the expense for you.',
        // The system photo picker needs no permission, and Settlr never records audio.
        photosPermission: false,
        microphonePermission: false,
      },
    ],
    [
      'expo-widgets',
      {
        bundleIdentifier: 'com.dedalit.settlr.ExpoWidgetsTarget',
        groupIdentifier: 'group.com.dedalit.settlr',
        // iOS only until Expo SDK 59 (docs/mobile-plan.md).
        enableAndroid: false,
        widgets: [
          {
            // Must match the name in src/widgets/balance-widget.tsx.
            name: 'BalanceWidget',
            displayName: 'Balance',
            description: 'See what you owe and what you’re owed.',
            ios: {
              supportedFamilies: ['systemSmall', 'systemMedium'],
              initialLayout: './src/widgets/balance-widget.tsx',
            },
          },
        ],
      },
    ],
  ],
  experiments: {
    typedRoutes: true,
    reactCompiler: true,
  },
});
