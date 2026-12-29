import { useMutation } from '@tanstack/react-query';
import { ask } from '@vyoh/server/page';
import { Button } from '@vyoh/ui/button';
import { Dialog } from '@vyoh/ui/dialog';
import { Field } from '@vyoh/ui/field';
import { useForm } from '@vyoh/ui/form';
import { Messages } from '@vyoh/ui/message';
import { useState } from 'react';
import type * as z from 'zod/mini';
import { type Folder, folderNameSchema, folderSchema } from '../contract/folders.ts';
import { FORM_TEXTS } from './form-texts.ts';

type Name = z.infer<typeof folderNameSchema>;
type Props = { onClose: () => void; onDone: (folder: Folder) => void };

export function NewFolder({ onClose, onDone }: Props) {
  // Made once, so sending it again after a lost answer makes one folder.
  const [id] = useState(() => crypto.randomUUID());
  const save = useMutation({
    mutationFn: (body: Name) => ask(`/api/folders/${id}`, folderSchema, { method: 'PUT', body }),
    meta: { changes: ['/api/overview', '/api/artifacts'] },
  });
  const form = useForm(folderNameSchema, {
    texts: FORM_TEXTS,
    send: save.mutateAsync,
    done: onDone,
  });
  return (
    <Dialog title="New folder" open onClose={onClose}>
      <form {...form.props} className="flex flex-col gap-4">
        <Field label="Name" autoComplete="off" autoFocus {...form.field('name')} />
        {form.refusal && (
          <p role="alert" className="ui-error whitespace-pre-line">
            {form.refusal}
          </p>
        )}
        <div className="ui-dialog-buttons">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" busy={form.isSending}>
            Make it
          </Button>
        </div>
      </form>
      <Messages close="Close" />
    </Dialog>
  );
}
