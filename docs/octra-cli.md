# Shade for Octra CLI

This experimental integration uses the Octra CLI 0.6.4 custom agent interface and its standard MCP server. The local adapter interprets explicit commands. It does not need an LLM subscription. Use a test wallet and small amounts only. The terminal flow has been simulated, including owner rejection and recovery. No mainnet payment was made in these tests.

## Install from npm

In your system terminal run `npx shade-mcp install`. See the [quick start](https://github.com/Wandory/shade-mcp#quick-start) for OS requirements and permissions. Restart Octra after registration. Optional Handoffs require an unlocked workspace and explicit consent to paid replies. The remaining npm scripts on this page are for a Git checkout only.

## Install from source

Use Node 24, npm, desktop Chrome or Chromium and an unmodified Octra CLI installation. The launcher prefers the sibling octra-cli checkout. Set OCTRA_CLI to the full path of cli/cloud.mjs to select another checkout. Set CHROME to the executable if auto-detection fails.

On Windows, the launcher runs Octra in WSL and Shade on Windows. The standard CLI uses a Unix session socket. Use a WSL environment with Node 24 and loopback connectivity to Windows. Use the same WSL distribution and account for registration, unlock and Approvals. Set SHADE_WSL_HOME to a Linux path if you need a separate Octra profile. The launcher also detects a Node installation under ~/emsdk/node in WSL.

## Open Shade inside Octra

Run `npm run shade:install` once from this checkout before opening Octra. This builds Shade, registers the agent and starts a background adapter. Standard installation registers only @shade. The Octra local model slot remains available for your own model, even when it is empty. No Octra source changes are required.

Open Octra as usual and unlock your workspace. If it was already running during installation, reopen it to pick up the new configuration. Send `@shade start`. A bare `@shade` only selects the agent in Octra 0.6.4. Octra may remember an active agent or choose one automatically. The active label indicates where Octra sends messages. Shade waits for `@shade start` before accepting commands. You can keep your usual agent selected and use the explicit @shade prefix.

Shade opens in shared chat. Other agents and their providers may receive messages containing both wallet addresses, balances, amounts and payment reviews. This can link the sender and recipient. Check each provider's data policy before continuing. Never paste keys or recovery phrases.

After `@shade start`, try `@shade wallets` or `@shade quote 10 USDC arb to ETH base`. If Shade is the active agent, omit the prefix. Type `exit` to end the chat session after completing or cancelling a review. Access expires after 30 minutes of inactivity outside a review. Closing the chat does not cancel payments or erase history. Use one unlocked workspace per adapter.

The adapter leaves Octra's local model slot available. Updating a previous installation clears only the matching Shade local endpoint. Reopen Octra to refresh any cached model settings.

The background adapter stays running when Octra closes. After a reboot, run `npm run shade:enable` from the checkout or configure your OS to run `node terminal/background.mjs serve` in this directory at login with the same environment. Installation does not change OS startup settings. To disable the menu after all payments finish, run `npm run shade:disable`. This stops the adapter, removes its local model entry and restores a previous standard Shade registration if present. Reopen Octra after configuration changes. Do not run two adapters against the same profile.

## Natural language through MCP

For the dedicated Octra Codex profile, install with `npm run shade:install -- --codex`. With a running adapter, use `node terminal/codex-setup.mjs` instead. This requires Python 3.11+ and Node in Linux or WSL. It registers Shade in `~/.shade-swap/codex-profile/config.toml` and pre-authorizes only the Shade draft tool so non-interactive Codex can request a pending proposal. The owner still approves each payment in Octra. Any model using this profile can queue proposals. Reject unexpected requests. To undo the exception, remove the `[mcp_servers.shade.tools.shade_draft]` section from that profile. Source `terminal/codex-profile.sh` before signing in and starting Octra. Skip manual MCP registration below when using this setup.

Shade exposes four tools to a compatible agent over stdio. The selected model interprets your request. The Shade background adapter uses the same local WebAssembly kernels and browser profile as direct chat. It must stay running through payout. Only register the server in a trusted profile. Any client with access can request balances, estimates, drafts and route status without sending @shade start. Use one workspace at a time. The server uses the adapter's configured Octra profile.

In the environment running Codex, with Node 24 and Codex CLI installed, run the following from the Shade checkout. To keep the integration separate, source the optional profile script before setup and each time you open a new shell for Octra. Sign in to this profile using codex login.

```bash
source terminal/codex-profile.sh
codex mcp add shade -- "$(command -v node)" "$PWD/terminal/mcp.mjs"
codex mcp get shade
```

If the adapter runs on Windows and Codex runs in WSL, append the WSL path to the Windows user's .shade-swap directory to the add command, for example /mnt/c/Users/NAME/.shade-swap. Both processes must reach the same loopback listener. Run Octra normally in that environment. To disconnect the tool server, use codex mcp remove shade in the same profile.

Ask for an estimate first, for example "Use Shade to quote 10 USDC on Arbitrum to ETH on Base." The tools are shade_wallets, shade_quote, shade_draft and shade_progress. Use a fixed amount and an explicit destination. Drafts require exactly one matching source signer. If several match, select one in direct Shade chat instead. A pending review blocks additional tool calls. A draft requests a pending deposit proposal and returns the review to the current agent. Check the proposal ID, recipient in the reason, source wallet, amount, network and expiry in Octra Approvals. Only the owner can approve. The transaction destination is the deposit address or token contract. The MCP server has no confirmation, signature or transfer tool. Do not rely on an agent to track a payment after its turn ends.

Octra CLI 0.6.4 cannot enforce circle-only access for Codex. Review the shell and file access warning before choosing that agent. Its built-in Claude integration uses a strict Octra-only MCP configuration and cannot load Shade as a separate server. Standalone Claude Code can use the same stdio command in a trusted profile. The model provider may receive the prompt, wallet information and tool responses. Do not share secrets.

## Octra handoffs for Claude and other agents

This experimental path uses the built-in Octra tools. Keep your usual agent selected and ask it to get a Shade quote. It needs access to pinned instructions and permission to create and read handoffs. An agent may ignore the instructions or lack these tools. If that happens, use `@shade start` in the same window. No local model slot is required.

Handoffs are off by default. **Enabling replies authorizes OCT spending.** The instruction pin, each request and each reply are separate writes. The limit below covers reply attempts only. Other agents acting as your Octra account may also consume this allowance. The circle encrypts task contents, but members with access and their model providers can learn the amounts and addresses. Timing and other public metadata remain visible. Use a dedicated test circle and one adapter per circle.

Unlock the intended workspace first. If Shade is already running, finish any active swaps, run `npm run shade:disable` and wait for shutdown. Replace CIRCLE and OWNER with the circle ID and your Octra address. Only run this command if you agree to publish the instructions and fund one reply.

```sh
npm run shade:install -- --pin-shade --handoffs CIRCLE OWNER 1
```

The installer pins a separate `shade.md` note. It leaves existing conflicting notes and `agents.md` alone. Reopen Octra if needed to refresh the agent list. Try “Use Shade to quote 10 USDC on Arbitrum to ETH on Base. I agree to share this quote in my circle and pay OCT for the request and response.” If the agent cannot find the instructions, ask it to read the pinned Shade note. Check the same task in Handoffs if a response is delayed. Repeating the request may cost more OCT.

Shade accepts new requests from the specified owner for up to one hour or 1–10 reply attempts, whichever comes first. Requests older than two minutes or created before startup are skipped. A failed attempt can consume a slot. Stopping Shade does not undo submitted writes or remove the pinned note. After shutdown, use `npm run shade:enable -- --handoffs CIRCLE OWNER 1` for another session without publishing instructions. Restarting normally leaves polling off.

Requests support fixed-amount estimates, latest route status and drafts. A completed handoff only means a response is ready. Drafts create a pending proposal and return the review to the requesting agent. Verify the proposal ID, payout recipient in the reason, wallet, networks, amount, fees and deadline in Octra Approvals before approving. Reject unexpected requests even if the agent reports success. Cancelling a task cannot retract a proposal already queued. If the reply is delayed, check Approvals before retrying. Never put keys or confirmation codes in a handoff.

## Optional launcher for the private form

The separate form keeps recipient input and reviews outside chat. Stock Octra cannot open this form from a custom chat turn. To use it, disable the background adapter first and run `npm run shade:install -- --classic`. Then use one of the following launch commands.

Run one command in the Shade checkout. Each mode starts Shade and Octra in the same terminal. Use only one mode at a time. Finish any active payment before exiting or changing modes.

| Launch command | Address the agent | Where you review the payment |
| --- | --- | --- |
| `npm run octra` | `@shade` | A private form over the current terminal. This is the default. |
| `npm run octra -- shared` | `@shade` | The ordinary shared chat. Other agents may receive the conversation. |

Start with a test signer on Ethereum, Base or Arbitrum. The wallet network must match the input network. An Octra address alone cannot pay an EVM deposit. Unlock the workspace and check the active agent before typing. Once you select the agent as active, you can omit its prefix. Keep the prefix when switching agents.

### Private form

Install tmux 3.3 or later and Python 3 on Linux or inside WSL. For Ubuntu run `sudo apt install tmux python3`. Shade creates a temporary tmux session with one screen. No manual split or second tab is required.

Try `@shade wallets`. A panel displays balances. Press Enter to return. For a swap, choose a wallet if prompted, enter the payout address in the panel and verify the review. If the panel fails to appear, check the prerequisites and retry after checking progress. Never paste the address into the chat as a fallback.

Wallet reports, maximum estimates, recipient input and review codes stay outside the chat. The command itself, including any typed amount and token pair, ordinary numeric quotes and status messages may remain in chat history. Use `max` only when you intend to use the available balance.

### Shared chat

Use this mode only if you accept that balances, addresses, payment reviews and amounts can appear together in history and other agents' prompts. Circle encryption does not prevent this sharing. A shared review can directly link the sender and recipient. Prefer the private form for real transfers.

### Commands

```text
@shade help
@shade status
@shade wallets
@shade quote 10 USDC arb to ETH base
@shade quote max ETH eth to ETH base
@shade swap 10 USDC arb to ETH base
@shade progress
@shade resume
@shade lp
```

Use `eth`, `base` or `arb` for input. Output tokens depend on 1Click availability. Use network codes such as hood for Robinhood or sol for Solana. The agent rejects ambiguous ticker matches. The chat quote uses dry requests with dummy EVM addresses, so providers requiring other address formats may reject it. A local review uses the actual destination. The short ETH quote uses the full route in the companion. Use max instead of the amount to reserve estimated wallet gas for native ETH. Token payments require separate ETH. Balance checks send the wallet address to network RPCs. USD estimates use 1Click reference prices.

## Payment and recovery

A swap command opens a draft. In private mode follow the form. In shared chat use `@shade wallet 1` to select a signer if prompted. Send `@shade recipient <address>` only when prompted. Replace the placeholder with a valid receiving address on the output network. Use `@shade cancel` to discard an unanswered prompt. Wallet and recipient prompts expire after two minutes. Cancellation cannot recall a submitted transaction. Check the addresses, assets, amounts, fees and estimated payout. Enter the displayed code in the form or send the exact confirm command shown in chat within 30 seconds to request an Octra proposal. Review the deposit separately in Octra Approvals. Reject expired, duplicate, unexpected or failed simulations. No Shade command can approve it.

Native ETH first funds a temporary Ethereum wallet. The CLI requires a recipient, and Shade's Ethereum entry transaction creates a contract. The temporary wallet covers that second transaction from the deposit. For other supported inputs, 1Click converts the deposit to ETH. The local executor uses the existing Shade workflow for Octra and final delivery. Rates can change substantially and automatic retries can cost gas.

Keep the terminal open through payout. After interruption restart Shade with the same OS account and profile. Check progress and Approvals before any further action. A missing response does not imply failure. Resume checks saved state and does not create a replacement wallet proposal. A pending proposal may disappear if the Octra session ends. Check the original transaction on the source network before starting over.

For interactive recovery, stop the headless process and run `npm run shade:run`. It opens the same local profile. Use History for saved routes and Pending ETH deposit for native funding. Some recovery confirmations appear in the Shade terminal. Archiving an empty deposit stops tracking it but cannot cancel a pending transaction. Do not clear the profile while funds remain.

## Privacy and limits

Use a trusted single-user machine. The background adapter uses randomized loopback paths stored in the local configuration. Keep those URLs private. The optional launcher uses fixed loopback endpoints without authentication and stops when Octra exits. To remove the agent run `npm run octra -- agent rm shade`.

Octra may keep commands, amounts and responses in chat history. Pinned notes and recent chat can reach the local adapter. Never paste keys, passwords or recovery data into chat. Local terminal scrollback can contain payment details. The adapter does not forward the chat to a model. It uses wallet listing, transaction proposals and proposal status through MCP. The Octra session may expose other proposals to the local process.

Shade, 1Click and RPC providers see requests relevant to their parts of the route. Deposits, gas and final transfers can be visible on public chains. The dedicated Chromium profile under ~/.shade-swap/terminal holds local swap records and encrypted temporary keys. The profile also holds their unlocking material. The original Octra wallet cannot regenerate these keys. Retain the profile until all funds are accounted for. Delete completed records locally to remove associated keys.

## Verification

- On Linux or WSL with the sibling checkout, `node tests/staging/handoff.mjs` tests encrypted tasks against an in-memory Octra WASM ledger. Add `--dry-quote` to contact live quote providers without paying.

- `npm test` runs offline unit tests.
- `npm run shade:build` builds the terminal app separately from the website.
- `node tests/staging/menu.mjs` checks installation, shared chat and shutdown with temporary profiles and test port 48962.
- `node tests/staging/terminal-mcp.mjs` uses an isolated CLI session with a mock signer. Run on Linux or WSL with the sibling checkout.
- With SHADE_TERMINAL=1 and FROM set to eth or base, run `node tests/browser/browser-flow.mjs` after the terminal build. For the Base to Arbitrum route, set FROM=base and TO=arb. Add FALLBACK=1 to simulate a returned payout and CHECK_DELETE=1 to verify cleanup. The local fixtures simulate payments, proofs and networks.
