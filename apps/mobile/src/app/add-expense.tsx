import { useLocalSearchParams } from 'expo-router';

import { AddExpenseSheet } from '@/screens/sheets/add-expense-sheet';

export default function AddExpenseRoute() {
  const { source } = useLocalSearchParams<{ source?: string }>();
  return <AddExpenseSheet source={source} />;
}
