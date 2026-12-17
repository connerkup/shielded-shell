# Changelog

All notable changes to this project are documented here. Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- ACOB v2 4-tier hardening (`#22`): mandatory `.git/hooks/**` and shell RC dotfile write-deny, `cpuTimeoutMs` SIGTERM/SIGKILL escalation, anti-spoof assertion handshake, ephemeral CoW overlay (`--ephemeral`), cryptographic `VerificationReceipt` with Merkle root, and `shieldedshell acob` scorecard command.
- Security regression suite (`packages/core/src/security-hardening.test.ts`) and Rust solver unit tests (`bounded-solvers-rs`).

### Security

- Eliminated `execSync` / `shell: true` command injection vectors in `reconcile.ts`, `loop.test.ts`, and `spatial.ts` (`#47`).
- Isolated `sandbox.ts` child process environments (`env: {}` by default across `runSandboxedNodeScript`, `runSandboxedNodeScriptAsync`, and `runSecureValidator`) and made `PolicyEngine.buildSandboxEnv` secret prefix stripping case-insensitive with lowercase proxy parity (`#47`).
- Enforced domain-boundary matching in `PolicyEngine.checkNetwork`, symlink-aware workspace containment (`realpathSync`) in `PolicyEngine`, benchmark path traversal guards in `benchmarkDir` / `resolvePromptPaths`, and `lstatSync` symlink blocking in `overlay.ts` and `receipt.ts`.
- Enforced `PolicyEngine.checkWrite` on `mergeTarget` in `reconcile.ts` and `orchestrator.ts`.

### Fixed

- `Interval` NaN / non-finite / negative-transfer bounds validation and nested bracket parsing in `static-verify.ts` + Rust solver parity (`#37`, `bounded-solvers-rs`).
- CLI `--dir`, `--config`, `--timeout`, and JSON input shape validation (`#37`), `config.ts` positive-finite numeric fallbacks, and `runAcobBenchmark` temp directory cleanup.
- Dependency remediation: upgraded `vitest` (`^4.1.12`), `@types/node` (`^22.20.8`), `yaml` (`^2.9.1`), `astro` (`^7.5.2`), `@astrojs/starlight` (`^0.43.3`), `sharp` (`^0.35.6`), and transitive lockfile deps, clearing all critical and high `npm audit` advisories.

## [0.1.0] - 2026-06-16

### Added

- Public beta on npm: `@shieldedshell/cli` and `@shieldedshell/core` (tag `beta` / `latest`).
- CLI commands: `init`, `run`, `shell`, `verify`, `orchestrate`, `loop`, `reconcile`, `doctor`.
- Dual-agent loop with declarative engine profiles for Claude Code, Cline, Aider, OpenHands, OpenHands SDK, OpenCode, Antigravity, Copilot, Cursor, and OpenClaw.
- Workspace sandbox: copy-on-write overlay, policy intercept log, blocked secret paths, network off by default.
- Bounded static solvers (interval ledger + Datalog routing) and reconciler gate.
- Benchmark fixtures under `benchmark/` for loop validation.

### Notes

- Beta: APIs and CLI flags may change before 1.0.
- Loop benchmarks expect fixture files copied into your project workspace; see README.

[0.1.0]: https://github.com/connerkup/shielded-shell/releases/tag/v0.1.0
