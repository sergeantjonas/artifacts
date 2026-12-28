import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { pagesOf } from '@vyoh/server/query';
import { Button } from '@vyoh/ui/button';
import { useRef } from 'react';
import { type Artifact, artifactsSchema } from '../contract/artifacts.ts';
import { Failed } from './failed.tsx';
import { byMonth, dayInMonth, fileSize } from './format.ts';
import { useTitle } from './title.ts';

export const listQuery = pagesOf('/api/artifacts', artifactsSchema);

export function ListPage() {
  useTitle('Artifacts');
  const list = useInfiniteQuery(listQuery);
  const heading = useRef<HTMLHeadingElement>(null);

  // A retry that works takes its button away. Focus then moves to the heading, so the
  // keyboard and a screen reader do not lose their place.
  const retry = async () => {
    if ((await list.refetch()).isSuccess) heading.current?.focus();
  };

  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-8 sm:py-16">
      <h1
        ref={heading}
        tabIndex={-1}
        className="text-3xl font-semibold tracking-tight outline-none sm:text-4xl"
      >
        Artifacts
      </h1>
      <div className="mt-8 flex flex-col gap-8 sm:mt-10 sm:gap-10">
        {list.data ? (
          <Months artifacts={list.data} />
        ) : list.errorUpdateCount > 0 ? (
          // A retry counts as a first load again, and has no error while it runs.
          <Failed
            error={list.error}
            count={list.errorUpdateCount}
            busy={list.isFetching}
            onRetry={retry}
          />
        ) : (
          <p role="status" className="text-muted-foreground">
            Asking the server…
          </p>
        )}
        {list.isFetchNextPageError && (
          <p role="alert" className="text-destructive">
            The server did not answer this time.
          </p>
        )}
        {list.hasNextPage && (
          <Button
            variant="outline"
            className="self-start"
            busy={list.isFetchingNextPage}
            onClick={() => list.fetchNextPage()}
          >
            {list.isFetchingNextPage ? 'Asking…' : 'Show older ones'}
          </Button>
        )}
      </div>
    </main>
  );
}

function Months({ artifacts }: { artifacts: readonly Artifact[] }) {
  if (artifacts.length === 0) {
    return (
      <p className="max-w-prose text-muted-foreground">
        Nothing here yet. The README of the project says how to add the first one.
      </p>
    );
  }
  return [...byMonth(artifacts)].map(([month, ofMonth]) => (
    <section
      key={month}
      aria-label={month}
      className="border-t border-foreground pt-2 sm:grid sm:grid-cols-[9rem_minmax(0,1fr)]"
    >
      <h2 className="pt-2 text-sm font-semibold sm:pt-3">{month}</h2>
      <ul className="divide-y divide-border">
        {ofMonth.map((artifact) => (
          <li key={artifact.id}>
            <Row artifact={artifact} />
          </li>
        ))}
      </ul>
    </section>
  ));
}

function Row({ artifact }: { artifact: Artifact }) {
  return (
    <Link
      to="/a/$id"
      params={{ id: artifact.id }}
      className="group flex min-h-11 items-baseline gap-4 py-2.5"
    >
      <span className="min-w-0 flex-1 font-medium break-words decoration-1 underline-offset-4 group-hover:underline">
        {artifact.title}
      </span>
      <span className="hidden font-figures text-[0.8125rem] text-muted-foreground sm:block">
        {fileSize(artifact)}
      </span>
      <time
        dateTime={artifact.createdAt}
        className="w-16 text-right font-figures text-[0.8125rem] text-muted-foreground"
      >
        {dayInMonth(artifact)}
      </time>
    </Link>
  );
}
