import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getRouteApi, Link } from '@tanstack/react-router';
import { ask, Refused } from '@vyoh/server/page';
import { from } from '@vyoh/server/query';
import { Button } from '@vyoh/ui/button';
import { tell } from '@vyoh/ui/message';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import * as z from 'zod/mini';
import { type Artifact, artifactSchema } from '../contract/artifacts.ts';
import { SANDBOX } from '../contract/sandbox.ts';
import { type showSchema, versionPathSchema, versionSchema } from '../contract/versions.ts';
import { Add } from './add.tsx';
import { Change } from './change.tsx';
import { Drop } from './drop.tsx';
import { Failed } from './failed.tsx';
import { dayOfMoment } from './format.ts';
import { NotFound } from './instead.tsx';
import { overviewQuery } from './list.tsx';
import { MoreButton } from './more.tsx';
import { CHANGES, textOf, useStale } from './removal.ts';
import { useTitle } from './title.ts';
import { Versions } from './versions.tsx';

/** What stands in the address of an artifact: an older version, or nothing for the newest. */
export type ArtifactSearch = { version?: number | undefined };

export function versionOf({ version }: Record<string, unknown>): ArtifactSearch {
  // The schema makes a 1 of `true`, which the router reads in an address.
  const isNumber =
    typeof version === 'number' && z.safeParse(versionPathSchema.shape.number, version).success;
  // Named also when it is no number, because the router fills in what is left out.
  return { version: isNumber ? version : undefined };
}

const addressOf = (id: string) => `/api/artifacts/${encodeURIComponent(id)}` as const;

export const artifactQuery = (id: string) => from(addressOf(id), artifactSchema);
export const versionQuery = (id: string, version: number) =>
  from(`${addressOf(id)}/versions/${version}`, versionSchema);

const route = getRouteApi('/a/$id');

export function ArtifactPage() {
  const { id } = route.useParams();
  // Another artifact starts again, without an open panel or dialog of this one.
  return <OneArtifact key={id} id={id} />;
}

