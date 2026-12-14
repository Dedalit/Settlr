import { useLocalSearchParams } from 'expo-router';

import { parseId } from '@/features/navigation/params';
import { RenameGroupSheet } from '@/screens/sheets/rename-group-sheet';

/** /rename-group?id=&name= (opened from a group). */
export default function RenameGroupRoute() {
  const { id, name } = useLocalSearchParams<{ id?: string; name?: string }>();
  return <RenameGroupSheet groupId={parseId(id)} currentName={typeof name === 'string' ? name : ''} />;
}
