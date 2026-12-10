import { useLocalSearchParams } from 'expo-router';

import { parseId } from '@/features/navigation/params';
import { SettleUpSheet } from '@/screens/sheets/settle-up-sheet';

/** /settle-up: from a group (?groupId=), a friend (?friendId=) or the "+" menu (choose a friend first). */
export default function SettleUpRoute() {
  const { friendId, groupId } = useLocalSearchParams<{ friendId?: string; groupId?: string }>();
  return <SettleUpSheet friendId={parseId(friendId)} groupId={parseId(groupId)} />;
}
