#!/usr/bin/env node
import { Command, InvalidArgumentError } from "commander";
import fs from "node:fs";
import path from "node:path";
import {
  analyzeLedgerSafety,
  checkEngineHealth,
  evaluateApiGatewayPolicy,
  findConfigPath,
  initLoopWorkspace,
  loadConfig,
  orchestrateDualAgentLoop,
  parseAgentEngine,
  reconcile,
  runAcobBenchmark,
  runAgentLoop,
  runCommand,
  spawnInteractiveShell,
  SUPPORTED_ENGINES,
  writeDefaultConfig,
} from "@shieldedshell/core";

const program = new Command();

program
  .name("shieldedshell")
  .description("Application-layer safety harness and dual-agent loop orchestrator for CLI coding agents")
  .version("0.1.0")
  .enablePositionalOptions()
  .option("-d, --dir <path>", "Workspace directory")
  .option("-c, --config <path>", "Path to shield.yaml");

program
  .command("init")
  .description("Create a default shield.yaml in the current directory")
  .option("-f, --force", "Overwrite existing shield.yaml")
  .action((opts: { force?: boolean }) => {
    const target = path.join(process.cwd(), "shield.yaml");
    if (fs.existsSync(target) && !opts.force) {
      console.error("shield.yaml already exists (use --force to overwrite)");
      process.exit(1);
    }
    writeDefaultConfig(target);
    console.log(`Wrote ${target}`);
  });

program
  .command("run")
  .description("Run a command inside a sandboxed workspace (use -- before args with flags)")
  .argument("[command...]", "Command and arguments")
  .passThroughOptions()
  .option("-d, --dir <path>", "Workspace directory")
  .option("-c, --config <path>", "Path to shield.yaml")
  .option("--no-overlay", "Disable copy-on-write overlay")
  .option("--ephemeral", "Run in ephemeral scratchpad overlay (rolls back changes)")
  .option("-t, --timeout <ms>", "Execution timeout in milliseconds", parsePositiveInt)
  .option("--anti-spoof", "Require anti-spoof assertion verification token")
  .allowUnknownOption()
  .allowExcessArguments()
  .action(
    async (
      commandParts: string[],
      localOpts: {
        dir?: string;
        config?: string;
        overlay?: boolean;
        ephemeral?: boolean;
        timeout?: number;
        antiSpoof?: boolean;
      },
      cmd: Command,
    ) => {
      const globalOpts = program.opts<{ dir?: string; config?: string }>();
      const opts = {
        ...localOpts,
        dir: localOpts.dir ?? globalOpts.dir ?? process.cwd(),
        config: localOpts.config ?? globalOpts.config,
      };
      void cmd;
      const argv = process.argv;
      const runIndex = argv.indexOf("run");
      let command = commandParts;
      if (runIndex >= 0) {
        const dashDash = argv.indexOf("--", runIndex + 1);
        if (dashDash >= 0) {
          command = argv.slice(dashDash + 1);
        }
      }
      if (command.length === 0) {
        console.error("Usage: shieldedshell run [--] <command...>");
        process.exit(1);
      }
      const config = loadConfig(opts.config, opts.dir);
      const result = await runCommand(command[0], command.slice(1), {
        cwd: opts.dir,
        config,
        configPath: opts.config,
        useOverlay: opts.overlay !== false,
        ephemeral: opts.ephemeral,
        timeoutMs: opts.timeout,
        antiSpoof: opts.antiSpoof,
      });
      process.exit(result.exitCode ?? 1);
    },
  );

program
  .command("shell")
  .description("Start an interactive shell bound to the workspace")
  .option("-d, --dir <path>", "Workspace directory", process.cwd())
  .option("-c, --config <path>", "Path to shield.yaml")
  .action(async (opts: { dir: string; config?: string }) => {
    const config = loadConfig(opts.config, opts.dir);
    const result = await spawnInteractiveShell({
      cwd: opts.dir,
      config,
      configPath: opts.config,
    });
    process.exit(result.exitCode ?? 0);
  });

