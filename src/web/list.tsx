import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { getRouteApi, Link } from '@tanstack/react-router';
import { from, pagesOf } from '@vyoh/server/query';
import { Button } from '@vyoh/ui/button';
import { Icon } from '@vyoh/ui/icon';
import { folderIcon, plusIcon } from '@vyoh/ui/icons';
import { ListEnd } from '@vyoh/ui/list-end';
import { ModeSwitch } from '@vyoh/ui/mode-switch';
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import * as z from 'zod/mini';
import { type Artifact, artifactsSchema, NO_FOLDER, PER_PAGE } from '../contract/artifacts.ts';
import { MOST_TOGETHER, type Overview, overviewSchema } from '../contract/folders.ts';
import { Add } from './add.tsx';
import { Change } from './change.tsx';
import { Drop } from './drop.tsx';
import { ChangeFolder, NewFolder } from './folder-dialog.tsx';
import { FolderChoice, FolderLinks } from './folders.tsx';
import { byMonth, dayInMonth, megabytes } from './format.ts';
import { LIST_TEXTS } from './list-texts.ts';
import { MoreButton } from './more.tsx';
import { Search } from './search.tsx';
import { useTitle } from './title.ts';

/** What stands in the address of the list: the open folder, and what is looked for. */
export type ListSearch = { folder?: string | undefined; q?: string | undefined };

const isFolder = (value: unknown) => value === NO_FOLDER || z.safeParse(z.uuid(), value).success;

/** Leaves out what is no folder, so an address that someone broke still shows a list. */
export function searchOf({ folder, q }: Record<string, unknown>): ListSearch {
  // The router reads `?q=12` as a number and `?q=true` as a yes, when someone wrote it by hand.
  const isWords = ['string', 'number', 'boolean'].includes(typeof q);
  const words = isWords ? String(q).slice(0, 200) : '';
  // Both are named, because the router fills in what is left out with what it read.
  return { folder: isFolder(folder) ? String(folder) : undefined, q: words || undefined };
}

export const listQuery = ({ folder, q }: ListSearch) =>
  pagesOf('/api/artifacts', artifactsSchema, { folder, q });

export const overviewQuery = from('/api/overview', overviewSchema);

const route = getRouteApi('/');

