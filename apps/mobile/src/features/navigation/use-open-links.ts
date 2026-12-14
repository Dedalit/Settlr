import { useNavigation, useNavigationContainerRef, useRouter } from 'expo-router';
import { useEffect, useSyncExternalStore } from 'react';

import { isShowing, targetHref } from './links';
import { getPendingLink, subscribePendingLink, takePendingLink } from './pending-link';

/**
 * Opens tapped notifications and links. Used in the tabs' layout, which only exists while you're
 * signed in: a link that arrives earlier waits until then.
 */
export function useOpenLinks(): void {
  const router = useRouter();
  // The tabs as a screen of the root stack: not focused while a sheet is open over them.
  const navigation = useNavigation();
  const container = useNavigationContainerRef();
  const pending = useSyncExternalStore(subscribePendingLink, getPendingLink);

  useEffect(() => {
    const target = pending ? takePendingLink() : null;
    if (!target) return;
    if (container.isReady() && isShowing(container.getRootState(), target)) return;
    if (!navigation.isFocused()) router.dismissAll();
    // First the tab's own screen, without whatever was open on top of it, so that Back leads there.
    router.dismissTo(targetHref({ tab: target.tab, id: null }));
    if (target.id !== null) router.push(targetHref(target), { withAnchor: true });
  }, [pending, container, navigation, router]);
}
