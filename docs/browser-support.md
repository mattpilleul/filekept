# Browser support

## Summary

| | Chrome, Edge (desktop) | Firefox | Safari, mobile browsers |
|---|---|---|---|
| App runs, reads the data in the file | yes | yes | expected, not tested |
| Changes kept across reloads | yes | yes | expected, not tested |
| Saves into the file in place | yes, after choosing the file once | no | no |
| Download a copy with the data inside | yes | yes | expected, not tested |

## What was tested, and how

- **Chrome 159 on macOS**: the full automated suite, in headless mode through the DevTools protocol.
- **Firefox on macOS**: one automated smoke test (`test/browser/firefox.test.ts`): the app runs from a local file, the replacement is in place, drafts survive a reload, the status control offers the download, the file on disk is untouched, and the page can read its own source (which the download needs).
- **Edge**: not tested separately. It shares Chrome's engine and implements the same API.
- **Safari, Chrome on Android, any browser on iOS**: not tested. The runtime only uses long-established features there (`localStorage`, shadow DOM, `Blob` downloads), so it is expected to work in download mode. Reports are welcome.
- **Windows and Linux**: not tested by hand. CI is configured to run the suite on Linux and Windows.

## Saving in place

Writing into the file uses the File System Access API (`showOpenFilePicker`, `FileSystemFileHandle.createWritable`), available in Chromium-based desktop browsers since version 86. Firefox and Safari do not implement the pickers.

What to expect in Chrome and Edge:

1. **Once per file**, you click the status control and choose the file in the system dialog, then confirm that the page may edit it. A page cannot find out where it was opened from, which is why you have to point at the file. filekept checks that you picked the right one (same name, same document) and refuses otherwise.
2. The handle is remembered in the browser (IndexedDB), keyed by the file's path.
3. **On later visits**, if the browser still grants access, saving resumes silently. If not, the control reads **Resume saving** and one click restores it. How long a grant lasts is decided by the browser and its settings, not by filekept.
4. If the file is moved or renamed, the remembered handle no longer matches. The data is still in the file; link it again from its new place.

Some Chromium-based browsers ship with this API turned off (Brave is reported to, behind a flag). filekept then behaves as in Firefox.

**Not covered by automated tests:** the system file dialog and the permission prompt themselves, because the DevTools protocol cannot answer them. The tests use a handle from the origin private file system, which has the same interface. [CONTRIBUTING.md](../CONTRIBUTING.md#manual-check) has the manual procedure. It was last carried out in full on 2026-12-29 in Chrome on macOS, on a real file: every step passed.

## Download mode

Where the page cannot write files, changes live in the browser's storage for that file path, and **Download updated file** produces a copy of the file with the current data inside. Replace your file with it (or keep both).

To build that copy filekept needs the file's original source. On hosted pages and in Firefox the page can read it by itself. In Chrome, a page opened from disk cannot, so the download first asks you to pick the file (read-only).

## Hosted pages

filekept also works on a page served over HTTP(S). The data block in the served file is the starting state; changes are kept per visitor in their browser, and each visitor can download their own copy. It does not write to your server.

Saving in place is not offered there, in any browser. A visitor's file and the site's copy are two different files: on the next visit the page would start from the site's copy again, and the file on disk would be left behind. To keep a file of your own, download a copy and open that copy from your disk.

Pages served from this machine (`localhost`, `127.0.0.1`, `[::1]`) are treated like local files, because a preview server serves the very file that gets written.
