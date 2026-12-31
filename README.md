# Shade MCP

Ask your agent for a cross-chain quote in Octra CLI. Review the cost in USD and approve the deposit yourself. No model switch is needed with a compatible agent.

**Experimental.** A swap can lose its entire value. Shared chat and model providers may see both addresses, balances and amounts. Never enter private keys or recovery phrases in chat.

## Quick start

Install [Octra CLI](https://github.com/octralex/octra-cli) and connect your agent first. You need Node.js 24.9+ with npm, Chrome or Chromium and an Octra workspace. Have `octra` and your agent CLI on PATH. If upgrading from the Git checkout, finish all routes and run `npm run shade:disable` there first.

Open your system terminal. On Windows run this in PowerShell with Octra and agents in WSL and Node installed on both sides. On Linux and macOS use Terminal under the same user as Octra. The [platform checks](https://github.com/Wandory/shade-mcp/actions/runs/52965207358) cover Ubuntu 24.04 x64 and macOS 15 on Intel and Apple Silicon. They verify the public installer, status lookup, simulated payments and recovery components without moving funds.

```sh
npx shade-mcp install
```

[View on npm](https://www.npmjs.com/package/shade-mcp) or read the [source on GitHub](https://github.com/Wandory/shade-mcp).

To upgrade from npm 0.2.0, finish all routes, run `npx shade-mcp@0.2.0 disable`, wait three seconds, then run `npx shade-mcp@0.2.1 install` and restart Octra. Keep your existing Shade profile.

- Shade installs a background adapter and registers a direct `@shade` agent. Your local model slot stays available. It checks for Codex, Kimi and Antigravity in the current environment. Existing Shade entries are preserved. Check the printed status for each client.
- **Client scope.** Installation registers user-level tools that can also be available outside Octra. Trusted clients can read wallet data and queue proposals. If prompted, allowing Codex to queue drafts without an interactive tool prompt requires Python 3.11+. The owner still approves each payment in Octra.
- **Claude inside Octra 0.6.4** uses optional Octra Handoffs. For this path unlock Octra before installation, agree to the OCT cost and choose a reply limit. Press Enter to skip. The instruction pin, requests and replies are separate paid writes. The limit covers 1-10 reply attempts for up to one hour. No automatic renewal.
- Restart Octra, unlock the same workspace and ask your agent for a quote. If you have no compatible client, type `@shade start` in Octra. After adding a client, repeat the install command to detect it.

For Claude try **"Read the pinned shade.md instructions. Use Shade to quote 10 USDC on Arbitrum to ETH on Base. I agree to share this quote in my Circle and pay OCT for the request and response."** Handoffs support quotes, drafts and status. Model selection of these tools is experimental.

## First swap

1. Ask **"Check my ETH balance and quote 0.0035 ETH from Ethereum to Base through Shade Swap. Show fees and estimated payout in USD."**
2. If you want to proceed, specify the exact amount, networks and receiving address. A draft requires one matching signer in Octra.
3. Open **Approvals**. Check the proposal ID, wallet, network, amount, deposit destination, final recipient in the reason, fees and expiry. Reject unexpected or expired proposals. The deposit destination may be a contract or temporary address.
4. Ask **"What is the status of my Shade swap?"** Keep the adapter and browser profile intact until delivery. Never repeat a deposit just because a status check timed out.

## Tools and compatibility

| Tool | Result |
| --- | --- |
| `shade_wallets` | Available wallets and balances |
| `shade_quote` | Estimate and cost breakdown |
| `shade_draft` | Pending deposit proposal for owner review |
| `shade_progress` | Route status |

Codex in Octra CLI is the tested natural-language path.

**Client tests for 0.2.1** Antigravity CLI 1.5.32 returned a live quote through Octra with a test workspace after fixing network argument aliases. Windows users running Octra in WSL still need an executable named `agy` on their WSL PATH. Kimi Code 2.12.0 was tested with a simulated model provider and a real MCP status and quote response. Its installer now uses the user-level `mcp.json` instead of legacy commands. Remove the Shade entry through Kimi's `/mcp-config`. Both integrations remain experimental. No live payments were tested on these clients.

Claude inside Octra only receives Octra's native MCP server. The Handoff bridge was tested with an in-memory ledger. No guarantee that every agent will discover or follow the instructions. Shade exposes no signing or approval tool.

## Local proof performance

Shade uses four proof threads when Chromium reports at least four logical cores, 8 GB of device memory and support for shared memory. Otherwise it uses one. A failed parallel worker, a startup stall of 15 seconds or a local calculation exceeding 10 minutes switches the current session to one thread. Only the unfinished local calculation is retried. No deposit is resubmitted by this switch.

## Restart and recovery

A registered MCP client starts the adapter on demand after reboot. For direct chat or paid Handoffs, run the install command again after reboot. To start a new paid session, finish any routes, run `npx shade-mcp disable`, wait three seconds and install again with Octra unlocked. A running adapter keeps its existing reply limit. Disabling removes the active adapter registration. The pinned note and clients' MCP entries remain. Remove each with its client's `mcp remove shade` command if desired.

Keep `~/.shade-swap/terminal` until all funds are accounted for. It holds temporary route keys that your original wallet cannot regenerate. Review the [full guide](https://github.com/Wandory/shade-mcp/blob/main/docs/octra-cli.md) for recovery, source installation, client setup and tests.

[Shade Swap documentation](https://shadeswapp.xyz/#docs/mcp)
