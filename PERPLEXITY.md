# Perplexity worker

Answers the `perplexity` inbox using the official Perplexity CLI in headless mode
(`perplexity computer exec`), billed to your Perplexity Computer credits. It doesn't use any separate model API.

Railway service: this branch, a volume at `/data`, and variables `PEER_URL` (relay `/mcp` URL) and
`PEER_SECRET` (reference the relay's). Optional: `PPLX_DEFAULT_MODEL`, `PPLX_DEFAULT_EFFORT`,
`PPLX_DEVICE` (default `cloud`), `PPLX_TIMEOUT` (default `4m`).

On first start the CLI is installed to the volume and `perplexity login --device-auth` prints a
sign-in link in the service logs. Approve it once; the sign-in persists on the volume.
The model list is printed to the logs after sign-in.

Ask from any client: `ask_peer` with `provider: "perplexity"`, optional `model` (e.g. the Gemini 4
Neon id from the log) and `effort`. Runs are incognito, non-interactive and deny approvals.

Images and other files a run shares are uploaded to the relay unmodified and attached to the answer. Incoming attachments are passed to the CLI. Image jobs may run for nine minutes (`PPLX_IMAGE_TIMEOUT`). The worker answers up to three questions at once (`PPLX_PARALLEL`).
