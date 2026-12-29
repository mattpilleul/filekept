# Changelog

All notable changes to this project are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## Unreleased

### Added

- `filekept add -` reads UTF-8 HTML from stdin and writes the result to stdout, with messages on stderr.

## 0.1.0 (2026-12-29)

First version.

### Added

- Runtime that replaces `window.localStorage` with an object backed by a JSON block inside the HTML file.
- Saving into the file in place through the File System Access API (Chrome and Edge on desktop), with a per-key merge, a read-back check after every write, and conflict records when two sides changed the same key.
- Drafts in the browser's own storage, one entry per key, so nothing is lost before the file is linked or in browsers that cannot write files. Tabs of the same file share them, and the linked tab saves for all.
- Before replacing the file, a save checks that no other program wrote it since it was read.
- Download of an updated copy, rebuilt from the file's real source.
- Rule that keeps keys and values that look like credentials on the device (`data-local`, `data-portable` to adjust).
- Status control with the current state, the next step, conflicts and device-only keys. `data-ui="none"` hides it.
- `window.filekept` API and `filekept` event.
- Command line: `add`, `remove`, `info`, `get`, `set`, `unset`.
- Node API: `inject`, `strip`, `readData`, `writeData`, `info`.
- Two example apps and an agent skill.

### Known limits

- Only `localStorage` is covered.
- Saving in place is not available in Firefox, Safari or mobile browsers, nor on pages served from a website (other than `localhost`).
- A tab that is not linked does not see changes made to the file by other programs until it is reloaded.
- The native file picker step is not covered by automated tests.
