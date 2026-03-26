#!/usr/bin/env node

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import {
  COMMAND_DESCRIPTION,
  COMMAND_NAME,
  COMMAND_TEMPLATE,
} from "./shared.js";

type JSONValue = string | number | boolean | null | JSONArray | JSONObject;
type JSONArray = JSONValue[];
type JSONObject = { [key: string]: JSONValue | undefined };

type CLIOptions = {
  command?: string;
  plugin?: string;
  config?: string;
  dryRun: boolean;
  noBackup: boolean;
  help: boolean;
};

type SetupResult = {
  changed: boolean;
  pluginUpdated: boolean;
  commandUpdated: boolean;
};

const require = createRequire(import.meta.url);
const pkg = require("../package.json") as { name?: string; version?: string };

function usage() {
  const current = `${pkg.name ?? "opencode-clarify-idea-plugin"}@${pkg.version ?? "latest"}`;
  return [
    "Usage:",
    "  opencode-clarify-idea-plugin setup [options]",
    "",
    "Options:",
    "  --plugin <spec>   Plugin spec to inject (default: current package version)",
    "  --config <path>   Path to opencode.json",
    "  --dry-run         Preview changes without writing files",
    "  --no-backup       Skip backup file creation",
    "  -h, --help        Show help",
    "",
    "Example:",
    `  npx -y ${pkg.name ?? "opencode-clarify-idea-plugin"}@latest setup`,
    `  npx -y ${pkg.name ?? "opencode-clarify-idea-plugin"}@latest setup --plugin ${current}`,
  ].join("\n");
}

function parseArgs(argv: string[]): CLIOptions {
  const options: CLIOptions = {
    dryRun: false,
    noBackup: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];

    if (arg === "-h" || arg === "--help") {
      options.help = true;
      continue;
    }
    if (arg === "--dry-run") {
      options.dryRun = true;
      continue;
    }
    if (arg === "--no-backup") {
      options.noBackup = true;
      continue;
    }
    if (arg === "--plugin") {
      const value = argv[i + 1];
      if (!value) throw new Error("Missing value for --plugin");
      options.plugin = value.trim();
      i += 1;
      continue;
    }
    if (arg.startsWith("--plugin=")) {
      options.plugin = arg.slice("--plugin=".length).trim();
      continue;
    }
    if (arg === "--config") {
      const value = argv[i + 1];
      if (!value) throw new Error("Missing value for --config");
      options.config = value.trim();
      i += 1;
      continue;
    }
    if (arg.startsWith("--config=")) {
      options.config = arg.slice("--config=".length).trim();
      continue;
    }
    if (!options.command && !arg.startsWith("-")) {
      options.command = arg;
      continue;
    }

    throw new Error(`Unknown argument: ${arg}`);
  }

  return options;
}

function resolveConfigPath(configOverride?: string) {
  if (configOverride?.trim()) return resolve(configOverride.trim());
  const configRoot =
    process.env.XDG_CONFIG_HOME?.trim() || join(homedir(), ".config");
  return join(configRoot, "opencode", "opencode.json");
}

function readJSONFile(filePath: string): JSONObject {
  if (!existsSync(filePath)) return {};
  const raw = readFileSync(filePath, "utf8").replace(/^\uFEFF/, "");
  if (!raw.trim()) return {};

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`Invalid JSON in config file: ${filePath}`);
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`Config root must be a JSON object: ${filePath}`);
  }

  return parsed as JSONObject;
}

function extractPackageName(spec: string) {
  const match = /^(@[^/\s]+\/[^@\s/]+|[^@\s/]+)(?:@.+)?$/.exec(spec.trim());
  return match?.[1];
}

function samePlugin(existing: string, target: string) {
  if (existing === target) return true;
  const existingName = extractPackageName(existing);
  const targetName = extractPackageName(target);
  return !!existingName && !!targetName && existingName === targetName;
}

function ensureObject(parent: JSONObject, key: string) {
  const value = parent[key];
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as JSONObject;
  }
  const next: JSONObject = {};
  parent[key] = next;
  return next;
}

