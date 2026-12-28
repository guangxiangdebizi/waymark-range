[Chinese edition](README.zh-CN.md)

# Arena

The site runs local tasks for invited people and test drivers. It records only after consent. See the [one-computer walkthrough](../README.md), [design and signal catalogue](design.md), [export contract](CONTRACT.md) and [third-party notice](../NOTICE.md). The visitor site is **North Reef Test Site**.

## Local site

Run these commands from `arena/` with Node 22, npm and OpenSSL. Linux with Python 3 can also supply the TCP SYN. The server itself uses Node built-ins. The drivers and browser tests need the development dependency.

```bash
npm ci
export ARENA_PORT=9730 ARENA_FRAME_PORT=9731 ARENA_STUN_PORT=0
node bin/arena.mjs cert
node bin/arena.mjs serve
```

Run `cert` once. For a manual visit open another terminal in `arena/` with the same exported settings and issue an invitation. Only use the self-signed certificate on your own local test system.

```bash
node bin/arena.mjs invite --type human --device desktop --run r_demo --tasks slider
```

Use the printed `url` privately. The server stores a hash of the token. The operator chooses `actor` when creating the invitation. The visitor cannot change it. The recorder uses key categories and lengths. Never enter a real password or contact information. Review the consent language, including the optional model-training permission, before inviting someone.

## Visit language

English is the default. Start the server with `RANGE_LANG=zh` for Chinese or `RANGE_LANG=en` for English. Other values stop startup. Append `?lang=zh` or `?lang=en` to a private invitation URL to override the default. With no override, an existing visit keeps its language. No extra browser marker is set.

The server records `lang` with each session and exports it along with `consent_lang` and `consent_version`. When a participant switches languages by reopening the same invitation during a visit, `lang_changed` flags the session. Compare visits in the same language and handle switches separately. Sessions from the original release used Chinese.

## Invitations and data

```bash
node bin/arena.mjs invite --type human --shared --run r_study
node bin/arena.mjs invite --type agent --tool waymark --tool-version 0.40.3 \
  --machine m_demo --device desktop --run r_agent --config '{"arm":"waymark"}'
node bin/arena.mjs list
node bin/arena.mjs progress --run r_agent
node bin/arena.mjs export --run r_agent --out ./out/r_agent
node bin/arena.mjs validate --dir ./out/r_agent
```

- Use `--count` for separate links. A shared link gives each participating browser a code and a private withdrawal URL. Shared links allow 200 sessions by default, individual links one. Invitations expire after 14 days by default. Override with `--max-sessions` or `--expires-days`.
- The run ID seeds the tasks unless `--seed` overrides it. Select a subset with `--tasks form,search,read,shop,slider,drag`. The automatic set adds `gesture` on phones and tablets. `--reps` repeats tasks within a session. `loop.py --reps` starts separate visits.
- `--entry auto` is the human default. When both entries are enabled, the visitor starts behind the proxy and can switch to direct. Agents default to `direct` and also get a `fallback_url`. Choose `proxied` explicitly for a proxy-only comparison.
- Substitute codes from `list` in `node bin/arena.mjs report --session s_example` and `node bin/arena.mjs revoke --invite i_example`. Revoking prevents new use and leaves existing data intact.
- `node bin/arena.mjs delete --participant p_example --yes` deletes all sessions for that code and its personal invitations. `node bin/arena.mjs purge --days 90` removes old sessions. The server also sweeps at startup and every six hours. Both operations clean matching rows and unused parts in registered exports that are still present and writable. Remove copies and derived results separately. After withdrawal, browser marks are cleared on the withdrawal page. For deletion from the server the browser must return or clear its own storage.
- `node bin/arena.mjs redact` cleans full addresses in legacy connection identifiers from releases through 0.2.1. Check copies made outside the export directory yourself.

## Hosting

The [environment example](deploy/arena.env.example), [unit](deploy/arena.service), [nginx configuration](deploy/nginx-range.conf) and [renewal hook](deploy/arena-cert-hook.sh) belong together. Adapt them on a host you own. The browser tests use a local proxy stand-in.

