# artifacts

What is unusual here. The README has the commands and the layout.

- **An artifact is code that may be hostile.** Read "How an artifact is kept apart" in the
  README before you change a header, the frame, or a route. A new way in or out gets an
  attack in `tests/attack.spec.ts`, which also has to succeed without the protection.
- **The app's own `localStorage` holds that of the artifacts,** each item under `artifact:`,
  the id and a `:`. Only `src/web/kept.ts` reads and writes those. An artifact never says
  which artifact it is: the app knows that from the frame.
- **Never add a `GET` that changes something.** A new tab from an artifact reaches every
  `GET` of the app with the password.
- **Every query on `artifacts` leaves out what has `removed_at`,** but for those in
  `src/server/removing.ts`, the count in `overview.ts` and what came in with a key. What shows
  is the version with the highest number: join it with `newestOf()`. What is in a removed
  folder counts as being in none, and keeps its `folder_id`.
- **What the page and the server both check about a file** is in `src/contract/page.ts`, such
  as its title. The title and the folder that go along with a file are headers.
- **The page makes the id of a new thing,** once per form. So what is sent again after a lost
  answer is there once, and every `PUT` has to be harmless to send twice.
- **What is removed keeps its row,** with a moment in `removed_at`. Only the two `DELETE`s in
  `src/server/removing.ts` remove for good: an artifact that was removed before, and an old
  version with all others that have the same file. The files that no version has go along.
- **A new route that changes something is a `PUT`, `PATCH` or `DELETE`.** A browser asks
  first before it sends one from another site. It sends a `POST` right away when that has no
  body, or one of plain text.
- **A file only comes in through `keep()`,** and is only read from `files`. What changes
  versions or files calls `takeTurn()` first, at the start of its transaction.
- **A query on `files` names its columns,** because `bytes` is up to 5 MB.
- **`/api/with-key/` is open to everyone,** because nginx asks for no password there. So every
  route in `src/server/with-key.ts` goes behind its hook, which looks at the key before the
  body is read. None may remove, move, rename or go back, or a leaked key does what the owner
  cannot undo. The rest of the app counts on the password, and never on a key.
- **A key is only in the page that made it.** It is in no request, no log and no error, and the
  server has its hash.
- **`bin/artifact` runs in the bash 3.2 of a Mac,** and gives the key to the app alone. When a
  check on work cannot be done, it refuses.
- **No real artifact goes in the repo,** also not as an example in a test.
- **`portfolio/` is what Prism shows of this app,** and all of it is public after the merge. Before
  a merge that changes it, `pnpm --dir ../prism check-entry "$PWD"` passes, and Jonas looks at the
  pictures and says yes, every time.
- **The pictures in `portfolio/` come from `pnpm pictures`,** and never from the real app. What they
  show is in `scripts/made-up.ts` and the artifact beside it. A request without an answer there
  stops it, so add one that is made up too.
- **Node comes from pnpm.** `package.json` pins it and pnpm downloads it. Run
  everything through `pnpm`: a bare `node` is the machine's own, which may be
  older.
- **The server's TypeScript is not built.** Node runs `src/server` and
  `src/contract` as they are. So imports name the file with its `.ts`, type
  imports say `import type`, and enums and parameter properties do not work.
- **The server's code is `src/server` and `src/contract`.** Only these two reach
  the image. Code elsewhere works on a laptop, and a route that loads it with
  `import()` fails only when it is live.
- **The server has another port at every `pnpm dev`.** Ask the API through the
  address of the page, as in `http://localhost:5173/api/artifacts`. Vite prints that
  address, and takes the next port when another project runs.
- **The API lives under `/api`,** in every project. What is missing there gets a
  404 as JSON. Any other address gets the page, unless it looks like a file.
- **Every route has a schema for its answer,** in `src/contract`, but for the page of an
  artifact and the file that a key reads, which are HTML. A field that
  the schema does not have is left out of the answer without a word. Put routes
  in a plugin, as in `src/server/artifacts.ts`: the server refuses one that is added
  to the app directly.
- **`contract.json` is written by `pnpm platform contract`,** and holds only the
  routes that say who uses them. Commit it with the change. A change that breaks
  a user fails `pnpm verify`. The README of `@vyoh/platform` says how to rename
  or remove something.
- **`src/contract/others` is written by a command too,** from the contract of
  another project: `pnpm platform contract take <account>/<repo>`. Take it over
  again when `pnpm verify` says that the other project changed.
- **`src/contract` uses `zod/mini`,** because the page loads it too.
- **The page reads with `useQuery(from('/api/…', schema))`,** from `@vyoh/server/query`,
  and changes something with `ask()` from `@vyoh/server/page` in a mutation. Never use
  `fetch`, and write no key by hand. Both check the answer against the contract, and
  their errors say whether asking again can help.
