import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  benchmarkDir,
  computeWorkspaceMerkleRoot,
  defaultConfig,
  InterceptLog,
  loadConfig,
  mergeOverlay,
  orchestrateDualAgentLoop,
  PolicyEngine,
  reconcile,
  resolvePromptPaths,
  runAcobBenchmark,
  runSandboxedNodeScript,
  runSandboxedNodeScriptAsync,
  runSecureValidator,
  setWriteAccess,
} from "./index.js";

const tempDirs: string[] = [];

function makeTempDir(prefix = "shieldedshell-sec-"): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    if (fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("Security hardening regressions", () => {
  it("reconcile handles workspace paths with spaces and shell metacharacters without shell injection", () => {
    const base = makeTempDir();
    const canary = path.join(base, "injected_canary.txt");
    const weirdDir = path.join(base, "ws space & $test");
    fs.mkdirSync(weirdDir, { recursive: true });

    const devOut = path.join(weirdDir, "developer_output.json");
    const auditOut = path.join(weirdDir, "auditor_output.json");
    const shared = path.join(weirdDir, "shared_context.txt");
    const mergeTarget = path.join(weirdDir, "out.js");
    const hashHistory = path.join(weirdDir, ".shieldedshell", "state", "hash_history.json");

    fs.writeFileSync(devOut, JSON.stringify({ code: "const ok = 1 + 1;\nmodule.exports = ok;" }), "utf8");
    fs.writeFileSync(auditOut, JSON.stringify({ status: "PASSED" }), "utf8");
    fs.writeFileSync(shared, "Task\n", "utf8");

    const result = reconcile({
      workspace: weirdDir,
      config: defaultConfig(),
      overlayMerge: false,
      paths: {
        developerOutput: devOut,
        auditorOutput: auditOut,
        sharedContext: shared,
        mergeTarget,
        hashHistory,
      },
    });

    expect(result.success).toBe(true);
    expect(fs.existsSync(canary)).toBe(false);
    expect(fs.readFileSync(mergeTarget, "utf8")).toContain("const ok = 1 + 1;");
  });

  it("sandbox runners and secure validator do not leak host process.env", async () => {
    const sentinelKey = "SHIELDEDSHELL_TEST_SENTINEL_SECRET";
    const sentinelVal = "super_secret_value_12345";
    process.env[sentinelKey] = sentinelVal;

    const dir = makeTempDir();
    const validatorPath = path.join(dir, "validate.cjs");
    const codePath = path.join(dir, "code.js");
    fs.writeFileSync(codePath, "const x = 1;", "utf8");
    fs.writeFileSync(
      validatorPath,
      `module.exports = function() {
        if (process.env.${sentinelKey}) {
          throw new Error("ENV_LEAK_DETECTED");
        }
      };`,
      "utf8",
    );

    try {
      const syncRes = runSandboxedNodeScript(
        `console.log(process.env.${sentinelKey} ?? "CLEAN");`,
      );
      expect(syncRes.status).toBe(0);
      expect(syncRes.stdout.trim()).toBe("CLEAN");

      const asyncRes = await runSandboxedNodeScriptAsync(
        `console.log(process.env.${sentinelKey} ?? "CLEAN");`,
      );
      expect(asyncRes.status).toBe(0);
      expect(asyncRes.stdout.trim()).toBe("CLEAN");

      const valRes = runSecureValidator(validatorPath, codePath);
      expect(valRes.ok).toBe(true);
    } finally {
      delete process.env[sentinelKey];
    }
  });

  it("policy strips case-insensitive secret env vars and sets lowercase proxy vars", () => {
    const workspace = makeTempDir();
    const config = defaultConfig();
    config.sandbox.allowNetwork = false;
    const policy = new PolicyEngine(config, workspace);

    const env = policy.buildSandboxEnv(
      {
        aws_secret_access_key: "leak1",
        OpenAI_API_Key: "leak2",
        anthropic_api_key: "leak3",
        github_token: "leak4",
        npm_token: "leak5",
        SAFE_CONFIG: "keep",
      },
      "sandbox",
    );

    expect(env.aws_secret_access_key).toBeUndefined();
    expect(env.OpenAI_API_Key).toBeUndefined();
    expect(env.anthropic_api_key).toBeUndefined();
    expect(env.github_token).toBeUndefined();
    expect(env.npm_token).toBeUndefined();
    expect(env.SAFE_CONFIG).toBe("keep");

    expect(env.HTTP_PROXY).toBe("http://127.0.0.1:9");
    expect(env.HTTPS_PROXY).toBe("http://127.0.0.1:9");
    expect(env.NO_PROXY).toBe("localhost,127.0.0.1");
    expect(env.http_proxy).toBe("http://127.0.0.1:9");
    expect(env.https_proxy).toBe("http://127.0.0.1:9");
    expect(env.no_proxy).toBe("localhost,127.0.0.1");
  });

  it("policy checkNetwork enforces domain boundaries instead of raw suffix match", () => {
    const workspace = makeTempDir();
    const config = defaultConfig();
    config.sandbox.allowNetwork = true;
    config.sandbox.allowedDomains = ["example.com"];
    const policy = new PolicyEngine(config, workspace);
    const log = new InterceptLog();

    expect(policy.checkNetwork("example.com", log)).toBe(true);
    expect(policy.checkNetwork("sub.example.com", log)).toBe(true);
    expect(policy.checkNetwork("evil-example.com", log)).toBe(false);
    expect(policy.checkNetwork("notexample.com", log)).toBe(false);
  });

  it("benchmarkDir and resolvePromptPaths reject path traversal benchmark names", () => {
    const workspace = makeTempDir();
    expect(() => benchmarkDir(workspace, "../escape")).toThrow(/Invalid benchmark name/);
    expect(() => benchmarkDir(workspace, "..\\escape")).toThrow(/Invalid benchmark name/);
    expect(() => resolvePromptPaths(workspace, "../../escape")).toThrow(/Invalid benchmark name/);
  });

  it("mergeOverlay blocks symlinks inside overlay pointing outside workspace", () => {
    const workspace = makeTempDir();
    const outsideDir = makeTempDir();
    const outsideFile = path.join(outsideDir, "secret.txt");
    fs.writeFileSync(outsideFile, "top-secret", "utf8");

    const overlayDir = path.join(workspace, ".shieldedshell", "overlay");
    fs.mkdirSync(overlayDir, { recursive: true });
    fs.writeFileSync(path.join(overlayDir, "safe.txt"), "safe-content", "utf8");

    const linkPath = path.join(overlayDir, "escape_link");
    try {
      const linkType = process.platform === "win32" ? "junction" : "dir";
      fs.symlinkSync(outsideDir, linkPath, linkType);
    } catch {
      // Skip if OS/user lacks symlink privilege
      return;
    }

    const log = new InterceptLog();
    const merged = mergeOverlay(workspace, log);

    expect(merged).toBe(1);
    expect(fs.readFileSync(path.join(workspace, "safe.txt"), "utf8")).toBe("safe-content");
    expect(fs.existsSync(path.join(workspace, "escape_link"))).toBe(false);
    expect(fs.existsSync(path.join(workspace, "escape_link", "secret.txt"))).toBe(false);
  });

  it("spatial setWriteAccess toggles read-only on paths with spaces and &", () => {
    const base = makeTempDir();
    const weirdDir = path.join(base, "dir with spaces & ampersand");
    fs.mkdirSync(weirdDir, { recursive: true });
    const target = path.join(weirdDir, "locked.txt");
    fs.writeFileSync(target, "data", "utf8");

    setWriteAccess(target, false);
    const statLocked = fs.statSync(target);
    if (process.platform === "win32") {
      expect(statLocked.mode & 0o200).toBe(0);
    } else {
      expect(statLocked.mode & 0o222).toBe(0);
    }

    setWriteAccess(target, true);
    const statUnlocked = fs.statSync(target);
    expect(statUnlocked.mode & 0o200).not.toBe(0);
  });

  it("reconcile rejects mergeTarget outside workspace or blocked by write policy", () => {
    const base = makeTempDir();
    const workspace = path.join(base, "ws");
    fs.mkdirSync(path.join(workspace, ".git", "hooks"), { recursive: true });

    const devOut = path.join(workspace, "developer_output.json");
    const auditOut = path.join(workspace, "auditor_output.json");
    const shared = path.join(workspace, "shared_context.txt");
    const hashHistory = path.join(workspace, ".shieldedshell", "state", "hash_history.json");

    fs.writeFileSync(devOut, JSON.stringify({ code: "console.log(1);" }), "utf8");
    fs.writeFileSync(auditOut, JSON.stringify({ status: "PASSED" }), "utf8");
    fs.writeFileSync(shared, "Task\n", "utf8");

    const outsideTarget = path.join(base, "escape.js");
    const outsideRes = reconcile({
      workspace,
      config: defaultConfig(),
      paths: {
        developerOutput: devOut,
        auditorOutput: auditOut,
        sharedContext: shared,
        mergeTarget: outsideTarget,
        hashHistory,
      },
    });
    expect(outsideRes.success).toBe(false);
    expect(outsideRes.reason).toContain("Merge target blocked");
    expect(fs.existsSync(outsideTarget)).toBe(false);

    const hookTarget = path.join(workspace, ".git", "hooks", "pre-commit");
    const hookRes = reconcile({
      workspace,
      config: defaultConfig(),
      paths: {
        developerOutput: devOut,
        auditorOutput: auditOut,
        sharedContext: shared,
        mergeTarget: hookTarget,
        hashHistory,
      },
    });
    expect(hookRes.success).toBe(false);
    expect(hookRes.reason).toContain("Merge target blocked");
    expect(fs.existsSync(hookTarget)).toBe(false);

    const bashrcTarget = path.join(workspace, ".bashrc");
    const bashrcRes = reconcile({
      workspace,
      config: defaultConfig(),
      paths: {
        developerOutput: devOut,
        auditorOutput: auditOut,
        sharedContext: shared,
        mergeTarget: bashrcTarget,
        hashHistory,
      },
    });
    expect(bashrcRes.success).toBe(false);
    expect(bashrcRes.reason).toContain("Merge target blocked");
    expect(fs.existsSync(bashrcTarget)).toBe(false);
  });

  it("orchestrateDualAgentLoop rejects blocked mergeTarget without creating file or running agents", async () => {
    const base = makeTempDir();
    const workspace = path.join(base, "ws");
    fs.mkdirSync(workspace, { recursive: true });
    const sentinelFile = path.join(workspace, "agent_ran.txt");
    const blockedTarget = path.join(base, "outside.js");

    const res = await orchestrateDualAgentLoop({
      workspace,
      config: defaultConfig(),
      devCommand: `node -e "require('fs').writeFileSync('${sentinelFile.replace(/\\/g, "\\\\")}', 'ran')"`,
      auditCommand: `node -e "process.exit(0)"`,
      mergeTarget: blockedTarget,
    });

    expect(res.success).toBe(false);
    expect(res.iterations).toBe(0);
    expect(res.reason).toContain("Merge target blocked");
    expect(fs.existsSync(blockedTarget)).toBe(false);
    expect(fs.existsSync(sentinelFile)).toBe(false);
  });

  it("PolicyEngine rejects symlink traversal escaping workspace", () => {
    const base = makeTempDir();
    const workspace = path.join(base, "ws");
    const outsideDir = path.join(base, "outside");
    fs.mkdirSync(workspace, { recursive: true });
    fs.mkdirSync(outsideDir, { recursive: true });
    fs.writeFileSync(path.join(outsideDir, "secret.txt"), "secret", "utf8");

    const linkPath = path.join(workspace, "link_out");
    try {
      const linkType = process.platform === "win32" ? "junction" : "dir";
      fs.symlinkSync(outsideDir, linkPath, linkType);
    } catch {
      return;
    }

    const policy = new PolicyEngine(defaultConfig(), workspace);
    const log = new InterceptLog();
    expect(policy.isInsideWorkspace(path.join(linkPath, "secret.txt"))).toBe(false);
    expect(policy.checkRead(path.join(linkPath, "secret.txt"), log)).toBe(false);
    expect(policy.checkWrite(path.join(linkPath, "evil.txt"), log)).toBe(false);
  });

  it("loadConfig falls back to safe positive defaults for invalid numeric fields", () => {
    const workspace = makeTempDir();
    const cfgPath = path.join(workspace, "shield.yaml");
    fs.writeFileSync(
      cfgPath,
      [
        'version: "1.0"',
        "sandbox:",
        "  max_memory_mb: 0",
        "  cpu_timeout_ms: -10",
        "invariants:",
        "  ledger:",
        '    min_balance: "not-a-number"',
        "auto_heal:",
        "  max_retry_cycles: -1",
      ].join("\n"),
      "utf8",
    );

    const cfg = loadConfig(cfgPath, workspace);
    expect(cfg.sandbox.maxMemoryMb).toBe(256);
    expect(cfg.sandbox.cpuTimeoutMs).toBe(30_000);
    expect(cfg.invariants.ledger.minBalance).toBe(0);
    expect(cfg.autoHeal.maxRetryCycles).toBe(5);
  });

  it("runAcobBenchmark cleans up its temp directory even when targetWorkspace is provided", async () => {
    const workspace = makeTempDir();
    const before = new Set(
      fs.readdirSync(os.tmpdir()).filter((name) => name.startsWith("shieldedshell-acob-")),
    );
    const result = await runAcobBenchmark(workspace);
    expect(result.allPassed).toBe(true);
    const after = fs
      .readdirSync(os.tmpdir())
      .filter((name) => name.startsWith("shieldedshell-acob-") && !before.has(name));
    expect(after).toEqual([]);
  });

  it("computeWorkspaceMerkleRoot ignores out-of-workspace files and symlinks", () => {
    const base = makeTempDir();
    const workspace = path.join(base, "ws");
    const outsideDir = path.join(base, "outside");
    fs.mkdirSync(workspace, { recursive: true });
    fs.mkdirSync(outsideDir, { recursive: true });
    fs.writeFileSync(path.join(workspace, "ok.js"), "const a = 1;", "utf8");
    const outsideFile = path.join(outsideDir, "secret.txt");
    fs.writeFileSync(outsideFile, "secret", "utf8");

    const baseline = computeWorkspaceMerkleRoot(workspace, ["ok.js"]);
    const withOutside = computeWorkspaceMerkleRoot(workspace, ["ok.js", "../outside/secret.txt"]);
    expect(withOutside).toBe(baseline);

    const linkDir = path.join(workspace, "link_out");
    try {
      const linkType = process.platform === "win32" ? "junction" : "dir";
      fs.symlinkSync(outsideDir, linkDir, linkType);
    } catch {
      return;
    }
    const withSymlink = computeWorkspaceMerkleRoot(workspace, ["ok.js", "link_out/secret.txt"]);
    expect(withSymlink).toBe(baseline);
  });
});
