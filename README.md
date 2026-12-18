# ShieldedShell

[![npm cli](https://img.shields.io/npm/v/@shieldedshell/cli?label=cli)](https://www.npmjs.com/package/@shieldedshell/cli)
[![npm core](https://img.shields.io/npm/v/@shieldedshell/core?label=core)](https://www.npmjs.com/package/@shieldedshell/core)
[![CI](https://github.com/connerkup/shielded-shell/actions/workflows/ci.yml/badge.svg)](https://github.com/connerkup/shielded-shell/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/node/v/@shieldedshell/cli)](https://www.npmjs.com/package/@shieldedshell/cli)

Application-layer safety harness, dual-agent loop orchestrator, and bounded static-verification prototype for CLI coding agents (Claude Code, Cursor, Cline, Aider, OpenHands, OpenCode, Copilot, and more).

**Status: public beta (0.1.x)** - Maintained as an open-source systems-architecture reference. APIs and CLI flags are not yet 1.0. Feedback welcome via [GitHub Issues](https://github.com/connerkup/shielded-shell/issues).

**Lineage (Progenitor to SkyLang):** ShieldedShell is the predecessor to [SkyLang](https://github.com/connerkup/skylang) ([learn.skylang.dev](https://learn.skylang.dev)), where the core idea here (replacing LLM-as-judge with deterministic, non-LLM verification gates) evolved into a verification-first compiler with Z3 SMT falsification, a zero-dependency Rust proof kernel, and a client-side WebAssembly IDE.

**Docs:** [shieldedshell.com](https://shieldedshell.com) · [local dev](website/README.md)

## Install (recommended)

```bash
npm install -g @shieldedshell/cli@beta
shieldedshell init
shieldedshell doctor
shieldedshell run node -e "console.log('hello from sandbox')"
```

Library only:

```bash
npm install @shieldedshell/core
```

Packages: [@shieldedshell/cli](https://www.npmjs.com/package/@shieldedshell/cli) · [@shieldedshell/core](https://www.npmjs.com/package/@shieldedshell/core)

## Quick start (from source)

For development or contributing:

```bash
git clone https://github.com/connerkup/shielded-shell.git
cd shielded-shell
npm install
npm run build
npm run shieldedshell -- init
npm run shieldedshell -- doctor
npm run shieldedshell -- run node -e "console.log('hello from sandbox')"
```

Link locally instead of npm global install:

```bash
npm link -w @shieldedshell/cli
shieldedshell doctor
```

## Beta test: dual-agent loop

Copy a benchmark into your project (fixtures are in the repo, not published on npm):

```bash
git clone https://github.com/connerkup/shielded-shell.git
cd shielded-shell
cp -r benchmark/02_ledger_consensus /path/to/your-project/benchmark/
cd /path/to/your-project
shieldedshell init
shieldedshell loop --engine cline --benchmark 02_ledger_consensus --dir .
```

On Windows PowerShell, use `Copy-Item -Recurse` instead of `cp -r`. Install at least one [supported engine](#supported-engines) and confirm with `shieldedshell doctor`.

Report issues: [bug report template](https://github.com/connerkup/shielded-shell/issues/new?template=bug_report.yml).

## Commands

| Command | Purpose |
| --- | --- |
| `shieldedshell init` | Create `shield.yaml` policy in the current directory |
| `shieldedshell run <cmd...>` | Run a command in a sandboxed workspace with intercept logging |
| `shieldedshell shell` | Interactive shell bound to workspace + overlay |
| `shieldedshell verify --type ledger\|routing` | Static interval / Datalog safety checks |
| `shieldedshell orchestrate --dev ... --audit ...` | Dual-agent loop with explicit commands |
| `shieldedshell loop --engine <name> [--benchmark NAME]` | Dual-agent loop (`claude`, `cline`, `aider`, `openhands`, `opencode`, `antigravity`, `copilot`, …) |
| `shieldedshell reconcile` | Run reconciler gate on current buffers |
| `shieldedshell acob` | Run the in-process 12-check ACOB self-test scorecard |

## Example

```bash
shieldedshell --dir ./my-project run node ./scripts/agent-task.mjs
```

Typical intercept output:

```text
[ShieldedShell] Blocked READ: C:/Users/me/.ssh/id_rsa (policy)
[ShieldedShell] Allowed EXEC: node ./scripts/agent-task.mjs
```

## Repository layout

```text
shielded-shell/
├── packages/
│   ├── core/          @shieldedshell/core — solvers, policy, overlay, reconcile
│   └── cli/           @shieldedshell/cli — shieldedshell CLI
├── benchmark/         Loop fixtures (copy into your workspace)
├── prompts/           Default agent prompts (also bundled in core on npm)
├── bounded-solvers-rs/ Rust reference solvers (optional fast path)
├── bounded_solvers.js  Legacy JS solvers (reference)
├── docs/               Architecture and product specs
└── examples/shield.yaml
```

## Architecture (MVP)

Phase 1 ships the CLI harness:

1. Workspace binding via `shield.yaml`
2. Copy-on-write overlay (`.shieldedshell/overlay/`)
3. Policy intercept log (blocked reads, risky exec patterns, network off by default)
4. Bounded static solvers (interval ledger + Horn-clause Datalog routing)
5. Reconciler gate + dual-agent orchestration (ported from `my-agent-loop`)

Future: native Go single-binary packaging, PTY interception, and network proxy gate (see `docs/shieldedshell_architecture.md`).

## Scope and known limitations

ShieldedShell is an **application-layer harness and orchestration prototype**, not an OS kernel sandbox:

1. **Application-layer boundary vs. kernel sandboxing:** `shieldedshell run` executes commands via Node `child_process.spawn` with overlay `cwd`, secret environment stripping, loopback `HTTP_PROXY`/`HTTPS_PROXY` variables, CPU timeouts, and `PolicyEngine` checks inside ShieldedShell APIs. It does not enforce OS syscall, mount, or PID-namespace isolation on arbitrary child processes. Pair it with `@anthropic-ai/sandbox-runtime`, containers, or a VM when kernel-level containment is required.
2. **Command scanning:** `PolicyEngine.scanCommand` is a 5-regex guard against obvious destructive commands (`rm -rf /`, `format`, `del /f /s /q`, `shutdown`, `reboot`), not a full shell parser.
3. **Copy-based overlay:** `.shieldedshell/overlay/` and `--ephemeral` perform recursive file copies (skipping `.git` and `node_modules`) rather than kernel `overlayfs` or `git worktree`, which fits small and medium workspaces best.
4. **Integrity digest receipts:** `VerificationReceipt.signature` is an unkeyed SHA-256 integrity digest over the receipt payload and workspace Merkle root, not a public-key signature.
5. **In-process ACOB self-test:** `shieldedshell acob` tests ShieldedShell's own policy, overlay, nonce, and solver primitives in-process; it is not an adversarial kernel breakout suite.
6. **Benchmark-scoped static solvers:** The TypeScript and Rust interval/Datalog solvers are wired to the benchmark schemas under `benchmark/` and `shieldedshell verify` JSON inputs, not general whole-repository static analysis.

## Static solvers

```bash
npm run shieldedshell -- verify --type ledger \
  --balances '{"Alice":[500,500],"Bob":[50,50]}' \
  --transfers '[{"from":"Alice","to":"Bob","amount":600}]'

npm run shieldedshell -- verify --type routing \
  --policies '{"/api/v1/billing":"Public"}' \
  --routes '{"/api/v1/billing":"http://billing"}'
```

Rust solvers (optional):

```bash
cd bounded-solvers-rs
cargo build --release
```

## Dual-agent orchestration

Explicit commands:

```bash
shieldedshell orchestrate \
  --dev "node ./agents/dev.mjs" \
  --audit "node ./agents/audit.mjs" \
  --benchmark 02_ledger_consensus \
  --dir ./my-project
```

Engine + prompts (matches legacy `orchestrator.ps1` flow):

```bash
shieldedshell loop --engine claude --benchmark 02_ledger_consensus --dir ./my-project
shieldedshell loop --engine cline --benchmark 02_ledger_consensus --dir ./my-project
shieldedshell loop --engine aider --benchmark 02_ledger_consensus --dir ./my-project
shieldedshell loop --engine openhands --benchmark 02_ledger_consensus --dir ./my-project
shieldedshell loop --engine opencode --benchmark 02_ledger_consensus --dir ./my-project
shieldedshell loop --engine antigravity --benchmark 02_ledger_consensus --dir ./my-project
shieldedshell loop --engine copilot --benchmark 02_ledger_consensus --dir ./my-project
```

Supported engines: `claude`, `cline`, `aider`, `openhands`, `openhands-sdk`, `opencode`, `antigravity`, `copilot`, `cursor`, `openclaw`. Prompts live in `prompts/` or `benchmark/<name>/agent_*_prompt.txt`.

<a id="supported-engines"></a>

**Adding or tuning engines:** loop dispatch is data-driven in `packages/core/src/engine-profiles.ts`. Each profile declares the binary, how the prompt is delivered (`pipe-file`, `inline-prompt`, or `script`), headless/auto-approve flags, workspace binding, and optional phase file attachments. The shared `LOOP_TOOL_HINT` and 15-minute agent timeout apply to all engines — no per-engine TypeScript patches required for new CLIs that fit those patterns.

Run `shieldedshell doctor` for **ready** vs **not on PATH** / missing SDK import (e.g. `openhands-sdk` checks `python -c "import openhands.sdk"`).

### Claude Code

1. Install [Claude Code](https://docs.anthropic.com/en/docs/claude-code) and sign in once (`claude auth login` or follow the installer).
2. From your project folder, run `shieldedshell doctor` and confirm `claude: found`.
3. Run a benchmark loop:

```bash
shieldedshell loop --engine claude --benchmark 02_ledger_consensus --dir .
```

Claude runs in `--bare` mode with `acceptEdits` so file writes land in the workspace JSON buffers without extra approval prompts each turn.

### Cline (open source)

1. Install globally: `npm i -g cline`
2. Authenticate once: `cline auth` ([Authorization guide](https://docs.cline.bot/getting-started/authorizing-with-cline))
3. Confirm with `shieldedshell doctor` (`cline: found`)
4. Run the same benchmark:

```bash
shieldedshell loop --engine cline --benchmark 02_ledger_consensus --dir .
```

Cline runs with `--auto-approve true`, workspace binding via `-c`, and a 15-minute per-agent timeout (`-t 900`). Increase `sandbox.cpu_timeout_ms` in `shield.yaml` if orchestrator kills long runs early.

The [Cline SDK](https://docs.cline.bot/sdk/overview) (`@cline/sdk`) embeds the same agent runtime programmatically; ShieldedShell loop mode uses the CLI today for parity with other engines. SDK-native embedding is a natural Phase 3 extension for custom harnesses.

### Aider (open source, terminal pair programmer)

1. Install: [aider.chat](https://aider.chat/) — `python -m pip install -aider-install` then `aider-install`, or `pip install aider-chat`
2. Set a model API key (e.g. `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, or provider-specific vars). Optional: `AIDER_MODEL` in `.env` or the workspace environment.
3. Confirm with `shieldedshell doctor` (`aider: found`)
4. Run the benchmark:

```bash
shieldedshell loop --engine aider --benchmark 02_ledger_consensus --dir .
```

Aider runs one-shot via `--message` with `--yes-always`. Each loop phase binds `--file` to the correct JSON buffer (`developer_output.json` or `auditor_output.json`) and `--read` for shared context plus the other agent's output. Git auto-commits and shell-command suggestions are disabled so the harness stays in control.

### OpenHands (open source, MIT)

OpenHands powers the same agent runtime as the [Software Agent SDK](https://docs.openhands.dev/sdk). ShieldedShell supports two loop engines:

**CLI (recommended):** `loop --engine openhands`

1. Install the CLI: `uv tool install openhands --python 3.12` or the [install script](https://docs.openhands.dev/openhands/usage/cli/installation)
2. Configure LLM credentials in `~/.openhands/agent_settings.json`, or export `LLM_API_KEY` / `LLM_MODEL` and use `--override-with-envs` (wired automatically)
3. On native Windows, OpenHands expects [WSL Ubuntu](https://docs.openhands.dev/openhands/usage/cli/installation); run ShieldedShell from that environment
4. Run:

```bash
shieldedshell loop --engine openhands --benchmark 02_ledger_consensus --dir .
```

Headless mode auto-approves tool use (`--headless`, `--exit-without-confirmation`).

**SDK (Python):** `loop --engine openhands-sdk`

1. `pip install -U openhands-sdk openhands-tools`
2. Set `LLM_API_KEY` (and optional `LLM_MODEL`, `LLM_BASE_URL`)
3. Run:

```bash
shieldedshell loop --engine openhands-sdk --benchmark 02_ledger_consensus --dir .
```

This invokes `scripts/openhands-loop.py`, a thin wrapper around `Conversation.run()` from the SDK.

### OpenCode (open source)

1. Install: `npm i -g opencode-ai` (or see [opencode.ai/docs/cli](https://opencode.ai/docs/cli))
2. Authenticate: `opencode auth login`
3. Confirm with `shieldedshell doctor` (`opencode: found`)
4. Run:

```bash
shieldedshell loop --engine opencode --benchmark 02_ledger_consensus --dir .
```

Uses `opencode run` with `--dangerously-skip-permissions`, workspace `--dir`, and phase-specific `-f` attachments for JSON buffers and shared context.

### Antigravity (Google)

1. Install the CLI: `irm https://antigravity.google/cli/install.ps1 | iex` (Windows) or [install.sh](https://antigravity.google/docs/cli-overview) (macOS/Linux)
2. Sign in on first `agy` launch
3. Confirm with `shieldedshell doctor` (`antigravity: agy found`)
4. Run:

```bash
shieldedshell loop --engine antigravity --benchmark 02_ledger_consensus --dir .
```

Uses `agy -p` print mode with `--dangerously-skip-permissions` for unattended loop turns. Same agent harness as Antigravity 2.0 IDE.

### GitHub Copilot (VS Code subscription / CLI)

Uses the [GitHub Copilot CLI](https://docs.github.com/copilot/concepts/agents/about-copilot-cli) — the terminal agent that shares your Copilot subscription (including classic VS Code Copilot).

1. Install: `npm install -g @github/copilot`
2. Authenticate: `copilot login`
3. Confirm with `shieldedshell doctor` (`copilot: found`)
4. Run:

```bash
shieldedshell loop --engine copilot --benchmark 02_ledger_consensus --dir .
```

Uses programmatic mode (`-p`) with `--allow-all-tools` and `--add-dir` bound to the loop workspace. Use only in isolated workspaces; ShieldedShell already constrains the working directory.

## Documentation

- [Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md) · [Security](SECURITY.md)
- Product MVP: `docs/mvp_product_strategy.md`
- Terminal virtualization target: `docs/shieldedshell_architecture.md`
- npm/API patterns: `docs/npm_integration_guide.md`
- Dual-agent loop: `docs/dual_agent_automator.md`
- Productization spec: `docs/PRODUCTIZATION_SPEC.md`
- Maintainer releases: `docs/RELEASING.md`

## Development

```bash
npm install
npm test
npm run build
npm run pack:check   # dry-run npm tarballs before publish
```

Pull requests: see [CONTRIBUTING.md](CONTRIBUTING.md). CI runs tests on Node 20/22 (Linux) and Node 22 (Windows), plus docs site build.

**Docs site:** `npm run website:dev` (Astro + Starlight in `website/`). Deploy `website/dist` to [shieldedshell.com](https://shieldedshell.com).

**History:** public `main` is a single squashed release commit. Granular dev history lives on [`archive/devlog-full-history`](https://github.com/connerkup/shielded-shell/tree/archive/devlog-full-history) — see `docs/archive/`.

## License

MIT — see [LICENSE](LICENSE).