1. Create a dedicated `range-site` user and group. Install the contents of this directory at `/srv/waymark-range/site`, readable by that user. Keep code read-only. Create `/srv/waymark-range/state` with mode 0700 owned by that user. Place the edited example at `/etc/waymark-range/arena.env`. Keep it private and allow the service user to read it and traverse its parent directory. Check the Node path in the unit.
2. Replace `range.example.com` and `frame.example.org` in both configurations with two names you control. Use separate domains to test cross-site frames. Provide a trusted certificate covering both names. The example uses the Certbot lineage `/etc/letsencrypt/live/range`. Adapt the lineage in nginx and the hook together. The ACME webroot is `/var/www/certbot`. Obtain the certificate before enabling the HTTPS block.
3. Install the unit as `waymark-range.service` and reload systemd. Install the executable renewal hook as `/etc/letsencrypt/renewal-hooks/deploy/waymark-range`. Run it once with `RENEWED_LINEAGE` set to the matching certificate directory. It checks the key pair, copies the two files with restricted permissions and reloads or starts the unit. Arrange nginx certificate reload separately. Enable the unit for startup.
4. Load the nginx file in the HTTP context. Check the config before reloading. Keep both backend ports on loopback and overwrite every trusted `X-Range-*` header. Disable access logging and check error logs and any upstream proxies for IPs, link tokens and session paths. Do not allow a third party to receive them.
5. The example exposes HTTPS on 443 and HTTP on 80 for redirects and validation. For direct measurements also allow TCP 8443 and 8444 and UDP 8443. With only the proxy, set `ARENA_DIRECT=0`. The proxy supplies TLS metadata but hides client JA3/JA4, HTTP/2 frames, SYN and QUIC. Direct QUIC measurement stops after the Initial exchange. TCP continues serving the page.
6. Run the CLI as the service user with the same working directory and environment. Make a private test invitation. Check both origins, the session's `entry`, export validation and withdrawal, including deletion from the export. Verify log settings and available storage before inviting people. Keep the analyzer and participant data on this host.

For the example environment, a private shell as the service user can use the following commands. Only source a configuration you wrote and trust.

```bash
cd /srv/waymark-range/site
set -a
. /etc/waymark-range/arena.env
set +a
node bin/arena.mjs help
```

## Settings

Defaults come from [config.mjs](src/server/config.mjs). Relative paths start in the server's working directory.

| Environment variable | Default | Meaning |
|---|---|---|
| `RANGE_LANG` | `en` | Default language for visits and the catalogue renderer. Accepts `en` or `zh`. |
| `ARENA_HOST` | `127.0.0.1` | Main bind address. Keep it on loopback in proxy mode. |
| `ARENA_PORT` / `ARENA_FRAME_PORT` | 8443 / 8444 | Main and frame TCP ports |
| `ARENA_ORIGIN` / `ARENA_FRAME_ORIGIN` | HTTPS localhost at the main port / same hostname at the frame port | Public origins used in links and frames |
| `ARENA_BEHIND_PROXY` / `ARENA_DIRECT` | 0 / 0 | Direct only by default. The first flag switches to proxied, the second adds direct beside it. |
| `ARENA_DIRECT_HOST` / `ARENA_DIRECT_PORT` / `ARENA_DIRECT_FRAME_PORT` | `0.0.0.0` / 8443 / 8444 | Additional direct listeners |
| `ARENA_DIRECT_ORIGIN` / `ARENA_DIRECT_FRAME_ORIGIN` | Main and frame origins with direct ports | Public addresses for those listeners |
| `ARENA_TLS_CERT` / `ARENA_TLS_KEY` | `tls/cert.pem` and `tls/key.pem` under the data directory | Reload on SIGHUP or hourly check |
| `ARENA_DATA` / `ARENA_RETENTION_DAYS` | `./data` / 90 | Session storage and age limit. Zero disables expiry. |
| `ARENA_ASN_DB` | unset | Optional ip2asn TSV, plain or gzip |
| `ARENA_QUIC_PORT` / `ARENA_STUN_PORT` | direct port if enabled / 3478 | UDP listeners. Zero disables either. |
| `ARENA_SYN` / `ARENA_PYTHON` | 1 / `python3` | Linux SYN helper |
| `ARENA_PROXY_PROTOCOL` | 0 | Only enable behind a trusted TCP proxy sending PROXY v1. |
| `ARENA_MAX_CONNECTIONS` / `ARENA_CONNECTIONS_PER_ADDRESS` | 500 / 60 | Per listener and per address |
| `ARENA_REQUESTS_PER_SECOND` / `ARENA_REQUEST_BURST` | 40 / 400 | Request rate and burst per address |
| `ARENA_SESSION_MAX_MB` / `ARENA_DATA_MAX_MB` / `ARENA_DISK_FREE_MIN_MB` | 64 / 4096 / 1024 | Session cap, store cap and free space reserve |

