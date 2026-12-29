import { Field } from '@vyoh/ui/field';
import { Select } from '@vyoh/ui/select';
import { useState } from 'react';
import { NO_FOLDER } from '../contract/artifacts.ts';
import type { Folder } from '../contract/folders.ts';

/** In the place of an id, for a folder that is made along with the rest. */
export const NEW_FOLDER = 'new';

type Props = {
  /** Left out while they are still to come. */
  folders: readonly Folder[] | undefined;
  /** The folder that is chosen until someone chooses another one. */
  start: string;
  /** The folder of `start`, when it is known before the others come. */
  known?: Folder | null;
  hidden?: boolean;
  isBusy: boolean;
  /** Of the form: for the choice, and for the name of a new one. */
  field: { name: string; error: string | undefined };
  name: { name: string; error: string | undefined };
};

export function FolderField({
  folders = [],
  start,
  known,
  hidden = false,
  isBusy,
  field,
  name,
}: Props) {
  const [chosen, setChosen] = useState<string>();
  // Every folder that was here since the start. When the chosen one goes, the browser would
  // choose the first one of the list without a word, and the server can say what is wrong.
  const [seen] = useState(() => new Map(known ? [[known.id, known]] : []));
  for (const folder of folders) seen.set(folder.id, folder);
  const value = chosen ?? (seen.has(start) ? start : NO_FOLDER);
  const gone = folders.some(({ id }) => id === value) ? undefined : seen.get(value);
  const isNew = value === NEW_FOLDER;
  return (
    <>
      <Select
        label="Folder"
        value={value}
        hidden={hidden}
        inert={isBusy}
        onChange={({ currentTarget }) => setChosen(currentTarget.value)}
        {...field}
      >
        {[...folders, ...(gone ? [gone] : [])].map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
        <option value={NO_FOLDER}>No folder</option>
        <option value={NEW_FOLDER}>New folder…</option>
      </Select>
      {isNew && !hidden && (
        <Field label="Name of the new folder" autoComplete="off" readOnly={isBusy} {...name} />
      )}
    </>
  );
}
