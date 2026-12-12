import { useNavigation, useNavigationContainerRef, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { AppState, Keyboard } from 'react-native';

import { createAskTimer, subscribeSuggestion } from './ask';
import { canAsk } from './ask-history';

/**
 * Shows "Turn on notifications?" after something worth being told about (suggestNotifications),
 * once that is finished: not while a sheet is open or closing, the keyboard is up, or you're on
 * your way to another screen. Used in the tabs' layout.
 */
export function useAskForNotifications(): void {
  const router = useRouter();
  // The tabs as a screen of the root stack: not focused while a sheet is open over them.
  const navigation = useNavigation();
  const container = useNavigationContainerRef();

  useEffect(() => {
    const timer = createAskTimer({
      calm: () => navigation.isFocused() && AppState.currentState === 'active' && !Keyboard.isVisible(),
      canAsk,
      ask: () => router.push('/turn-on-notifications'),
    });
    const unsubscribe = [
      subscribeSuggestion(timer.changed),
      container.addListener('state', timer.changed),
      navigation.addListener('focus', timer.changed),
    ];
    const keyboard = Keyboard.addListener('keyboardDidHide', timer.changed);
    const appState = AppState.addEventListener('change', (state) => {
      // Coming back to the app later isn't the moment anymore.
      if (state === 'background') timer.cancel();
    });
    return () => {
      for (const stop of unsubscribe) stop();
      keyboard.remove();
      appState.remove();
      timer.cancel();
    };
  }, [container, navigation, router]);
}
