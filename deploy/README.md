# Deploying hiveit

The files in this directory run hiveit from the published image, with no clone and no
build. The full guide is in the documentation under "Install", and the short version is:

```sh
mkdir hiveit && cd hiveit
curl -fsSLO https://raw.githubusercontent.com/siddsarkar/hiveit/main/deploy/compose.yaml
curl -fsSL  https://raw.githubusercontent.com/siddsarkar/hiveit/main/deploy/.env.example -o .env
# fill in HIVEIT_ADMIN_TOKEN, POSTGRES_PASSWORD and CLICKHOUSE_PASSWORD
docker compose up -d
```

The image is `ghcr.io/siddsarkar/hiveit`, mirrored as `docker.io/siddsarkar/hiveit` on Docker
Hub, published for `linux/amd64` and `linux/arm64`. Both carry the same tags:

| Tag | Meaning |
| --- | --- |
| `1`, `1.2` | Moving tags that follow the newest release in that line. |
| `1.2.3` | An exact release, for deployments you upgrade deliberately. |
| `edge` | The tip of `main`. Passed CI, not a release. |
| `sha-<commit>` | One exact commit. |

Upgrade with `docker compose pull && docker compose up -d`. Migrations are expand-only, so
a new image always starts against the schema the previous one left behind, and rolling back
the image does not need a schema rollback.

Contributors use the `docker-compose.yml` at the repository root instead, which builds the
image from the working tree.
