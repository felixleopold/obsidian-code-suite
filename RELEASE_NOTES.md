# Unreleased

Choose a Python interpreter for each note.

## What's New

- Set `codesuite.python` in note frontmatter to an absolute path or a path relative to the note's folder (#106).
- Enable **Use .venv in the note's folder** to pick up `.venv/bin/python` when the note has no override. Otherwise, CodeSuite uses the global Python path or `python3`.

## Upgrade Notes

- Existing settings are preserved. Automatic `.venv` detection is off by default.
