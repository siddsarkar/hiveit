# Changesets

Every change to a package under `packages/` that a user could notice ships with a changeset:

```sh
pnpm changeset
```

Pick the packages, the bump (`patch`, `minor`, `major`) and write one or two lines a user
would want to read in the changelog. The file lands in this directory and travels with the
pull request. The four SDKs are versioned together (`fixed` in `config.json`), so a bump to
one bumps all of them: one version number to remember, and it always matches the service's
contract tests.

On `main`, the release workflow turns pending changesets into a "Version packages" pull
request. Merging that PR publishes to npm and tags the release. The documentation site's "Releasing" page has the whole flow.
