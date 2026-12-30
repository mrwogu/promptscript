import { configTextHoldsCredential, holdsCredential } from '../credentials.js';

/** Each row is a case name and a config text, split at ` :: `. */
function cases(rows: string[]): string[][] {
  return rows.map((row) => row.split(' :: '));
}

describe('configTextHoldsCredential', () => {
  it.each(
    cases([
      'a git token :: registry: { git: { url: https://h.example/r, auth: { token: dummy } } }',
      'an HTTP token :: registry:\n  auth:\n    type: bearer\n    token: dummy',
      'a numeric token :: registry: { auth: { token: 12345 } }',
      'a literal default :: registry: { auth: { token: "${TOKEN:-dummy}" } }',
      'a password in a URL :: registry: { url: "https://bot:dummy@h.example/r" }',
      'a user name alone in a URL :: registries: { "@x": "https://dummy@h.example/o/r" }',
      'a user name with an empty password :: registry: { url: "https://dummy:@h.example/r" }',
      'a password after a variable user :: registry: { url: "https://${U}:dummy@h.example/r" }',
      'an SSH password :: registry: { git: { url: "ssh://git:dummy@h.example/r" } }',
      'a password without a scheme :: registries: { "@x": "bot:dummy@gitlab/org/r" }',
      'a token without a scheme :: registries: { "@x": dummy@github.com/org/r }',
      'a fallback URL :: registries: { "@x": { url: a, fallbackUrl: "https://u:dummy@h/r" } }',
      'a URL in another key :: eval: { providers: { a: { baseUrl: "https://u:dummy@h/v1" } } }',
      'a URL inside a text :: output: { header: "see https://u:dummy@h.example/x" }',
      'a URL in a list :: input: { include: ["https://u:dummy@h.example/x"] }',
      'a URL as a key :: "https://u:dummy@h.example/x": 1',
      'an alias of a token :: a: &a { token: dummy }\nregistry: { auth: *a }',
      'broken YAML with a token :: registry:\n  auth:\n    "token": dummy\n  - x',
      "broken YAML with a URL :: url: 'bot:dummy@h.example/o/r'\n\t- [",
      'a duplicate key beside a token :: a: 1\na: 2\nauth: { token: dummy }',
      'a commented-out token :: registry:\n  auth:\n    # token: dummy\n    tokenEnvVar: T',
      'a token in a trailing comment :: a: 1 # token: "dummy"',
      'a commented-out flow map :: # auth: { type: bearer, token: dummy }',
      'a commented-out token after CRLF :: # token: dummy\r\na: 1',
      'a commented-out URL :: # url: "https://u:dummy@h.example/r"\na: 1',
      "a commented-out URL without a scheme :: # '@x': bot:dummy@gitlab/org/r",
      'a token beside a URL :: registry: { url: https://h.example, token: dummy }',
      'a merged token :: a: &a { token: dummy }\nregistry: { auth: { <<: *a } }',
      'a token in a list :: a: [{ b: { token: dummy } }]',
      'a token at Azure DevOps :: a: https://dummy@dev.azure.com/org/p/_git/r',
      'a password at Azure DevOps :: a: https://org:dummy@dev.azure.com/org/p/_git/r',
      'a default which YAML reads as a comment :: a: { b: 1 }\ntoken: ${TOKEN:-#dummy}',
      'a default which YAML reads as a tag :: token: ${TOKEN:-!dummy}',
      'a default which YAML reads as an anchor :: token: ${TOKEN:-&dummy}',
      'a default which YAML reads as null :: token: ${TOKEN:-null}',
      'a commented default with a number sign :: # token: ${TOKEN:-#dummy}',
      'a URL as a default :: url: ${URL:-https://u:dummy@h.example/r}',
      'a userinfo as a default :: url: https://${LOGIN:-u:dummy@}h.example/r',
      'a map as a default :: registry: { auth: ${AUTH:-{ token: dummy }} }',
      'a binary token :: token: !!binary ZHVtbXk=',
      'a list of tokens :: token: [dummy]',
      'a commented map as a default :: # auth: ${AUTH:-{ token: dummy }}',
      'a password default with a number sign :: url: https://u:${P:-#d}@h.example/r',
      'a token default beside a duplicate key :: x: { ${A:-a}: 1, ${B:-a2}: 2 }\ntoken: ${T:-#d}',
    ])
  )('finds %s', (_name, text) => {
    expect(configTextHoldsCredential(text)).toBe(true);
  });

  it.each(
    cases([
      'tokenEnvVar :: registry: { auth: { type: bearer, tokenEnvVar: TOKEN } }',
      'a placeholder token :: registry: { auth: { token: ${TOKEN} } }',
      'an empty token :: registry: { auth: { token: "" } }',
      'a null token :: registry: { auth: { token: } }',
      'a placeholder password :: registry: { url: "https://x-token:${TOKEN}@h.example/r" }',
      'a placeholder user :: registry: { url: "https://${TOKEN}@h.example/r" }',
      'an scp address :: registry: { git: { url: "git@github.com:org/sub/r.git" } }',
      'an SSH user :: registry: { git: { url: "ssh://git@h.example/org/r" } }',
      'a git user without a scheme :: registries: { "@x": git@h.example/org/r }',
      'plain URLs and an e-mail :: a: https://h.example/@x\nb: ask a@h.example\nc: "@scope/pkg"',
      'a value that holds itself :: a: &a [*a]',
      'broken YAML without a credential :: registries: { "@x": github.com/o/r }\n  tokenEnvVar: [a',
      'an empty file :: ',
      'a sentence with the word token :: # Token: see the docs\n# the token is read from CI',
      'a comment about tokenEnvVar :: # tokenEnvVar: GITHUB_TOKEN\n# GITHUB_TOKEN: set in CI',
      'a commented placeholder token :: # token: ${VAR}\n# token: "${VAR}"',
      'a commented empty or stand-in token :: # token:\n# token: ""\n# token: <token>\n# token: ***',
      'commented addresses :: # git@github.com:org/r.git\n# https://h.example/r a@h.example',
      'a number sign inside a value :: a: https://h.example/r#token',
      'an Azure DevOps clone URL :: a: https://org@dev.azure.com/org/p/_git/r',
      'an Azure DevOps URL in a comment :: # url: https://org@dev.azure.com/org/p/_git/r',
      'an Azure DevOps URL without a scheme :: a: org@dev.azure.com/org/p/_git/r',
      'a map under a token key :: token: { env: VAR }',
      'an empty default :: token: ${TOKEN:-}',
      'an Azure DevOps URL with an empty password :: a: https://org:@dev.azure.com/org/p',
      'a list of variables under a token key :: token: ["${A}", "${B}"]',
      'a scheme as a default :: url: "${PROTO:-ssh}://git@h.example/o/r"',
      'a git user as a default :: url: "${GIT_USER:-git}@h.example/o/r"',
      'an Azure path as a default :: url: "https://acme@dev.azure.com/${ORG:-acme}/p/_git/r"',
      'an Azure user as a default :: url: "https://${ORG:-acme}@dev.azure.com/acme/p/_git/r"',
      'keys as defaults beside a token variable :: x: { ${A:-a}: 1, ${B:-b}: 2 }\ntoken: ${T}',
      'a default which closes a quote :: a: "x${A:-"}',
    ])
  )('accepts %s', (_name, text) => {
    expect(configTextHoldsCredential(text)).toBe(false);
  });
});

