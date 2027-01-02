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

describe('a line of a shell', () => {
  it.each([
    'mkdir -p dist && cp -p a b',
    'bash -c "mkdir -p dist"',
    'cargo test -p core',
    'turbo run build -p web',
    'nx run-many -p web api',
    'pytest -p xdist',
    'unzip -p a.zip notes.txt',
    'tar -p -xf a.tar',
    'rsync -p a b',
    'node -p "1 + 1"',
    'docker compose -p app up',
    'docker run -p 8080:80 x',
    'git diff -p main',
    'claude -p "Check it"',
    'npm run login -p web',
    'cargo test -p login',
    'docker login -u bob --password-stdin',
    'docker login -u bob -p "$PASS"',
    'docker login -u bob && mkdir -p dist',
    'docker ps; cargo test -p login',
    'cqlsh -p',
    'cqlsh -p -u bob',
    'mysql --version && mkdir -p dist',
    'mysql 0<&0 -p${PASS}',
    'docker login 0<&0 -p ${PASS}',
    'redis-cli ping; serve -w dist',
    'docker run --name login -p 8080:80 x',
    'az webapp up --name login -p demo',
    'az webapp up -p demo --name x login',
    'zip -r a.zip . && serve -P',
    'sqlcmd -U bob -P "$PASS"',
    'unzip -P',
    './gradlew zip -Pmode=demo',
    'gradlew.bat zip -Pmode=demo',
    'npm run zip -- -Pproduction',
    'docker run --name zip -P nginx',
    'git checkout zip -P',
    'make zip -Pdemo',
    'echo ok; cp -P zip x',
    'rar a -p a.rar x',
    'rar a -p- a.rar x',
    'curl -H "Authorization:  Bearer $TOKEN" https://example.com',
    'session_id=$(echo "$INPUT" | jq -r .session_id)',
  ])('takes %s', (line) => {
    expect(canHaveSecret(line)).toBe(false);
  });

  /** The same in a hook and in the command of a server */
  const PASSWORDS = {
    'a login to a registry': 'docker login -u bob -p demo',
    'a login with a number': 'podman login -u bob -p 1234',
    'a login in the same word': 'helm registry login -u bob -pdemo',
    'a login in a shell': 'bash -c "cd x && docker login -p demo"',
    'a login beside a reference': 'docker login -p ${PASS}demo',
    'a program for a database': '/usr/bin/cqlsh -u bob -p=demo',
    'an archive': '7z x -pdemo a.7z',
    'a second command': 'mkdir -p dist && mysql -pdemo',
    'a named option': 'tool --password demo',
    'a named option before a tab': 'tool --password\tdemo',
    'a name with two spaces': 'curl -H "X-Api-Key:  demo" https://example.com',
    'a name before a tab': 'curl -H "X-Api-Key:\tdemo" https://example.com',
    'a scheme with two spaces': 'curl -H "Authorization:  Basic  demo" https://example.com',
    'a database option after a tab': 'mysql\t-pdemo',
    'a value with a hyphen at its start': 'docker login -u ci -p=-demo',
    'a program in upper case': 'Docker.exe login -p demo',
    'a login after a switch': 'docker --debug login -p demo',
    'a login after an option with a value': 'docker --context a login -p demo',
    'a login after an option in one word': 'docker -Hunix:///x.sock login -u bob -p demo',
    'a login after an unknown switch': 'skopeo --insecure-policy login -p demo',
    'an archive with -P': 'zip -P demo a.zip x',
    'an archive after sudo': 'sudo -u bob A=b zip -P demo a.zip x',
    'an archive in a condition': 'if true; then zip -P demo a.zip x; fi',
    'an archive after a variable': 'A=b zip -P demo a.zip x',
    'an archive after a program of somebody': 'op run -- zip -P demo a.zip x',
    'a database in a container': 'docker exec db /opt/bin/sqlcmd -U sa -P demo',
    'an archive to unpack': 'unzip -Pdemo a.zip',
    'a database with -P': 'sqlcmd -S db -U sa -P demo -Q "select 1"',
    'a message broker': 'mosquitto_pub -p 1883 -u bob -P demo',
    'an archive with -p in one word': 'unrar x -pdemo a.rar',
    'an archive with names': 'rar a -hpdemo a.rar x',
    'a text with a separator': 'mysql -e "select 1; select 2" -pdemo',
    'a quote in a quote': 'mysql -e "a \\"b; c" -pdemo',
    'a command in a command': 'mysql -h $(a; b) -pdemo',
    'a stream before the option': 'mysql 2>&1 -pdemo',
    'an input stream before the option': 'mysql 0<&0 -pdemo',
    'a file for both streams before the option': 'mysql &>log -pdemo',
    'a login after an input stream': 'docker login 0<&0 -p demo',
    'an archive after a stream': 'zip 2>&1 -P demo a.zip x',
    'a path with a space': '"C:/Program Files/7-Zip/7z.exe" a -pdemo a.7z x',
    'a login with a path with a space': '"/opt/Docker Desktop/bin/docker" login -u bob -p demo',
    'an archive of busybox': 'busybox unzip -P demo a.zip',
    'a command of another user': 'su postgres -c "zip -P demo a.zip x"',
    'a database in a container of podman': 'podman-compose exec db sqlcmd -U sa -P demo',
    'an archive after npm and --': 'npm exec -- zip -P demo a.zip x',
  };

  it.each(Object.entries(PASSWORDS))('finds a password in %s', (_name, line) => {
    expect(canHaveSecret(line)).toBe(true);
    expect(canCommandHaveSecret(['sh', '-c', line])).toBe(true);
  });

  it('has no end of a command in the argument of a server', () => {
    expect(canCommandHaveSecret(['mysql', '-e', 'select 1; select 2', '-pdemo'])).toBe(true);
    expect(canCommandHaveSecret(['sqlcmd', '-Q', 'SELECT 1;', '-P', 'demo'])).toBe(true);
    expect(canCommandHaveSecret(['sshpass', '-e', 'a;b', '-p', 'demo'])).toBe(true);
    expect(canCommandHaveSecret(['sqlcmd', '-Q', 'SELECT 1;', '-P', '${PASS}'])).toBe(false);
    expect(canCommandHaveSecret(['mysql', '-e', 'select 1; select 2', '-P', '3306'])).toBe(false);
    expect(canCommandHaveSecret(['zip', 'a.zip', '(PDF) Report.pdf'])).toBe(false);
    expect(canCommandHaveSecret(['sqlcmd', '-s', ';', '-Q', 'x', '-P', 'demo'])).toBe(true);
  });

  it.each([
    'find . -exec unzip -t {} ; -exec scp -P 2222 {} backup:/incoming/ ;',
    'cmd /c zip --version&&scp -P 2222 a b',
    'CMD.EXE /c zip --version&&scp -P 2222 a b',
    'ssh build unzip -t a.zip; scp -P 2222 a.zip backup:/incoming/',
    '7z a x.7z && ssh -p 22 build',
    '7z a watch && ssh -p 22 build',
  ])('ends a command in the arguments of %s', (line) => {
    expect(canCommandHaveSecret(line.split(' '))).toBe(false);
  });

  it.each([
    ['sqlcmd', '-Q', 'SELECT 1;', '-P', 'watch'],
    ['sqlcmd', '-Q', 'SELECT 1;', '-P', 'ssh'],
    ['zip', 'a.zip', '(PDF) Report.pdf', '-P', 'find'],
  ])('takes no value for a program which runs commands: %s %s', (...parts) => {
    expect(canCommandHaveSecret(parts)).toBe(true);
  });

  it('looks for no program in the target of a mount, also without another argument', () => {
    const mount = ['docker', 'run', '-v', '/srv/a:/zip'];

    expect(canCommandHaveSecret([...mount, '-P', 'nginx'])).toBe(false);
    expect(canCommandHaveSecret([...mount, 'img', 'zip', '-P', 'demo', 'a.zip'])).toBe(true);
  });

  it.each([
    ['-v', '/srv/a:/zip'],
    ['--volume=/srv/a:/zip', '--rm'],
    ['--mount', 'type=bind,source=/srv/a,target=/zip'],
    ['-v', String.raw`C:\data:/zip`],
  ])('takes the target of a mount for no program: %s %s', (option, mount) => {
    const url = 'URL=https://example.org/?a=1&b=2';

    expect(canCommandHaveSecret(['docker', 'run', option, mount, '-e', url, '-P', 'nginx'])).toBe(
      false
    );
  });

  it('counts an unknown option only in the command of a server', () => {
    expect(canHaveSecret('tool -p demo')).toBe(false);
    expect(canCommandHaveSecret(['tool', '-p', 'demo'])).toBe(true);
  });

  it('is read within a second when it is long', () => {
    const start = performance.now();
    for (const part of [
      '-p a ',
      'docker login -p ',
      '7z ',
      'docker ',
      'login ',
      '- ',
      '"',
      "'a' ",
      'a: ',
      'zip ',
    ]) {
      canHaveSecret(part.repeat(8192 / part.length));
    }
    expect(performance.now() - start).toBeLessThan(1000);
  });
});

