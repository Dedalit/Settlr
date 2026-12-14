import { useLocalSearchParams } from 'expo-router';

import { parseId } from '@/features/navigation/params';
import { AddExpenseSheet } from '@/screens/sheets/add-expense-sheet';

/**
 * /add-expense: from the "+" menu (choose a group or friend first), from a group (?groupId=) or
 * from a friend (?friendId=).
 */
export default function AddExpenseRoute() {
  const { source, groupId, friendId } = useLocalSearchParams<{ source?: string; groupId?: string; friendId?: string }>();
  return <AddExpenseSheet source={source} groupId={parseId(groupId)} friendId={parseId(friendId)} />;
}