const ADDRESSES_WITH_SECRET = [
  'https://h.example/o/r?token=dummy',
  'https://h.example/o/r?private_token=dummy',
  'https://h.example/o/r?access_token=dummy',
  'https://h.example/o/r?a=1&token=dummy',
  'https://h.example/o/r?sv=1&sig=dummy',
  'https://h.example/o/r?X-Amz-Signature=dummy',
  'https://h.example/o/r?key=dummy',
  'https://h.example/o/r?password=dummy',
  'https://h.example/o/r?client_secret=dummy',
  'https://h.example/o/r#access_token=dummy',
  'https://h.example/o/r?tok%65n=dummy',
  'https://h.example/o/r?accessToken=dummy',
  'https://h.example/o/r?api_key=dummy',
  'https://h.example/o/r?apiKey=dummy',
  'https://h.example/o/r?APIKEY=dummy',
  'https://h.example/o/r?X-Auth-Token=dummy',
  'https://h.example/o/r?AWSAccessKeyId=dummy',
  'https://h.example/o/r?client.secret=dummy',
  'https://h.example/o/r?pass=dummy',
  'https://h.example/o/r?pat=dummy',
  'https://h.example/o/r?jwt=dummy',
  'https://h.example/o/r?token=${T:-dummy}',
  'https://u:a/dummy@h.example/o/r',
  'https://u:a#dummy@h.example/o/r',
  'https://u:a?dummy@h.example/o/r',
  'https://u:/dummy@h.example/o/r',
  'https://u:a/dummy@h.example',
  'u:a/dummy@h.example/o/r',
  'u:a#dummy@h.example/o/r',
];

