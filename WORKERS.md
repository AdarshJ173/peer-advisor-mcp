# Cloud workers

Use these only on a trusted persistent cloud machine that supports the provider's CLI and interactive sign-in. The relay never receives your provider credentials. A short-lived managed workspace may block sign-in or terminate background processes.

On each advisor host clone the repo, run `npm ci --ignore-scripts`, then set `PEER_URL` to the full HTTPS /mcp endpoint and `PEER_ACCESS_TOKEN` (production) or `PEER_SECRET` through the host's secret manager. Do not put values in the repository, arguments, screenshots or prompts. Keep worker credentials away from unrelated tools. Use one receiver per provider.

## Codex

Run `codex login` in the cloud terminal and choose ChatGPT. Check `codex login status`. Start `node worker.js codex` under a supervisor. This consumes subscription allowance when answering. No automatic paid fallback is configured.

The worker uses [non-interactive Codex](https://developers.openai.com/codex/noninteractive/) with an ephemeral read-only workspace, shell and hooks disabled, and user config ignored. Use a current CLI supporting those flags. A requested model and effort are forwarded if supplied. Support varies by account. The worker checks [ChatGPT authentication](https://developers.openai.com/codex/auth/) before each call. Use an isolated, low-privilege account without private files.

## Claude Code

In a clean cloud terminal with Claude Code signed in, run these commands from the repository.

```sh
claude mcp add --scope user --transport stdio peer-inbox -- node "$PWD/worker.js" claude
claude --dangerously-load-development-channels server:peer-inbox
```

The [custom channel preview](https://code.claude.com/docs/en/channels-reference) requires that development flag for testing. It permits incoming messages into that session. Review the code first and grant only the reply permission. Keep the session open. Select model and effort in Claude Code itself. Account or organization rules can disable channels. This worker never starts a headless Claude subscription login or reads a session token. Follow [Anthropic's authentication rules](https://code.claude.com/docs/en/legal-and-compliance).

## Limits

The workers use outbound HTTPS. Questions and replies pass through the relay in plaintext inside TLS. Anyone with relay access can submit questions that consume quota. Never share an endpoint secret across owners. Stop workers when unused. If a worker disconnects, check the endpoint and sign-in before restarting. Test both directions using the examples in the README.

## Google Antigravity CLI (experimental)

Use a dedicated, minimal cloud profile with no private files, unrelated MCP servers, custom hooks or paid API keys. Install the [official CLI](https://antigravity.google/product/antigravity-cli), sign in via `agy login`, and confirm the intended Google plan and model with `agy login --status` and `agy models`. Use only your own supported account. Review [Google’s terms](https://antigravity.google/terms) and [headless interface](https://antigravity.google/docs/cli/headless/).

With the production relay environment configured as above, run `node worker.js antigravity`. Ask via `ask_peer` with provider `antigravity`. The worker uses an unmodified CLI as a reviewer with plan mode, a temporary directory, slash commands disabled, a deny list for file, terminal, browser and MCP actions, and useG1Credits set to false. OS sandbox support depends on the host. These controls do not guarantee a free plan. Review account settings before starting. No Google credentials are read by the relay.

The CLI selects its own default model unless the caller specifies an available ID. For a Gemini response choose a Gemini model available in the signed-in account. Model and effort support depends on CLI version. Other inbox labels such as gemini, chatgpt or custom-1 require their own active receiver. A label alone never starts an agent or proves its identity.
