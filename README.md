# artifacts

Keeps my Claude artifacts, each in a sandbox of its own.

For own use, without support. It has no licence.

It shows a list of artifacts, and each one in a frame that cannot reach the app. Only the
owner gets in, with the password that nginx asks for.

## Adding an artifact

Drop a page anywhere on the list, or choose one with "Add". It gets the title that is in the
file, unless you type one, and that one stays when a new file comes. For a title that is there
already, the form offers to make the file a new version of that artifact.

"…" on a row changes the title or the folder, and removes. What was removed is under
"removed" below the list, with its versions, and can come back until it is removed for good.
It takes room until then. A removed folder leaves what was in it, outside folders, and puts it
back when it comes back.

It also works from a terminal:

```sh
curl --fail-with-body --user NAME --header 'content-type: text/html' \
  --upload-file page.html \
  "https://artifacts.vyoh.gg/api/artifacts/$(uuidgen | tr A-Z a-z)/file"
```

`NAME` is the one that nginx knows, and `curl` asks for the password. The id is made up here, so sending the same command again
with that id gives the artifact a new version. Two headers can go along: `artifact-title`,
written as in an address (`%20` for a space), and `artifact-folder` with the id of a folder.

- **One HTML file of 5 MB at most,** in UTF-8, that starts with `<!doctype html>` or
  `<html>`. A comment may stand before that, in the first 64 kB. An artifact of more files
  does not work.
- **The newest version shows,** and the older ones stay. "Version 3" above an artifact lists
  them, and takes a new one. Going back to one adds it again as the newest. The same file
  twice in a row gives no new version. An old version can go for good, with all others that
  have the same content, also in another artifact.
- **All files together are 300 MB at most,** with older versions and removed artifacts. A
  content that is there more than once counts once.
- **Scripts, styles and fonts** load from the hosts that claude.ai allows its artifacts.
  Data and pictures from elsewhere do not, and neither does `window.claude`.
- **A link to another site** opens in a new tab.
- **What an artifact keeps in `localStorage`** stays in that browser, up to about 500 kB. It
  is in no backup, and no other browser has it. An older version sees it and changes nothing
  of it. `sessionStorage` is gone when the page closes, and an artifact has no cookies and no
  IndexedDB. `window.name` is in use for this, so one that names its frame itself loses that
  name when it loads itself again.
- **Real artifacts never go in this repo.** It is public, and those can be private.

## From a Claude session

`bin/artifact` stores a page from the disk, finds what is there and reads it. It needs `jq`,
and a link to it in a folder of the `PATH`:

```sh
ln -s ~/dev/artifacts/bin/artifact ~/.local/bin/artifact
artifact put page.html --folder Learning --note "Adds the part on stale answers"
artifact put page.html --id 28a498b4-…      # a new version, also with its whole address
artifact list caching
artifact get 28a498b4-… > page.html
```

- **It uses a key,** which the owner makes in the app under "Keys". The page shows it once and
  sends only its hash. `artifact key` then asks for it, and puts it in the keychain of the Mac.
- **A key finds, reads, adds and replaces.** It does not remove, move, rename or go back. So
  whatever comes in with it can be undone in the app, where each key lists that.
- **A key adds at most 100 MB in 24 hours,** and each version counts for 50 kB at least.
  Removing gives nothing back.
- **The server refuses a page with the shape of a known key,** such as one of GitHub or AWS. A
  password in plain words passes. The form in the app only warns.
- **The command refuses work.** In a repo for work it does nothing at all. Before it stores a
  page it also looks at the folder of the file, and for the words in `~/.claude/work/words.txt`,
  which count inside longer words too. One that is cut by a tag, as in `ro<b>ad</b>`, passes.
  So does one in the base64 of a picture or a font, where a short word stands by chance. Other
  base64 is searched as it stands, and never decoded.
  `~/.claude/bin/git-identities.sh` says which repo is work. When one of these is missing, it
  refuses everything.
- **Each version says which key it came with,** and the project and the session as the command
  names them. Nobody checks those two.

The key goes to one address, `/api/with-key/`, which nginx opens without its password. The app
refuses whoever has no key there before it reads the file. What nginx lets through is in
`infra`: only an address that is written plainly, or a path such as
`/api/artifacts/..%2fwith-key%2f` would reach the rest of the app.

## How an artifact is kept apart

An artifact is a page with code of its own, and the browser would send the password along
with whatever it asks of the app. Four things stop that, and each alone is not enough:

1. **The header of the artifact** (`src/server/policy.ts`) puts it in a sandbox, and lets it
   load only from a short list of hosts.
2. **The header of the app's own pages** says that a frame in them can go to an artifact and
   nowhere else, and that no page can show the app in a frame.
3. **An artifact only goes to a frame.** Opened by itself, its address leads to the app. A
   browser says which it is only over HTTPS, and Safari from 16.4 on.
4. **`@vyoh/server` refuses a change** that a page of another site sends, and a page in a
   sandbox counts as one. So a `GET` may never change anything here.