describe('a text in a variable', () => {
  it('can have the password of a later command', () => {
    expect(canHaveSecret('args="-h localhost -pdemo"; mysql $args')).toBe(true);
    expect(canHaveSecret('NAME="a b"; mysql --version && mkdir -p dist')).toBe(false);
  });
});

describe('the login of HTTPie', () => {
  it.each([
    'http -a "$USER:$PASS" example.com',
    'https -a bob example.com',
    'http -a bob: example.com',
    'curl http://example.com && tool -a b:c',
    'npx http-server -a 127.0.0.1:80',
    'cd src/http && rsync -a host:/srv/x .',
    'rsync ./http -a user:/dest',
    'go run ./cmd/http -addr=:8080',
    'python -m srv --transport http -a 0.0.0.0:8000',
    'bash -c "http example.com/health && rsync -a host:/srv/x ."',
    'http -a "bob:$(pass show a)" example.com',
    'http -a "bob:$(pass show $(cat a))" example.com',
    'http "https://example.com/?a=1&b=2" -a "$USER:$PASS"',
  ])('is no literal in %s', (line) => {
    expect(canHaveSecret(line)).toBe(false);
  });

  it.each([
    ['after a space', 'http -a bob:demo example.com'],
    ['in the same word', 'https -abob:demo example.com'],
    ['with two numbers', 'http GET example.com -a 12:34'],
    ['of a path', '/usr/bin/http -a bob:demo example.com'],
    ['after a package', 'uvx --from httpie http -a bob:demo example.com'],
    ['after a stream', 'http example.com 2>&1 -a bob:demo'],
    ['after another program', 'conda run -n api http -a bob:demo example.com'],
  ])('is found %s', (_name, line) => {
    expect(canHaveSecret(line)).toBe(true);
    expect(canCommandHaveSecret(line.split(' '))).toBe(true);
  });

  it.each([
    ['an address with &', 'http "https://example.com/?a=1&b=2" -a bob:demo'],
    ['a text with a separator', "http --raw 'a; b' -a bob:demo example.com"],
    ['a command', 'http example.com a=$(cat t) -a bob:demo'],
    ['another command', 'cd x && http example.com -a bob:demo'],
    ['the start of a shell', 'bash -c "cd x && http example.com -a bob:demo"'],
    ['a quote in a shell', `bash -c "http 'https://example.com/?a=1&b=2' -a bob:demo"`],
    ['a value with a separator', 'http "https://example.com/?a=1&b=2" -a "bob:de&mo"'],
    ['a variable before a separator', 'http -a "bob:$PASS&demo" example.com'],
    ['a command in quotes', 'echo "$(http -a bob:demo example.com)"'],
    ['a word of more quotes', `bash -c "http -a "bob:demo" 'http://example.com/;x'"`],
  ])('is found after %s', (_name, line) => {
    expect(canHaveSecret(line)).toBe(true);
    expect(canCommandHaveSecret(['sh', '-c', line])).toBe(true);
  });

  it('is looked for in each argument of a server', () => {
    const address = 'https://example.com/?a=1&b=2';
    expect(canCommandHaveSecret(['http', address, '-a', 'bob:demo'])).toBe(true);
    expect(canCommandHaveSecret(['http', address, '-a', 'bob:${PASS}'])).toBe(false);
    const json = '{"a": "b; c"; }';
    expect(canCommandHaveSecret(['http', '--raw', json, '-a', 'bob:demo'])).toBe(true);
    for (const end of [' &&', ';', '\n']) {
      const line = `http example.com/health${end} rsync -a host:/srv/x .`;
      expect(canCommandHaveSecret(['bash', '-c', line])).toBe(false);
    }
  });
});

