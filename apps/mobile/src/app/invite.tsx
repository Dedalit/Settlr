import { useLocalSearchParams } from 'expo-router';

import { parseId } from '@/features/navigation/params';
import { InviteSheet } from '@/screens/sheets/invite-sheet';

/** /invite?groupId= (opened from a group). */
export default function InviteRoute() {
  const { groupId } = useLocalSearchParams<{ groupId?: string }>();
  return <InviteSheet groupId={parseId(groupId)} />;
}
