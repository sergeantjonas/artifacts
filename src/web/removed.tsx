import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ask, Refused } from '@vyoh/server/page';
import { from, pagesOf } from '@vyoh/server/query';
import { Button } from '@vyoh/ui/button';
import { Dialog } from '@vyoh/ui/dialog';
import { ListEnd } from '@vyoh/ui/list-end';
import { Messages, tell } from '@vyoh/ui/message';
import { type ReactNode, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type * as z from 'zod/mini';
import type { Folder } from '../contract/folders.ts';
import {
  freedSchema,
  isRemovedSchema,
  type removedArtifactSchema,
  removedArtifactsSchema,
  removedFoldersSchema,
} from '../contract/removed.ts';
import { BackUnderAnotherName } from './folder-dialog.tsx';
import { dayOfMoment, fileSize } from './format.ts';
import { LIST_TEXTS } from './list-texts.ts';
import { CHANGES, textOf, useStale } from './removal.ts';
import { useTitle } from './title.ts';

type RemovedArtifact = z.infer<typeof removedArtifactSchema>;
type Kind = 'artifacts' | 'folders';

export const removedQuery = pagesOf('/api/removed', removedArtifactsSchema);
export const removedFoldersQuery = from('/api/removed/folders', removedFoldersSchema);

/** What was removed and can come back. */
export function RemovedPage() {
  useTitle('Removed · Artifacts');
  const list = useInfiniteQuery(removedQuery);
  const askedFolders = useQuery(removedFoldersQuery);
  const folders = askedFolders.data?.items ?? [];
  const heading = useRef<HTMLHeadingElement>(null);
  const [leaving, setLeaving] = useState<RemovedArtifact>();
  const [renaming, setRenaming] = useState<Folder>();
  const stale = useStale();
  const putBack = useMutation({
    mutationFn: ({ kind, id }: { kind: Kind; id: string; name: string }) =>
      ask(`/api/${kind}/${id}/removed`, isRemovedSchema, {
        method: 'PUT',
        body: { removed: false },
      }),
    meta: { changes: CHANGES },
    onError: stale,
  });

  /** The row goes with its buttons, so the focus needs another place. */
  const isDone = (text: string) => {
    flushSync(() => {
      setLeaving(undefined);
      setRenaming(undefined);
    });
    heading.current?.focus();
    tell(text);
  };
  const back = async (kind: Kind, id: string, name: string) => {
    try {
      await putBack.mutateAsync({ kind, id, name });
      isDone(`“${name}” is back.`);
    } catch (error) {
      const needsName = error instanceof Refused && error.issues.length > 0;
      if (needsName) setRenaming({ id, name });
      else tell(textOf(error));
    }
  };
  const row = (kind: Kind, id: string, name: string, more: ReactNode, action?: ReactNode) => (
    <li key={id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
      <span className="min-w-0 flex-1 basis-56">
        <span className="block font-medium break-words">{name}</span>
        <span className="font-figures text-[0.8125rem] text-muted-foreground">{more}</span>
      </span>
      <span className="flex gap-2">
        <Button
          variant="outline"
          aria-label={`Take back: ${name}`}
          busy={putBack.isPending && putBack.variables.id === id}
          onClick={() => back(kind, id, name)}
        >
          Take back
        </Button>
        {action}
      </span>
    </li>
  );

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-8 sm:py-10">
      <p>
        <Link
          to="/"
          className="inline-flex min-h-11 items-center text-muted-foreground underline-offset-4 hover:text-foreground hover:underline sm:min-h-8"
        >
          All artifacts
        </Link>
      </p>
      <h1
        ref={heading}
        tabIndex={-1}
        className="text-3xl font-semibold tracking-tight outline-none"
      >
        Removed
      </h1>
      <p className="mt-2 max-w-prose text-muted-foreground">
        All of this can come back. An artifact takes room until you remove it for good.
      </p>
      {folders.length > 0 && (
        <section aria-label="Folders" className="mt-6">
          <h2 className="pb-1.5 text-sm font-semibold">Folders</h2>
          <ul className="divide-y divide-border border-t border-foreground">
            {folders.map(({ id, name, artifacts, removedAt }) =>
              row(
                'folders',
                id,
                name,
                `${artifacts} ${artifacts === 1 ? 'artifact' : 'artifacts'} · ${dayOfMoment(removedAt)}`,
              ),
            )}
          </ul>
        </section>
      )}
      {list.data && list.data.length > 0 && (
        <section aria-label="Artifacts" className="mt-6">
          <h2 className="pb-1.5 text-sm font-semibold">Artifacts</h2>
          <ul className="divide-y divide-border border-t border-foreground">
            {list.data.map((artifact) =>
              row(
                'artifacts',
                artifact.id,
                artifact.title,
                `${fileSize(artifact.size)} · ${dayOfMoment(artifact.removedAt)}`,
                <Button
                  variant="quiet"
                  className="text-destructive"
                  aria-label={`Remove for good: ${artifact.title}`}
                  onClick={() => setLeaving(artifact)}
                >
                  Remove for good
                </Button>,
              ),
            )}
          </ul>
        </section>
      )}
      {list.data?.length === 0 && askedFolders.data?.items.length === 0 && (
        <p className="mt-6 text-muted-foreground">Nothing is removed.</p>
      )}
      {askedFolders.isError && !askedFolders.data && (
        <p role="alert" className="mt-6">
          The removed folders did not come. Loading this page again can help.
        </p>
      )}
      <ListEnd className="mt-6" list={list} texts={LIST_TEXTS} />
      {leaving && (
        <ForGood artifact={leaving} onClose={() => setLeaving(undefined)} onDone={isDone} />
      )}
      {renaming && (
        <BackUnderAnotherName
          folder={renaming}
          onClose={() => setRenaming(undefined)}
          onDone={() => isDone('The folder is back.')}
        />
      )}
    </main>
  );
}

type ForGoodProps = {
  artifact: RemovedArtifact;
  onClose: () => void;
  onDone: (text: string) => void;
};

function ForGood({ artifact: { id, title }, onClose, onDone }: ForGoodProps) {
  const remove = useMutation({
    mutationFn: () => ask(`/api/removed/${id}`, freedSchema, { method: 'DELETE' }),
    meta: { changes: CHANGES },
    onError: useStale(),
  });
  const go = async () => {
    try {
      const { freed } = await remove.mutateAsync();
      onDone(`Removed “${title}” for good, which gave ${fileSize(freed)} of room.`);
    } catch (error) {
      // It went before, such as when only the answer got lost.
      if (error instanceof Refused && error.status === 404) onDone(textOf(error));
      else tell(textOf(error));
    }
  };
  return (
    <Dialog title="Remove for good?" open onClose={onClose}>
      <p className="break-words">“{title}” goes with all its versions. Nothing brings it back.</p>
      <div className="ui-dialog-buttons">
        <Button variant="outline" onClick={onClose}>
          Keep it
        </Button>
        <Button variant="danger" busy={remove.isPending} onClick={go}>
          Remove for good
        </Button>
      </div>
      <Messages close="Close" />
    </Dialog>
  );
}