program
  .command("verify")
  .description("Run static safety solvers")
  .requiredOption("-t, --type <kind>", "ledger or routing")
  .option("--balances <json>", "Starting balances JSON")
  .option("--transfers <json>", "Transfers JSON array")
  .option("--policies <json>", "Route policies JSON")
  .option("--routes <json>", "Route map JSON")
  .option("--file-balances <path>", "Balances JSON file")
  .option("--file-transfers <path>", "Transfers JSON file")
  .option("--file-policies <path>", "Policies JSON file")
  .option("--file-routes <path>", "Routes JSON file")
  .action((opts) => {
    if (opts.type === "ledger") {
      const balances = readJsonObject(opts.balances, opts.fileBalances) as Record<
        string,
        number | [number, number]
      >;
      const transfers = readJsonArray(opts.transfers, opts.fileTransfers) as Parameters<
        typeof analyzeLedgerSafety
      >[1];
      const audit = analyzeLedgerSafety(balances, transfers);
      if (!audit.safe) {
        console.error(
          `UNSAFE: account ${audit.violatingAccount} at step ${audit.violatingStep} (${audit.violatingBalance})`,
        );
        process.exit(2);
      }
      console.log("SAFE: ledger invariants hold");
      return;
    }

    if (opts.type === "routing") {
      const policies = readJsonObject(opts.policies, opts.filePolicies) as Record<string, string>;
      const routes = readJsonObject(opts.routes, opts.fileRoutes) as Record<string, string>;
      const result = evaluateApiGatewayPolicy(policies, routes);
      if (!result.safe) {
        console.error(`UNSAFE: routing violations ${result.violations.join(", ")}`);
        process.exit(3);
      }
      console.log("SAFE: routing policies hold");
      return;
    }

    console.error("Unknown verify type. Use ledger or routing.");
    process.exit(1);
  });

program
  .command("orchestrate")
  .description("Run dual-agent developer/architect consensus loop")
  .requiredOption("--dev <command>", "Developer agent command")
  .requiredOption("--audit <command>", "Auditor agent command")
  .option("-d, --dir <path>", "Workspace directory", process.cwd())
  .option("-c, --config <path>", "Path to shield.yaml")
  .option("--benchmark <name>", "Optional benchmark folder name")
  .option("--target <path>", "Merge target file", "auth_service.js")
  .action(async (opts) => {
    const config = loadConfig(opts.config, opts.dir);
    const result = await orchestrateDualAgentLoop({
      workspace: opts.dir,
      config,
      devCommand: opts.dev,
      auditCommand: opts.audit,
      benchmark: opts.benchmark,
      mergeTarget: path.resolve(opts.dir, opts.target),
    });
    if (!result.success) {
      console.error(`Orchestration failed: ${result.reason}`);
      process.exit(1);
    }
    console.log(`Orchestration succeeded in ${result.iterations} iteration(s)`);
  });

program
  .command("reconcile")
  .description("Run the reconciler gate on current developer/auditor buffers")
  .option("-d, --dir <path>", "Workspace directory", process.cwd())
  .option("-c, --config <path>", "Path to shield.yaml")
  .option("--benchmark <name>", "Optional benchmark folder name")
  .option("--target <path>", "Merge target file", "auth_service.js")
  .action((opts) => {
    const config = loadConfig(opts.config, opts.dir);
    const workspace = path.resolve(opts.dir);
    const mergeTarget = path.resolve(workspace, opts.target);
    const result = reconcile({
      workspace,
      config,
      benchmark: opts.benchmark,
      overlayMerge: false,
      paths: {
        developerOutput: path.join(workspace, "developer_output.json"),
        auditorOutput: path.join(workspace, "auditor_output.json"),
        sharedContext: path.join(workspace, "shared_context.txt"),
        mergeTarget,
        hashHistory: path.join(workspace, ".shieldedshell", "state", "hash_history.json"),
      },
    });
    if (!result.success) {
      console.error(`Reconcile failed: ${result.reason}`);
      process.exit(1);
    }
    console.log(`Reconcile succeeded: ${result.reason}`);
  });