## Loop settings

Invoke `python loop.py --help` from the repository root. Run IDs start with `r_` and machine codes with `m_`. Use letters, digits, hyphens and underscores. Pick distinct pseudonyms when comparing computers.

| Option | Use |
|---|---|
| `RANGE_LOCAL=1` | Default. Start the site first. Local CLI and drivers run in `RANGE_ARENA` (default `arena/`) with the same `ARENA_*` variables. |
| `RANGE_OUT` / `RANGE_MACHINE` | Output root (default `out/`) and default `--machine` (default `m_local`) |
| `RANGE_NODE` / `RANGE_ELECTRON` | Node command (default `node` on PATH) and optional Electron executable for app arms (default under the build's `node_modules/electron/dist`) |
| `RANGE_CHROME` / `ARENA_CHROME` | Absolute Chrome executable. The loop checks these in order, then `google-chrome` on PATH. |
| `ARENA_TEST_CERT=1` | Pin the local certificate key for the automated test browsers. The Waymark launcher uses a POSIX wrapper. On Windows or with real people, use a certificate the browser already trusts. |
| `ARENA_E2E_HEADED=0` | Headless automated visits. By default the loop expects a display. |
| `--release` / `RANGE_RELEASE` | Built Waymark root. Required for Waymark arms. |
| `RANGE_LOOPBACK` | IPv4 loopback address for local Waymark instances (default `127.0.0.1`). |
| `--port` | Base for local Waymark ports. The zero-based arm position is added to 9732 or your chosen base. |
| `--report-only` | Rebuild from a local export, without starting a browser. |
| `--people-link` / `--people` | Print a shared invitation, or enable `person` in `arms/people.json` and wait for a consenting operator. |

A derived arm names an earlier arm in `from`. Its `change` contains one setting. See [examples](../arms/). Use `proxy_env` to name the variable holding a test proxy URL. Keep actual addresses and credentials out of configuration labels. Keep `out/` private even when a driver fails.

SSH is opt-in and intended for agent-only exports. Set `RANGE_LOCAL=0`, `RANGE_HOST=runner@range.example.com`, `RANGE_REMOTE_CLI=/srv/waymark-range/cli` and `RANGE_REMOTE_EXPORTS=/srv/waymark-range/state/exports`. Substitute your SSH destination and paths. The CLI must be a single executable that loads the server settings, changes to the site directory and runs `exec node bin/arena.mjs "$@"`. Give the account access to that directory and its exports. The loop uses batch SSH and tar without sudo. Override commands with `RANGE_SSH` and `RANGE_REMOTE_TAR`. Use Python with the tarfile data extraction filter for remote mode. Remote withdrawals cannot erase downloaded copies.

## Tests and catalogue

Run `npm test` and then `ARENA_CHROME=/path/to/chrome npm run test:e2e`. The latter runs files sequentially. After changing Chrome check `test/e2e/completeness.test.mjs` for new APIs. Explain exclusions in `public/fp/exclusions.js`. Feature IDs live in `catalog/catalog.mjs`. Edit the matching text in `i18n/en.mjs` and `i18n/zh.mjs`. Run `RANGE_LANG=en npm run catalog` and `RANGE_LANG=zh npm run catalog` to refresh the two design documents. Run both test commands in each language. For optional checks see `tools/sensitivity.mjs` and the [published-methods guide](../analyzer/README.md#published-methods).
