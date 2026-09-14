# Contributing: how a change reaches `main`

`main` is a release branch. Every push to it publishes the service image as `edge` and
`sha-<commit>` (GHCR and Docker Hub) and turns any pending changeset into a "version
packages" pull request, whose merge publishes the SDKs to npm. Merging is therefore a release
decision, and this document is the checklist for making it. Conventions for the code itself
are in [AGENTS.md](AGENTS.md); this file covers only the path from a branch to `main`.

Everyone taking part is expected to follow the [code of conduct](CODE_OF_CONDUCT.md). A
security problem goes through [SECURITY.md](SECURITY.md), never a public issue. For anything
else, an issue with the bug or feature template is the right place to start a conversation
before a large change.

## 1. Branch

- Branch from an up-to-date `main`. Name it `feat/<topic>`, `fix/<topic>`, `chore/<topic>`
  or `docs/<topic>`. The prefix `agent/` is reserved for the autonomous loop, which the gate
  treats differently.
- Never commit to `main` directly, and never push to it. There is no technical guard today
  (see section 7), so this is a rule people keep.
- One concern per branch. A refactor and the feature that needed it are two pull requests.

## 2. Before opening the pull request

Run, in this order, and fix what fails:

```sh
pnpm check                      # lint, typecheck, migration lint, tests, build, bundle test
HIVEIT_TEST_POSTGRES_URL=postgres://hiveit:hiveit@localhost:5433/hiveit \
HIVEIT_TEST_CLICKHOUSE_URL=http://hiveit:hiveit@localhost:8123 \
pnpm test:integration           # when you touched an adapter, SQL or a migration
pnpm gate:blast-radius --base origin/main --branch $(git branch --show-current)
```

Then check the change against these, because the gate will:

- **A changeset** for any change under `packages/*` a user could notice: `pnpm changeset`.
  The four SDKs bump together. No changeset, no npm release; a changeset for an internal
  change publishes noise.
- **Tests are in the same pull request** as the behaviour they cover. Coverage thresholds
  are a ratchet and only go up.
- **Migrations** are expand-only and immutable once on `main`. A contract step needs the
  `-- hiveit-migration: allow <rule> because <reason>` marker and a ticket.
- **"Do not touch without a dedicated ticket"** in AGENTS.md: wire contracts, contract
  fixtures, key prefixes, `ci.yml`, `biome.json`, shared tsconfigs, coverage thresholds
  downward, compose ports and credentials. A pull request that touches one of these says so
  in its description and links the ticket.
- **Protected paths** (`tooling/gate/src/blast-radius/policy.ts`): SDK public APIs and
  `package.json` files, the gate, the agent, auth, projects, the lockfile, the Dockerfile and
  compose file. A person reviews these; the agent may not change them at all.

The pre-commit hook runs Biome on staged files. Do not bypass it.

## 3. The pull request

- Title in conventional-commit form, matching the merge commit you want in history:
  `feat(next): ...`, `fix(release): ...`, `chore(deps): ...`.
- Body: what changed, why, and how it was verified. If a defect was found along the way,
  name it; if something was left out, say what and why.
- Keep it inside the blast-radius policy (30 files, 2000 lines) unless the description
  explains why it cannot be. The check only blocks the agent, but the limit is a good size
  for a human review too.
- A pull request from the autonomous loop carries the `agent` label and is never merged by
  the loop. A person reads it as if a new contributor wrote it.

## 4. What must be green

Four checks run on every pull request. All four are required before merging; "pending" is
not "passed".

| Check | What it proves |
| --- | --- |
| Lint, typecheck, test, build | `pnpm audit`, Biome, tsc, the migration linter against the base branch, unit, API and contract tests with the coverage ratchet, `pnpm build`, the script bundle test, and the integration tests against real Postgres and ClickHouse. |
| docker compose up + smoke + dashboard end to end | The compose stack from a clean machine, a Trivy scan of the image, `scripts/smoke.mjs`, and the Playwright suite through the Express proxy. Runs after the first check. |
| Blast radius | The diff against the policy. Binding for `agent/*` branches and the `agent` label, a report for everyone else; read the report anyway. |
| Secret scan | Gitleaks over every commit on the branch, not only the diff. A key committed and removed is still in history: rotate it, do not just delete it. |

A red check is fixed on the branch, never worked around. A flaky check is re-run once; if it
fails again, that is a finding, not noise.

## 5. Merge

1. All four checks are green on the latest commit, and the branch is up to date with `main`
   (rebase or merge `main` in if it moved; the checks then run again).
2. Someone other than the author has read the diff when a protected path or a ticket-only
   file changed. On a one-person project, read your own diff on GitHub, file by file, before
   pressing the button: it is a different reading from the editor.
3. Use **Create a merge commit**. History on `main` is one merge commit per pull request
   (`Merge pull request #N from ...`), so a whole pull request is one `git revert -m 1` and
   `git log --first-parent main` reads as the list of changes. Do not squash and do not
   rebase-merge.
4. Delete the branch.

```sh
gh pr checks <n> --watch --fail-fast   # blocks until every check is green, exits non-zero otherwise
gh pr merge <n> --merge --delete-branch
```

Do not run the second command until the first has returned successfully.

## 6. After the merge: `main` is now releasing

A push to `main` starts three workflows. Watch them; the merge is not finished until they
are.

| Workflow | What it does | If it fails |
| --- | --- | --- |
| CI | The same verification as the pull request, on the merge commit. | Fix forward with a new pull request the same day; if that is not possible, revert (`git revert -m 1 <merge>` on a branch, then a pull request). An applied migration cannot be reverted, only followed by another. |
| Release image | Builds, scans and pushes `edge` and `sha-<commit>`. | Nothing reached the registry; fix forward. `latest` and version tags come only from `vX.Y.Z` tags, so users are unaffected. |
| Release npm packages | With pending changesets: opens or updates the pull request `chore(release): version packages`. With none pending after that pull request merged: builds, publishes to npm, tags. Provenance attestations are attached only while the repository is public; npm rejects them from a private one. | Read the log. A failed version pull request means nothing was published. A failed publish may have published some packages of the fixed group: check npm before re-running. |

The version pull request is the SDK release. Merge it, through the same rules as any other
pull request, when the release should go out; leave it open to batch more changesets. To
release the image with a version, tag `main`: `git tag vX.Y.Z && git push origin vX.Y.Z`.
Details of both are on the documentation site's "Releasing" page.

## 7. Repository settings the rules assume

Today none of the above is enforced by GitHub: `main` has no branch protection and no
ruleset, so a pull request can be merged while its checks are still running and commits can
be pushed to `main` directly. Until a ruleset exists, the person merging is the gate. The
settings that would make GitHub enforce this document:

- **Ruleset on `main`**: require a pull request before merging; require these status checks
  to pass: `Lint, typecheck, test, build`, `docker compose up + smoke + dashboard end to end`,
  `Blast radius`, `Secret scan`; require branches to be up to date; block force pushes and
  deletion. Allow only merge commits (Settings -> General -> Pull Requests).
- **Actions -> General -> Workflow permissions**: enable "Allow GitHub Actions to create and
  approve pull requests". The npm release workflow opens the version pull request with the
  workflow's own token and fails without it.
- **Automatically delete head branches**, so step 5.4 happens by itself.

Changing these is a maintainer's decision; note it in the pull request that updates this
file.