export function ListPage() {
  const search = route.useSearch();
  const { folder, q } = search;
  // The old rows stay until those of another folder or search are there.
  const list = useInfiniteQuery({ ...listQuery(search), placeholderData: keepPreviousData });
  const overview = useQuery(overviewQuery);
  const heading = useRef<HTMLHeadingElement>(null);
  const openFolder = overview.data?.folders.find(({ id }) => id === folder);
  const name = openFolder?.name;
  const [adding, setAdding] = useState<{ file?: File }>();
  const [changing, setChanging] = useState<Artifact>();
  const [isChangingFolder, setChangingFolder] = useState(false);
  const [isMakingFolder, setMakingFolder] = useState(false);
  const navigate = route.useNavigate();
  useTitle(name ? `${name} · Artifacts` : 'Artifacts');

  const newFolder = () => setMakingFolder(true);
  const changeFolder = () => setChangingFolder(true);
  /** What leaves the list takes its button along, so the focus needs another place. */
  const toHeading = () => {
    flushSync(() => {
      setChanging(undefined);
      setChangingFolder(false);
    });
    heading.current?.focus();
  };
  // The button goes when the folders come, so the focus needs another place.
  const askAgain = async () => {
    if ((await overview.refetch()).isSuccess) heading.current?.focus();
  };

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-8 sm:py-10">
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <h1
          ref={heading}
          tabIndex={-1}
          className="text-3xl font-semibold tracking-tight outline-none"
        >
          Artifacts
        </h1>
        <div className="flex items-center gap-2.5">
          {/* On a phone the title and “Add” leave no room for it, so it is at the end there.
              The margin is for its border, or the header would be 2 px higher. */}
          <div className="-my-px max-sm:hidden">
            <ModeSwitch />
          </div>
          <Button onClick={() => setAdding({})}>
            <Icon of={plusIcon} />
            Add
          </Button>
        </div>
      </header>
      <div className="mt-6 gap-10 md:grid md:grid-cols-[12rem_minmax(0,1fr)]">
        <div className="max-md:hidden">
          {overview.data && (
            <FolderLinks
              overview={overview.data}
              open={folder}
              onNew={newFolder}
              onChange={changeFolder}
            />
          )}
        </div>
        <div className="min-w-0">
          <div className="flex gap-2.5">
            <Search key={folder} q={q} label={searchLabel(folder, name)} />
            {overview.data && (
              <FolderChoice
                overview={overview.data}
                open={folder}
                onNew={newFolder}
                onChange={changeFolder}
              />
            )}
          </div>
          <p role="status" className="ui-only-read">
            {/* Below the list something else says how many more came. */}
            {q && list.data && list.data.length <= PER_PAGE && !list.isPlaceholderData
              ? `${list.data.length}${list.hasNextPage ? ' or more' : ''} found`
              : ''}
          </p>
          <div className={list.isPlaceholderData ? 'opacity-60' : undefined}>
            {list.data && (
              <Months artifacts={list.data} withFolder={!folder} onChange={setChanging} />
            )}
            {list.data?.length === 0 && !list.isPlaceholderData && (
              <Nothing {...search} isGone={isGone(folder, overview.data)} />
            )}
          </div>
          <ListEnd
            key={`${folder} ${q}`}
            className="mt-6"
            list={list}
            // The line below it would move away each time that someone gets near.
            onlyByHand
            texts={LIST_TEXTS}
          />
          {overview.data && <Room {...overview.data} />}
          {/* While it is asked again it has no error. */}
          {overview.errorUpdateCount > 0 && !overview.data && (
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <p role="alert" key={overview.errorUpdateCount}>
                The folders did not come.
              </p>
              <Button variant="outline" busy={overview.isFetching} onClick={askAgain}>
                Ask for the folders
              </Button>
            </div>
          )}
          <div className="mt-4 sm:hidden">
            <ModeSwitch />
          </div>
        </div>
      </div>
      <Drop
        text={`Drop the page to add it${name ? ` to ${name}` : ''}`}
        onFile={(file) => setAdding({ file })}
      />
      {adding && (
        <Add
          dropped={adding.file}
          folders={overview.data?.folders}
          folder={folder}
          onClose={() => setAdding(undefined)}
        />
      )}
      {changing && (
        <Change
          artifact={changing}
          folders={overview.data?.folders}
          onClose={() => setChanging(undefined)}
          onSaved={(after) => (isInList(after, search) ? setChanging(undefined) : toHeading())}
          onRemoved={toHeading}
        />
      )}
      {isChangingFolder && openFolder && (
        <ChangeFolder
          folder={openFolder}
          onClose={() => setChangingFolder(false)}
          onRemoved={() => {
            toHeading();
            void navigate({ search: {} });
          }}
        />
      )}
      {isMakingFolder && (
        <NewFolder
          onClose={() => setMakingFolder(false)}
          onDone={({ id }) => {
            setMakingFolder(false);
            return navigate({ search: { folder: id } });
          }}
        />
      )}
    </main>
  );
}

/** Whether it is still in the open folder, with what is looked for in its title. */
const isInList = ({ folder: its, title }: Artifact, { folder, q = '' }: ListSearch) =>
  (folder === undefined || folder === (its?.id ?? NO_FOLDER)) &&
  title.toLowerCase().includes(q.toLowerCase());

function searchLabel(folder: string | undefined, name: string | undefined): string {
  if (folder === NO_FOLDER) return 'Search outside folders';
  return name ? `Search in ${name}` : 'Search in titles';
}

/** An address can name a folder that was removed since. */
const isGone = (folder: string | undefined, overview: Overview | undefined) =>
  folder !== undefined &&
  folder !== NO_FOLDER &&
  overview !== undefined &&
  !overview.folders.some(({ id }) => id === folder);

