import { useMutation, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ask } from '@vyoh/server/page';
import { Button } from '@vyoh/ui/button';
import { Dialog } from '@vyoh/ui/dialog';
import { Field } from '@vyoh/ui/field';
import { useForm } from '@vyoh/ui/form';
import { Icon } from '@vyoh/ui/icon';
import { plusIcon } from '@vyoh/ui/icons';
import { Messages, tell } from '@vyoh/ui/message';
import { useRef, useState } from 'react';
import * as z from 'zod/mini';
import { KEY_START, type Key, keySchema, MOST_A_DAY, newKeySchema } from '../contract/keys.ts';
import { Failed } from './failed.tsx';
import { FormDialog } from './form-dialog.tsx';
import { FORM_TEXTS } from './form-texts.ts';
import { dayOfMoment, megabytes, minuteOf } from './format.ts';
import { keysQuery } from './key-queries.ts';
import { useTitle } from './title.ts';

/** The keys of programs that add here, such as Claude on the laptop. */
export function KeysPage() {
  useTitle('Keys · Artifacts');
  const { data, error, errorUpdateCount, isFetching, refetch } = useQuery(keysQuery);
  const heading = useRef<HTMLHeadingElement>(null);
  const [isMaking, setMaking] = useState(false);
  const open = data?.items.filter(({ endedAt }) => !endedAt) ?? [];
  const ended = data?.items.filter(({ endedAt }) => endedAt) ?? [];
  const retry = async () => {
    if ((await refetch()).isSuccess) heading.current?.focus();
  };
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-8 sm:py-10">
      <p>
        <Link to="/" className={BACK}>
          All artifacts
        </Link>
      </p>
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <h1
          ref={heading}
          tabIndex={-1}
          className="text-3xl font-semibold tracking-tight outline-none"
        >
          Keys
        </h1>
        <Button onClick={() => setMaking(true)}>
          <Icon of={plusIcon} />
          New key
        </Button>
      </header>
      <p className="mt-2 max-w-prose text-muted-foreground">
        With a key a program finds, reads, adds and replaces artifacts, without the password. It
        does not remove or move them. Give each place a key of its own.
      </p>
      {errorUpdateCount > 0 && !data && (
        <div className="mt-6">
          <Failed error={error} count={errorUpdateCount} busy={isFetching} onRetry={retry} />
        </div>
      )}
      {data?.items.length === 0 && <p className="mt-6 text-muted-foreground">No keys yet.</p>}
      <Keys keys={open} />
      {ended.length > 0 && (
        <section aria-label="Ended" className="mt-6">
          <h2 className="pb-1.5 text-sm font-semibold">Ended</h2>
          <Keys keys={ended} />
        </section>
      )}
      {isMaking && <NewKey onClose={() => setMaking(false)} />}
    </main>
  );
}

export const BACK =
  'inline-flex min-h-11 items-center text-muted-foreground underline-offset-4 hover:text-foreground hover:underline sm:min-h-8';

function Keys({ keys }: { keys: readonly Key[] }) {
  if (keys.length === 0) return null;
  return (
    <ul className="mt-6 divide-y divide-border border-t border-foreground first:mt-0 [h2+&]:mt-0">
      {keys.map((key) => (
        <li key={key.id}>
          <Link
            to="/keys/$id"
            params={{ id: key.id }}
            className="group flex min-h-12 flex-col justify-center py-2"
          >
            <span className="font-medium break-words underline-offset-4 group-hover:underline">
              {key.name}
            </span>
            <span className="font-figures text-[0.8125rem] text-muted-foreground">
              {lastUse(key)}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** What a key did last, in one line. */
export function lastUse({ endedAt, lastUsedAt, added }: Key): string {
  const used = lastUsedAt ? `Last used ${minuteOf(lastUsedAt)}` : 'Never used';
  if (endedAt) return `Ended ${dayOfMoment(endedAt)} · ${used}`;
  const most = megabytes(MOST_A_DAY);
  return `${used} · ${megabytes(added)} of ${most} MB in the last 24 hours`;
}

const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

/** Made in the browser, so that the server only ever gets its hash. */
function makeKey(): string {
  const random = crypto.getRandomValues(new Uint8Array(32));
  const text = btoa(String.fromCharCode(...random));
  return KEY_START + text.replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

async function hashOf(key: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  return hex(new Uint8Array(bytes));
}

const formSchema = z.pick(newKeySchema, { name: true });

function NewKey({ onClose }: { onClose: () => void }) {
  // Made once, so sending it again after a lost answer makes one key.
  const [{ id, key }] = useState(() => ({ id: crypto.randomUUID(), key: makeKey() }));
  const [made, setMade] = useState<Key>();
  const make = useMutation({
    mutationFn: async ({ name }: z.infer<typeof formSchema>) =>
      ask(`/api/keys/${id}`, keySchema, {
        method: 'PUT',
        body: { name, hash: await hashOf(key) },
      }),
    meta: { changes: ['/api/keys'] },
  });
  const form = useForm(formSchema, {
    texts: FORM_TEXTS,
    send: make.mutateAsync,
    done: setMade,
  });
  if (made) return <ShowKey name={made.name} value={key} onClose={onClose} />;
  return (
    <FormDialog title="New key" send="Make it" form={form} onClose={onClose}>
      <Field
        label="Name"
        hint="Where it is used, such as “Claude on the laptop”."
        autoComplete="off"
        autoFocus
        readOnly={form.isSending}
        {...form.field('name')}
      />
    </FormDialog>
  );
}

type ShowProps = { name: string; value: string; onClose: () => void };

/** The only time that the key is there to copy. */
function ShowKey({ name, value, onClose }: ShowProps) {
  const field = useRef<HTMLInputElement>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      tell('Copied the key.');
    } catch {
      // A browser can refuse it. What is selected can still be copied by hand.
      field.current?.select();
      tell('The browser did not copy it. It is selected now, so copy it yourself.');
    }
  };
  return (
    <Dialog title={`The key “${name}”`} open onClose={onClose}>
      <p>
        Copy it now, because it does not show again. On the Mac, type{' '}
        <code className="font-figures">artifact key</code> in a terminal and paste it there. Lost
        it? End it and make another one.
      </p>
      <div className="mt-3">
        <Field
          ref={field}
          label="Key"
          readOnly
          autoComplete="off"
          spellCheck={false}
          value={value}
          className="font-figures"
          onFocus={({ currentTarget }) => currentTarget.select()}
        />
      </div>
      <div className="ui-dialog-buttons">
        <Button variant="outline" onClick={onClose}>
          Close
        </Button>
        <Button autoFocus onClick={copy}>
          Copy
        </Button>
      </div>
      <Messages close="Close" />
    </Dialog>
  );
}