**What it keeps in the browser goes through the app,** because in its sandbox it has no
storage. A script in front of it (`src/server/page/stand-in.js`) takes the place of
`localStorage`:

- **The app gives it what it kept,** in the name of its frame, and only its own. It never
  gets to the storage of the app itself.
- **It tells what changes in a message.** The app looks at which frame sent that, and not at
  what it says, and keeps it for the artifact that it made that frame for
  (`src/web/kept.ts`).
- **An artifact could lead its frame to another one,** with a made-up name. So a name counts
  only when the browser says that the page of that artifact in the app filled the frame
  (`Sec-Fetch-Site` with `Referer`, because Firefox lets an artifact get past the first), or
  when it has a mark that the server writes in the pages of that artifact alone. An artifact
  that loads itself again has that mark. Without both, as in Safari before 16.4 or in a
  browser that sends no `Referer`, nothing is kept.

`tests/attack.spec.ts` attacks the app from an artifact, in the engines of Chrome, Safari
and Firefox, and does each attack once without all this. Two ways out stay open: a new tab
after a click, and WebRTC. Only what is in the artifact or typed there can leave that way.

## Working on it

You need pnpm and Docker. pnpm fetches the right Node itself: the version is in
`package.json`, and the Node on your machine is not used or changed.

```sh
pnpm dev                # the page on http://localhost:5173, the API behind it
pnpm verify             # the checks a change has to pass
pnpm format             # fixes formatting and what the linter can fix
pnpm platform contract  # writes contract.json, after a change to a route that others use
pnpm db:generate        # writes a migration, after a change to a table
pnpm pictures           # takes the pictures in portfolio/ again, with made-up data
```

`pnpm dev` gives the server a free port, so two projects can run at once. The page
of the second one is then on the next port, which Vite prints.

`pnpm verify` stops at the first check that fails. A name runs one check alone,
such as `pnpm verify api`. The checks are:

1. `setup`: the project fits the installed version of `@vyoh/platform`, and its
   tests measure its look. When it does not fit, `pnpm platform update` writes what
   is missing.
2. `format`: formatting and lint
3. `types`: types
4. `contract`: `contract.json` fits the routes and breaks nothing for its users
5. `api`: API tests
6. `build`: build of the page and the image, with the page's size
7. `page`: page tests against that image, at phone size in WebKit and at desktop
   size in Chromium, and the attacks in Firefox too

The last one fetches the browsers the first time. `pnpm pictures` needs them too, and makes
`dist/web` again.

In a project that uses the contract of another one, `copies` comes after
`contract`: the other project still does what the copy says. The README of
`@vyoh/platform` says how to take one over.

Between `contract` and `api` comes `migrations`: the migrations make the tables
that the code names, and the version from before can work after each of them.

## The database

It is Postgres, in Docker on this machine. `pnpm dev` starts it and runs the
migrations that wait. Its data stays until `pnpm platform database reset`. The
tests have databases of their own.

To change a table, change `src/server/db/schema.ts`, run `pnpm db:generate`, and
commit the folder that this writes. `pnpm dev` runs it the next time it starts.
While a migration runs on the server, the version from before still answers. So
removing, renaming or requiring a column takes two merges. The README of
`@vyoh/platform` says how, under "Migrations".

## The pipeline

GitHub runs `pnpm verify` on every pull request. After a merge it runs it again
on `main`, uploads the tested image to `ghcr.io` under the hash of its commit,
and brings it live at `artifacts.vyoh.gg`. That last job is skipped until the
repo has a variable `DEPLOYS` with the value `on`.

`pnpm platform launch` sets all of this up. It takes two runs, and says after the
first one what to do in between.

```sh
pnpm run deploy <commit>   # goes back to a commit, and holds the next merges
pnpm run deploy --release  # ends the hold with the newest commit of main
```

Going back holds the deploys, because the next merge would bring the fault back.
A merge during a hold still uploads its image, and its run then fails and says
how to release the hold.

## Where things are

| Path             | What                                                         |
| ---------------- | ------------------------------------------------------------ |
| `platform.jsonc` | name, address and audience of the project                    |
| `contract.json`  | what other projects may use, written by a command            |
| `src/contract/`  | the shape of what the API answers, shared by server and page |
| `src/server/`    | the API                                                      |
| `src/web/`       | the page, with its look in `look.css`                        |
| `docs/look.md`   | what the look is for                                         |
| `portfolio/`     | what the site with all my apps shows of this one             |
| `scripts/`       | takes the pictures for it, from the built page               |
| `tests/`         | API tests (`*.test.ts`), page and image tests (`*.spec.ts`)  |
| `.github/`       | the pipeline, the same in every project                      |

The server is `@vyoh/server`: it answers `/health` with the commit and the
deploy number, and serves the built page. The checks, the image and the deploy
are `@vyoh/platform`. The button, and what else projects share of how they look, is
`@vyoh/ui`.
