This release lets each note choose its own Python interpreter and fixes notes that sometimes failed to load after Obsidian had been open for a while.

## What's New

- **Per-note Python interpreter**: set `codesuite.python` in a note's frontmatter to an absolute path or a path relative to the note's folder, e.g. `.venv/bin/python`. The selected virtualenv is activated for that run (#108, closes #106, thanks @rflgrt for the request).
- **Use the .venv interpreter beside the note** (off by default): picks up `.venv/bin/python` (`.venv\Scripts\python.exe` on Windows) next to the note when the note has no override. Otherwise CodeSuite uses the global Python path, then `python3`.
- If a chosen interpreter can't start, the block output names the resolved path and the launch error.

## Bug Fixes

- Opening a note no longer leaves the previous note's content in the editor while the tab title changes. CodeSuite used to rebuild code-block widgets in every open editor on each note switch, layout change and metadata change, from inside the editor update that loads the note; an error there aborted the note load. It now rebuilds only the affected editor, after the update finishes, and a rendering error keeps the previous widgets instead of blocking the editor (#107).

## Upgrade Notes

- No manual migration is required. Existing settings are preserved.
- The minimum supported Obsidian version remains 1.6.6.
