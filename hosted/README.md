# Private cloud beta

This service gives each signed-in identity a workspace. It does not grant access to the operator's personal relay or AI subscriptions. Deploy separately. Keep the production relay and worker branches unchanged.

## Operator setup

1. Create a separate Railway project with a private PostgreSQL database and one Node 24 service. Use the repository root and set the build command to `npm ci --prefix hosted --omit=dev --ignore-scripts`, start command to `node hosted/server.js`, and health check to `/ready`. Mount a dedicated private volume at `/data`. Keep a single replica with a single trusted HTTPS proxy that overwrites forwarded addresses. Restrict deployment and log access.
2. Reserve a public HTTPS origin. Set `PUBLIC_URL` to that origin without a trailing slash, `HOSTED_DIR=/data`, and `DATABASE_URL` to the private database connection. The database role needs schema creation rights in this dedicated database. Use verified TLS if crossing a public network.
3. Generate a fresh `HOSTED_KEY` in a password manager (32 random bytes, 64 lowercase hex characters). Save it as a sealed service variable. Back it up separately. Losing or replacing it can make stored identities and encrypted data inaccessible. Alternatively set `HOSTED_VOLUME_KEY=yes` for a private trial. This stores the key on the same volume as encrypted tickets. A volume snapshot can then decrypt those tickets. Use an independently protected key for public use. Never use personal relay variables on this service.
4. Register a GitHub OAuth app with callback `PUBLIC_URL/signin/github/callback` and set `GITHUB_ID` and `GITHUB_SECRET`. Alternatively register a Google web OAuth client using `PUBLIC_URL/signin/google/callback`, with `GOOGLE_ID` and `GOOGLE_SECRET`. Replace PUBLIC_URL with the actual origin in both callbacks. Configure at least one. Identity provider access tokens are used once to obtain a numeric subject and discarded.
5. Set `BETA_SUBJECTS=github:108873034` for the repository owner only. Add further numeric subjects separated by commas. Keep `PUBLIC_SIGNUP` unset. Denied users see their own provider subject after login. Removing an entry blocks new logins only. Revoke existing sessions before offboarding.
6. Deploy. Check `/ready` for a database-backed response and open `/account`. Use the same identity provider every time. There is no automatic account linking.

## Pair a receiver

Add the new origin plus `/mcp` to your caller using OAuth and approve the correct workspace. Apps with full consent can read files, answer questions and consume connected allowances. Never authorize an untrusted client.

- For a Claude routine, authorize the connector inside the routine. Set its prompt to call receive_question with provider claude and seconds 0, stop if idle, answer only from the supplied context and call send_answer with the exact claim. Deny file system and shell access. Enter the official routine fire URL and token in the dashboard. One trigger is supported per workspace. Acceptance alone does not prove delivery.
- For an external cloud receiver, create a worker key on the dashboard. Configure `PEER_URL` with the beta MCP URL, `PEER_ACCESS_TOKEN` with the key and `PEER_INBOX` with the chosen alias. Run `node worker.js codex` in a dedicated environment with its own authorized CLI session. Use distinct containers, users and volumes per account. Keep the worker outside the relay. Rotate the key before 30 days. Use ask_peer for custom inboxes.
- A regular authorized MCP session can also call receive_question and send_answer explicitly. An inactive consumer app will not wake automatically. The platform does not provision vendor sessions. Confirm provider terms before enabling any hosted execution. Do not pool subscriptions.
- Upload a file on the dashboard, then paste the file marker into your question. Files expire after 15 minutes unless extended to cover an active ticket. Tickets expire after five minutes. A restored claim is never reassigned automatically.

## Release checks

Run `npm ci` in the root and install the hosted dependencies separately. Run `npm test` with TEST_DATABASE_URL pointing only at a disposable database. The integration test creates and removes fixture users. Provider identity responses are simulated. Verify both identity providers, MFA, a real mobile consent flow, the actual Claude trigger and independent worker logins in staging. Restart the service with a claimed ticket and confirm it can finish once. Exercise deletion and revocation. Confirm the proxy redacts callback queries, cookies and authorization headers.

The database holds pseudonymous identities, hashed credentials, model choices and encrypted task settings. The volume holds encrypted OAuth state, files and tickets. Models and recent activity are in memory. Account deletion removes active workspace data and invalidates grants. Expired encrypted grants can remain on disk until cleanup. Already dispatched provider requests and external provider history cannot be withdrawn. Backups need a documented retention and restore policy.

This is a bounded single-replica beta. Capacity is shared. The current dashboard exports settings and activity counts only. There is no billing, unattended worker provisioning, automatic failover, full data portability or audited public service guarantee. Before public rollout, review tenant boundaries, provider permissions, file parser isolation, resource quotas, abuse controls, retention and recovery, accessibility, load and incident handling. Never switch on public signups just to test a login.

To roll back, disable beta traffic and return the beta service to its last tested commit with the same origin, database, volume and key. The personal service does not require changes.