- **A mutation names what it makes old:** `meta: { changes: ['/api/books'] }`. That is the
  address and all below it. An answer is otherwise good for a minute.
- **A list answers with `items` and `next`,** also when it is short. The page reads it
  with `useInfiniteQuery(pagesOf('/api/…', schema))`.
- **Dates come from `@vyoh/server/dates`,** and not from `Intl`, which writes others in
  Safari. A moment has a zone (`z.iso.datetime()`), and a day has none (`z.iso.date()`).
- **Refuse a request with `Refusal`** from `@vyoh/server`. Its text and its list are for
  the visitor. `ask()` gives both to the page, so a form can show each message beside
  its field.
- **Errors in the page end in the log of the server,** as `an error in the page`. An
  error that your own code catches is only there when it calls `report()`.
- **A form is `useForm(schema, …)` from `@vyoh/ui/form`,** with the schema of the contract
  and the `mutateAsync` of a mutation. The browser asks before a tab with something that is
  not sent closes. Inside the app the page has to ask itself: the README of `@vyoh/ui` has
  the code, under "A form".
- **The look is `src/web/look.css`, for the reasons in `docs/look.md`.** When the
  answers there are still empty, ask the owner for them before the first screen.
  Colours, fonts and corners come from the look, with classes such as `bg-card` and
  `text-muted-foreground`: write none of your own in a component. Each colour has
  both of its values in `light-dark()`.
- **Buttons, fields, dialogs, messages, rows that open, the end of a list and the switch
  for light and dark come from `@vyoh/ui`.** Its README has the list. For another look, set a
  token in `look.css` first, and otherwise write a rule on the class of the part in
  `styles.css`. Make a part of your own only when neither is enough. A component that
  is copied from shadcn takes on the look by itself.
- **Icons come from `@vyoh/ui/icons`,** which has all of Lucide, and `Icon` of
  `@vyoh/ui/icon` draws them. Add no other set and draw none by hand. A button with only
  an icon is an `IconButton` with a `label`, for an icon that everyone knows. For anything
  else a word comes first.
- **`checkLook` in `tests/page.spec.ts` measures whether the look can be read.**
  `pnpm verify` refuses a project whose tests do not call it.
- **Only `dependencies` reach the image.** What the server imports goes there.
  What the page imports goes in `devDependencies`, because Vite bundles it.
- **`.github/workflows/pipeline.yml` is the same in every project.** The
  Dockerfile, the checks and the shared settings come from `@vyoh/platform`. A
  change to any of these is a change for all projects, in
  `github.com/sergeantjonas/platform`.
- **After a new version of `@vyoh/platform`, run `pnpm platform update`** and
  commit what it writes. Until then `pnpm verify` can fail at its first check.
  `@vyoh/server` and `@vyoh/ui` always get the same version.
- **Install scripts of dependencies do not run,** and a version must be a day
  old before pnpm installs it. Both are settings in `pnpm-workspace.yaml`. A new
  dependency that needs its script stops the install until it is listed there.
- **A new pnpm version changes two things** in `packageManager`: the number and
  the hash behind it.
- **After a change in `src/server/db/schema.ts`, run `pnpm db:generate`** and
  commit what it writes. A migration that is on `main` is never changed or
  removed: a new one corrects it.
- **Removing or renaming a column, or making one required, takes two merges,**
  because the version from before still runs while a migration does. To remove
  one, the first merge takes it out of `schema.ts`, without `pnpm db:generate`:
  that would drop it right away. When the column is required, that merge also
  needs a migration by hand that makes it optional. Once this is live, the second
  merge runs `pnpm db:generate`. Read "Migrations" in the README of
  `@vyoh/platform` first.
- **A list that can grow comes from `pageOf()`,** as in `src/server/artifacts.ts`, and needs
  an index on the columns it is sorted by. The README of `@vyoh/server` says which.
- **These places are fixed:** `src/server/db/schema.ts`, which exports every
  table, `src/server/db/migrations`, and `src/server/migrate.ts`, which the
  deployer starts.
- **`DATABASE_URL` is set for you,** by `pnpm dev`, in the tests and on the
  server. Every test file has an empty database of its own.
- **`drizzle-orm` and `drizzle-kit` have the exact version that `@vyoh/server`
  asks for.** `pnpm platform update` sets them. Do not change them by hand.
- **The checks `migrations` and `api` need Docker too,** for a database.
- **Run `pnpm verify` before a commit.** Its last two checks need Docker.
