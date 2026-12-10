import { Stack, useRouter } from 'expo-router';

import { ADD_ACTIONS } from './actions';

/** iOS: a "+" button in the navigation bar that opens a native menu. */
export function AddActions() {
  const router = useRouter();
  return (
    <Stack.Toolbar placement="right">
      <Stack.Toolbar.Menu icon="plus" accessibilityLabel="Add" accessibilityHint="Add an expense, scan a receipt or settle up">
        {ADD_ACTIONS.map((action) => (
          <Stack.Toolbar.MenuAction key={action.id} icon={action.iosIcon} onPress={() => router.push(action.href)}>
            {action.title}
          </Stack.Toolbar.MenuAction>
        ))}
      </Stack.Toolbar.Menu>
    </Stack.Toolbar>
  );
}