function upsertPlugin(config: JSONObject, pluginSpec: string) {
  const current = config.plugin;

  if (
    current !== undefined &&
    typeof current !== "string" &&
    !Array.isArray(current)
  ) {
    throw new Error('Config key "plugin" must be a string or an array');
  }

  const list = Array.isArray(current)
    ? [...current]
    : typeof current === "string"
      ? [current]
      : [];

  let changed = !Array.isArray(current);
  let matched = false;

  for (let i = 0; i < list.length; i += 1) {
    const value = list[i];
    if (typeof value !== "string") continue;
    if (!samePlugin(value, pluginSpec)) continue;
    matched = true;
    if (value !== pluginSpec) {
      list[i] = pluginSpec;
      changed = true;
    }
  }

  if (!matched) {
    list.push(pluginSpec);
    changed = true;
  }

  config.plugin = list;
  return changed;
}

function upsertCommand(config: JSONObject) {
  const current = config.command;
  if (
    current !== undefined &&
    (typeof current !== "object" || Array.isArray(current))
  ) {
    throw new Error('Config key "command" must be a JSON object');
  }

  const command = ensureObject(config, "command");
  const next = {
    description: COMMAND_DESCRIPTION,
    agent: "plan",
    template: COMMAND_TEMPLATE,
  } satisfies JSONObject;

  if (JSON.stringify(command[COMMAND_NAME]) === JSON.stringify(next))
    return false;
  command[COMMAND_NAME] = next;
  return true;
}

function applySetup(config: JSONObject, pluginSpec: string): SetupResult {
  const pluginUpdated = upsertPlugin(config, pluginSpec);
  const commandUpdated = upsertCommand(config);
  return {
    changed: pluginUpdated || commandUpdated,
    pluginUpdated,
    commandUpdated,
  };
}

function backupPath(configPath: string) {
  const stamp = new Date()
    .toISOString()
    .replace(/\.\d{3}Z$/, "Z")
    .replace(/[:]/g, "-");
  return `${configPath}.bak-${stamp}`;
}

function writeConfig(
  configPath: string,
  config: JSONObject,
  createBackup: boolean,
) {
  mkdirSync(dirname(configPath), { recursive: true });

  let backup: string | undefined;
  if (createBackup && existsSync(configPath)) {
    backup = backupPath(configPath);
    copyFileSync(configPath, backup);
  }

  writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`, "utf8");
  return backup;
}

function run() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help || !options.command) {
    console.log(usage());
    return;
  }
  if (options.command !== "setup") {
    throw new Error(`Unknown command: ${options.command}`);
  }

  const name = pkg.name ?? "opencode-clarify-idea-plugin";
  const version = pkg.version ?? "latest";
  const pluginSpec = options.plugin?.trim() || `${name}@${version}`;
  const configPath = resolveConfigPath(options.config);
  const config = readJSONFile(configPath);
  const result = applySetup(config, pluginSpec);

  if (!result.changed) {
    console.log(`No changes needed: ${configPath}`);
    return;
  }

  if (options.dryRun) {
    console.log(`[dry-run] Config file: ${configPath}`);
    console.log(`[dry-run] plugin updated: ${result.pluginUpdated}`);
    console.log(
      `[dry-run] ${COMMAND_NAME} command updated: ${result.commandUpdated}`,
    );
    console.log(JSON.stringify(config, null, 2));
    return;
  }

  const backup = writeConfig(configPath, config, !options.noBackup);
  console.log(`Updated: ${configPath}`);
  if (backup) console.log(`Backup: ${backup}`);
  console.log(`Plugin: ${pluginSpec}`);
  console.log(`Command: /${COMMAND_NAME}`);
  console.log(
    "Done. Restart OpenCode, then use the slash command picker or type /clarify-idea.",
  );
}

try {
  run();
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Error: ${message}`);
  console.error("");
  console.error(usage());
  process.exitCode = 1;
}
