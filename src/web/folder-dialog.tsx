import { useMutation } from '@tanstack/react-query';
import { ask } from '@vyoh/server/page';
import { Button } from '@vyoh/ui/button';
import { Field } from '@vyoh/ui/field';
import { useForm } from '@vyoh/ui/form';
import { useState } from 'react';
import type * as z from 'zod/mini';
import { type Folder, folderNameSchema, folderSchema } from '../contract/folders.ts';
import { isRemovedSchema } from '../contract/removed.ts';
import { FormDialog } from './form-dialog.tsx';
import { FORM_TEXTS } from './form-texts.ts';
import { CHANGES, useRemoval, useStale } from './removal.ts';

type Name = z.infer<typeof folderNameSchema>;

type NewProps = { onClose: () => void; onDone: (folder: Folder) => void };

export function NewFolder({ onClose, onDone }: NewProps) {
  // Made once, so sending it again after a lost answer makes one folder.
  const [id] = useState(() => crypto.randomUUID());
  const form = useFolderForm(id, onDone);
  return (
    <FormDialog title="New folder" send="Make it" form={form} onClose={onClose}>
      <NameField field={form.field('name')} />
    </FormDialog>
  );
}

type ChangeProps = { folder: Folder; onClose: () => void; onRemoved: () => void };

/** Gives a folder another name, or removes it. */
export function ChangeFolder({ folder, onClose, onRemoved }: ChangeProps) {
  const form = useFolderForm(folder.id, onClose);
  const removal = useRemoval('folders', folder.id, folder.name);
  return (
    <FormDialog
      title="Change this folder"
      send="Save"
      form={form}
      onClose={onClose}
      aside={
        <Button
          variant="quiet"
          className="mr-auto text-destructive"
          busy={removal.isRemoving}
          onClick={() => removal.remove(onRemoved)}
        >
          Remove
        </Button>
      }
    >
      <NameField
        field={form.field('name')}
        defaultValue={folder.name}
        hint="When you remove a folder, what is in it stays."
      />
    </FormDialog>
  );
}

type BackProps = { folder: Folder; onClose: () => void; onDone: () => void };

/** For a folder that comes back while another one has its name. */
export function BackUnderAnotherName({ folder, onClose, onDone }: BackProps) {
  const putBack = useMutation({
    mutationFn: ({ name }: Name) =>
      ask(`/api/folders/${folder.id}/removed`, isRemovedSchema, {
        method: 'PUT',
        body: { removed: false, name },
      }),
    meta: { changes: CHANGES },
    onError: useStale(),
  });
  const form = useForm(folderNameSchema, {
    texts: FORM_TEXTS,
    send: putBack.mutateAsync,
    done: onDone,
  });
  return (
    <FormDialog title={`Take back “${folder.name}”`} send="Take back" form={form} onClose={onClose}>
      <NameField
        field={form.field('name')}
        defaultValue={folder.name}
        hint="There is a folder with this name by now, so give it another one."
      />
    </FormDialog>
  );
}

function useFolderForm(id: string, done: (folder: Folder) => void) {
  const save = useMutation({
    mutationFn: (body: Name) => ask(`/api/folders/${id}`, folderSchema, { method: 'PUT', body }),
    meta: { changes: CHANGES },
    onError: useStale(),
  });
  return useForm(folderNameSchema, { texts: FORM_TEXTS, send: save.mutateAsync, done });
}

type NameProps = {
  field: { name: string; error: string | undefined };
  defaultValue?: string;
  hint?: string;
};

const NameField = (props: NameProps) => {
  const { field, ...rest } = props;
  return <Field label="Name" autoComplete="off" autoFocus {...rest} {...field} />;
};
