import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { pagesOf } from '@vyoh/server/query';
import { Button } from '@vyoh/ui/button';
import { ListEnd } from '@vyoh/ui/list-end';
import { type Version, versionsSchema } from '../contract/versions.ts';
import { fileSize, minuteOf } from './format.ts';
import { LIST_TEXTS } from './list-texts.ts';

type Props = {
  id: string;
  /** The older version that is open. Left out for the newest. */
  open: number | undefined;
  /** The one in the frame. A newer one can be in the list already. */
  shown: number | undefined;
  onClose: () => void;
};

/** Every version of an artifact, beside it, and above it on a phone. */
export function Versions({ id, open, shown, onClose }: Props) {
  const list = useInfiniteQuery(
    pagesOf(`/api/artifacts/${encodeURIComponent(id)}/versions`, versionsSchema),
  );
  return (
    <aside
      aria-label="Versions"
      className="shrink-0 overflow-y-auto border-border bg-card p-4 max-md:max-h-[60%] max-md:border-b md:w-80 md:border-l"
    >
      <div className="flex items-center">
        <h2 className="flex-1 text-lg font-semibold">Versions</h2>
        <Button variant="quiet" icon aria-label="Close" className="-mr-2" onClick={onClose}>
          <svg
            aria-hidden="true"
            viewBox="0 0 16 16"
            className="size-4 fill-none stroke-current stroke-[1.75]"
          >
            <path d="m4 4 8 8M12 4l-8 8" />
          </svg>
        </Button>
      </div>
      <ol className="mt-1 divide-y divide-border">
        {list.data?.map((version) => {
          const isOpen = open === undefined && version.number === shown;
          return (
            <li key={version.number}>
              <Link
                to="/a/$id"
                params={{ id }}
                // The page takes the number of the newest out of the address again.
                search={isOpen ? {} : { version: version.number }}
                // One step back leads from any older version to the newest.
                replace={open !== undefined}
                activeOptions={{ exact: true, includeSearch: true }}
                className="-mx-2 grid grid-cols-[2rem_minmax(0,1fr)] rounded-lg px-2 py-2.5 hover:bg-foreground/5 aria-[current]:bg-foreground/8"
              >
                <span className="font-figures font-semibold">{version.number}</span>
                <span>
                  <span className="block break-words">{whatIsNew(version)}</span>
                  <span className="block font-figures text-[0.8125rem] text-muted-foreground">
                    {minuteOf(version.createdAt)} · {fileSize(version.size)}
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
      <ListEnd list={list} texts={LIST_TEXTS} />
    </aside>
  );
}

const whatIsNew = ({ number, note }: Version) =>
  note ?? (number === 1 ? 'First version' : 'New version');
