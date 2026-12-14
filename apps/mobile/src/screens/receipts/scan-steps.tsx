import { type ComponentRef, useEffect, useEffectEvent, useRef, useState } from 'react';
import { AccessibilityInfo, BackHandler, Linking, Platform, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Icon } from '@/components/icon';
import { LoadingState } from '@/components/states';
import { Text } from '@/components/text';
import type { ScanFailure } from '@/features/receipts/failures';
import type { CaptureNotice, ScanSession } from '@/features/receipts/session';
import type { ReceiptScan } from '@/features/receipts/use-receipt-scan';
import { sizes, spacing, useTheme } from '@/theme';

import { NoticeBox } from './notice-box';

const DEVICE = Platform.OS === 'ios' ? (Platform.isPad ? 'iPad' : 'iPhone') : 'device';

export interface ScanStepsProps {
  scan: ReceiptScan;
  /** Leaves scanning: "Cancel" and Android's back button. */
  onExit: () => void;
  /** "Type it instead". */
  onType: () => void;
}

/**
 * Scanning a receipt, inside the add-expense sheet: camera or photo, reading, and what went wrong.
 * It's all one sheet because iOS can't open the scanner while another sheet is still moving.
 */
export function ScanSteps({ scan: { state, session }, onExit, onType }: ScanStepsProps) {
  const reading = state.step === 'reading';

  const goBack = useEffectEvent(() => {
    if (reading) session.cancel();
    else onExit();
  });
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      goBack();
      return true;
    });
    return () => subscription.remove();
  }, []);

  // Screen readers: say when reading starts and when it fails.
  const announcement =
    state.step === 'reading'
      ? 'Reading the receipt'
      : state.step === 'failed'
        ? `${state.failure.title}. ${state.failure.message}`
        : null;
  useEffect(() => {
    if (announcement) AccessibilityInfo.announceForAccessibilityWithOptions(announcement, { queue: true });
  }, [announcement]);

  return (
    <>
      <ScanHeader onCancel={reading ? undefined : onExit} />
      {state.step === 'choose' ? <ChooseStep session={session} notice={state.notice} onType={onType} /> : null}
      {state.step === 'reading' ? <ReadingStep session={session} /> : null}
      {state.step === 'failed' ? <FailedStep session={session} failure={state.failure} onType={onType} /> : null}
    </>
  );
}

/** Screen readers move to the title when scanning starts. */
function ScanHeader({ onCancel }: { onCancel?: () => void }) {
  const titleRef = useRef<ComponentRef<typeof View>>(null);
  useEffect(() => {
    if (titleRef.current) AccessibilityInfo.sendAccessibilityEvent(titleRef.current, 'focus');
  }, []);
  return (
    <View style={styles.header}>
      <View ref={titleRef} accessible accessibilityRole="header" accessibilityLabel="Scan receipt" style={styles.title}>
        <Text variant="title2">Scan receipt</Text>
      </View>
      {onCancel ? <Button title="Cancel" variant="plain" onPress={onCancel} testID="scan-exit" /> : null}
    </View>
  );
}

const NOTICES: Record<CaptureNotice, string> = {
  'camera-denied': "Settlr isn't allowed to use the camera. Allow it in Settings, or choose a photo.",
  'no-scanner': "The camera scanner isn't available. Choose a photo instead.",
  'no-photos': "Your photos couldn't be opened. Try again, or type the expense instead.",
};

function ChooseStep({
  session,
  notice,
  onType,
}: {
  session: ScanSession;
  notice: CaptureNotice | null;
  onType: () => void;
}) {
  const { colors } = useTheme();
  return (
    <>
      <View style={styles.intro}>
        <Icon ios="doc.text.viewfinder" android="document_scanner" size={44} color={colors.tertiaryText} />
        <Text align="center">{"Settlr reads the receipt and fills in the expense. You check it before it's saved."}</Text>
        <Text variant="subheadline" tone="secondary" align="center" testID="scan-privacy">
          {`Your photo stays on this ${DEVICE}.`}
        </Text>
      </View>
      {notice ? (
        <NoticeBox
          tone="warning"
          icon={{ ios: 'exclamationmark.triangle.fill', android: 'warning' }}
          lines={[NOTICES[notice]]}
          testID={`scan-notice-${notice}`}
        >
          {notice === 'camera-denied' ? (
            <Button
              title="Open Settings"
              variant="plain"
              onPress={() => void Linking.openSettings()}
              testID="scan-open-settings"
            />
          ) : null}
        </NoticeBox>
      ) : null}
      <View style={styles.buttons}>
        <Button
          title="Use the camera"
          onPress={() => void session.capture('camera')}
          block
          testID="scan-camera"
        />
        <Button
          title="Choose a photo"
          variant="tinted"
          onPress={() => void session.capture('library')}
          block
          testID="scan-library"
        />
        <Button title="Type it instead" variant="plain" onPress={onType} testID="scan-type" />
      </View>
    </>
  );
}

/** The first time, iOS may still have to prepare its text reader. */
const SLOW_MS = 4000;

function ReadingStep({ session }: { session: ScanSession }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <>
      <LoadingState label="Reading receipt…" />
      {slow ? (
        <Text variant="subheadline" tone="secondary" align="center" accessibilityLiveRegion="polite">
          The first time can take a little longer.
        </Text>
      ) : null}
      <Button
        title="Cancel"
        variant="tinted"
        onPress={session.cancel}
        accessibilityHint="Stops reading the receipt"
        block
        testID="scan-cancel"
      />
    </>
  );
}

function FailedStep({
  session,
  failure,
  onType,
}: {
  session: ScanSession;
  failure: ScanFailure;
  onType: () => void;
}) {
  const { colors } = useTheme();
  return (
    <>
      <View style={styles.intro} accessibilityRole="alert" testID="scan-failed">
        <Icon ios="exclamationmark.triangle" android="error" size={40} color={colors.tertiaryText} />
        <Text variant="title2" align="center" accessibilityRole="header">
          {failure.title}
        </Text>
        <Text tone="secondary" align="center">
          {failure.message}
        </Text>
      </View>
      <View style={styles.buttons}>
        {failure.retry ? <Button title={failure.retry} onPress={session.retry} block testID="scan-retry" /> : null}
        <Button
          title="Type it instead"
          variant={failure.retry ? 'plain' : 'filled'}
          onPress={onType}
          block
          testID="scan-type"
        />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
  // As tall as the button next to it, so it doesn't move when the button goes.
  title: { flex: 1, minWidth: 160, minHeight: sizes.minTouch, justifyContent: 'center' },
  intro: { alignItems: 'center', gap: spacing.md, paddingVertical: spacing.lg, paddingHorizontal: spacing.lg },
  buttons: { gap: spacing.md },
});
