import { describe, expect, it } from 'vitest';
import { SecretVariables } from './mcp-secrets.js';

function url(text: string): string {
  return new SecretVariables([]).url('s', text);
}

function command(...parts: string[]): string[] {
  return new SecretVariables([]).command('s', parts);
}

function env(values: Record<string, unknown>): Record<string, string> {
  return new SecretVariables([]).entries('s', 'env', values);
}

describe('SecretVariables', () => {
  it.each([
    'https://example.com/mcp?page=2#top',
    'https://example.com:8080/@scope/tool',
    'https://user:${PASS}@example.com/?token=${TOKEN}',
    'https://${TOKEN}@example.com',
    'postgres://bob@db:5432/x',
    'postgres://bob:@db/x',
    'https://@example.com',
    'https://hooks.slack.com/services/${SLACK_PATH}',
    'https://api.telegram.org/bot${BOT}/getMe',
  ])('leaves %s as it is', (text) => {
    expect(url(text)).toBe(text);
  });

  it.each([
    ['https://abc@example.com/x', 'https://${S_URL_USER}@example.com/x'],
    ['https://abc:@example.com/x', 'https://${S_URL_USER}:@example.com/x'],
    ['redis://bob:a:b@db', 'redis://bob:${S_URL_PASSWORD}@db'],
    ['redis://bob:a/b?c@db/0', 'redis://bob:${S_URL_PASSWORD}@db/0'],
    [
      'https://example.com/#access_token=abc',
      'https://example.com/#access_token=${S_URL_ACCESS_TOKEN}',
    ],
    ['https://example.com/s/ghp_abcdefghijkl/mcp', '${S_URL}'],
    ['https://hooks.slack.com/services/T0/B0/abc', '${S_URL}'],
    ['https://discord.com/api/webhooks/12/abc', '${S_URL}'],
    ['https://discordapp.com/api/v10/webhooks/12/abc', '${S_URL}'],
    ['https://api.telegram.org/bot12:abc/sendMessage', '${S_URL}'],
    ['https://x.webhook.office.com/webhookb2/abc', '${S_URL}'],
  ])('replaces the secret of %s', (text, expected) => {
    expect(url(text)).toBe(expected);
  });

  it('replaces the secrets of arguments', () => {
    expect(command('docker', '-e', 'API_KEY=abc', '-e', 'MODE=fast')).toEqual([
      'docker',
      '-e',
      'API_KEY=${S_API_KEY}',
      '-e',
      'MODE=fast',
    ]);
    expect(command('x', '--header', 'Authorization: Bearer abc')[2]).toBe(
      'Authorization: Bearer ${S_AUTHORIZATION}'
    );
    expect(command('x', 'sk-abcdefghijklmnop')[1]).toBe('${S_ARG_1}');
    expect(command('x', '--token', '--verbose')).toEqual(['x', '--token', '--verbose']);
    expect(command('x', '--key=${KEY}')).toEqual(['x', '--key=${KEY}']);
  });

  it.each([
    'API_KEY=abc run',
    'run --token "a b"',
    'curl -H "Authorization: abc" x',
    'curl -H "Authorization: Bearer abc" x',
    'export GITHUB_PAT="abc"; run',
    "run --token='abc' now",
    'psql postgres://bob:abc@db/x',
    'export API_KEY="abc"; srv',
    'DATABASE_URL=postgres://u:abc@db/x srv',
    'curl https://example.com?api_key=abc',
    'curl -d "$TEXT" https://hooks.slack.com/services/T0/B0/abc',
    'TOKEN="${TOKEN:-abc}" run',
    "API_KEY='$!Zk8qLm2Xv9' run",
    "API_KEY='$(Zk8qLm2Xv9' run",
    "API_KEY='$(abc)' run",
    "API_KEY='`abc' run",
    "API_KEY='$ecret' run",
    'API_KEY="$!Zk8qLm2Xv9" run',
    'API_KEY=$(Zk8qLm2Xv9 run',
    "run --password '$!Zk8qLm2Xv9'",
    "run --password '$(abc)'",
    `curl -d '{"password": "$!Zk8qLm2Xv9"}' x`,
    'X=$(curl -H "Authorization: Bearer abc" x)',
  ])('replaces the whole shell line %s', (line) => {
    expect(command('sh', '-c', line)[2]).toBe('${S_ARG_2}');
  });

  it.each([
    'npm run start -- --port 80',
    'curl -H "Authorization: Bearer $TOKEN" x',
    'TOKEN=; run fast',
    'API_KEY="${KEY}" run --token $TOKEN',
    'export GITHUB_TOKEN=$(gh auth token); ./guard.sh',
    'session_id=$(echo "$INPUT" | jq -r .session_id)',
    'export TOKEN=`gh auth token`',
    'run --token "$(cat file)" --password $1',
    'token="${TOKEN:-}"; login "$token"',
    `curl -d '{"token": "'"$token"'"}' x`,
    `curl -d '{"token": "'$(cat file)'"}' x`,
    'TOKEN=$(<file) SESSION=$? run',
    'TOKEN=$(python3 get_token.py) run',
    'TOKEN="$(base64 -w0 key.pem)" run',
    'SESSION=$(sha256sum x) run',
    'run --token $(oauth2l fetch)',
    'TOKEN="$("$HOME/bin/token")" run',
    'curl "$URL" -H "Authorization: Bearer $(gh auth token)"',
    'curl https://hooks.slack.com/services/$SLACK_PATH',
  ])('leaves the shell line %s, which has no literal secret', (line) => {
    expect(command('sh', '-c', line)[2]).toBe(line);
  });

  it.each([
    ['--env=API_KEY=abc', '--env=API_KEY=${S_API_KEY}'],
    [
      'DATABASE_URL=postgres://u:abc@db/x',
      'DATABASE_URL=postgres://u:${S_DATABASE_URL_PASSWORD}@db/x',
    ],
    ['--db-url=postgres://u:abc@db/x', '--db-url=postgres://u:${S_DB_URL_PASSWORD}@db/x'],
    ['--url=https://h/mcp?api_key=abc', '--url=https://h/mcp?api_key=${S_URL_API_KEY}'],
    ['--header=Authorization:abc', '--header=Authorization:${S_AUTHORIZATION}'],
    ['jdbc:postgresql://h/db?password=abc', 'jdbc:postgresql://h/db?password=${S_JDBC_PASSWORD}'],
    ['Server=h;Password=abc', 'Server=${S_SERVER}'],
    ['AccountName=a;AccountKey=abc', 'AccountName=${S_ACCOUNTNAME}'],
    ['h;Password=abc;x=1', '${S_ARG_1}'],
    ['{"apiKey":"abc"}', '${S_ARG_1}'],
  ])('replaces the secret in the argument %s', (text, expected) => {
    expect(command('x', text)[1]).toBe(expected);
  });

  it.each([
    'ghcr.io/x/auth-mcp:latest',
    'auth-mcp:1.2.0',
    'C:/work',
    '--mode=fast',
    'a:b',
    '--auth=none',
    '--tokenizer=cl100k',
    'PASSWORD_FILE=/run/secrets/x',
  ])('leaves the argument %s', (text) => {
    expect(command('x', text)[1]).toBe(text);
  });

  it('leaves a path after a flag', () => {
    const parts = ['x', '--key-file', '/etc/x.pem', '--secrets-dir', './s'];

    expect(command(...parts)).toEqual(parts);
  });

  it('checks a very long argument as a whole', () => {
    const pairs = 'a='.repeat(20_000);

    expect(command('x', pairs)[1]).toBe(pairs);
    expect(command('x', `${pairs};token=abc`)[1]).toBe('${S_ARG_1}');
  });

  it('finds a secret inside the text of a variable', () => {
    expect(
      env({ PG: 'host=h password=abc', JDBC: 'jdbc:postgresql://h/db?password=abc', OPTS: '-a b' })
    ).toEqual({
      PG: '${PG}',
      JDBC: 'jdbc:postgresql://h/db?password=${S_JDBC_PASSWORD}',
      OPTS: '-a b',
    });
  });

  it('takes numbers and switches for no secrets, unless the name is a password', () => {
    const values = {
      MAX_TOKENS: 4096,
      USE_TOKEN: 'true',
      AUTHOR: 'Ann',
      TOKEN: '',
      PASSWORD: 1234,
    };

    expect(env(values)).toEqual({
      MAX_TOKENS: '4096',
      USE_TOKEN: 'true',
      AUTHOR: 'Ann',
      TOKEN: '',
      PASSWORD: '${PASSWORD}',
    });
  });

  it('gives different values with one name an own variable', () => {
    const notes: string[] = [];
    const secrets = new SecretVariables(notes);

    const taken = ['one', 'one', 'two', 'three'].map(
      (value) => secrets.entries('s', 'env', { API_KEY: value })['API_KEY']
    );

    expect(taken).toEqual(['${API_KEY}', '${API_KEY}', '${S_API_KEY}', '${S_API_KEY_2}']);
    expect(notes[2]).toContain('Set the variable S_API_KEY to it.');
  });

  it.each([
    'https://example.test/mcp?api%5Fkey=s3cret&page=2',
    'https://example.test/mcp?%61pi_key=s3cret',
    'https://example.test/mcp?api%5Fkey%zz=s3cret',
    'https://example.test/mcp?q=%67hp_s3cret0123456789',
    'https://example.test/x?u=https%3A%2F%2Fhooks.slack.com%2Fservices%2Fs3cret',
  ])('reads the encoded text of %s', (url) => {
    const notes: string[] = [];
    const cleaned = new SecretVariables(notes).url('web', url);
    expect(cleaned).toContain('${WEB_URL_');
    expect(cleaned + notes.join('\n')).not.toContain('s3cret');
  });
});
