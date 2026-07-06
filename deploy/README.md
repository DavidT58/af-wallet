# af-wallet — production deployment

Two deployables:

* **walletd** (Go backend, stateless) — Docker Compose on the box, behind the
  existing Traefik (`traefik-net` external network, entrypoint `web` on port 80),
  with Cloudflare terminating TLS at the edge.
* **web app** (`apps/web`, Vite SPA) — Cloudflare Pages.

Placeholders used throughout — replace with the real values:

| Placeholder | Meaning |
|---|---|
| `wallet-api.apexfusion.org` | backend API hostname (compose labels, DNS, curl checks) |
| `wallet.apexfusion.org` | web-app hostname (CORS origin, Pages custom domain) |
| `<EXTENSION_ID>` | Chrome extension id (see `config.prod.example.yaml`) |

## Backend: first deploy

On the box, from this directory (`deploy/`):

```sh
cp config.prod.example.yaml config.yaml
$EDITOR config.yaml          # CORS origins, upstream URLs
docker compose build
docker compose up -d
```

Notes:

* `config.yaml` is gitignored here; it is mounted read-only at
  `/etc/walletd/config.yaml`. `walletd` reads it only at startup — after
  editing it, `docker compose restart walletd`.
* The container port `8080` is assumed in three places that must stay in sync:
  `listen:` in `config.yaml`, the compose healthcheck, and the Traefik
  `loadbalancer.server.port` label.
* The `traefik-net` network must already exist (`docker network ls`); this
  compose file does not create it.

## Cloudflare DNS

In the Cloudflare zone, add a **proxied** (orange-cloud) record pointing the API
hostname at the box:

* `A  wallet-api  →  <box public IP>` — or a `CNAME` to an existing proxied
  hostname for the same box.

Because Traefik serves plain HTTP on port 80, the zone's SSL/TLS mode must be
one that connects to the origin over HTTP for this host (**Flexible**, or an
Origin Rule / Configuration Rule scoped to the hostname). If you later add
origin TLS on Traefik, switch to Full (strict).

## Verify

On the box, through Traefik (before/without DNS):

```sh
curl -fsS -H 'Host: wallet-api.apexfusion.org' http://127.0.0.1/healthz
```

Through the Cloudflare edge, once DNS is live:

```sh
curl -fsS https://wallet-api.apexfusion.org/healthz
```

Both should return the health JSON with HTTP 200. Also check the container's
own healthcheck: `docker compose ps` should show `healthy` after ~30 s.

## Update

```sh
git pull
docker compose build --pull
docker compose up -d          # recreates only if the image changed
docker image prune -f         # optional: drop the old image layers
```

Stateless service, no migrations — a plain recreate is a safe deploy.

## Logs

```sh
docker compose logs -f walletd            # follow
docker compose logs --since 1h walletd    # recent window
```

walletd logs to stdout/stderr; Docker's default `json-file` driver stores them
under `/var/lib/docker/containers/<container-id>/<container-id>-json.log`.
Consider setting log rotation on the daemon (`log-opts: max-size/max-file`) if
not already configured box-wide.

## Web app: Cloudflare Pages

The web app builds from the pnpm workspace at the **repo root** (it depends on
`@af-wallet/core` and `@af-wallet/ui` via `workspace:*`, bundled from source by
Vite). Create a Pages project connected to the Git repo with:

| Setting | Value |
|---|---|
| Root directory | `/` (repo root — required for the workspace) |
| Build command | see below |
| Build output directory | `apps/web/dist` |
| Environment variables | `NODE_VERSION=22`, `VITE_BACKEND_URL=https://wallet-api.apexfusion.org` |

Build command (runs in Cloudflare's CI environment — do **not** run this on the
NixOS box, where node/pnpm would need `nix-shell` wrapping):

```sh
pnpm install --frozen-lockfile && pnpm --filter @af-wallet/web build && printf '/* /index.html 200\n' > apps/web/dist/_redirects
```

* Pages detects `pnpm-lock.yaml` / the root `packageManager: pnpm@9.15.9` pin
  and provides pnpm; the explicit install is a fast no-op when Pages has
  already installed.
* The trailing `_redirects` line is the SPA fallback: every unmatched path
  serves `index.html` with a 200. (Pages also falls back automatically when the
  output has no `404.html`, but the explicit rule keeps the behaviour pinned.)
* Add `wallet.apexfusion.org` as a custom domain on the Pages project
  (Cloudflare creates the proxied CNAME for you when the zone is on the same
  account).

**Backend URL:** the app's *default* backend URL resolves at build/boot time as
`VITE_BACKEND_URL` (build-time env, set it in the Pages project as above) →
`afw.backendUrl` localStorage key → `http://localhost:8080`. This is only the
default: once a user saves a backend URL in Settings, that persisted value wins
on subsequent loads. Changing `VITE_BACKEND_URL` requires a rebuild/redeploy.

## Files in this directory

| File | Purpose |
|---|---|
| `Dockerfile` | multi-stage build (golang:1.23 → alpine, non-root); context = repo root |
| `Dockerfile.dockerignore` | trims the build context to `backend/` (repo root holds ~430 MB of node_modules) |
| `docker-compose.yml` | walletd service, Traefik labels, healthcheck, `traefik-net` |
| `config.prod.example.yaml` | prod config template — copy to `config.yaml` |
| `.gitignore` | keeps the live `config.yaml` out of git |
