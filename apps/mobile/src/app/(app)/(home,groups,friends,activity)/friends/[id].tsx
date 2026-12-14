import { useLocalSearchParams } from 'expo-router';

import { FriendDetailScreen } from '@/screens/friend-detail-screen';
import { parseId } from '@/features/navigation/params';

export default function FriendRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <FriendDetailScreen friendId={parseId(id)} />;
}
