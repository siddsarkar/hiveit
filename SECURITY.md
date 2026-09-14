# Security policy

hiveit handles your users' behavioural data on your own infrastructure. A vulnerability in
it is a vulnerability in every installation, so please report privately and give us time to
ship a fix before anything is public.

## Reporting a vulnerability

Use one of these, never a public issue or pull request:

- **GitHub private vulnerability reporting**: the "Report a vulnerability" button under the
  repository's Security tab. Preferred; it keeps the report, the discussion and the advisory
  in one place.
- **Email**: siddsarkar7@gmail.com with `[hiveit security]` in the subject.

Include what you can of: the affected component (service, dashboard, one of the SDKs, the
container image, the agent loop), the version or commit, steps to reproduce, and the impact
you believe it has. A proof of concept helps but is not required.

You will get an acknowledgement within 3 working days and a first assessment within 10.
If the report is accepted we agree a disclosure date with you, fix it on `main`, publish a
patched image and, if an SDK is affected, patched npm packages, then publish a GitHub
security advisory that credits you unless you prefer otherwise. We ask for 90 days from
the report before public disclosure, less once a fix is released.

## Scope

In scope: everything in this repository as released, which is the `ghcr.io/siddsarkar/hiveit`
image, the four `@hiveit/*` npm packages, the `deploy/` compose files, and the documentation
site. A misconfiguration the documentation recommends is in scope too.

Out of scope: vulnerabilities in Postgres, ClickHouse or other upstream software that are
not caused by how hiveit uses them (report those upstream), denial of service by sheer
traffic against an instance you do not own, and findings that need a compromised admin
token or host to begin with.

## Supported versions

The latest release on the current major receives security fixes. Older releases do not;
upgrade by pulling a newer image tag, as migrations are expand-only and applied on boot.

## What hiveit already does

So that reports can focus on what matters:

- Write keys (`hvw_...`) are designed to be public and can only append events for one
  project. Read keys (`hvr_...`) and the admin token are secrets and are never accepted on
  the ingestion endpoint. Keys are hashed at rest.
- `/metrics` and the admin API are meant to sit behind your reverse proxy or a private
  network; the documentation says so wherever they are mentioned.
- The browser SDK strips query strings and URL fragments from every captured URL, never
  reads what a user typed, and honours `data-hiveit-no-capture`.
- Every push to `main` is scanned for secrets, the image is scanned with Trivy before it
  is pushed, and `pnpm audit` gates CI on high-severity advisories in production
  dependencies.
