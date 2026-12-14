---
name: miteiru-lint
description: Run Miteiru smell checks and tests after code changes. Use when finishing a feature, reviewing local diffs, or the user asks to lint, check smells, or run the bug bot locally.
---
# Miteiru local review

1. Run `bun run lint:smells`.
2. Run `bun run test` if behavior changed.
3. Run `bun run lint:eslint`.
4. If the user asked for Bugbot, also launch the Cursor `bugbot` subagent on uncommitted or branch changes.

Fix smell findings before declaring the task done.
