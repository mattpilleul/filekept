/** Helpers shared by the browser and CLI tests: temporary files, a static server, sample pages. */
import { createServer, type Server } from 'node:http';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { inject } from '../../src/index.ts';

export function tempDir(): { dir: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'filekept-test-'));
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

/** A page with no script of its own: tests drive `localStorage` from outside. */
export const BLANK_PAGE = '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>Test page</title>\n</head>\n<body>\n<h1>Test page</h1>\n</body>\n</html>\n';

/** Write a page with filekept added and return its path. */
export function writePage(dir: string, name: string, html = BLANK_PAGE, options: Parameters<typeof inject>[1] = {}): string {
  const file = join(dir, name);
  writeFileSync(file, inject(html, options).html);
  return file;
}

export function fileUrl(path: string, windows = process.platform === 'win32'): string {
  return pathToFileURL(path, { windows }).href;
}

/** Serve a directory over HTTP on a free local port. */
export async function serve(dir: string): Promise<{ origin: string; close: () => Promise<void> }> {
  const server: Server = createServer((request, response) => {
    try {
      const name = decodeURIComponent((request.url ?? '/').split('?')[0] as string).replace(/^\/+/, '');
      if (name.includes('..')) throw new Error('bad path');
      const body = readFileSync(join(dir, name));
      response.writeHead(200, { 'content-type': name.endsWith('.html') ? 'text/html' : 'application/octet-stream', 'cache-control': 'no-store' });
      response.end(body);
    } catch {
      response.writeHead(404).end('not found');
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('no port');
  return {
    origin: `http://127.0.0.1:${address.port}`,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

/**
 * Page-side helpers, evaluated in the browser. `fkOpfs(name, text)` creates a
 * file in the origin private file system (a real FileSystemFileHandle with a
 * real createWritable), which stands in for the file on disk because the
 * native picker and permission prompt cannot be driven by automation.
 */
export const PAGE_HELPERS = `
window.fkOpfs = async (name, text) => {
  const root = await navigator.storage.getDirectory();
  const handle = await root.getFileHandle(name, { create: true });
  if (text !== undefined) { const w = await handle.createWritable(); await w.write(text); await w.close(); }
  return handle;
};
window.fkRead = async (name) => (await (await (await navigator.storage.getDirectory()).getFileHandle(name)).getFile()).text();
window.fkBytes = async (name) => Array.from(new Uint8Array(await (await (await (await navigator.storage.getDirectory()).getFileHandle(name)).getFile()).arrayBuffer()));
window.fkWriteBytes = async (name, bytes) => { const h = await window.fkOpfs(name); const w = await h.createWritable(); await w.write(new Uint8Array(bytes)); await w.close(); return h; };
// A switch for the tests: while it is on, the disk refuses every write.
if (window.FileSystemFileHandle) { const create = FileSystemFileHandle.prototype.createWritable; FileSystemFileHandle.prototype.createWritable = function (...args) { return sessionStorage.getItem('fkRefuseWrites') ? Promise.reject(new DOMException('The disk is full.', 'QuotaExceededError')) : create.apply(this, args); }; }
// Write the given text into the file between the moment the next save reads it and the moment it checks it again.
window.fkBeforeRecheck = (name, text) => { const original = FileSystemFileHandle.prototype.getFile; let calls = 0; FileSystemFileHandle.prototype.getFile = async function (...args) { if (++calls === 2) { FileSystemFileHandle.prototype.getFile = original; await window.fkOpfs(name, text); } return original.apply(this, args); }; };
window.fkSettled = async () => { for (let i = 0; i < 200; i++) { if (!filekept.dirty && !filekept.saving) return true; await new Promise(r => setTimeout(r, 25)); } return false; };
// Registered once the page has loaded, as a page's own listeners are: after filekept's.
window.fkEvents = []; window.fkAreas = []; document.addEventListener('DOMContentLoaded', () => window.addEventListener('storage', (e) => (window.fkEvents.push({ key: e.key, oldValue: e.oldValue, newValue: e.newValue }), window.fkAreas.push(e.storageArea === localStorage))));
`;