program
  .command("loop")
  .description("Run dual-agent loop with engine dispatch and prompt templates")
  .option("-d, --dir <path>", "Workspace directory", process.cwd())
  .option("-c, --config <path>", "Path to shield.yaml")
  .option(
    "-e, --engine <name>",
    "Agent engine: claude, cline, aider, openhands, openhands-sdk, opencode, antigravity, copilot, cursor, openclaw",
  )
  .option("--dev <engine>", "Developer agent engine")
  .option("--audit <engine>", "Auditor agent engine")
  .option("-g, --goal <prompt>", "Task goal / prompt for shared context")
  .option("--benchmark <name>", "Benchmark folder under ./benchmark")
  .option("--target <path>", "Merge target file", "auth_service.js")
  .action(
    async (opts: {
      dir: string;
      config?: string;
      engine?: string;
      dev?: string;
      audit?: string;
      goal?: string;
      benchmark?: string;
      target: string;
    }) => {
      const config = loadConfig(opts.config, opts.dir);
      const workspace = path.resolve(opts.dir);

      const devRaw = opts.dev ?? opts.engine;
      const auditRaw = opts.audit ?? opts.engine;

      if (!devRaw || !auditRaw) {
        console.error(
          "Error: specify --engine <name> or both --dev <engine> and --audit <engine>",
        );
        process.exit(1);
      }

      let devEngine, auditEngine;
      try {
        devEngine = parseAgentEngine(devRaw);
        auditEngine = parseAgentEngine(auditRaw);
      } catch (err) {
        console.error(err instanceof Error ? err.message : String(err));
        process.exit(1);
      }

      initLoopWorkspace(workspace, opts.goal);
      const result = await runAgentLoop({
        workspace,
        config,
        devEngine,
        auditEngine,
        goal: opts.goal,
        benchmark: opts.benchmark,
        mergeTarget: path.resolve(workspace, opts.target),
      });

      if (result.receipt) {
        console.log(result.receipt.card);
      }

      if (!result.success) {
        console.error(`Loop failed: ${result.reason}`);
        process.exit(1);
      }
      console.log(`Loop succeeded in ${result.iterations} iteration(s)`);
    },
  );

program
  .command("acob")
  .description("Run and display the 4-tier ACOB benchmark scorecard")
  .option("-d, --dir <path>", "Workspace directory", process.cwd())
  .option("--json", "Output scorecard as JSON")
  .action(async (opts: { dir: string; json?: boolean }) => {
    const result = await runAcobBenchmark(opts.dir);
    if (opts.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(result.scorecard);
    }
    process.exit(result.allPassed ? 0 : 1);
  });

program
  .command("doctor")
  .description("Print environment and config diagnostics")
  .option("-d, --dir <path>", "Workspace directory", process.cwd())
  .action((opts: { dir: string }) => {
    const configPath = findConfigPath(opts.dir);
    console.log(`Node: ${process.version}`);
    console.log(`Platform: ${process.platform}`);
    console.log(`Workspace: ${path.resolve(opts.dir)}`);
    console.log(`Config: ${configPath ?? "(defaults only)"}`);
    console.log(`Supported engines: ${SUPPORTED_ENGINES.join(", ")}`);
    for (const engine of SUPPORTED_ENGINES) {
      const health = checkEngineHealth(engine);
      const status = health.ready ? "ready" : health.detail;
      console.log(`  ${engine}: ${health.binary} (${status})`);
    }
    if (configPath) {
      console.log(JSON.stringify(loadConfig(configPath, opts.dir), null, 2));
    }
  });

program.hook("preAction", () => {
  if (process.argv.length <= 2) {
    program.help();
  }
});

program.parseAsync(process.argv).catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});

function parsePositiveInt(val: string): number {
  if (!/^\d+$/.test(val)) {
    throw new InvalidArgumentError("--timeout must be a positive integer");
  }
  const n = Number(val);
  if (!Number.isSafeInteger(n) || n <= 0) {
    throw new InvalidArgumentError("--timeout must be a positive integer");
  }
  return n;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readJsonObject(inline?: string, filePath?: string): Record<string, unknown> {
  let parsed: unknown;
  if (filePath) {
    parsed = JSON.parse(fs.readFileSync(path.resolve(filePath), "utf8"));
  } else if (inline) {
    parsed = JSON.parse(inline);
  } else {
    throw new Error("Missing required JSON input (use inline flag or --file-*)");
  }
  if (!isPlainObject(parsed)) {
    throw new Error("Expected a JSON object");
  }
  return parsed;
}

function readJsonArray(inline?: string, filePath?: string): unknown[] {
  let parsed: unknown;
  if (filePath) {
    parsed = JSON.parse(fs.readFileSync(path.resolve(filePath), "utf8"));
  } else if (inline) {
    parsed = JSON.parse(inline);
  } else {
    throw new Error("Missing required JSON input (use inline flag or --file-*)");
  }
  if (!Array.isArray(parsed)) {
    throw new Error("Expected a JSON array");
  }
  if (!parsed.every(isPlainObject)) {
    throw new Error("Expected every array element to be a JSON object");
  }
  return parsed;
}
