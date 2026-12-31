import { describe, expect, it } from 'vitest';
import {
  canCommandHaveSecret,
  canHaveSecret,
  entryValue,
  newVariable,
  withVariable,
} from './mcp-secrets.js';

describe('canHaveSecret', () => {
  it.each([
    'https://example.com/mcp?page=2#top',
    'https://example.com:8080/@scope/tool',
    'https://user:${PASS}@example.com/?token=${TOKEN}',
    'https://${TOKEN}@example.com',
    'https://${USER}:${PASS}@example.com',
    'https://mcp.supabase.com/mcp?project_ref=abcdefghijklmnopqrst&features=docs%2Cdatabase',
    'https://hooks.slack.com/services/${SLACK_PATH}',
    'https://api.telegram.org/bot${BOT}/getMe',
    'npx -y @modelcontextprotocol/server-filesystem ./docs',
    'uvx --from git+https://github.com/x/serena@v1.0 serena start-mcp-server',
    'uvx --from git+ssh://git@github.com/x/y serena',
    `docker run -i --rm -e API_KEY -u 1000:1000 ghcr.io/x/y@sha256:${'a1'.repeat(32)}`,
    'npx mcp-remote https://example.com/mcp --header "Authorization: Bearer ${TOKEN}"',
    'server --key-file /etc/x.pem --secrets-dir ./s --tokenizer=cl100k --no-auth --author x',
    'server --token ${input:token} --max-tokens=4096',
    'npm run start -- --port 80',
    'curl -H "Authorization: Bearer $TOKEN" x',
    'curl -u "$USER:$PASS" https://example.com',
    'TOKEN=; run fast',
    'curl "https://example.com/mcp?token=$TOKEN"; run',
    'https://example.com/mcp?token=${TOKEN}&page=2',
    'TOKEN=$TOKEN; curl https://example.com/mcp',
    'API_KEY="${KEY}" run --token $TOKEN',
    'export GITHUB_TOKEN=$(gh auth token); ./guard.sh',
    'gh auth token | docker login ghcr.io -u bot --password-stdin',
    'session_id=$(echo "$INPUT" | jq -r .session_id)',
    'export TOKEN=`gh auth token`',
    'token="${TOKEN:-}"; login "$token"',
    `curl -d '{"token": "'"$token"'"}' x`,
    'sshpass -p "$PASS" ssh host',
    'exec server --endpoint=https://"$HOST"/mcp',
  ])('takes %s, which has no literal secret', (text) => {
    expect(canHaveSecret(text)).toBe(false);
  });

  it.each([
    'https://abc@example.com/x',
    `echo ${'://a:b'.repeat(20_000)}`,
    'https://bob:abc@example.com/x',
    'redis://bob:a/b?c@db/0',
    'https://example.com/#access_token=abc',
    'https://example.com/mcp?api%5Fkey=part1?part2',
    'https://example.com/mcp?%61pi_key=abc',
    'https://example.com/mcp?x=%zz',
    'https://example.com/mcp?api%255Fkey=abc',
    'https://example.com/mcp?q=%67hp_abc0123456789',
    'https://example.com/s/MjRhZjQ3OWItNzJhMy00/mcp',
    'https://example.com/s/0c9f1a52-7b1e-4c55-9f0e-1f2a3b4c5d6e/mcp',
    'https://hooks.slack.com/services/T0/B0/abc',
    'https://example.com/x?u=https%3A%2F%2Fhooks.slack.com%2Fservices%2FT0',
    'https://discordapp.com/api/v10/webhooks/12/abc',
    'https://api.telegram.org/bot12:abc/sendMessage',
    'https://x.webhook.office.com/webhookb2/abc',
    'docker -e API_KEY=abc x',
    'server --env=API_KEY=abc',
    'server --api-key abc',
    'server --token -abc',
    'server --key=${KEY}abc',
    'server sk-abcdefghijklmnop',
    'curl --user ci:example-password https://example.com/status',
    'curl -su ci:abc https://example.com',
    'curl -uci:abc https://example.com',
    'curl -H "X-Other: Bearer abc" x',
    'curl -H "Authorization: Basic abc" x',
    'sshpass -p abc ssh host',
    'mysql -pabc db',
    'echo abc | docker login -u bot --password-stdin',
    'echo abc | sudo -S reboot',
    'run --token "a b"',
    'run --pass"word" abc',
    'TOKEN="${TOKEN:-abc}" run',
    "API_KEY='$!Zk8qLm2Xv9' run",
    "API_KEY='$ecret' run",
    String.raw`API_KEY="\$ecret" run`,
    `curl -d '{"password": "abc"}' x`,
    'X=$(curl -H "Authorization: Bearer abc" x)',
    'jdbc:postgresql://h/db?password=abc',
    'Server=h;Password=abc',
    'https://example.com/mcp?token=&Kite9!',
    'https://example.com/mcp?token=${TOKEN},demo',
    'https://example.com/mcp?token=${TOKEN};demo',
    'https://example.com/mcp?token=${TOKEN}|demo',
    'https://example.com/mcp?token=${TOKEN}%2Cdemo',
    'npx mcp-remote https://example.com/mcp?page=2&token=${TOKEN},demo',
    'https://example.com/mcp?auth[key]=true',
    'https://example.com/mcp?sessionToken=1',
    'run --password=;abc',
    'run --password = true',
  ])('does not take %s', (text) => {
    expect(canHaveSecret(text)).toBe(true);
  });

  it('takes no text which is too long to check', () => {
    expect(canHaveSecret('a='.repeat(50_000))).toBe(true);
    expect(canHaveSecret('a'.repeat(100_000))).toBe(true);
    expect(canHaveSecret('mysql '.repeat(20_000))).toBe(true);
  });
});

