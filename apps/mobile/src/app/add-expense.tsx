import { useLocalSearchParams } from 'expo-router';

import { parseId } from '@/features/navigation/params';
import { AddExpenseSheet } from '@/screens/sheets/add-expense-sheet';

/** /add-expense: from the "+" menu (choose a group first) or from a group (?groupId=). */
export default function AddExpenseRoute() {
  const { source, groupId } = useLocalSearchParams<{ source?: string; groupId?: string }>();
  return <AddExpenseSheet source={source} groupId={parseId(groupId)} />;
}
