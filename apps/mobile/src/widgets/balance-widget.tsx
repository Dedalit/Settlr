import { Divider, HStack, Image, Link, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import {
  accessibilityElement,
  accessibilityHidden,
  accessibilityLabel,
  containerBackground,
  dynamicTypeSize,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  minimumScaleFactor,
  monospacedDigit,
  privacySensitive,
} from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';
import { PlatformColor } from 'react-native';

// Types only: the widget can't use anything declared outside its function (see below).
import type { BalanceWidgetProps, WidgetPerson } from '@/features/widget/model';

// This function is turned into a string that runs inside the widget, away from the app. It can only
// use its arguments, what it declares itself, and Expo UI components and modifiers. What it shows is
// worded and formatted in src/features/widget/model.ts.
const BalanceWidget = (props: BalanceWidgetProps, environment: WidgetEnvironment) => {
  'widget';

  const dark = environment.colorScheme === 'dark';
  const text = PlatformColor('label');
  const faded = PlatformColor('secondaryLabel');
  // Tinted and clear widgets are drawn in one colour picked by the system: use plain text there.
  const accent = environment.widgetRenderingMode === 'fullColor' ? (dark ? '#818cf8' : '#6366f1') : text;

  const root = [
    // Fills the widget, starting at the top left.
    frame({ maxWidth: Infinity, maxHeight: Infinity, alignment: 'topLeading' }),
    // Larger text than this doesn't fit a widget.
    dynamicTypeSize({ max: 'xxLarge' }),
    containerBackground(PlatformColor('systemBackground'), 'widget'),
  ];
  const heading = [font({ textStyle: 'headline' }), foregroundStyle(accent), lineLimit(1), minimumScaleFactor(0.7)];

  if (props.kind === 'message') {
    return (
      <VStack alignment="leading" spacing={4} modifiers={[...root, accessibilityElement('combine')]}>
        <Text modifiers={heading}>Settlr</Text>
        <Spacer minLength={0} />
        <Text modifiers={[font({ textStyle: 'subheadline' }), foregroundStyle(text)]}>{props.message}</Text>
      </VStack>
    );
  }

  const small = environment.widgetFamily === 'systemSmall';
  const showPeople = !small && props.people.length > 0;
  const caption = [font({ textStyle: 'caption' }), foregroundStyle(faded), lineLimit(1), minimumScaleFactor(0.6)];

  // iOS hides what is marked private while the device is locked. It must be the last modifier, and
  // nothing around it may combine its text into another VoiceOver label: that label isn't hidden.
  const balance = (
    <VStack
      alignment="leading"
      spacing={2}
      modifiers={[frame({ maxWidth: Infinity, maxHeight: Infinity, alignment: 'topLeading' })]}
    >
      <VStack
        alignment="leading"
        spacing={2}
        modifiers={[
          frame({ maxWidth: Infinity, alignment: 'leading' }),
          accessibilityElement('ignore'),
          accessibilityLabel(props.spoken),
          privacySensitive(),
        ]}
      >
        <Text modifiers={heading}>{props.title}</Text>
        {props.amount ? (
          <Text
            modifiers={[
              font({ textStyle: 'title', weight: 'bold' }),
              foregroundStyle(props.outdated ? faded : text),
              monospacedDigit(),
              // Amounts get smaller instead of being cut off.
              lineLimit(1),
              minimumScaleFactor(0.3),
            ]}
          >
            {props.amount}
          </Text>
        ) : (
          <Text modifiers={[font({ textStyle: 'subheadline' }), foregroundStyle(props.outdated ? faded : text)]}>
            {props.detail ?? ''}
          </Text>
        )}
      </VStack>
      <Spacer minLength={0} />
      {props.outdated ? (
        <HStack spacing={4}>
          <Image
            systemName="exclamationmark.triangle.fill"
            modifiers={[font({ textStyle: 'caption2' }), foregroundStyle(faded), accessibilityHidden()]}
          />
          <Text modifiers={caption}>Open Settlr to update</Text>
        </HStack>
      ) : null}
      <Text modifiers={caption}>
        Updated <Text date={new Date(props.updatedAt)} dateStyle="relative" /> ago
      </Text>
    </VStack>
  );

  if (!showPeople) return <VStack modifiers={root}>{balance}</VStack>;

  const personRow = (person: WidgetPerson) => (
    <VStack alignment="leading" spacing={0} modifiers={[frame({ maxWidth: Infinity, alignment: 'leading' })]}>
      <Text modifiers={[font({ textStyle: 'subheadline', weight: 'semibold' }), foregroundStyle(text), lineLimit(1)]}>
        {person.name}
      </Text>
      <Text modifiers={[...caption, monospacedDigit()]}>{person.detail}</Text>
    </VStack>
  );
  const personModifiers = [accessibilityElement('combine'), privacySensitive()];

  return (
    <HStack spacing={14} modifiers={root}>
      {balance}
      <Divider />
      <VStack
        alignment="leading"
        spacing={8}
        modifiers={[frame({ maxWidth: Infinity, maxHeight: Infinity, alignment: 'topLeading' })]}
      >
        {props.people.map((person, index) =>
          person.url ? (
            <Link key={index} destination={person.url} modifiers={personModifiers}>
              {personRow(person)}
            </Link>
          ) : (
            <VStack key={index} modifiers={personModifiers}>
              {personRow(person)}
            </VStack>
          ),
        )}
      </VStack>
    </HStack>
  );
};

// The name must match the one in app.config.ts. The last argument is shown until the app has run.
export default createWidget<BalanceWidgetProps>('BalanceWidget', BalanceWidget, {
  kind: 'message',
  message: 'Open Settlr to see your balances',
});
