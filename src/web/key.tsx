import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query';
import { getRouteApi, Link } from '@tanstack/react-router';
import { ask } from '@vyoh/server/page';
import { Button } from '@vyoh/ui/button';
import { Dialog } from '@vyoh/ui/dialog';
import { ListEnd } from '@vyoh/ui/list-end';
import { Messages, tell } from '@vyoh/ui/message';
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type * as z from 'zod/mini';
import { artifactSchema } from '../contract/artifacts.ts';
import { type CameIn, type Key, keySchema } from '../contract/keys.ts';
import type { showSchema } from '../contract/versions.ts';
import { Failed } from './failed.tsx';
import { minuteOf } from './format.ts';
import { NotFound } from './instead.tsx';
import { cameInQuery, keysQuery } from './key-queries.ts';
import { BACK, lastUse } from './keys.tsx';
import { LIST_TEXTS } from './list-texts.ts';
import { CHANGES, textOf, useRemoval, useStale } from './removal.ts';
import { useTitle } from './title.ts';

const route = getRouteApi('/keys/$id');

/** One key, with all that came in with it, to undo one by one. */
export function KeyPage() {
  const { id } = route.useParams();
  const { data, error, errorUpdateCount, isFetching, refetch } = useQuery(keysQuery);
  const key = data?.items.find((one) => one.id === id);
  const list = useInfiniteQuery({ ...cameInQuery(id), enabled: key !== undefined });
  const heading = useRef<HTMLHeadingElement>(null);
  const [isEnding, setEnding] = useState(false);
  useTitle(`${key?.name ?? 'Key'} · Artifacts`);
  if (data && !key) return <NotFound />;

  const toHeading = () => heading.current?.focus();
  const retry = async () => {
    if ((await refetch()).isSuccess) toHeading();
  };
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-8 sm:py-10">
      <p>
        <Link to="/keys" className={BACK}>
          All keys
        </Link>
      </p>
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <h1
          ref={heading}
          tabIndex={-1}
          className="min-w-0 text-3xl font-semibold tracking-tight break-words outline-none"
        >
          {key?.name ?? 'Key'}
        </h1>
        {key && !key.endedAt && (
          <Button variant="outline" onClick={() => setEnding(true)}>
            End this key
          </Button>
        )}
      </header>
      {errorUpdateCount > 0 && !data && (
        <div className="mt-6">
          <Failed error={error} count={errorUpdateCount} busy={isFetching} onRetry={retry} />
        </div>
      )}
      {key && (
        <>
          <p className="mt-2 font-figures text-[0.8125rem] text-muted-foreground">{lastUse(key)}</p>
          <section aria-label="What came in with it" className="mt-6">
            <h2 className="pb-1.5 text-sm font-semibold">What came in with it</h2>
            {list.data?.length === 0 && <p className="text-muted-foreground">Nothing yet.</p>}
            <ul className="divide-y divide-border border-t border-foreground empty:hidden">
              {list.data?.map((one) => (
                <Row key={`${one.artifact.id} ${one.number}`} {...one} onUndone={toHeading} />
              ))}
            </ul>
            <ListEnd className="mt-6" list={list} texts={LIST_TEXTS} />
          </section>
        </>
      )}
      {isEnding && key && (
        <End
          of={key}
          onClose={() => setEnding(false)}
          onDone={() => {
            // The button that opened it goes, so the focus needs another place.
            flushSync(() => setEnding(false));
            toHeading();
            tell(`The key “${key.name}” is ended.`);
          }}
        />
      )}
    </main>
  );
}

type RowProps = CameIn & { onUndone: () => void };

function Row({ artifact, number, note, origin, session, createdAt, onUndone, ...now }: RowProps) {
  const { newest, shows, before } = now;
  const removal = useRemoval('artifacts', artifact.id, artifact.title);
  const goBack = useMutation({
    mutationFn: (body: z.infer<typeof showSchema>) =>
      ask(`/api/artifacts/${artifact.id}/shown`, artifactSchema, { method: 'PUT', body }),
    meta: { changes: CHANGES },
    onError: useStale(),
  });
  const back = async (version: number) => {
    try {
      const after = await goBack.mutateAsync({ version, newest });
      onUndone();
      tell(`“${after.title}” shows version ${version} again.`);
    } catch (error) {
      tell(textOf(error));
    }
  };

  let state = null;
  if (artifact.isRemoved) state = 'Removed';
  else if (!shows) state = `Version ${newest} shows now`;
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
      <span className="min-w-0 flex-1 basis-56">
        {artifact.isRemoved ? (
          <span className="block font-medium break-words">{artifact.title}</span>
        ) : (
          <Link
            to="/a/$id"
            params={{ id: artifact.id }}
            search={{ version: number }}
            className="block font-medium break-words underline-offset-4 hover:underline"
          >
            {artifact.title}
          </Link>
        )}
        {note && <span className="block break-words">{note}</span>}
        <span className="block font-figures text-[0.8125rem] break-words text-muted-foreground">
          Version {number} · {minuteOf(createdAt)}
          {origin && ` · in ${origin}`}
          {session && <span className="block">session {session}</span>}
        </span>
      </span>
      {state && <span className="text-[0.8125rem] text-muted-foreground">{state}</span>}
      {!state && before !== null && (
        <Button
          variant="outline"
          aria-label={`Go back to version ${before} of ${artifact.title}`}
          busy={goBack.isPending}
          onClick={() => back(before)}
        >
          Go back to version {before}
        </Button>
      )}
      {!state && before === null && (
        <Button
          variant="outline"
          aria-label={`Remove ${artifact.title}`}
          busy={removal.isRemoving}
          onClick={() => removal.remove(onUndone)}
        >
          Remove
        </Button>
      )}
    </li>
  );
}

type EndProps = { of: Key; onClose: () => void; onDone: () => void };

function End({ of: { id, name }, onClose, onDone }: EndProps) {
  const end = useMutation({
    mutationFn: () => ask(`/api/keys/${id}/ended`, keySchema, { method: 'PUT' }),
    meta: { changes: ['/api/keys'] },
    onError: useStale(),
  });
  const go = async () => {
    try {
      await end.mutateAsync();
      onDone();
    } catch (error) {
      tell(textOf(error));
    }
  };
  return (
    <Dialog title="End this key?" open onClose={onClose}>
      <p className="break-words">
        Whoever has “{name}” is refused from then on, and nothing brings it back. What came in with
        it stays, and still shows here.
      </p>
      <div className="ui-dialog-buttons">
        <Button variant="outline" onClick={onClose}>
          Keep it
        </Button>
        <Button variant="danger" busy={end.isPending} onClick={go}>
          End it
        </Button>
      </div>
      <Messages close="Close" />
    </Dialog>
  );
}
