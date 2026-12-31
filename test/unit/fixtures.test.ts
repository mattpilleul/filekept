import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { fileUrl, tempDir } from '../support/fixtures.ts';

test('fileUrl roundtrips native paths with spaces and URL delimiters', () => {
  const temp = tempDir();
  try {
    const path = join(temp.dir, 'my page#100%.html');
    const url = new URL(fileUrl(path));
    assert.equal(url.protocol, 'file:');
    assert.equal(url.hash, '');
    assert.equal(fileURLToPath(url), path);
  } finally {
    temp.cleanup();
  }
});

test('fileUrl handles Windows drive and UNC paths on any test host', () => {
  assert.equal(
    fileUrl('C:\\Users\\Ada\\my page#100%.html', true),
    'file:///C:/Users/Ada/my%20page%23100%25.html',
  );
  assert.equal(
    fileUrl('\\\\server\\share\\my page.html', true),
    'file://server/share/my%20page.html',
  );
});
