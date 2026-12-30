import { Link, useNavigate } from '@tanstack/react-router';
import { Button } from '@vyoh/ui/button';
import { Icon } from '@vyoh/ui/icon';
import { folderIcon, folderPlusIcon } from '@vyoh/ui/icons';
import { NO_FOLDER } from '../contract/artifacts.ts';
import type { Overview } from '../contract/folders.ts';
import { MoreButton } from './more.tsx';

/** What there is to choose from, with what each is in the address. */
const choicesOf = ({ folders, artifacts, inNoFolder }: Overview) => [
  { folder: undefined, text: 'All', count: artifacts },
  ...folders.map(({ id, name, artifacts }) => ({ folder: id, text: name, count: artifacts })),
  ...(folders.length > 0 ? [{ folder: NO_FOLDER, text: 'No folder', count: inNoFolder }] : []),
];

type Props = {
  overview: Overview;
  open: string | undefined;
  onNew: () => void;
  /** Changes the open one. */
  onChange: () => void;
};

/** In the choice on a phone, in the place of the id of a folder. */
const NEW = 'new';
const CHANGE = 'change';

/** The folders beside the list, where there is room for them. */
export function FolderLinks({ overview, open, onNew, onChange }: Props) {
  return (
    <nav aria-label="Folders">
      <ul>
        {choicesOf(overview).map(({ folder, text, count }) => (
          <li key={folder ?? ''} className="-mx-2 flex items-center">
            <Link
              to="/"
              search={folder ? { folder } : {}}
              // By itself the router marks a link only when nothing is looked for.
              aria-current={folder === open ? 'page' : undefined}
              activeOptions={{ exact: true, includeSearch: true }}
              className="flex min-h-8 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-muted-foreground hover:text-foreground aria-[current]:bg-foreground/8 aria-[current]:font-semibold aria-[current]:text-foreground"
            >
              {folder && folder !== NO_FOLDER && (
                <Icon of={folderIcon} className="text-muted-foreground" />
              )}
              <span className="min-w-0 flex-1 truncate">{text}</span>
              <span className="font-figures text-[0.8125rem] font-normal">{count}</span>
            </Link>
            {folder === open && folder && folder !== NO_FOLDER && (
              <MoreButton label={`Change the folder ${text}`} onClick={onChange} />
            )}
          </li>
        ))}
      </ul>
      <Button variant="quiet" className="mt-2 -ml-3" onClick={onNew}>
        <Icon of={folderPlusIcon} />
        New folder…
      </Button>
    </nav>
  );
}

/** The same on a phone. */
export function FolderChoice({ overview, open, onNew, onChange }: Props) {
  const navigate = useNavigate();
  const choices = choicesOf(overview);
  const isThere = choices.some(({ folder }) => folder === open);
  return (
    <select
      aria-label="Folder"
      className="ui-input ui-select w-36 min-w-0 shrink-0 md:hidden"
      value={open ?? ''}
      // It stays at the open folder until the address says another one.
      onChange={({ target: { value } }) => {
        if (value === NEW) onNew();
        else if (value === CHANGE) onChange();
        else void navigate({ to: '/', search: value ? { folder: value } : {} });
      }}
    >
      {!isThere && <option value={open}>Not there</option>}
      {choices.map(({ folder = '', text, count }) => (
        <option key={folder} value={folder}>
          {text}, {count}
        </option>
      ))}
      <option value={NEW}>New folder…</option>
      {isThere && open && open !== NO_FOLDER && <option value={CHANGE}>Change this folder…</option>}
    </select>
  );
}