const ADDRESSES_WITHOUT_SECRET = [
  'https://h.example/o/r?ref=main',
  'https://h.example/o/r?author=me',
  'https://h.example/o/r?design=a',
  'https://h.example/o/r?monkey=a',
  'https://h.example/o/r?keyword=a',
  'https://h.example/o/r?path=a',
  'https://h.example/o/r?compass=a',
  'https://h.example/o/r?code=a',
  'https://h.example/o/r?token=${T}',
  'https://h.example/o/r?token=',
  'https://u:${P}@h.example/o/r',
  'https://h.example/o/@scope/r',
  'https://h.example/o/r@1.2.0',
  'https://h.example:8443/o/r@1.2.0',
  'https://h.example:${PORT}/o/r@1.2.0',
  'http://[::1]:8080/o/r@1.2.0',
  'http://localhost:port/@scope/r',
  'git@h.example:o/r.git',
  'ssh://git@h.example:2222/o/r.git',
  'https://org@dev.azure.com/org/p/_git/r',
  'https://h.example/o/r/tree/main/@a/b',
  'C:/registry/pkg@1.0.0/x',
  'registry:pkg/name@1.2.0',
];

/** An address as a value, quoted for YAML, and in a comment. */
function placed(address: string): string[] {
  return [`a: '${address}'`, `# url: ${address}\na: 1`];
}

describe('configTextHoldsCredential on addresses', () => {
  it.each(ADDRESSES_WITH_SECRET.flatMap(placed))('finds the secret in %s', (text) => {
    expect(configTextHoldsCredential(text)).toBe(true);
  });

  it.each(ADDRESSES_WITHOUT_SECRET.flatMap(placed))('accepts %s', (text) => {
    expect(configTextHoldsCredential(text)).toBe(false);
  });

  it.each(placed('https://u:123/dummy@h.example/o/r'))(
    'accepts a password which looks like a port: %s',
    (text) => {
      expect(configTextHoldsCredential(text)).toBe(false);
    }
  );

  it.each(placed('https://a/dummy@h.example/o/r'))(
    'accepts a token with a slash which looks like a path: %s',
    (text) => {
      expect(configTextHoldsCredential(text)).toBe(false);
    }
  );
});

const SECRET_NAMES = (
  'signingkey encryptionkey masterkey licensekey gpgkey ' +
  'tokens token1 token2 githubtoken gitlabtoken ghtoken gittoken mytoken usertoken ' +
  'deploytoken readtoken authkey apikeys accesskeyid awsaccesskeyid sessionkey deploykey ' +
  'dbpassword userpassword newpassword secrets sigv4 token[] token%5B%5D api:key api~key ' +
  'api+key bearer sas'
).split(' ');
const PLAIN_NAMES = (
  'author authority design monkey turkey keyword keyboard sign signal assignee tokenizer ' +
  'hotkeys secretary bypass patch pattern passage path compass dispatch branch ref tag'
).split(' ');

describe('configTextHoldsCredential on parameter names', () => {
  it.each(SECRET_NAMES)('finds the secret in ?%s=', (name) => {
    expect(configTextHoldsCredential(`a: 'https://h.example/o/r?${name}=dummy'`)).toBe(true);
  });

  it.each(PLAIN_NAMES)('accepts ?%s=', (name) => {
    expect(configTextHoldsCredential(`a: 'https://h.example/o/r?${name}=dummy'`)).toBe(false);
  });
});

const MEGABYTE = 1_048_576;

function fill(part: string): string {
  return part.repeat(Math.ceil(MEGABYTE / part.length));
}

describe('configTextHoldsCredential on hostile input', () => {
  // One row per regular expression and way to make it backtrack. Quadratic time takes minutes.
  it.each([
    ['a long word', fill('a')],
    ['URLs without a userinfo', fill('://')],
    ['a long userinfo', `https://${fill('a@')}`],
    ['a long host after a userinfo', `https://u@${fill('a')}`],
    ['open placeholders', fill('${A:-')],
    ['many defaults', fill('${A:-b} ')],
    ['open password defaults', fill('://a:${a:-')],
    ['a long placeholder name', `\${${fill('a')}`],
    ['many at signs', fill('a@')],
    ['many parameters', `a/?${fill('key&')}`],
    ['many encoded characters', `a/?${fill('%65')}=1`],
    ['many colons and at signs', `a:b/${fill('c@')}`],
    ['many short words', fill('a/b:c ')],
    ['a long bare host', `a@${fill('a')}`],
    ['spaces after a token key', `token${fill(' ')}[`],
    ['many number signs', fill(' #')],
    ['repeated commented tokens', `# ${fill('token:')} z`],
    ['spaces after a commented token key', `# token:${fill(' ')}z z`],
    ['spaces after a commented token', `# token: a${fill(' ')}z`],
  ])(
    'answers %s in linear time',
    (_name, text) => {
      expect(() => configTextHoldsCredential(text)).not.toThrow();
    },
    20_000
  );
});

describe('holdsCredential', () => {
  it('reads placeholders in values that were parsed without expansion', () => {
    expect(holdsCredential({ auth: { token: '${TOKEN}' } })).toBe(false);
  });
});
