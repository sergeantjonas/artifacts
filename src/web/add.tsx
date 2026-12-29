import { useMutation, useQuery } from '@tanstack/react-query';
import { ask } from '@vyoh/server/page';
import { from } from '@vyoh/server/query';
import { Button } from '@vyoh/ui/button';
import { Dialog } from '@vyoh/ui/dialog';
import { Field } from '@vyoh/ui/field';
import { useForm } from '@vyoh/ui/form';
import { Messages, tell } from '@vyoh/ui/message';
import { useEffect, useEffectEvent, useId, useRef, useState } from 'react';
import * as z from 'zod/mini';
import {
  type Artifact,
  artifactSchema,
  artifactsSchema,
  MOST_BYTES,
  NO_FOLDER,
} from '../contract/artifacts.ts';
import { type Folder, folderNameSchema, folderSchema } from '../contract/folders.ts';
import { START, titleOf, titleSchema, UNTITLED, whatIsWrong } from '../contract/page.ts';
import { FolderField, NEW_FOLDER } from './folder-field.tsx';
import { FORM_TEXTS } from './form-texts.ts';
import { dayChanged, fileSize, megabytes } from './format.ts';
import { Leave } from './leave.tsx';

/** How long nobody types before the server is asked for the same title, in milliseconds. */
const PAUSE = 300;

async function problemOf(file: File): Promise<string | undefined> {
  if (file.size > MOST_BYTES) return `This file is larger than ${megabytes(MOST_BYTES)} MB.`;
  return whatIsWrong(new Uint8Array(await file.arrayBuffer()));
}

/** The browser says nothing about what a script fills in, and the form has to know. */
function sayChanged(input: HTMLInputElement): void {
  for (const type of ['input', 'change']) input.dispatchEvent(new Event(type, { bubbles: true }));
}

const addSchema = z.object({
  file: z.file({ error: 'Choose a file.' }).check(async ({ value, issues }) => {
    const message = await problemOf(value as File);
    if (message) issues.push({ code: 'custom', message, input: value });
  }),
  title: titleSchema,
  folder: z.string(),
  /** Of a new folder. */
  name: z.optional(folderNameSchema.shape.name),
});

const sameTitle = (title: string) => ({
  ...from('/api/artifacts', artifactsSchema, { title }),
  enabled: title !== '' && title !== UNTITLED,
});

type Props = {
  /** What was dropped on the page. Another one takes its place. */
  dropped: File | undefined;
  folders: readonly Folder[];
  /** The one that is open. */
  folder: string | undefined;
  onClose: () => void;
};

