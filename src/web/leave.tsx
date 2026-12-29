import { Button } from '@vyoh/ui/button';
import { Dialog } from '@vyoh/ui/dialog';
import { Messages } from '@vyoh/ui/message';

type Props = { open: boolean; stay: () => void; leave: () => void };

/** Asks before something that someone typed is lost. */
export function Leave({ open, stay, leave }: Props) {
  return (
    <Dialog title="Throw away what you typed?" open={open} onClose={stay}>
      <div className="ui-dialog-buttons">
        <Button variant="outline" onClick={stay}>
          Keep it
        </Button>
        <Button variant="danger" onClick={leave}>
          Throw it away
        </Button>
      </div>
      <Messages close="Close" />
    </Dialog>
  );
}
