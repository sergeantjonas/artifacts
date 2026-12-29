import { Field } from '@vyoh/ui/field';
import { Select } from '@vyoh/ui/select';
import { useState } from 'react';
import { NO_FOLDER } from '../contract/artifacts.ts';
import type { Folder } from '../contract/folders.ts';

/** In the place of an id, for a folder that is made along with the rest. */
export const NEW_FOLDER = 'new';

type Props = {
  folders: readonly Folder[];
  defaultValue: string;
  hidden?: boolean;
  /** Of the form: for the choice, and for the name of a new one. */
  field: { name: string; error: string | undefined };
  name: { name: string; error: string | undefined };
};

export function FolderField({ folders, defaultValue, hidden = false, field, name }: Props) {
  const [isNew, setNew] = useState(false);
  // The open folder can be one that is gone.
  const isThere = folders.some(({ id }) => id === defaultValue);
  return (
    <>
      <Select
        label="Folder"
        defaultValue={isThere ? defaultValue : NO_FOLDER}
        hidden={hidden}
        onChange={({ currentTarget: { value } }) => setNew(value === NEW_FOLDER)}
        {...field}
      >
        {folders.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
        <option value={NO_FOLDER}>No folder</option>
        <option value={NEW_FOLDER}>New folder…</option>
      </Select>
      {isNew && !hidden && <Field label="Name of the new folder" autoComplete="off" {...name} />}
    </>
  );
}
