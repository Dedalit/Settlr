import { MenuView } from '@expo/ui/community/menu';
import type { ReactNode } from 'react';
import { useColorScheme, type ImageSourcePropType, type StyleProp, type ViewStyle } from 'react-native';

import type { SFSymbolName } from './icon';

export interface MenuItem {
  id: string;
  title: string;
  /** SF Symbol shown on iOS. */
  iosIcon?: SFSymbolName;
  /** Image (e.g. a Material Symbol from @expo/material-symbols) shown on Android. */
  androidIcon?: ImageSourcePropType;
  destructive?: boolean;
  disabled?: boolean;
  /**
   * For choices: true marks the current choice (a checkmark on iOS, a highlighted item on
   * Android). Leave undefined for plain actions.
   */
  selected?: boolean;
}

export interface MenuProps {
  items: MenuItem[];
  onSelect: (id: string) => void;
  /** The trigger. Tapping it opens the menu (SwiftUI Menu on iOS, Material dropdown on Android). */
  children: ReactNode;
  title?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  /**
   * Opens on a long press instead of a tap: a context menu on iOS (taps still reach the trigger).
   * On Android a long press only reaches the menu when the trigger doesn't handle touches itself.
   */
  openOnLongPress?: boolean;
}

/** Native popup menu (via @expo/ui). */
export function Menu({ items, onSelect, children, title, style, testID, openOnLongPress }: MenuProps) {
  const colorScheme = useColorScheme();
  return (
    <MenuView
      title={title}
      style={style}
      testID={testID}
      shouldOpenOnLongPress={openOnLongPress}
      colorScheme={colorScheme ?? undefined}
      actions={items.map((item) => ({
        id: item.id,
        title: item.title,
        image: process.env.EXPO_OS === 'ios' ? item.iosIcon : item.androidIcon,
        state: item.selected === undefined ? undefined : item.selected ? 'on' : 'off',
        attributes: { destructive: item.destructive, disabled: item.disabled },
      }))}
      onPressAction={(event) => onSelect(event.nativeEvent.event)}
    >
      {children}
    </MenuView>
  );
}
