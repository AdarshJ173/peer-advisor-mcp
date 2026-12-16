# Verify a ChatGPT-backed Codex answer through Railway

Run this in a cloud terminal that can reach the deployed MCP host, auth.openai.com and chatgpt.com. Native MCP installation in the chat client is optional. The verifier opens two MCP connections in the same cloud container. One submits a question and the other calls the official Codex CLI and replies. A successful run consumes one Codex consultation. The relay never gets the ChatGPT login.

1. Clone the repository into a fresh directory. From its root, use Node 22.19+ or 24 and run `npm ci --ignore-scripts`. Install the official Codex CLI on PATH if missing. The verifier uses standard HTTPS proxy variables.
2. Set `PEER_URL` to the full HTTPS endpoint ending in `/mcp`. Keep `PEER_SECRET` out of the terminal. Use a fresh, private CODEX_HOME under your cloud account's home directory if testing in a temporary session. Keep it outside /tmp. Leave existing logins alone.
3. Run `codex login --device-auth` and complete the official OpenAI flow. Check `codex login status` for ChatGPT sign-in. Keep the same environment for the next step. Never paste auth files or tokens into a conversation.
4. Run `npm run verify:codex`. Open the printed approval URL on your phone. Check the domain and the **isolated inbox** notice. Use the relay secret from the service's Variables tab on that approval page only. The CLI receives a ten-minute test token through PKCE. It has no refresh token or access to the main inbox.
5. Look for live tool discovery, delivery of the question, a matching reply and a unique test ID. A successful test compares the exact CLI output to the message returned via check_answer. This checks the configured executable. It cannot independently attest to the model identity. Use the official CLI.
6. If you created a temporary Codex login, log out of that test profile when finished. The test token expires automatically.

## Troubleshooting

- A proxy 403 before reaching Railway means the host's outbound access needs approval.
- An approval page without the isolated inbox notice indicates an outdated deployment or wrong server. Stop before entering anything.
- A relay result of `failed` with `login_required` means the CLI rejected authentication. A stale login can still look valid to login status.
- If the service restarts during approval, run the verifier again. No pending ticket survives a restart.

This test does not activate a persistent responder or prove Claude can answer incoming questions. See [cloud workers](WORKERS.md) for the separate operating modes.