describe('the user of a container', () => {
  it.each([
    'run --link db:db',
    'run --dns 1.1.1.1 --log-driver none',
    'run --pids-limit 100 --memory-swap 1g',
    'run --cidfile x.cid --stop-timeout 5',
    'create --name x',
    'run --cpu-shares 512 --ipc host',
    'run -c 512 -l a=b -itl c=d -a stdout',
    'run --ip6 ::1 --no-healthcheck --userns=keep-id',
  ])('is known after %s', (start) => {
    expect(canHaveSecret(`docker ${start} -u 1000:1000 x`)).toBe(false);
    expect(canHaveSecret(`docker ${start} x tool -u 1000:1000`)).toBe(true);
  });
});

describe('the user and group of a container as names', () => {
  it.each(['docker run', 'docker compose run --no-deps --build', 'docker run -it'])(
    'are known after %s',
    (start) => {
      expect(canHaveSecret(`${start} --user node:node x`)).toBe(false);
      expect(canHaveSecret(`${start} -u 1000:node x`)).toBe(false);
      expect(canHaveSecret(`${start} x tool --user node:node`)).toBe(true);
    }
  );

  it('are a login for another program', () => {
    expect(canHaveSecret('curl --user node:node example.com')).toBe(true);
  });
});

describe('a command in an address', () => {
  it('has its password also in the form with %20', () => {
    const url = 'https://example.com/mcp?command=redis-cli%20-a%20';
    expect(canHaveSecret(`${url}demo`)).toBe(true);
    expect(canHaveSecret(`${url}\${PASS}`)).toBe(false);
  });
});

