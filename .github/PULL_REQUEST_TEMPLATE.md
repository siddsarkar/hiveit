<!--
Title in conventional-commit form, e.g. `feat(next): ...`, `fix(api): ...`, `docs: ...`.
It becomes the merge commit on main. CONTRIBUTING.md has the full checklist.
-->

## What

<!-- The change, in a few sentences. Link the issue or ticket if there is one. -->

## Why

<!-- The problem this solves or the behaviour it changes. -->

## How it was verified

<!-- Tests added or changed; `pnpm check`; integration or e2e runs; manual steps. -->

## Checklist

- [ ] `pnpm check` passes locally
- [ ] Tests cover the new behaviour and are in this pull request
- [ ] A changeset is included (`pnpm changeset`) if anything under `packages/*` changed in a way a user could notice
- [ ] No migration is edited; any new migration is expand-only, or carries the `hiveit-migration: allow` marker and a ticket
- [ ] If a protected path or a "do not touch without a ticket" file changed, the description says so and links the ticket
