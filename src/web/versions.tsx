import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { pagesOf } from '@vyoh/server/query';
import { Button } from '@vyoh/ui/button';
import { ListEnd } from '@vyoh/ui/list-end';
import { tell } from '@vyoh/ui/message';
import { useState } from 'react';
import { flushSync } from 'react-dom';
import { type Version, versionsSchema } from '../contract/versions.ts';
import { ForGood } from './for-good.tsx';
import { fileSize, minuteOf } from './format.ts';
import { LIST_TEXTS } from './list-texts.ts';

type Props = {
  id: string;
  /** The older version that is open. Left out for the newest. */
  open: number | undefined;
  /** The one in the frame. A newer one can be in the list already. */
  shown: number | undefined;
  onClose: () => void;
  onAdd: () => void;
  /** Leads away from a version that is gone. */
  onGone: () => void;
};

/** Every version of an artifact, beside it, and above it on a phone. */
export function Versions({ id, open, shown, onClose, onAdd, onGone }: Props) {
  const list = useInfiniteQuery(
    pagesOf(`/api/artifacts/${encodeURIComponent(id)}/versions`, versionsSchema),
  );
  const [leaving, setLeaving] = useState<Version>();
  return (
    <aside
      aria-label="Versions"
      className="shrink-0 overflow-y-auto border-border bg-card p-4 max-md:max-h-[60%] max-md:border-b md:w-80 md:border-l"
    >
      <div className="flex items-center">
        <h2 className="flex-1 text-lg font-semibold">Versions</h2>
        <Button variant="quiet" onClick={onAdd}>
          New version
        </Button>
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
                  {version.key && (
                    <span className="block text-[0.8125rem] break-words text-muted-foreground">
                      {version.key}
                      {version.origin && `, in ${version.origin}`}
                    </span>
                  )}
                </span>
              </Link>
              {version.number === open &&
                (version.stays ? (
                  <p className="pb-2.5 pl-8 text-[0.8125rem] text-muted-foreground">
                    It stays, because this page still shows, here, in another artifact or in a
                    removed one.
                  </p>
                ) : (
                  <Button
                    variant="quiet"
                    className="mb-1 ml-5 text-destructive"
                    onClick={() => setLeaving(version)}
                  >
                    Remove for good
                  </Button>
                ))}
            </li>
          );
        })}
      </ol>
      <ListEnd list={list} texts={LIST_TEXTS} />
      {leaving && (
        <ForGood
          address={`/api/artifacts/${encodeURIComponent(id)}/versions/${leaving.number}`}
          name={`version ${leaving.number}`}
          onClose={() => setLeaving(undefined)}
          onDone={(text) => {
            // The button goes with its row, so the focus needs the place that `onGone` gives it.
            flushSync(() => setLeaving(undefined));
            onGone();
            tell(text);
          }}
        >
          {whatGoes(leaving)}
        </ForGood>
      )}
    </aside>
  );
}

const whatIsNew = ({ number, note }: Version) =>
  note ?? (number === 1 ? 'First version' : 'New version');

/** Its file is there once, so the others with the same one go along. */
function whatGoes({ number, size, alikeHere, alikeElsewhere }: Version): string {
  const goes = `Version ${number} goes, which gives ${fileSize(size)} of room.`;
  const all = alikeHere + alikeElsewhere;
  if (all === 0) return `${goes} Nothing brings it back.`;
  const others = all === 1 ? '1 other version has' : `${all} other versions have`;
  const elsewhere =
    alikeElsewhere === 0
      ? ''
      : `, ${all === alikeElsewhere ? '' : `${alikeElsewhere} of them `}outside this artifact`;
  return `${goes} ${others} the same page and will go too${elsewhere}. Nothing brings them back.`;
}
