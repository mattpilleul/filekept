/** The command line, run as a child process against the built dist/cli.js. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { tempDir } from '../support/fixtures.ts';

const CLI = fileURLToPath(new URL('../../dist/cli.js', import.meta.url));
const VERSION = (JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string }).version;
const temp = tempDir();
after(() => temp.cleanup());

let counter = 0;
const APP = '<!doctype html>\n<html>\n<head>\n<meta charset="utf-8">\n<title>App</title>\n</head>\n<body>\n<script>localStorage.setItem("n", "1")</script>\n</body>\n</html>\n';
function fresh(content: string | Buffer = APP): string {
  const file = join(temp.dir, `app-${++counter}.html`);
  writeFileSync(file, content);
  return file;
}

function run(args: string[], input?: string | Buffer): { out: string; err: string; status: number | null } {
  const result = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', input });
  return { out: result.stdout, err: result.stderr, status: result.status };
}

test('--version and --help', () => {
  assert.equal(run(['--version']).out.trim(), VERSION);
  const help = run(['--help']);
  assert.equal(help.status, 0);
  for (const word of ['add', 'remove', 'info', 'get', 'set', 'unset', '--adopt', '--purge']) assert.ok(help.out.includes(word), word);
  assert.equal(run([]).status, 1, 'no command prints help and fails');
});

test('add, then add again', () => {
  const file = fresh();
  const first = run(['add', file]);
  assert.deepEqual([first.status, first.out.trim()], [0, `${file}: added`]);
  const text = readFileSync(file, 'utf8');
  assert.ok(text.includes('id="filekept"') && text.includes(`data-filekept="${VERSION}"`));
  assert.ok(text.indexOf('data-filekept') < text.indexOf('localStorage.setItem("n"'), 'the runtime comes before the app script');
  assert.equal(run(['add', file]).out.trim(), `${file}: already up to date`);
  assert.equal(readFileSync(file, 'utf8'), text);
  assert.deepEqual(readdirSync(temp.dir).filter((name) => name.endsWith('.tmp')), [], 'no temporary file is left behind');
});

test('add - writes only the transformed HTML to stdout, even on a second pass', () => {
  const source = '\uFEFF' + APP.trimEnd().replace('App', 'Café').replaceAll('\n', '\r\n');
  const file = fresh(source);
  const options = ['--ui', 'none', '--local', 'draft*', '--adopt'];
  assert.equal(run(['add', file, ...options]).status, 0);
  const first = run(['add', '-', ...options], source);
  assert.equal(first.status, 0);
  assert.equal(first.out, readFileSync(file, 'utf8'));
  assert.match(first.err, /added/);
  const again = run(['add', '-', ...options], first.out);
  assert.equal(again.status, 0);
  assert.equal(again.out, first.out);
  assert.match(again.err, /already up to date/);
});

test('add - rejects invalid UTF-8, --dry-run and mixed inputs before writing', () => {
  const file = fresh();
  const cases: [string[], string | Buffer, RegExp][] = [
    [['add', '-'], Buffer.from([0xff]), /UTF-8/],
    [['add', '-', '--dry-run'], APP, /--dry-run/],
    [['add', file, '-'], APP, /only file/],
    [['add', '-', '-'], APP, /only file/],
  ];
  for (const [args, input, pattern] of cases) {
    const result = run(args, input);
    assert.deepEqual([result.status, result.out], [2, '']);
    assert.match(result.err, pattern);
  }
  assert.equal(readFileSync(file, 'utf8'), APP);
});

test('add --dry-run writes nothing', () => {
  const file = fresh();
  assert.equal(run(['add', '--dry-run', file]).out.trim(), `${file}: would be added`);
  assert.equal(readFileSync(file, 'utf8'), APP);
});

test('add takes several files and its options', () => {
  const [a, b] = [fresh(), fresh()];
  const result = run(['add', a, b, '--local', 'draft* cache', '--portable', 'token', '--ui', 'none', '--adopt']);
  assert.equal(result.status, 0);
  for (const file of [a, b]) {
    const text = readFileSync(file, 'utf8');
    for (const attribute of ['data-local="draft* cache"', 'data-portable="token"', 'data-ui="none"', 'data-adopt=']) assert.ok(text.includes(attribute), attribute);
  }
});

test('set, get, unset and info', () => {
  const file = fresh();
  run(['add', file]);
  assert.equal(run(['set', file, 'todos', '["a","b"]']).out.trim(), `${file}: set "todos"`);
  assert.equal(run(['set', file, 'todos', '["a","b"]']).out.trim(), `${file}: unchanged`);
  assert.equal(run(['set', file, 'note', '-'], 'from stdin </script>').status, 0);
  assert.equal(run(['get', file, 'todos']).out, '["a","b"]\n');
  assert.equal(run(['get', file, 'note']).out, 'from stdin </script>\n');
  assert.deepEqual(JSON.parse(run(['get', file]).out), { note: 'from stdin </script>', todos: '["a","b"]' });
  const missing = run(['get', file, 'nope']);
  assert.deepEqual([missing.status, missing.err.trim()], [1, `${file}: no key "nope"`]);
  const details = JSON.parse(run(['info', file, '--json']).out) as { rev: number; runtime: string; keys: { key: string }[] };
  assert.deepEqual([details.rev, details.runtime, details.keys.map((entry) => entry.key)], [2, VERSION, ['note', 'todos']]);
  const text = run(['info', file]).out;
  assert.match(text, /revision\s+2/);
  assert.match(text, /2 keys/);
  assert.equal(run(['unset', file, 'note']).out.trim(), `${file}: removed "note"`);
  assert.equal(run(['unset', file, 'note']).out.trim(), `${file}: no key "note"`);
  // The app's own markup is untouched by all of this.
  assert.ok(readFileSync(file, 'utf8').endsWith('<body>\n<script>localStorage.setItem("n", "1")</script>\n</body>\n</html>\n'));
});

test('remove keeps data unless --purge', () => {
  const file = fresh();
  run(['add', file]);
  run(['set', file, 'a', '1']);
  assert.match(run(['remove', file]).out, /data block was kept \(1 key\)/);
  assert.equal(run(['get', file, 'a']).out, '1\n');
  assert.equal(run(['remove', file, '--purge']).out.trim(), `${file}: removed`);
  assert.equal(readFileSync(file, 'utf8'), APP);
  assert.equal(run(['remove', file]).out.trim(), `${file}: nothing to remove`);
});

test('info on a file without filekept says how to add it', () => {
  const file = fresh();
  assert.match(run(['info', file]).out, /not installed here/);
});

test('mistakes get a short message and exit code 2', () => {
  const file = fresh();
  const cases: [string[], RegExp][] = [
    [['add', join(temp.dir, 'missing.html')], /no such file/],
    [['add', temp.dir], /is a directory/],
    [['frobnicate', file], /Unknown command "frobnicate"/],
    [['add'], /Usage: filekept add/],
    [['set', file, 'only-key'], /Usage: filekept set/],
    [['add', file, '--ui', 'big'], /--ui accepts/],
    [['add', file, '--position', 'middle'], /--position accepts/],
    [['add', file, '--nope'], /nope/],
    [['get', file], /no filekept data block|Run .*add/i],
  ];
  for (const [args, pattern] of cases) {
    const result = run(args);
    assert.equal(result.status, 2, args.join(' '));
    assert.match(result.err, pattern, args.join(' '));
    assert.equal(result.err.includes('    at '), false, 'no stack trace: ' + args.join(' '));
  }
  assert.equal(readFileSync(file, 'utf8'), APP);
});

test('a file that is not UTF-8 is refused and left alone', () => {
  const bytes = Buffer.concat([Buffer.from(APP, 'latin1'), Buffer.from([0xe9, 0xff])]);
  const file = fresh(bytes);
  const result = run(['add', file]);
  assert.equal(result.status, 2);
  assert.match(result.err, /not a UTF-8 text file/);
  assert.deepEqual(readFileSync(file), bytes);
});

test('a damaged data block is reported and never overwritten', () => {
  const file = fresh();
  run(['add', file]);
  const damaged = readFileSync(file, 'utf8').replace('"data": {}', '"data": {oops}');
  writeFileSync(file, damaged);
  for (const args of [['set', file, 'a', '1'], ['get', file], ['info', file], ['add', file]]) {
    const result = run(args);
    assert.equal(result.status, 2, args.join(' '));
    assert.match(result.err, /not valid JSON/, args.join(' '));
  }
  assert.equal(readFileSync(file, 'utf8'), damaged);
});
