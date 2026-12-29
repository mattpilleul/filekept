# For coding agents

Many single-file HTML apps are now written by coding agents, and nearly all of them reach for `localStorage`. An agent can make such a file keep its own data with one extra step and no change to how it writes the app.

## The instruction

Add this to the project's agent instructions (`AGENTS.md`, `CLAUDE.md`, or the equivalent):

```markdown
When you create or edit a single-file HTML app that stores data in `localStorage`:

1. Write the app normally, using `localStorage` as its only persistence. Do not add export or import code for the data.
2. Run `npx filekept add <file>` once the file is written. Run it again after later edits; it is idempotent and keeps stored data.
3. Do not edit, reformat or move the two `<script>` elements it inserts at the top of `<head>` (`id="filekept"` and `data-filekept`). Put your own scripts after them.
4. To read or change the stored data from the shell, use `npx filekept get <file> [key]` and `npx filekept set <file> <key> <value>`. Never edit the JSON block by hand.
5. If the app stores credentials under names filekept does not recognise, pass `--local "<names>"` so they are never written into the file.
```

## Piping generated HTML

If your generator writes UTF-8 HTML to stdout, pipe it straight into filekept and redirect the result to a new file.

```sh
my-generator | npx filekept add - --ui none > app.html
```

Only HTML goes to stdout. Messages and errors go to stderr. Use `-` as the only file argument and omit `--dry-run`. To update an existing file, use `npx filekept add app.html` so shell redirection cannot truncate it.

## The skill

`skill/SKILL.md` in this package is the same guidance in the Agent Skills format. Copy the `skill` directory into your agent's skills folder (for Claude Code: `.claude/skills/filekept/`).

## Things an agent should know

- The data block is the first thing in the file and can be large. When reading a filekept file to edit the app, skip the two inserted script elements; use `filekept info` to see what the block holds.
- `filekept add --dry-run <file>` reports what would happen without writing.
- A formatter that rewrites the whole file is fine as long as the two elements stay first, the block stays valid JSON, and the runtime stays on one line. If in doubt, run `filekept remove <file>`, format, then `filekept add <file>`: the data block is kept across that.
- Tests that open the file in a headless browser cannot link it to disk (the file dialog is not automatable). To seed state for a test, write it with `filekept set` before opening the page.
