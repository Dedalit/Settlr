import NativeSegmentedControl from '@expo/ui/community/segmented-control';
import type { StyleProp, ViewStyle } from 'react-native';

export interface SegmentedControlProps {
  segments: readonly string[];
  selectedIndex: number;
  onChange: (index: number) => void;
  style?: StyleProp<ViewStyle>;
  /** What the choice is about, e.g. "Group type". */
  accessibilityLabel?: string;
  testID?: string;
}

/** Native segmented control (SwiftUI segmented Picker on iOS, Material segmented buttons on Android). */
export function SegmentedControl({
  segments,
  selectedIndex,
  onChange,
  style,
  accessibilityLabel,
  testID,
}: SegmentedControlProps) {
  return (
    <NativeSegmentedControl
      values={[...segments]}
      selectedIndex={selectedIndex}
      onChange={(event) => onChange(event.nativeEvent.selectedSegmentIndex)}
      style={[{ alignSelf: 'stretch' }, style]}
      accessibilityLabel={accessibilityLabel}
      testID={testID}
    />
  );
}
