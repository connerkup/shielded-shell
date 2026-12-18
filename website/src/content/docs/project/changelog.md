---
title: Changelog
description: ShieldedShell release history.
---

## Unreleased (main)

### Added

- ACOB v2 4-tier application-layer hardening (`#22`): mandatory `.git/hooks/**` and shell RC dotfile write-deny globs, `cpuTimeoutMs` SIGTERM/SIGKILL escalation, anti-spoof nonce handshake, ephemeral CoW overlay (`--ephemeral`), SHA-256 `VerificationReceipt` with Merkle root, and `shieldedshell acob` self-test command.
- Security regression suite (`security-hardening.test.ts`) and Rust solver unit tests (`bounded-solvers-rs`).

### Security and Fixes

- Replaced `execSync` / `shell: true` patterns with `execFileSync`, isolated `sandbox.ts` child process environments, added case-insensitive secret env stripping, domain-boundary matching in `checkNetwork`, benchmark path traversal guards, and `lstatSync`/`realpathSync` symlink containment across `PolicyEngine`, `overlay.ts`, and `receipt.ts` (`#47`, `#48`).
- Enforced `PolicyEngine.checkWrite` on `mergeTarget` in `reconcile.ts` and `orchestrator.ts`, `Interval` NaN/non-finite/negative-transfer validation in TypeScript and Rust, and `config.ts` positive-finite fallbacks (`#37`, `#48`).
- Upgraded `vitest`, `@types/node`, `yaml`, `astro`, `@astrojs/starlight`, `sharp`, and lockfile dependencies, clearing all critical and high `npm audit` advisories (`#49`).

## 0.1.0 - Public beta (2026-06-16)

### Added

- npm packages `@shieldedshell/cli` and `@shieldedshell/core`
- CLI: `init`, `run`, `shell`, `verify`, `orchestrate`, `loop`, `reconcile`, `doctor`
- Dual-agent loop with ten engine profiles (Claude, Cline, Aider, OpenHands, OpenCode, Copilot, Cursor, Antigravity, OpenClaw)
- Workspace sandbox with overlay, intercept log, and policy engine
- Bounded static solvers and reconciler gate
- Benchmark fixtures in the GitHub repo

### Notes

Beta: APIs and flags may change before 1.0.

Full changelog file: [CHANGELOG.md on GitHub](https://github.com/connerkup/shielded-shell/blob/main/CHANGELOG.md).

Release tag: [v0.1.0](https://github.com/connerkup/shielded-shell/releases/tag/v0.1.0)
