import { Link, useNavigate } from '@tanstack/react-router';
import { NO_FOLDER } from '../contract/artifacts.ts';
import type { Overview } from '../contract/folders.ts';

/** What there is to choose from, with what each is in the address. */
const choicesOf = ({ folders, artifacts, inNoFolder }: Overview) => [
  { folder: undefined, text: 'All', count: artifacts },
  ...folders.map(({ id, name, artifacts }) => ({ folder: id, text: name, count: artifacts })),
  ...(folders.length > 0 ? [{ folder: NO_FOLDER, text: 'No folder', count: inNoFolder }] : []),
];

type Props = { overview: Overview; open: string | undefined };

/** The folders beside the list, where there is room for them. */
export function FolderLinks({ overview, open }: Props) {
  return (
    <nav aria-label="Folders">
      <ul>
        {choicesOf(overview).map(({ folder, text, count }) => (
          <li key={folder ?? ''}>
            <Link
              to="/"
              search={folder ? { folder } : {}}
              // By itself the router marks a link only when nothing is looked for.
              aria-current={folder === open ? 'page' : undefined}
              activeOptions={{ exact: true, includeSearch: true }}
              className="-mx-2 flex min-h-8 items-center gap-2 rounded-lg px-2 text-muted-foreground hover:text-foreground aria-[current]:bg-foreground/8 aria-[current]:font-semibold aria-[current]:text-foreground"
            >
              <span className="min-w-0 flex-1 truncate">{text}</span>
              <span className="font-figures text-[0.8125rem] font-normal">{count}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** The same on a phone. */
export function FolderChoice({ overview, open }: Props) {
  const navigate = useNavigate();
  const choices = choicesOf(overview);
  const isThere = choices.some(({ folder }) => folder === open);
  if (choices.length === 1 && isThere) return null;
  return (
    <select
      aria-label="Folder"
      className="ui-input ui-select w-36 min-w-0 shrink-0 md:hidden"
      value={open ?? ''}
      onChange={({ target: { value } }) =>
        navigate({ to: '/', search: value ? { folder: value } : {} })
      }
    >
      {!isThere && <option value={open}>Not there</option>}
      {choices.map(({ folder = '', text, count }) => (
        <option key={folder} value={folder}>
          {text}, {count}
        </option>
      ))}
    </select>
  );
}