function OneArtifact({ id }: { id: string }) {
  const { version: asked } = route.useSearch();
  const navigate = route.useNavigate();
  const queries = useQueryClient();
  const { data, error, errorUpdateCount, isFetching, isStale, refetch } = useQuery(
    artifactQuery(id),
  );
  /** The older version that is open. */
  const old = asked === data?.version ? undefined : asked;
  const older = useQuery({ ...versionQuery(id, old ?? 0), enabled: old !== undefined });
  const heading = useRef<HTMLHeadingElement>(null);
  const [isPanelOpen, setPanelOpen] = useState(false);
  const panelButton = useRef<HTMLButtonElement>(null);
  const [isChanging, setChanging] = useState(false);
  /** With the file that was dropped, while the form for a new version is open. */
  const [adding, setAdding] = useState<{ file?: File }>();
  const overview = useQuery({ ...overviewQuery, enabled: isChanging });
  useTitle(data?.title ?? 'Artifacts');

  // What the frame holds, when no older version is open. It asks for the version by its number
  // once that is known, so that the bar says what is in it. When a next version comes in from
  // elsewhere it stays as it is, because someone can be typing in it.
  const [frame, setFrame] = useState(() => {
    // An old answer says nothing about which one is the newest now.
    const known = isStale ? undefined : data?.version;
    return { asks: known, holds: known };
  });
  if (asked !== undefined ? frame.asks !== data?.version : !frame.holds && data && !isStale) {
    setFrame({ asks: asked === undefined ? undefined : data?.version, holds: data?.version });
  }
  const isBehind =
    old === undefined && data && frame.holds !== undefined && frame.holds !== data.version;
  const inFrame = old ?? frame.asks;

  const newest = data?.version;
  const settle = useEffectEvent((version: number) => {
    // The address of the newest has no number, or it would be that of an older one later.
    if (version === newest) void navigate({ search: {}, replace: true });
    else if (newest !== undefined && version > newest) void refetch();
  });
  useEffect(() => {
    if (asked !== undefined && asked >= (newest ?? Number.POSITIVE_INFINITY)) settle(asked);
  }, [asked, newest]);

  // As in the list: the button goes, so focus needs another place.
  const retry = async () => {
    if ((await refetch()).isSuccess) heading.current?.focus();
  };

  const showNewest = (after?: Artifact) => {
    // An answer to a change can be newer than what React drew last, and both have to agree.
    if (after) queries.setQueryData(artifactQuery(id).queryKey, after);
    const version = after?.version ?? newest;
    setFrame({ asks: version, holds: version });
    if (asked !== undefined) void navigate({ search: {}, replace: true });
    heading.current?.focus();
  };

  const stale = useStale();
  const goBack = useMutation({
    mutationFn: (body: z.infer<typeof showSchema>) =>
      ask(`${addressOf(id)}/shown`, artifactSchema, { method: 'PUT', body }),
    meta: { changes: CHANGES },
    onError(error) {
      stale(error);
      tell(textOf(error));
    },
    onSuccess(after, { version, newest }) {
      tell(
        after.version === newest
          ? `Version ${version} is the same page as the one that shows.`
          : `Version ${version} shows again, as version ${after.version}.`,
      );
    },
  });

  // 400 is for an address that holds no id.
  if (error instanceof Refused && [400, 404].includes(error.status)) return <NotFound />;

  const isVersionGone =
    old !== undefined && older.error instanceof Refused && older.error.status === 404;
  const page = inFrame === undefined ? '/page' : `/versions/${inFrame}/page`;
  const isOlderKnown = data && old !== undefined && old < data.version && !older.isPending;
  let said = '';
  if (isOlderKnown && !isVersionGone) {
    const day = older.data ? `, of ${dayOfMoment(older.data.createdAt)}` : '';
    // Not the one that going back makes, a moment before this text goes.
    const newestThen = goBack.isPending ? goBack.variables.newest : data.version;
    said = `Version ${old}${day}. The newest is ${newestThen}.`;
  } else if (isBehind) said = `Version ${data.version} came in.`;
  return (
    <div className="flex h-dvh flex-col">
      <header className="flex h-12 shrink-0 items-center gap-1 border-b border-border bg-card pr-1 sm:gap-2">
        <Link
          to="/"
          search={data?.folder ? { folder: data.folder.id } : {}}
          className="flex h-full shrink-0 items-center gap-1.5 pr-1 pl-3 text-muted-foreground hover:text-foreground"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 16 16"
            className="size-4 fill-none stroke-current stroke-[1.75]"
          >
            <path d="M10 3 5 8l5 5" />
          </svg>
          <span className="max-w-48 truncate max-sm:sr-only">{data?.folder?.name ?? 'All'}</span>
        </Link>
        <h1
          ref={heading}
          tabIndex={-1}
          className="min-w-0 flex-1 truncate font-semibold outline-none"
        >
          {data?.title ?? 'Artifact'}
        </h1>
        {data && (
          <>
            <Button
              ref={panelButton}
              variant="quiet"
              className="shrink-0"
              aria-expanded={isPanelOpen}
              onClick={() => setPanelOpen(!isPanelOpen)}
            >
              <span>
                <span className="max-sm:sr-only">Version </span>
                <span aria-hidden="true" className="sm:hidden">
                  v
                </span>
                {old ?? frame.holds ?? data.version}
              </span>
            </Button>
            <MoreButton label="Change the title or the folder" onClick={() => setChanging(true)} />
          </>
        )}
      </header>
      <div
        className={
          said &&
          'flex shrink-0 flex-wrap items-center gap-x-1 border-b border-border bg-background py-1 pr-1 pl-3 text-sm'
        }
      >
        {/* It is there before its text, or a screen reader would not say it. */}
        <p role="status" className={said && 'py-1 max-sm:basis-full sm:flex-1'}>
          {said}
        </p>
        {said && old !== undefined && data && (
          <>
            <Button
              variant="outline"
              busy={goBack.isPending}
              onClick={() =>
                // Nothing goes to the newest any more when this page is closed by then.
                goBack.mutate(
                  { version: old, newest: data.version },
                  { onSuccess: (after) => showNewest(after) },
                )
              }
            >
              Go back to this one
            </Button>
            <Button variant="quiet" onClick={() => showNewest()}>
              Show the newest
            </Button>
          </>
        )}
        {said && isBehind && (
          <Button variant="outline" onClick={() => showNewest()}>
            Show it
          </Button>
        )}
      </div>
      {errorUpdateCount > 0 && !data ? (
        <main className="p-5">
          <Failed error={error} count={errorUpdateCount} busy={isFetching} onRetry={retry} />
        </main>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col md:flex-row-reverse">
          {isPanelOpen && (
            <Versions
              id={id}
              open={old}
              shown={old ?? frame.holds}
              onAdd={() => setAdding({})}
              onGone={() => showNewest()}
              onClose={() => {
                setPanelOpen(false);
                panelButton.current?.focus();
              }}
            />
          )}
          <main className="flex min-h-0 flex-1">
            {isVersionGone ? (
              <p className="p-5">
                Version {old} is not there.{' '}
                <Button variant="outline" onClick={() => showNewest()}>
                  Show the newest
                </Button>
              </p>
            ) : (
              /* It does not wait for the title. Without the `*`, Chrome refuses a page in a
                 sandbox both of these. The key makes a new frame for another page, so that
                 going back leaves the page and not only the frame. `Canvas` is what a
                 browser puts behind a page without a background, white or dark. */
              <iframe
                key={page}
                title={data?.title ?? 'The artifact'}
                src={`${addressOf(id)}${page}`}
                sandbox={SANDBOX}
                allow="clipboard-write *; fullscreen *"
                className="w-full flex-1 bg-[Canvas]"
              />
            )}
          </main>
        </div>
      )}
      {adding && data && (
        <>
          <Drop
            text="Drop the page to make it the new version"
            onFile={(file) => setAdding({ file })}
          />
          <Add
            to={data}
            dropped={adding.file}
            folders={undefined}
            onAdded={showNewest}
            onClose={() => setAdding(undefined)}
          />
        </>
      )}
      {isChanging && data && (
        <Change
          artifact={data}
          folders={overview.data?.folders}
          onClose={() => setChanging(false)}
          onSaved={() => setChanging(false)}
          onRemoved={() => void navigate({ to: '/' })}
        />
      )}
    </div>
  );
}
