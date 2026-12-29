import { useMutation } from '@tanstack/react-query';
import { ask, Refused } from '@vyoh/server/page';
import { Button } from '@vyoh/ui/button';
import { Dialog } from '@vyoh/ui/dialog';
import { Messages, tell } from '@vyoh/ui/message';
import type { ReactNode } from 'react';
import { freedSchema } from '../contract/removed.ts';
import { fileSize } from './format.ts';
import { CHANGES, textOf, useStale } from './removal.ts';

type Props = {
  /** What a `DELETE` removes. */
  address: `/api/${string}`;
  /** In the message once it is gone. */
  name: string;
  onClose: () => void;
  onDone: (text: string) => void;
  /** What goes, and that it does not come back. */
  children: ReactNode;
};

/** Asks before something goes that nothing brings back. */
export function ForGood({ address, name, onClose, onDone, children }: Props) {
  const remove = useMutation({
    mutationFn: () => ask(address, freedSchema, { method: 'DELETE' }),
    meta: { changes: CHANGES },
    onError: useStale(),
  });
  const go = async () => {
    try {
      const { freed } = await remove.mutateAsync();
      onDone(`Removed ${name} for good, which gave ${fileSize(freed)} of room.`);
    } catch (error) {
      // It went before, such as when only the answer got lost.
      if (error instanceof Refused && error.status === 404) onDone(textOf(error));
      else tell(textOf(error));
    }
  };
  return (
    <Dialog title="Remove for good?" open onClose={onClose}>
      <p className="break-words">{children}</p>
      <div className="ui-dialog-buttons">
        <Button variant="outline" onClick={onClose}>
          Keep it
        </Button>
        <Button variant="danger" busy={remove.isPending} onClick={go}>
          Remove for good
        </Button>
      </div>
      <Messages close="Close" />
    </Dialog>
  );
}
