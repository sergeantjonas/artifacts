import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { ask, Refused } from '@vyoh/server/page';
import { tell } from '@vyoh/ui/message';
import { isRemovedSchema } from '../contract/removed.ts';

/** What is old after anything that changes, removes or takes back. */
export const CHANGES = ['/api/artifacts', '/api/overview', '/api/removed', '/api/keys'] as const;

/**
 * After a refusal the server knows something that this page does not, such as that another
 * tab removed it. Nothing counts as old then by itself.
 */
export function useStale() {
  const queries = useQueryClient();
  return (error: unknown) => {
    if (error instanceof Refused) void queries.invalidateQueries();
  };
}

export const textOf = (error: unknown) =>
  error instanceof Refused ? error.message : 'The server did not answer. Try it again.';

/** Removes an artifact or a folder, and takes it back. */
export function useRemoval(kind: 'artifacts' | 'folders', id: string, name: string) {
  const router = useRouter();
  const change = useMutation({
    mutationFn: (removed: boolean) =>
      ask(`/api/${kind}/${id}/removed`, isRemovedSchema, { method: 'PUT', body: { removed } }),
    meta: { changes: CHANGES },
    onError: useStale(),
  });

  /** Also works from a message, when the page that said it is gone. */
  const undo = async () => {
    try {
      await change.mutateAsync(false);
    } catch (error) {
      // With a list of what is wrong it needs another name, which that page can ask for.
      const needsName = error instanceof Refused && error.issues.length > 0;
      if (needsName) {
        const onClick = () => void router.navigate({ to: '/removed' });
        tell(textOf(error), { label: 'See what was removed', onClick });
      } else if (error instanceof Refused) {
        // Such as after it went for good. Asking again would say the same.
        tell(textOf(error));
      } else tell(textOf(error), { label: 'Undo', onClick: undo });
    }
  };

  const remove = async (done: () => void) => {
    try {
      await change.mutateAsync(true);
    } catch (error) {
      tell(textOf(error));
      return;
    }
    done();
    const text = kind === 'folders' ? `Removed the folder “${name}”.` : `Removed “${name}”.`;
    tell(text, { label: 'Undo', onClick: () => void undo() });
  };

  return { remove, isRemoving: change.isPending };
}