function Nothing({ folder, q, isGone }: ListSearch & { isGone: boolean }) {
  if (isGone) {
    return (
      <p className="mt-6 max-w-prose text-muted-foreground">
        This folder is not there.{' '}
        <Link to="/" className="font-medium text-foreground underline underline-offset-4">
          Show all artifacts
        </Link>
      </p>
    );
  }
  return (
    <p className="mt-6 max-w-prose break-words text-muted-foreground">
      {q
        ? `Nothing with “${q}” in its title.`
        : folder
          ? 'Nothing in here yet.'
          : 'Nothing here yet. Drop a page here, or choose one with “Add”.'}
    </p>
  );
}

/** How full it is, with a warning while there is still room for some files. */
function Room({ used, removed }: Overview) {
  return (
    <p className="mt-8 flex flex-wrap items-center gap-x-2 font-figures text-[0.8125rem] text-muted-foreground">
      <span>
        {megabytes(used)} of {megabytes(MOST_TOGETHER)} MB
      </span>
      {used >= MOST_TOGETHER * 0.8 && (
        <span className="font-sans font-medium text-warning">nearly full</span>
      )}
      {removed > 0 && (
        <>
          <span aria-hidden="true">·</span>
          <Link
            to="/removed"
            className="inline-flex min-h-11 items-center underline underline-offset-4 hover:text-foreground sm:min-h-8"
          >
            {removed} removed
          </Link>
        </>
      )}
      <span aria-hidden="true">·</span>
      <Link
        to="/keys"
        className="inline-flex min-h-11 items-center underline underline-offset-4 hover:text-foreground sm:min-h-8"
      >
        Keys
      </Link>
    </p>
  );
}

type OnChange = { onChange: (artifact: Artifact) => void };
type MonthsProps = OnChange & { artifacts: readonly Artifact[]; withFolder: boolean };

function Months({ artifacts, withFolder, onChange }: MonthsProps) {
  return [...byMonth(artifacts)].map(([month, ofMonth]) => (
    <section key={month} aria-label={month} className="mt-5">
      <h2 className="pb-1.5 text-sm font-semibold">{month}</h2>
      <ul className="divide-y divide-border border-t border-foreground">
        {ofMonth.map((artifact) => (
          <li key={artifact.id} className="flex items-center gap-1">
            <Row artifact={artifact} withFolder={withFolder} />
            <MoreButton
              label={`Change ${artifact.title}`}
              className="-mr-2"
              onClick={() => onChange(artifact)}
            />
          </li>
        ))}
      </ul>
    </section>
  ));
}

/** On a phone the title has a line of its own, and the rest stands below it. */
function Row({ artifact, withFolder }: { artifact: Artifact; withFolder: boolean }) {
  const { id, title, folder, versions, changedAt } = artifact;
  return (
    <Link
      to="/a/$id"
      params={{ id }}
      className="group flex min-h-12 min-w-0 flex-1 flex-col justify-center py-1.5 sm:min-h-11 sm:flex-row sm:items-baseline sm:justify-start sm:gap-4 sm:py-2.5"
    >
      <span className="min-w-0 font-medium break-words decoration-1 underline-offset-4 group-hover:underline sm:flex-1">
        {title}
      </span>
      <span className="flex gap-3 text-[0.8125rem] text-muted-foreground sm:contents">
        {withFolder && (
          <span className={`truncate sm:w-28 ${folder ? '' : 'max-sm:hidden'}`}>
            {folder && <Icon of={folderIcon} className="mr-1" />}
            {folder?.name}
          </span>
        )}
        <span
          className={`shrink-0 font-figures sm:w-24 sm:text-right ${versions > 1 ? '' : 'max-sm:hidden'}`}
        >
          {versions > 1 && `${versions} versions`}
        </span>
        <time dateTime={changedAt} className="shrink-0 font-figures sm:w-16 sm:text-right">
          {dayInMonth(artifact)}
        </time>
      </span>
    </Link>
  );
}