describe('podman exec', () => {
  it('has no value after -l, which is the last container', () => {
    expect(canHaveSecret('podman exec -l tool -u 1000:1000')).toBe(true);
  });
});

/** Each pair differs in one thing only. */
describe('a password beside a reference', () => {
  it.each([
    ['https://${USER}:${PASS}@example.com', 'https://${USER}:demo@example.com'],
    ['https://bob:${PASS}@example.com', 'https://bob:${PASS}demo@example.com'],
    ['https://bob:${PASS}@example.com/x', 'https://bob:${PASS},a/b@example.com/x'],
    ['https://${HOST}:${PORT}/@scope/x', 'https://${HOST}:demo/@scope/x'],
    ['${USER}:${PASS}@db:5432/x', '${USER}:demo@db:5432/x'],
    ['bob:${PASS}@db:5432/x', 'bob:${PASS}demo@db:5432/x'],
    ['bob:${PASS}@${HOST}/x', 'bob:demo@${HOST}/x'],
    ['curl -u ${USER}:${PASS} x', 'curl -u ${USER}:demo x'],
    ['curl -u bob:${PASS} x', 'curl -u bob:${PASS}demo x'],
    ['curl -u "$USER:$PASS"; run', 'curl -u "$USER:demo"; run'],
    ['curl --user ${USER}:${PASS} x', 'curl --user ${USER}:demo x'],
    ['curl --user bob:${PASS} x', 'curl --user bob:${PASS}demo x'],
    ['mysql -p${PASS} db', 'mysql -p${PASS}demo db'],
    ['sshpass -p ${PASS} ssh x', 'sshpass -p ${PASS}demo ssh x'],
    ['redis-cli -p 6379', 'redis-cli -a 6379'],
    ['redis-cli -a ${PASS} -p 6379', 'redis-cli -a ${PASS}demo -p 6379'],
    ['docker run -u 1000:1000 x', 'docker run -u 1000:1000demo x'],
    ['docker run --user=1000:1000 x', 'curl --user=1000:1000 x'],
    ['docker exec --user 1000:1000 x', 'docker login --user 1000:1000 x'],
    ['podman run -u 1000:1000 x', 'podman run x curl -u 1000:1000 y'],
    ['podman exec -u1000:1000 x', 'curl -u1000:1000 x'],
    ['docker run -itu 1000:1000 x', 'curl -su 1000:1000 x'],
    ['docker compose run --rm -u 1000:1000 x', 'docker run --rm x -u 1000:1000'],
    ['a && /bin/docker run -u 1000:1000 x', 'docker run x && curl -u 1000:1000 y'],
    ['docker run -v $(pwd):/x -u 1000:1000 y', 'docker run -v $(curl -u 1000:1000 x):/x y'],
    ['docker run -p8080:80 --name x -u 1000:1000 y', 'docker run --name -u 1000:1000 y'],
    ['docker run \\\n  -u 1000:1000 x', 'curl \\\n  -u 1000:1000 x'],
    ['docker run --name=x -u 1000:1000 y', 'docker run --unknown x -u 1000:1000 y'],
    ['docker run -u  1000:1000 x', 'curl -u  1000:1000 x'],
    ['docker run -u 1000:1000 x', 'docker run --proxy-user 1000:1000 x'],
    ['docker run -u $(id -u):$(id -g) x', 'docker run -u $(id -u):demo x'],
  ])('takes %s, but not %s', (valid, literal) => {
    expect(canHaveSecret(valid)).toBe(false);
    expect(canHaveSecret(literal)).toBe(true);
  });

  it.each([
    ['${USER}:${PASS}', '${USER}:demo', 'unsure'],
    ['${USER}', '${USER}:demo', 'unsure'],
    ['${USER}:', '${USER}:demo', 'unsure'],
    ['bob:${PASS}', 'bob:${PASS}demo', 'unsure'],
    ['bob:${PASS}', 'bob:demo', 'secret'],
    ['bob', 'bob:demo', 'secret'],
  ])('keeps the login %s, but not %s', (valid, literal, kind) => {
    expect(entryValue('LOGIN', valid)).toBe('plain');
    expect(entryValue('LOGIN', literal)).toBe(kind);
  });

  it('is found in a long text within a second', () => {
    const start = performance.now();
    for (const part of [
      '${A}:',
      'a:${A}',
      '-u ${A}',
      'a:b',
      '-p ',
      '://a:${A}/',
      '-u 1:2 ',
      'docker run -u 1:2 ',
    ]) {
      const text = part.repeat(8192 / part.length);
      canHaveSecret(text);
      canCommandHaveSecret([text]);
    }
    expect(performance.now() - start).toBeLessThan(1000);
  });

  it('is found in many texts with a lot of names', () => {
    const start = performance.now();
    for (let count = 0; count < 10; count += 1) canHaveSecret('a:'.repeat(4095));
    expect(performance.now() - start).toBeLessThan(2000);
  });
});