/** Adds a file, as a new artifact or as a new version of one that has the same title. */
export function Add({ dropped, folders, folder, onClose }: Props) {
  // Made once, so sending it again after a lost answer adds one artifact.
  const [ids] = useState(() => ({ artifact: crypto.randomUUID(), folder: crypto.randomUUID() }));
  const [file, setFile] = useState<File>();
  const [problem, setProblem] = useState<string>();
  /** The artifact that gets a new version. */
  const [target, setTarget] = useState<Artifact>();
  const [isAsking, setAsking] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  /** What the page calls itself. Another title is one that somebody typed. */
  const ownTitle = useRef('');
  const isTyped = useRef(false);
  const [stop] = useState(() => new AbortController());

  // The title that is looked for, a moment after it was typed.
  const [title, setTitle] = useState('');
  const waiting = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(waiting.current), []);
  const found = useQuery(sameTitle(title));
  // Its own one is there already when only the answer got lost.
  const same = found.data?.items.find(({ id }) => id !== ids.artifact);

  const add = useMutation({
    mutationFn: async (sent: z.infer<typeof addSchema>) => {
      const { signal } = stop;
      const headers: Record<string, string> = {};
      if (sent.title !== ownTitle.current) {
        headers['artifact-title'] = encodeURIComponent(sent.title.toWellFormed());
      }
      if (!target) {
        const isNew = sent.folder === NEW_FOLDER;
        headers['artifact-folder'] = isNew ? ids.folder : sent.folder;
        if (isNew) {
          const body = { name: sent.name };
          await ask(`/api/folders/${ids.folder}`, folderSchema, { method: 'PUT', body, signal });
        }
      }
      const address = `/api/artifacts/${target?.id ?? ids.artifact}/file` as const;
      // Some systems give the file another type, or none.
      const body = new Blob([sent.file], { type: 'text/html' });
      return ask(address, artifactSchema, { method: 'PUT', headers, body, signal });
    },
    meta: { changes: ['/api/artifacts', '/api/overview'] },
  });
  const form = useForm(addSchema, {
    texts: FORM_TEXTS,
    send: add.mutateAsync,
    done(artifact) {
      const { title, versions } = artifact;
      if (!target) tell(`Added “${title}”.`);
      else if (versions > target.versions) tell(`“${title}” has a new version.`);
      else tell(`“${title}” showed this file already.`);
      onClose();
    },
  });

  const take = async (next: File) => {
    setFile(next);
    const [wrong, start] = await Promise.all([problemOf(next), next.slice(0, START).arrayBuffer()]);
    // Another one can have come meanwhile.
    if (fileInput.current?.files?.[0] !== next) return;
    setProblem(wrong);
    ownTitle.current = wrong ? '' : titleOf(new Uint8Array(start));
    if (wrong || isTyped.current || !titleInput.current) return;
    titleInput.current.value = ownTitle.current;
    sayChanged(titleInput.current);
  };

  const takeDropped = useEffectEvent((next: File) => {
    if (!fileInput.current) return;
    const files = new DataTransfer();
    files.items.add(next);
    fileInput.current.files = files.files;
    sayChanged(fileInput.current);
    // The file is there, so the title is what is left to look at.
    titleInput.current?.focus();
  });
  useEffect(() => {
    if (dropped) takeDropped(dropped);
  }, [dropped]);

  const leave = () => {
    // It can have arrived all the same, and the list then shows it.
    stop.abort();
    onClose();
  };
  const close = () => (isTyped.current ? setAsking(true) : leave());

  return (
    <>
      <Leave open={isAsking} stay={() => setAsking(false)} leave={leave} />
      <Dialog
        title={target ? 'Add a new version' : 'Add an artifact'}
        open
        onClose={onClose}
        onCancel={(event) => {
          event.preventDefault();
          close();
        }}
      >
        <form {...form.props} className="flex flex-col gap-4">
          <FileField
            ref={fileInput}
            file={file}
            error={form.field('file').error ?? problem}
            onChange={(next) => void take(next)}
          />
          <Field
            label="Title"
            hint="From the page itself, until you change it."
            autoComplete="off"
            hidden={Boolean(target)}
            ref={titleInput}
            onInput={({ currentTarget: { value } }) => {
              isTyped.current = value.trim() !== ownTitle.current;
              clearTimeout(waiting.current);
              waiting.current = setTimeout(() => setTitle(value.trim()), PAUSE);
            }}
            {...form.field('title')}
          />
          <FolderField
            folders={folders}
            defaultValue={folder ?? NO_FOLDER}
            hidden={Boolean(target)}
            field={form.field('folder')}
            name={form.field('name')}
          />
          {/* One button for both, so it keeps the focus. Empty it takes no room of its own. */}
          <div role="status" className="empty:-mt-4">
            {(target || same) && (
              <p className="border-l-2 border-warning pl-3 text-sm break-words">
                {target
                  ? `This becomes the newest version of “${target.title}”. The older ones stay. `
                  : same && `There is one with this title, changed on ${dayChanged(same)}. `}
                <button
                  type="button"
                  onClick={() => setTarget(target ? undefined : same)}
                  className="font-medium underline underline-offset-4"
                >
                  {target ? 'Add it on its own' : 'Make this its new version'}
                </button>
              </p>
            )}
          </div>
          {form.refusal && (
            <p role="alert" className="ui-error whitespace-pre-line">
              {form.refusal}
            </p>
          )}
          <div className="ui-dialog-buttons">
            <Button variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" busy={form.isSending}>
              {form.isSending ? 'Adding…' : 'Add'}
            </Button>
          </div>
        </form>
        <Messages close="Close" />
      </Dialog>
    </>
  );
}

type FileFieldProps = {
  ref: React.Ref<HTMLInputElement>;
  file: File | undefined;
  error: string | undefined;
  onChange: (file: File) => void;
};

/** The browser's own field, out of sight, because it cannot show the size or a longer name. */
function FileField({ ref, file, error, onChange }: FileFieldProps) {
  const id = useId();
  return (
    <div className="ui-field">
      <div className="relative flex min-w-0 items-center gap-3 rounded-lg border border-border bg-background py-1.5 pr-1.5 pl-3 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring">
        <input
          ref={ref}
          id={id}
          type="file"
          name="file"
          accept=".html,.htm,text/html"
          className="ui-only-read"
          aria-describedby={`${id}-file ${id}-error`}
          aria-invalid={error ? true : undefined}
          onChange={({ currentTarget: { files } }) => files?.[0] && onChange(files[0])}
        />
        <span id={`${id}-file`} className="min-w-0 flex-1">
          <span className="block truncate font-medium">{file?.name ?? 'No file yet'}</span>
          <span className="text-[0.8125rem] text-muted-foreground">
            {file ? (
              <span className="font-figures">{fileSize(file.size)}</span>
            ) : (
              <>
                One HTML page, {megabytes(MOST_BYTES)} MB at most.
                <span className="max-md:hidden"> Or drop it here.</span>
              </>
            )}
          </span>
        </span>
        <label htmlFor={id} className="ui-button ui-button-quiet shrink-0">
          {file ? 'Another file' : 'Choose a file'}
        </label>
      </div>
      <p id={`${id}-error`} role="alert" className="ui-error empty:hidden">
        {error}
      </p>
    </div>
  );
}
