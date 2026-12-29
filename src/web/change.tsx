import { useMutation } from '@tanstack/react-query';
import { ask } from '@vyoh/server/page';
import { Button } from '@vyoh/ui/button';
import { Field } from '@vyoh/ui/field';
import { useForm } from '@vyoh/ui/form';
import { useState } from 'react';
import * as z from 'zod/mini';
import { type Artifact, artifactSchema, NO_FOLDER } from '../contract/artifacts.ts';
import { type Folder, folderNameSchema, folderSchema } from '../contract/folders.ts';
import { titleSchema } from '../contract/page.ts';
import { FolderField, NEW_FOLDER } from './folder-field.tsx';
import { FormDialog } from './form-dialog.tsx';
import { FORM_TEXTS } from './form-texts.ts';
import { CHANGES, useRemoval, useStale } from './removal.ts';

const formSchema = z.object({
  title: titleSchema,
  folder: z.string(),
  /** Of a new folder. */
  name: z.optional(folderNameSchema.shape.name),
});

type Props = {
  artifact: Artifact;
  folders: readonly Folder[] | undefined;
  onClose: () => void;
  /** It can have left the list that is open, with the button that opened this. */
  onGone: () => void;
};

/** Gives an artifact another title or folder, or removes it. */
export function Change({ artifact, folders, onClose, onGone }: Props) {
  const [newFolderId] = useState(() => crypto.randomUUID());
  const before = artifact.folder?.id ?? NO_FOLDER;
  const save = useMutation({
    mutationFn: async ({ title, folder: chosen, name }: z.infer<typeof formSchema>) => {
      const folder = chosen === NEW_FOLDER ? newFolderId : chosen;
      if (chosen === NEW_FOLDER) {
        await ask(`/api/folders/${folder}`, folderSchema, { method: 'PUT', body: { name } });
      }
      // Only what changed, so that what another tab did to the rest stays.
      const body = {
        ...(title !== artifact.title && { title }),
        ...(folder !== before && { folder }),
      };
      return ask(`/api/artifacts/${artifact.id}`, artifactSchema, { method: 'PATCH', body });
    },
    meta: { changes: CHANGES },
    onError: useStale(),
  });
  const form = useForm(formSchema, { texts: FORM_TEXTS, send: save.mutateAsync, done: onGone });
  const removal = useRemoval('artifacts', artifact.id, artifact.title);
  return (
    <FormDialog
      title="Change"
      send="Save"
      form={form}
      onClose={onClose}
      aside={
        <Button
          variant="quiet"
          className="mr-auto text-destructive"
          busy={removal.isRemoving}
          onClick={() => removal.remove(onGone)}
        >
          Remove
        </Button>
      }
    >
      <Field
        label="Title"
        autoComplete="off"
        autoFocus
        defaultValue={artifact.title}
        readOnly={form.isSending}
        {...form.field('title')}
      />
      <FolderField
        folders={folders}
        start={before}
        known={artifact.folder}
        isBusy={form.isSending}
        field={form.field('folder')}
        name={form.field('name')}
      />
    </FormDialog>
  );
}