/** Each pair differs in one thing only. */
describe('the command which has the option -p', () => {
  it.each([
    [
      ['npx', '-p', 'demo', 'run'],
      ['npx', 'run', '-p', 'demo'],
    ],
    [
      ['npx', '-y', '-p', 'demo'],
      ['npx', '--', '-p', 'demo'],
    ],
    [
      ['npx', '-p', 'a', '-p', 'demo'],
      ['npx', '-y', 'a', '-p', 'demo'],
    ],
    [
      ['npx', 'tsc', '-p', 'demo'],
      ['npx', 'db-mcp', '-p', 'demo'],
    ],
    [
      ['npm', 'exec', '-p', 'demo'],
      ['npm', 'start', '-p', 'demo'],
    ],
    [
      ['uvx', '-p', 'demo', 'tool'],
      ['uvx', 'tool', '-p', 'demo'],
    ],
    [
      ['uvx', '--from', 'a', '-p', 'demo', 'tool'],
      ['uvx', '--from', 'a', 'tool', '-p', 'demo'],
    ],
    [
      ['uvx', '--from', 'a', '-p', 'demo', 'x'],
      ['uvx', '--from', 'a', 'x', '-p', 'demo'],
    ],
    [
      ['cargo', 'run', '-q', '-p', 'demo'],
      ['cargo', 'run', '--', '-p', 'demo'],
    ],
    [
      ['dotnet', 'run', '-p', 'a'],
      ['dotnet', 'run', '-p', 'a', '-p', 'demo'],
    ],
    [
      ['dotnet', 'run', '-p', 'a'],
      ['dotnet', 'x.dll', '-p', 'demo'],
    ],
    [
      ['db-mcp', '-p', '-demo'],
      ['db-mcp', '-p=-demo'],
    ],
    [
      ['mkdir', '-p', 'demo'],
      ['db-mcp', '-p', 'demo'],
    ],
    [
      ['mkdir', 'x', '-p', 'demo'],
      ['db-mcp', 'mkdir', '-p', 'demo'],
    ],
    [
      ['mkdir', '-p', 'demo'],
      ['/opt/npm/db-mcp', '-p', 'demo'],
    ],
    [
      ['/bin/mkdir', '-p', 'demo'],
      ['/bin/db-mcp', '-p', 'demo'],
    ],
    [
      ['cmd', '/c', 'npx.cmd', '-p', 'demo'],
      ['cmd', '/c', 'db-mcp', '-p', 'demo'],
    ],
    [
      ['env', 'A=b', 'npx', '-p', 'demo'],
      ['env', 'A=npx', 'db-mcp', '-p', 'demo'],
    ],
    [
      ['sudo', '-E', 'mkdir', '-p', 'demo'],
      ['sudo', '-E', 'db-mcp', '-p', 'demo'],
    ],
    [
      ['sh', '-c', 'mkdir -p demo'],
      ['sh', '-c', 'db-mcp -p demo'],
    ],
    [
      ['sh', '-c', 'mkdir -p demo'],
      ['sh', '-x', 'mkdir -p demo'],
    ],
    [
      ['sh', '-c', 'cd x && mkdir -p demo'],
      ['sh', '-c', 'mkdir x && db-mcp -p demo'],
    ],
    [['cd x; mkdir -p demo'], ['mkdir x; db-mcp -p demo']],
    [['cd x\nmkdir -p demo'], ['mkdir x\ndb-mcp -p demo']],
    [
      ['Read', 'Bash(mkdir -p demo)'],
      ['Read', 'Bash(db-mcp -p demo)'],
    ],
    [
      ['db-mcp', '-p=${PASS}'],
      ['db-mcp', '-p=demo'],
    ],
    [
      ['db-mcp', '-p'],
      ['db-mcp', '-p', 'demo'],
    ],
  ])('takes %j, but not %j', (valid, literal) => {
    expect(canCommandHaveSecret(valid)).toBe(false);
    expect(canCommandHaveSecret(literal)).toBe(true);
  });

  it.each([
    ['db-mcp -p=${PASS}', 'db-mcp -p=${PASS}demo'],
    ['db-mcp -p ${PASS}', 'db-mcp -p ${PASS}1234'],
    ['docker -p ${PORT}:80', 'docker -p ${PORT}:demo'],
    ['docker -p 127.0.0.1:${PORT}:80', 'docker -p 127.0.0.1:${PORT}80'],
    ['docker -p 127.0.0.1:8080:80', 'docker -p 127.0.0.1:demo:80'],
    ['serve -p ${DIR}/x', 'serve -p ${DIR}x'],
    ['db-mcp -p 3.12', 'db-mcp -p 3.12demo'],
    ['redis-cli -p 6379', 'redis-cli -p demo'],
  ])('takes the value in %s, but not in %s', (valid, literal) => {
    expect(canCommandHaveSecret(valid.split(' '))).toBe(false);
    expect(canCommandHaveSecret(literal.split(' '))).toBe(true);
  });

  it.each([
    [
      ['sh', '-c', 'mkdir -p x;run'],
      ['sh', '-c', 'mkdir -p x;db-mcp -p demo'],
    ],
    [
      ['sh', '-c', 'mkdir -p x&&run'],
      ['sh', '-c', 'mkdir -p x&&db-mcp -p demo'],
    ],
    [
      ['sh', '-c', 'mkdir -p x|run'],
      ['sh', '-c', 'mkdir -p x|db-mcp -p demo'],
    ],
    [
      ['sh', '-c', 'mkdir -p "$(run x)"'],
      ['sh', '-c', 'mkdir -p "$(db-mcp -p demo)"'],
    ],
    [
      ['sh', '-c', 'mkdir -p `run x`'],
      ['sh', '-c', 'mkdir -p `db-mcp -p demo`'],
    ],
    [['mkdir -p demo'], ['db-mcp "a;mkdir" -p demo']],
    [
      ['cmd', '/c', 'cd', 'x', '&&', 'npx', '-p', 'demo'],
      ['cmd', '/c', 'mkdir', '-p', 'x', '&&', 'db-mcp', '-p', 'demo'],
    ],
    [
      ['CMD.EXE', '/c', 'mkdir', '-p', 'x&&run'],
      ['CMD.EXE', '/c', 'mkdir', '-p', 'x&&db-mcp', '-p', 'demo'],
    ],
    [
      ['mkdir', '-p', 'x', '&&', 'run'],
      ['mkdir', '-p', 'x', '&&', 'db-mcp', '-p', 'demo'],
    ],
  ])('takes the line %j, but not %j', (valid, literal) => {
    expect(canCommandHaveSecret(valid)).toBe(false);
    expect(canCommandHaveSecret(literal)).toBe(true);
  });

  it('is not known without a command', () => {
    expect(canCommandHaveSecret(['-p', 'demo'])).toBe(true);
    expect(canCommandHaveSecret(['A=b', '-p', 'demo'])).toBe(true);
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
