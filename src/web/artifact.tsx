import { useQuery } from '@tanstack/react-query';
import { getRouteApi, Link } from '@tanstack/react-router';
import { Refused } from '@vyoh/server/page';
import { from } from '@vyoh/server/query';
import { useRef } from 'react';
import { artifactSchema } from '../contract/artifacts.ts';
import { SANDBOX } from '../contract/sandbox.ts';
import { Failed } from './failed.tsx';
import { dayChanged } from './format.ts';
import { NotFound } from './instead.tsx';
import { useTitle } from './title.ts';

export const artifactQuery = (id: string) =>
  from(`/api/artifacts/${encodeURIComponent(id)}`, artifactSchema);

const route = getRouteApi('/a/$id');

export function ArtifactPage() {
  const { id } = route.useParams();
  const { data, error, errorUpdateCount, isFetching, refetch } = useQuery(artifactQuery(id));
  const heading = useRef<HTMLHeadingElement>(null);
  useTitle(data?.title ?? 'Artifacts');

  // As in the list: the button goes, so focus needs another place.
  const retry = async () => {
    if ((await refetch()).isSuccess) heading.current?.focus();
  };

  // 400 is for an address that holds no id.
  if (error instanceof Refused && [400, 404].includes(error.status)) return <NotFound />;

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-border bg-card pr-4">
        <Link
          to="/"
          className="flex h-full items-center gap-1.5 pr-1 pl-3 text-muted-foreground hover:text-foreground"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 16 16"
            className="size-4 fill-none stroke-current stroke-[1.75]"
          >
            <path d="M10 3 5 8l5 5" />
          </svg>
          All
        </Link>
        <h1
          ref={heading}
          tabIndex={-1}
          className="min-w-0 flex-1 truncate font-semibold outline-none"
        >
          {data?.title ?? 'Artifact'}
        </h1>
        {data && (
          <time
            dateTime={data.changedAt}
            className="shrink-0 font-figures text-[0.8125rem] text-muted-foreground"
          >
            {dayChanged(data)}
          </time>
        )}
      </header>
      {errorUpdateCount > 0 && !data ? (
        <main className="p-5">
          <Failed error={error} count={errorUpdateCount} busy={isFetching} onRetry={retry} />
        </main>
      ) : (
        <main className="flex min-h-0 flex-1">
          {/* It does not wait for the title. Without the `*`, Chrome refuses a page in a
              sandbox both of these. The key makes a new frame for another artifact, so
              that going back leaves the page and not only the frame. `Canvas` is what a
              browser puts behind a page without a background, white or dark. */}
          <iframe
            key={id}
            title={data?.title ?? 'The artifact'}
            src={`/api/artifacts/${encodeURIComponent(id)}/page`}
            sandbox={SANDBOX}
            allow="clipboard-write *; fullscreen *"
            className="w-full flex-1 bg-[Canvas]"
          />
        </main>
      )}
    </div>
  );
}
