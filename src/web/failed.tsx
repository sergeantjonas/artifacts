import { Refused } from '@vyoh/server/page';
import { Button } from '@vyoh/ui/button';

type Props = {
  /** Null while a retry runs. */
  error: Error | null;
  /** How often it failed, so that a screen reader hears it each time. */
  count: number;
  busy: boolean;
  onRetry: () => void;
};

/** In the place of something that did not come. */
export function Failed({ error, count, busy, onRetry }: Props) {
  return (
    <div className="flex flex-col items-start gap-4">
      <p role="alert" key={count}>
        {error instanceof Refused ? (
          error.message
        ) : (
          <>
            <span className="font-medium text-destructive">The server did not answer.</span> It may
            be restarting. Trying again usually helps.
          </>
        )}
      </p>
      <Button busy={busy} onClick={onRetry}>
        {busy ? 'Trying…' : 'Try again'}
      </Button>
    </div>
  );
}
