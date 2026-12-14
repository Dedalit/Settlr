import { FormScreen } from '@/components/screen';
import { SheetHeader } from '@/components/sheet-header';
import { EmptyState } from '@/components/states';

/** Temporary content for sheets that are built in later milestones. */
export function PlaceholderSheet({ title, message }: { title: string; message: string }) {
  return (
    <FormScreen plain>
      <SheetHeader title={title} closeTitle="Cancel" />
      <EmptyState title="Coming soon" message={message} />
    </FormScreen>
  );
}
