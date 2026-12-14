import { useLocalSearchParams } from 'expo-router';

import { GroupDetailScreen } from '@/screens/group-detail-screen';
import { parseId } from '@/features/navigation/params';

export default function GroupRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <GroupDetailScreen groupId={parseId(id)} />;
}
