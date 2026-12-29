// The shapes of keys that say themselves what they are. A password in plain words passes.
// None may take longer than the length of the file, which is up to 5 MB: so each one starts
// where a word starts (`(?<!…)`), and a long row of letters is read once.
const SHAPES: readonly (readonly [name: string, shape: RegExp])[] = [
  ['a private key', /-----BEGIN [A-Z ]{0,40}PRIVATE KEY(?: BLOCK)?-----/],
  ['a key of this app', /(?<![\w-])artifacts_[\w-]{43}(?![\w-])/],
  ['a key of GitHub', /(?<!\w)(?:gh[pousr]_[A-Za-z0-9]{36}|github_pat_\w{60})/],
  ['a key of GitLab', /(?<![\w-])glpat-[\w-]{20}/],
  ['a key of Anthropic', /(?<![\w-])sk-ant-[\w-]{20}/],
  ['a key of OpenAI', /(?<![\w-])sk-(?:proj|svcacct|admin)-[\w-]{20}/],
  ['a key of AWS', /(?<!\w)(?:AKIA|ASIA)[A-Z0-9]{16}(?!\w)/],
  ['a key of Google', /(?<![\w-])AIza[\w-]{35}(?![\w-])/],
  ['a key of Stripe', /(?<!\w)[rs]k_live_[A-Za-z0-9]{20}/],
  ['a token of Slack', /(?<![\w-])xox[abposr]-[\w-]{10}/],
  ['a token of npm', /(?<!\w)npm_[A-Za-z0-9]{36}(?!\w)/],
  ['a session token', /(?<![\w-])eyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}/],
  [
    'an address with a password',
    /(?<![a-z0-9+.-])[a-z][a-z0-9+.-]*:\/\/[^\s:/@"'`<>${}]{1,64}:[^\s:/@"'`<>${}]{3,64}@/i,
  ],
];

/** What in a file looks like a secret, each with the line that it is on. */
export function secretsIn(file: Uint8Array): string[] {
  const text = new TextDecoder().decode(file);
  return SHAPES.flatMap(([name, shape]) => {
    const at = text.search(shape);
    return at < 0 ? [] : [`${name} on line ${text.slice(0, at).split('\n').length}`];
  });
}
