import { Button } from '@vyoh/ui/button';
import { Dialog } from '@vyoh/ui/dialog';
import type { Form } from '@vyoh/ui/form';
import { Messages } from '@vyoh/ui/message';
import { type ReactNode, useState } from 'react';
import { Leave } from './leave.tsx';

type Props = {
  title: string;
  form: Pick<Form<string>, 'props' | 'refusal' | 'isSending' | 'isDirty'>;
  /** On the button that sends it. */
  send: string;
  onClose: () => void;
  /** On the left of the other buttons. */
  aside?: ReactNode;
  children: ReactNode;
};

/** A form above the page, which asks before it throws away what was typed. */
export function FormDialog({ title, form, send, onClose, aside, children }: Props) {
  const [isAsking, setAsking] = useState(false);
  const close = () => (form.isDirty() ? setAsking(true) : onClose());
  return (
    <>
      <Leave open={isAsking} stay={() => setAsking(false)} leave={onClose} />
      <Dialog
        title={title}
        open
        onClose={onClose}
        onCancel={(event) => {
          event.preventDefault();
          close();
        }}
      >
        <form {...form.props} className="flex flex-col gap-4">
          {children}
          {form.refusal && (
            <p role="alert" className="ui-error whitespace-pre-line">
              {form.refusal}
            </p>
          )}
          <div className="ui-dialog-buttons">
            {aside}
            <Button variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" busy={form.isSending}>
              {send}
            </Button>
          </div>
        </form>
        <Messages close="Close" />
      </Dialog>
    </>
  );
}
