import { Text, VStack } from '@expo/ui/swift-ui';
import { containerBackground } from '@expo/ui/swift-ui/modifiers';
import { createWidget } from 'expo-widgets';
import { PlatformColor } from 'react-native';

// Placeholder. The function is turned into a string that runs inside the widget, so it can't use
// anything declared outside it, except Expo UI components and modifiers.
const BalanceWidget = () => {
  'widget';
  return (
    <VStack modifiers={[containerBackground(PlatformColor('systemBackground'), 'widget')]}>
      <Text>Settlr</Text>
    </VStack>
  );
};

// The name must match the one in app.config.ts.
export default createWidget('BalanceWidget', BalanceWidget);
