/**
 * filekept command line.
 *
 *   filekept add <file...>      inline the runtime (or update it)
 *   filekept remove <file...>   take the runtime out
 *   filekept info <file>        what the file holds
 *   filekept get <file> [key]   print stored data
 *   filekept set <file> <key> <value>
 *   filekept unset <file> <key>
 */
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { BlockError, VERSION, info, inject, readData, strip, writeData } from './index.ts';

const HELP = `filekept ${VERSION}
localStorage that lives inside your HTML file.

Usage
  filekept add <file...>               Add filekept to HTML files, or update it
  filekept add -                       Read HTML from stdin and write it to stdout (no --dry-run)
  filekept remove <file...>            Remove it (stored data stays unless --purge)
  filekept info <file>                 Show what a file holds
  filekept get <file> [key]            Print stored data (all of it as JSON, or one value)
  filekept set <file> <key> <value>    Store a value ("-" reads the value from stdin)
  filekept unset <file> <key>          Delete a key

Options for add
  --local <patterns>      Keys kept on the device, never in the file (e.g. "draft* cache")
  --portable <patterns>   Keys stored in the file even if they look like credentials
  --adopt                 On first open, bring in what the app already stored in that browser
  --ui none               Hide the status control
  --position <corner>     bottom-right (default), bottom-left, top-right, top-left
  --dry-run               Report what would change without writing

Options
  --purge                 With remove: also delete the stored data
  --json                  With info: machine-readable output
  -h, --help              Show this help
  -v, --version           Show the version
`;

class UsageError extends Error {}

const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

function read(input: string | 0): string {
  const file = input === 0 ? 'stdin' : input;
  let bytes: Buffer;
  try {
    bytes = readFileSync(input);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') throw new UsageError(`${file}: no such file`);
    if (code === 'EISDIR') throw new UsageError(`${file}: is a directory`);
    throw error;
  }
  try {
    return decoder.decode(bytes);
  } catch {
    throw new UsageError(`${file}: not a UTF-8 text file. filekept only writes UTF-8.`);
  }
}

/** Replace a file in one step, so a crash cannot leave it half written. */
function write(file: string, text: string): void {
  const temporary = join(dirname(file), `.${basename(file)}.${process.pid}.tmp`);
  writeFileSync(temporary, text);
  renameSync(temporary, file);
}

const POSITIONS = ['bottom-right', 'bottom-left', 'top-right', 'top-left'] as const;