describe('canCommandHaveSecret', () => {
  it.each([
    ['server', '--password=&Kite9!'],
    ['server', '--password', '&Kite9!'],
    ['server', '--password', '--x'],
    ['server', '--password', 'true'],
    ['server', '--token=${TOKEN}&abc'],
    ['server', 'dbPassword=;'],
    ['server', '--header', 'X-Api-Key: ,abc'],
    ['server', 'set', 'token', '(abc)'],
    ['sh', '-c', 'server --password=&Kite9!'],
  ])('does not take %s %s %s %s', (...parts) => {
    expect(canCommandHaveSecret(parts)).toBe(true);
  });

  it.each([
    ['server', '--password=${PASSWORD}'],
    ['server', '--password', '${PASSWORD}', '--port', '80'],
    ['server', '--header', 'Authorization: Bearer ${TOKEN}'],
    ['server', '--password='],
    ['npx', '-y', '@example/token-server'],
  ])('takes %s %s %s %s', (...parts) => {
    expect(canCommandHaveSecret(parts)).toBe(false);
  });
});

describe('a short option for a password', () => {
  it.each(['db-mcp -u bob -p demo', 'db-mcp -p=demo'])('is found in %s', (line) => {
    expect(canCommandHaveSecret(line.split(' '))).toBe(true);
  });

  it.each([
    'docker run -p 8080:80 x',
    'server -p 3000',
    'db-mcp -p $PASS',
    'npx -y -p @scope/tool tool',
    'npx -p tool run',
    'serve -p ./docs',
  ])('is not seen in %s', (line) => {
    expect(canCommandHaveSecret(line.split(' '))).toBe(false);
  });
});

describe('entryValue', () => {
  it.each([
    ['MAX_TOKENS', '4096'],
    ['LLM_MAX_OUTPUT_TOKENS', '4096'],
    ['NO_AUTH', '1'],
    ['KEYBOARD', 'us'],
    ['AUTHOR', 'Ann'],
    ['TOKEN', ''],
    ['TOKEN', '${TOKEN}'],
    ['Authorization', 'Bearer ${env:TOKEN}'],
    ['DATABASE_URL', 'postgres://bob:${PASS}@db/x'],
    ['OPTIONS', '-a b'],
    ['BYPASS', 'on'],
    ['IMAGE', `node:20@sha256:${'a1'.repeat(32)}`],
    ['PACKAGE', 'npm:tool@1.2.3'],
    ['LOGIN', 'bob'],
    ['LOGIN', '${USER}:${PASS}'],
  ])('keeps %s with "%s"', (name, text) => {
    expect(entryValue(name, text)).toBe('plain');
  });

  it.each([
    ['X-Access', 'demo'],
    ['LOGIN', 'bob:demo'],
    ['PASSWORD', '1234'],
    ['SSHPASS', 'demo'],
    ['DBPWD', 'demo'],
    ['ADMINPW', 'demo'],
    ['KEY1', 'demo'],
    ['OPENAI_KEY2', 'demo'],
    ['DSN', 'root:demo@tcp(db:3306)/x'],
    ['OTHER', 'app:demo@db:5432/x'],
    ['PASSWORD', 'true'],
    ['PASSWORD', '&Kite9!'],
    ['TOKEN_LIMIT', '12'],
    ['licenseKey', 'abc'],
    ['LICENSEKEY', 'abc'],
    ['dbCredentials', 'none'],
    ['CI_WEBHOOK', 'https://example.com/x'],
    ['API_KEY', ' abc'],
    ['API_KEY', ',abc'],
    ['X-Other', 'Bearer abc'],
    ['DATABASE_URL', 'postgres://bob:abc@db/x'],
    ['PG', 'host=h password=abc'],
  ])('replaces the whole value of %s, "%s"', (name, text) => {
    expect(entryValue(name, text)).toBe('secret');
  });

  it('does not know how to replace a secret beside a reference', () => {
    expect(entryValue('Authorization', 'Bearer ${PREFIX}abc')).toBe('unsure');
  });
});

describe('newVariable', () => {
  it('has the names of the server and the key, and is not in use', () => {
    const taken = new Set(['A_B_API_KEY']);

    expect(newVariable('a-b', 'API-KEY', taken)).toBe('A_B_API_KEY_2');
    expect(newVariable('a.b', 'API_KEY', taken)).toBe('A_B_API_KEY_3');
    expect(newVariable('2nd', 'KEY', taken)).toBe('_2ND_KEY');
  });

  it('stands behind the scheme of a header', () => {
    expect(withVariable('Bearer abc', 'X')).toBe('Bearer ${X}');
    expect(withVariable('abc', 'X')).toBe('${X}');
  });
});
