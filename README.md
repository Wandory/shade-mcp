# Shade MCP

Use Shade Swap inside Octra CLI. Ask Codex for a cross-chain quote, review the cost in USD and approve a deposit in Octra. You can also use direct `@shade` commands without a model subscription.

**Experimental.** Start with a quote. A swap can lose its entire value. Shared chat and model providers may see both addresses, balances and amounts. Never enter private keys or recovery phrases in chat.

## Quick start

Use [Octra CLI](https://github.com/octralex/octra-cli) 0.6.4, Git, Node.js 24.9+ with npm, Chrome or Chromium, and an unlocked Octra workspace. For Codex, install Codex CLI and Python 3.11+ in Linux or WSL. On Windows, run Shade in PowerShell and Octra in WSL with Node 24.9+ on both sides. Use the same WSL account throughout. Have `octra` on PATH in that shell or clone Octra CLI alongside this repository.

```sh
git clone https://github.com/Wandory/shade-mcp.git
cd shade-mcp
npm run shade:install -- --codex
```

This builds the client, registers the background adapter and configures a dedicated Codex profile. It allows Codex to queue a draft without an extra tool prompt. **The wallet owner still approves each payment in Octra.** Only use this profile with trusted agents. For direct chat only, omit `-- --codex` and send `@shade start` after reopening Octra.

In Bash or WSL, from the same directory, run the following. Source the profile again whenever starting Octra from a new shell.

```bash
source terminal/codex-profile.sh
codex login
codex mcp get shade
codex mcp get octra
```

If Octra is missing from this profile and you have the installed CLI, run `codex mcp add octra -- "$(command -v octra)" mcp-server`. For a sibling source checkout use `codex mcp add octra -- "$(command -v node)" "$PWD/../octra-cli/cli/cloud.mjs" mcp-server`. Start Octra from this shell, unlock your workspace and select Codex. Review the local file and shell permissions Octra displays. Shade leaves the local model slot available.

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

Codex in Octra CLI is the tested natural-language path. Octra 0.6.4 restricts its built-in Claude integration to Octra's own MCP server. Other standalone MCP clients are unverified. A client with tool access can read wallet data and queue proposals. Shade MCP exposes no signing or approval tool.

## Restart and recovery

After reboot, run `npm run shade:enable`. Keep the dedicated Chromium profile under `~/.shade-swap/terminal` until all funds are accounted for. It holds temporary route keys that your original wallet cannot regenerate. Review the [full guide](docs/octra-cli.md) for recovery, command syntax, optional handoffs, client setup and tests.

After all routes finish, use `npm run shade:disable` to stop the adapter and remove its registration. In the dedicated Bash profile, run `codex mcp remove shade` to disconnect Codex. To update, disable the adapter first, then run `git pull --ff-only` and repeat the install command.

[Shade Swap documentation](https://shadeswapp.xyz/#docs/mcp)