function patterns(value: string | undefined): string[] | undefined {
  return value === undefined ? undefined : value.split(/[\s,]+/).filter((pattern) => pattern !== '');
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

function size(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} kB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function main(argv: string[]): number {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
      local: { type: 'string' },
      portable: { type: 'string' },
      adopt: { type: 'boolean' },
      ui: { type: 'string' },
      position: { type: 'string' },
      'dry-run': { type: 'boolean' },
      purge: { type: 'boolean' },
      json: { type: 'boolean' },
    },
  });
  if (values.version) {
    console.log(VERSION);
    return 0;
  }
  const [command, ...rest] = positionals;
  if (values.help || command === undefined) {
    console.log(HELP);
    return command === undefined && !values.help ? 1 : 0;
  }

  const need = (count: number, usage: string): void => {
    if (rest.length < count) throw new UsageError(`Usage: filekept ${usage}`);
  };

  switch (command) {
    case 'add': {
      need(1, 'add <file...>');
      if (rest.includes('-')) {
        if (rest.length !== 1) throw new UsageError('When reading from stdin, "-" must be the only file argument.');
        if (values['dry-run']) throw new UsageError('--dry-run cannot be used with stdin.');
      }
      if (values.ui !== undefined && values.ui !== 'none' && values.ui !== 'pill') throw new UsageError('--ui accepts "pill" or "none".');
      if (values.position !== undefined && !POSITIONS.includes(values.position as (typeof POSITIONS)[number])) {
        throw new UsageError(`--position accepts: ${POSITIONS.join(', ')}.`);
      }
      const options: Parameters<typeof inject>[1] = {};
      const local = patterns(values.local);
      const portable = patterns(values.portable);
      if (local !== undefined) options.local = local;
      if (portable !== undefined) options.portable = portable;
      if (values.adopt !== undefined) options.adopt = values.adopt;
      if (values.ui !== undefined) options.ui = values.ui as 'pill' | 'none';
      if (values.position !== undefined) options.position = values.position as (typeof POSITIONS)[number];
      for (const file of rest) {
        const result = inject(read(file === '-' ? 0 : file), options);
        const verb = { added: 'added', updated: `updated to ${VERSION}`, unchanged: 'already up to date' }[result.action];
        if (file === '-') {
          process.stdout.write(result.html);
          console.error(`stdin: ${verb}`);
        } else {
          if (result.action !== 'unchanged' && !values['dry-run']) write(file, result.html);
          console.log(`${file}: ${values['dry-run'] && result.action !== 'unchanged' ? 'would be ' : ''}${verb}`);
        }
        for (const warning of result.warnings) console.error(`  note: ${warning}`);
      }
      return 0;
    }
    case 'remove': {
      need(1, 'remove <file...>');
      for (const file of rest) {
        const source = read(file);
        const result = strip(source, { purge: values.purge === true });
        if (result.html !== source) write(file, result.html);
        if (!result.removedRuntime && !result.removedBlock) console.log(`${file}: nothing to remove`);
        else if (result.keptKeys > 0) console.log(`${file}: removed. The data block was kept (${plural(result.keptKeys, 'key')}); pass --purge to delete it.`);
        else console.log(`${file}: removed`);
      }
      return 0;
    }
    case 'info': {
      need(1, 'info <file>');
      const file = rest[0] as string;
      const details = info(read(file));
      if (values.json) {
        console.log(JSON.stringify(details, null, 2));
        return 0;
      }
      if (!details.hasBlock) {
        console.log(`${file}: filekept is not installed here. Run: filekept add ${file}`);
        return 0;
      }
      const total = details.keys.reduce((sum, entry) => sum + entry.bytes, 0);
      console.log(`${file}`);
      console.log(`  runtime    ${details.runtime ?? 'missing (run "filekept add")'}`);
      console.log(`  revision   ${details.rev}${details.id === null ? ' (not saved from a browser yet)' : ''}`);
      console.log(`  data       ${plural(details.keys.length, 'key')}, ${size(total)}`);
      for (const entry of details.keys) console.log(`    ${entry.key}  ${size(entry.bytes)}`);
      if (details.conflicts.length > 0) console.log(`  conflicts  ${details.conflicts.map((conflict) => conflict.key).join(', ')} (open the file to review)`);
      return 0;
    }
    case 'get': {
      need(1, 'get <file> [key]');
      const data = readData(read(rest[0] as string));
      const key = rest[1];
      if (key === undefined) {
        console.log(JSON.stringify(data, null, 2));
        return 0;
      }
      const value = Object.hasOwn(data, key) ? data[key] : undefined;
      if (value === undefined) {
        console.error(`${rest[0]}: no key "${key}"`);
        return 1;
      }
      console.log(value);
      return 0;
    }
    case 'set': {
      need(3, 'set <file> <key> <value>');
      const [file, key, given] = rest as [string, string, string];
      const value = given === '-' ? readFileSync(0, 'utf8') : given;
      const source = read(file);
      const next = writeData(source, { [key]: value });
      if (next !== source) write(file, next);
      console.log(`${file}: ${next === source ? 'unchanged' : `set "${key}"`}`);
      return 0;
    }
    case 'unset': {
      need(2, 'unset <file> <key>');
      const [file, key] = rest as [string, string];
      const source = read(file);
      const next = writeData(source, { [key]: null });
      if (next !== source) write(file, next);
      console.log(`${file}: ${next === source ? `no key "${key}"` : `removed "${key}"`}`);
      return 0;
    }
    default:
      throw new UsageError(`Unknown command "${command}". Run "filekept --help".`);
  }
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  if (error instanceof UsageError || error instanceof BlockError || (error as { code?: string }).code?.startsWith('ERR_PARSE_ARGS')) {
    console.error(`filekept: ${(error as Error).message}`);
    process.exitCode = 2;
  } else {
    throw error;
  }
}
