# Personal cloud Codex worker

This branch runs a worker, not the MCP server. Keep your MCP service on main. Use a separate service in your own private Railway project for this branch. For a different host use a persistent Node 24 Linux container and HTTPS. Pin the source revision and review changes before upgrading.

1. Deploy the main relay. Use a unique 32-byte random owner secret. Never distribute that secret to customers, chatbots or other users.
2. Create the worker service. Mount a private volume at /data. Set CODEX_HOME=/data/codex and PORT=3000. Use one replica. Expose HTTPS on that port. Set PUBLIC_URL to the worker origin without a trailing slash. Set PEER_URL to your relay's full HTTPS /mcp endpoint. Set PEER_SECRET by referencing the relay service's secret. The worker uses it for owner sign-in and derives a Codex-specific bearer credential for polling.
3. Run npm ci and npm start. Open the worker origin on your phone. Enter the owner secret only on your own verified HTTPS page. The page shows a temporary device code from the official Codex CLI. Use it only on https://auth.openai.com/codex/device and never share it. Approve only your own request. Return to the worker page and look for Listening for questions.
4. Ask your connected client to call advisor_status, then ask_codex and check_answer. A recent poll confirms worker contact. Confirm at least one real answer before relying on the service.
5. Use Sign out of Codex on the worker page before retiring the service. Revoke sessions with the provider if credentials may have leaked. Signing out does not delete infrastructure or stop Railway billing.

Keep the project and volume private. The CLI's persisted login is sensitive. The control page locks after twenty minutes. The worker runs independently of the page. Closing the page does not log out. Do not install unrelated plugins or put private files in this environment. Any authorized production relay client can submit questions against your quota. Do not use this personal deployment for third-party accounts or commercial resale. Review current provider terms and hosting costs.
