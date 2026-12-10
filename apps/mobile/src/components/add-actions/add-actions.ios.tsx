import { Stack, useRouter } from 'expo-router';

import { ADD_ACTIONS, type AddAction, type AddActionsProps } from './actions';

/** iOS: a "+" button in the navigation bar that opens a native menu. */
export function AddActions({ extraActions = [] }: AddActionsProps) {
  const router = useRouter();
  const item = (action: AddAction) => (
    <Stack.Toolbar.MenuAction key={action.id} icon={action.iosIcon} onPress={() => router.push(action.href)}>
      {action.title}
    </Stack.Toolbar.MenuAction>
  );
  return (
    <Stack.Toolbar placement="right">
      <Stack.Toolbar.Menu icon="plus" accessibilityLabel="Add" accessibilityHint="Add an expense, scan a receipt or settle up">
        {ADD_ACTIONS.map(item)}
        {extraActions.length > 0 ? (
          <Stack.Toolbar.Menu inline title="">
            {extraActions.map(item)}
          </Stack.Toolbar.Menu>
        ) : null}
      </Stack.Toolbar.Menu>
    </Stack.Toolbar>
  );
}
