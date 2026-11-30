#!/usr/bin/env node

import { execFile, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runNpmSync } from '../scripts/npm-command.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const PACKAGE_JSON = path.join(PROJECT_ROOT, 'package.json');
const DASHBOARD_DIR = path.join(PROJECT_ROOT, 'dashboard');
const SERVER_ENTRY = path.join(DASHBOARD_DIR, 'server.ts');
const LOCAL_BIN_DIR = path.join(PROJECT_ROOT, 'node_modules', '.bin');
const PROJECT_DIR_NAME = path.basename(PROJECT_ROOT).toLowerCase();
const STATE_DIR = path.join(os.homedir(), '.zoedit-studio');
const RUNTIME_STATE_FILE = path.join(STATE_DIR, 'runtime.json');
const PROJECT_REQUIRE = createRequire(path.join(PROJECT_ROOT, 'package.json'));
const DASHBOARD_REQUIRE = createRequire(path.join(DASHBOARD_DIR, 'package.json'));

process.env.PATH = [LOCAL_BIN_DIR, process.env.PATH].filter(Boolean).join(path.delimiter);
process.chdir(PROJECT_ROOT);

const DEFAULT_PORT = 4789;
const DEFAULT_HOST = '127.0.0.1';
const PORT_SCAN_START = 4789;
const PORT_SCAN_END = 4809;
const REMOTION_PORT_START = 3333;
const REMOTION_PORT_END = 3353;
const READY_TIMEOUT_MS = 180_000;
const POLL_INTERVAL_MS = 400;
const SSH_ENV_KEYS = ['SSH_CONNECTION', 'SSH_CLIENT', 'SSH_TTY'];

let serverProcess = null;
let shuttingDown = false;

function readVersion() {
  try {
    return JSON.parse(fs.readFileSync(PACKAGE_JSON, 'utf8')).version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

function readRuntimeState() {
  try {
    const state = JSON.parse(fs.readFileSync(RUNTIME_STATE_FILE, 'utf8'));
    if (state && typeof state === 'object') return state;
  } catch {
    // Missing or corrupt state is treated as no state.
  }
  return null;
}

function writeRuntimeState(state) {
  try {
    fs.mkdirSync(STATE_DIR, { recursive: true });
    const tempPath = `${RUNTIME_STATE_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tempPath, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
    fs.renameSync(tempPath, RUNTIME_STATE_FILE);
  } catch {
    // Runtime state is best-effort; it must never block startup.
  }
}

function clearRuntimeState(serverPid) {
  const state = readRuntimeState();
  if (serverPid && state && state.serverPid !== serverPid) return;
  try {
    fs.rmSync(RUNTIME_STATE_FILE, { force: true });
  } catch {
    // Ignore cleanup failures.
  }
}

function isZombiePid(pid) {
  try {
    const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
    const state = stat.slice(stat.lastIndexOf(')') + 2).charAt(0);
    return state === 'Z' || state === 'X' || state === 'x';
  } catch {
    return false;
  }
}

function isProcessRunning(pid) {
  if (!Number.isInteger(pid) || pid <= 1) return false;
  try {
    process.kill(pid, 0);
  } catch (error) {
    if (!error || error.code !== 'EPERM') return false;
  }
  return !isZombiePid(pid);
}

function printHelp() {
  const version = readVersion();
  console.log(`zoedit-studio ${version}

AI-directed motion graphics studio built on React and Remotion.

Usage:
  zoedit-studio [options]
  zoedit-studio update

Commands:
  update            Safely pull the latest release, reinstall dependencies,
                    rebuild the dashboard, and refresh the global command

Options:
  --port <number>   Dashboard port (default: ${DEFAULT_PORT})
  --host <addr>     Loopback bind address (default: ${DEFAULT_HOST})
  --open            Force-open the browser, even over SSH/port-forwarding
  --no-open         Do not open the browser (VPS/headless friendly)
  --version, -v     Print the version
  --help, -h        Print this help

Examples:
  zoedit-studio
  zoedit-studio update
  zoedit-studio --port 4800
  zoedit-studio --open
  zoedit-studio --no-open
`);
}

function fail(message) {
  console.error(`zoedit-studio: ${message}`);
  process.exit(1);
}

function hasPackage(requireFn, name) {
  try {
    requireFn.resolve(`${name}/package.json`);
    return true;
  } catch {
    try {
      requireFn.resolve(name);
      return true;
    } catch {
      return false;
    }
  }
}

function resolvePackageFile(requireFn, packageName, relativeFile) {
  try {
    const packageJson = requireFn.resolve(`${packageName}/package.json`);
    const candidate = path.join(path.dirname(packageJson), relativeFile);
    if (fs.existsSync(candidate)) return candidate;
  } catch {
    // Fall through to direct path checks.
  }
  return null;
}

function resolveTsxCli() {
  const local = path.join(DASHBOARD_DIR, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  if (fs.existsSync(local)) return local;
  return (
    resolvePackageFile(DASHBOARD_REQUIRE, 'tsx', 'dist/cli.mjs') ||
    resolvePackageFile(PROJECT_REQUIRE, 'tsx', 'dist/cli.mjs')
  );
}

function resolveRemotionCli() {
  const local = path.join(
    PROJECT_ROOT,
    'node_modules',
    '@remotion',
    'cli',
    'remotion-cli.js',
  );
  if (fs.existsSync(local)) return local;
  return resolvePackageFile(PROJECT_REQUIRE, '@remotion/cli', 'remotion-cli.js');
}

function dashboardDependenciesReady() {
  return ['express', 'tsx', 'vite', 'react', 'remotion', 'msedge-tts'].every((name) =>
    hasPackage(DASHBOARD_REQUIRE, name),
  );
}

function installDependencies(args, cwd, label) {
  console.log(`zoedit-studio: installing ${label} dependencies (one-time setup)...`);
  const result = runNpmSync(args, {
    cwd,
    stdio: 'inherit',
    timeout: 15 * 60 * 1000,
    env: {
      npm_config_global: 'false',
      npm_config_prefix: cwd,
      npm_config_production: 'false',
    },
  });
  if (result.error) {
    console.error(`zoedit-studio: could not run npm: ${result.error.message}`);
    return false;
  }
  if (result.status !== 0) {
    console.error(`zoedit-studio: ${label} dependency installation failed (exit ${result.status}).`);
    return false;
  }
  console.log(`zoedit-studio: ${label} dependencies are ready.`);
  return true;
}

function ensureRuntimeDependencies() {
  if (!resolveRemotionCli()) {
    if (
      !installDependencies(
        ['install', '--no-audit', '--no-fund', '--loglevel=error', '--ignore-scripts'],
        PROJECT_ROOT,
        'project',
      )
    ) {
      fail(
        'project dependencies are missing. Re-run `npm install -g .` or run `npm install` inside the Zoedit Studio project directory.',
      );
    }
  }

  if (!resolveTsxCli() || !dashboardDependenciesReady()) {
    if (
      !installDependencies(
        [
          'install',
          '--legacy-peer-deps',
          '--include=dev',
          '--no-audit',
          '--no-fund',
          '--loglevel=error',
        ],
        DASHBOARD_DIR,
        'dashboard',
      )
    ) {
      fail(
        'dashboard dependencies could not be installed automatically. Check network access and permissions, then run `npm --prefix dashboard install --legacy-peer-deps`.',
      );
    }
  }

  if (!resolveRemotionCli()) {
    fail(
      'Remotion CLI is missing after installation. Re-run `npm install -g .` and make sure install scripts are not disabled.',
    );
  }
  if (!resolveTsxCli()) {
    fail(
      'TypeScript runtime (tsx) is missing after installation. Re-run `npm --prefix dashboard install --legacy-peer-deps`.',
    );
  }
}

function checkNodeVersion() {
  const [major, minor] = process.versions.node.split('.').map(Number);
  const supported =
    major >= 24 ||
    (major === 22 && minor >= 13) ||
    (major === 20 && minor >= 19);
  if (!supported) {
    fail(
      `Node.js ${process.versions.node} is not supported. Install Node.js 20.19+, 22.13+, or 24+ from https://nodejs.org and try again.`,
    );
  }
}

function commandAvailable(command, args = ['--version']) {
  try {
    const result = spawnSync(command, args, {
      stdio: 'ignore',
      windowsHide: true,
      timeout: 5000,
    });
    return !result.error && result.status === 0;
  } catch {
    return false;
  }
}

function checkMediaTools() {
  if (!commandAvailable('ffmpeg', ['-version']) || !commandAvailable('ffprobe', ['-version'])) {
    const installHint =
      process.platform === 'win32'
        ? 'winget install Gyan.FFmpeg (or choco install ffmpeg)'
        : process.platform === 'darwin'
          ? 'brew install ffmpeg'
          : 'install ffmpeg with your package manager (for example: sudo apt install ffmpeg)';
    console.warn(
      `zoedit-studio: ffmpeg/ffprobe were not found on PATH. The dashboard will still start, but video export and audio duration probing require them. Install with: ${installHint}`,
    );
  }
}

function parseArgs(argv) {
  const options = {
    port: DEFAULT_PORT,
    host: DEFAULT_HOST,
    open: true,
    forceOpen: false,
    help: false,
    version: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const raw = argv[index];
    const [flag, inlineValue] = raw.includes('=') ? raw.split(/=(.*)/s, 2) : [raw, undefined];

    const takeValue = () => {
      if (inlineValue !== undefined) return inlineValue;
      index += 1;
      if (index >= argv.length) fail(`missing value for ${flag}`);
      return argv[index];
    };

    switch (flag) {
      case '--port': {
        const value = takeValue();
        const port = Number(value);
        if (!Number.isInteger(port) || port < 1 || port > 65535) {
          fail(`invalid port: ${value}`);
        }
        options.port = port;
        break;
      }
      case '--host': {
        const value = takeValue();
        if (value !== '127.0.0.1' && value !== 'localhost') {
          fail('only loopback hosts are supported; use an SSH tunnel for remote access');
        }
        options.host = value;
        break;
      }
      case '--open':
        options.open = true;
        options.forceOpen = true;
        break;
      case '--no-open':
        options.open = false;
        options.forceOpen = false;
        break;
      case '--version':
      case '-v':
        options.version = true;
        break;
      case '--help':
      case '-h':
        options.help = true;
        break;
      default:
        fail(`unknown option: ${raw} (try --help)`);
    }
  }

  return options;
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function probeHost(host) {
  if (host === '0.0.0.0' || host === '::' || host === '[::]') return '127.0.0.1';
  return host;
}

function isPortFree(port, host) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.once('error', () => resolve(false));
    server.listen({ port, host }, () => {
      server.close(() => resolve(true));
    });
  });
}

function isPortOpen(port, host, timeoutMs = 800) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ port, host });
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(value);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

async function fetchHealth(port, host) {
  try {
    const response = await fetch(`http://${probeHost(host)}:${port}/api/health`, {
      signal: AbortSignal.timeout(1200),
    });
    if (!response.ok) return null;
    const health = await response.json();
    if (health && (health.app === 'zoedit-studio' || health.service === 'Zoedit Studio API')) {
      return health;
    }
  } catch {
    return null;
  }
  return null;
}

async function fetchDashboardRoute(port, host) {
  try {
    const response = await fetch(`http://${probeHost(host)}:${port}/api/project`, {
      signal: AbortSignal.timeout(1500),
    });
    if (!response.ok) return false;
    const payload = await response.json();
    return Boolean(payload && payload.ok === true && typeof payload.projectFile === 'string');
  } catch {
    return false;
  }
}

function runCommand(command, args) {
  return new Promise((resolve) => {
    execFile(command, args, { timeout: 4000, maxBuffer: 1024 * 1024 }, (error, stdout) => {
      resolve(error && !stdout ? '' : String(stdout || ''));
    });
  });
}

async function findPidsOnPort(port) {
  const collectors = [
    async () => {
      if (process.platform !== 'win32') return '';
      const output = await runCommand('netstat', ['-ano', '-p', 'tcp']);
      return output
        .split(/\r?\n/)
        .filter((line) => /\bLISTENING\b/i.test(line) && line.includes(`:${port}`))
        .map((line) => line.trim().split(/\s+/).pop() || '')
        .join('\n');
    },
    async () => runCommand('lsof', ['-ti', `tcp:${port}`, '-sTCP:LISTEN']),
    async () => {
      const output = await runCommand('ss', ['-ltnpH', `sport = :${port}`]);
      return Array.from(output.matchAll(/pid=(\d+)/g), (match) => match[1]).join('\n');
    },
    async () => {
      const output = await runCommand('fuser', ['-n', 'tcp', String(port)]);
      return output.replace(/[^\d\s]/g, ' ');
    },
  ];

  for (const collect of collectors) {
    let output = '';
    try {
      output = await collect();
    } catch {
      continue;
    }
    const pids = output
      .split(/\s+/)
      .map((value) => Number(value))
      .filter((pid) => Number.isInteger(pid) && pid > 1 && pid !== process.pid);
    if (pids.length > 0) return Array.from(new Set(pids));
  }
  return [];
}

function isStudioServerPid(pid) {
  try {
    const cmdline = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').replace(/\0/g, ' ');
    if (cmdline.includes('server.ts') && cmdline.includes(PROJECT_DIR_NAME)) return true;
    try {
      const cwd = fs.realpathSync(`/proc/${pid}/cwd`);
      return cmdline.includes('server.ts') && cwd.toLowerCase().includes(PROJECT_DIR_NAME);
    } catch {
      return false;
    }
  } catch {
    return false;
  }
}

async function inspectServerPort(port, host) {
  if (!(await isPortOpen(port, probeHost(host), 900))) {
    if (await isPortFree(port, host)) return { status: 'free' };
    return { status: 'busy' };
  }

  const health = await fetchHealth(port, host);
  if (!health) {
    const pids = await findPidsOnPort(port);
    if (pids.some(isStudioServerPid)) return { status: 'stale', pids };
    return { status: 'busy' };
  }

  if (!(await fetchDashboardRoute(port, host))) {
    return { status: 'stale', health };
  }

  const state = readRuntimeState();
  if (state && state.port === port && state.serverPid) {
    if (!isProcessRunning(state.launcherPid)) {
      return { status: 'stale', health, state };
    }
  }

  return { status: 'running', health };
}

async function reclaimStaleServer(port, host, state) {
  const pids = await findPidsOnPort(port);
  const remotionPort = state && Number.isInteger(state.remotionPort) ? state.remotionPort : null;
  const remotionPids = remotionPort ? await findPidsOnPort(remotionPort) : [];
  const targets = Array.from(new Set([...pids, ...remotionPids])).filter(
    (pid) => pid !== process.pid,
  );
  if (targets.length === 0) return false;

  for (const signal of ['SIGTERM', 'SIGKILL']) {
    for (const pid of targets) {
      try {
        process.kill(pid, signal);
      } catch {
        // Process already exited.
      }
    }
    const attempts = signal === 'SIGTERM' ? 10 : 5;
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      if (!(await isPortOpen(port, probeHost(host), 300))) {
        clearRuntimeState();
        return true;
      }
      await delay(200);
    }
  }

  if (!(await isPortOpen(port, probeHost(host), 500))) {
    clearRuntimeState();
    return true;
  }
  return false;
}

async function resolveServerPort(requestedPort, host) {
  const direct = await inspectServerPort(requestedPort, host);
  if (direct.status === 'running') return { port: requestedPort, existing: true };
  if (direct.status === 'free') return { port: requestedPort, existing: false };
  if (direct.status === 'stale') {
    console.log(`zoedit-studio: reclaiming stale dashboard listener on port ${requestedPort}...`);
    if (await reclaimStaleServer(requestedPort, host, direct.state)) {
      return { port: requestedPort, existing: false };
    }
  }

  for (let port = PORT_SCAN_START; port <= PORT_SCAN_END; port += 1) {
    if (port === requestedPort) continue;
    const inspection = await inspectServerPort(port, host);
    if (inspection.status === 'running') return { port, existing: true };
    if (inspection.status === 'stale') {
      if (await reclaimStaleServer(port, host, inspection.state)) {
        return { port, existing: false };
      }
      continue;
    }
    if (inspection.status === 'free') return { port, existing: false };
  }

  fail(`no free port found in range ${PORT_SCAN_START}-${PORT_SCAN_END}`);
  return null;
}

async function resolveRemotionPort(host, excludedPorts = []) {
  const excluded = new Set(excludedPorts);
  for (let port = REMOTION_PORT_START; port <= REMOTION_PORT_END; port += 1) {
    if (excluded.has(port)) continue;
    if (await isPortFree(port, host)) return port;
  }
  fail(`no free port found for Remotion Studio in range ${REMOTION_PORT_START}-${REMOTION_PORT_END}`);
  return null;
}

function resolveServerCommand() {
  const tsxCli = resolveTsxCli();
  if (!tsxCli) {
    fail(
      'TypeScript runtime (tsx) is missing. Re-run `npm --prefix dashboard install --legacy-peer-deps`.',
    );
  }
  return { command: process.execPath, args: [tsxCli, SERVER_ENTRY], shell: false };
}

function spawnServer(port, host, remotionPort) {
  const { command, args } = resolveServerCommand();
  return spawn(command, args, {
    cwd: DASHBOARD_DIR,
    env: {
      ...process.env,
      PORT: String(port),
      HOST: host,
      REMOTION_STUDIO_PORT: String(remotionPort),
      ZOEDIT_LAUNCHER_PID: String(process.pid),
    },
    stdio: 'inherit',
    detached: process.platform !== 'win32',
    shell: false,
    windowsHide: true,
  });
}

function isRemoteSession() {
  return SSH_ENV_KEYS.some((key) => Boolean(process.env[key]));
}

function isLoopbackHost(host) {
  return host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]';
}

function isPrivateIPv4(address) {
  if (/^10\./.test(address) || /^192\.168\./.test(address) || /^127\./.test(address)) return true;
  const match = address.match(/^172\.(\d+)\./);
  if (match) {
    const second = Number(match[1]);
    return second >= 16 && second <= 31;
  }
  return false;
}

function listIPv4Addresses() {
  const addresses = [];
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (!entry || entry.internal) continue;
      if (entry.family !== 'IPv4' && entry.family !== 4) continue;
      if (entry.address.startsWith('169.254.')) continue;
      addresses.push(entry.address);
    }
  }
  return addresses;
}

async function detectPublicIPv4() {
  const endpoints = ['https://api.ipify.org?format=json', 'https://ifconfig.me/ip'];
  for (const endpoint of endpoints) {
    try {
      const response = await fetch(endpoint, {
        signal: AbortSignal.timeout(1500),
        headers: { 'User-Agent': 'zoedit-studio' },
      });
      if (!response.ok) continue;
      const text = (await response.text()).trim();
      const candidate = text.startsWith('{') ? JSON.parse(text).ip : text;
      if (typeof candidate === 'string' && net.isIP(candidate) === 4) return candidate;
    } catch {
      // Try the next endpoint.
    }
  }
  return null;
}

async function detectServerIPv4() {
  const addresses = listIPv4Addresses();
  const publicAddress = addresses.find((address) => !isPrivateIPv4(address));
  if (publicAddress) return publicAddress;
  const fetched = await detectPublicIPv4();
  if (fetched) return fetched;
  if (addresses.length > 0) return addresses[0];
  return '127.0.0.1';
}

function getRemoteUser() {
  try {
    return os.userInfo().username;
  } catch {
    return process.env.USER || process.env.USERNAME || 'user';
  }
}

function printHeader() {
  console.log('');
  console.log(`  Zoedit Studio ${readVersion()}`);
  console.log('  ----------------------------------------');
}

function printLocalBanner(port, host) {
  const display = isLoopbackHost(host) ? 'localhost' : host;
  const scope = isLoopbackHost(host) ? ' (local only)' : '';
  printHeader();
  console.log(`  Dashboard   http://${display}:${port}`);
  console.log(`  Remotion    http://${display}:${port}/studio/`);
  console.log(`  Binding     ${host}${scope}`);
  console.log('');
}

async function printRemoteBanner(port) {
  const ip = await detectServerIPv4();
  const target = ip === '127.0.0.1' ? os.hostname() : ip;
  const user = getRemoteUser();
  printHeader();
  console.log(`  Dashboard   http://127.0.0.1:${port} (server)`);
  console.log(`  Remotion    http://127.0.0.1:${port}/studio/ (server)`);
  console.log('  Binding     127.0.0.1 (local only)');
  console.log(`  Server IP   ${ip}`);
  console.log('');
  console.log('  SSH / headless session detected - no browser was opened.');
  console.log('');
  console.log('  Recommended: forward the dashboard port over SSH, then open the dashboard locally:');
  console.log('');
  console.log(
    `    ssh -L ${port}:127.0.0.1:${port} ${user}@${target}`,
  );
  console.log('');
  console.log(`    Then open http://localhost:${port} on your computer.`);
  console.log(`    Remotion Studio is served at http://localhost:${port}/studio/ — no extra port needed.`);
  console.log('');
}

async function printBanner(options, port, existing) {
  if (isRemoteSession()) {
    await printRemoteBanner(port);
  } else {
    printLocalBanner(port, options.host);
  }
  if (existing) console.log('  Reusing the existing Zoedit Studio instance.');
  console.log('');
}

function shouldOpenBrowser(options) {
  if (options.forceOpen) return true;
  if (!options.open) return false;
  return !isRemoteSession();
}

function openBrowser(url) {
  let command;
  let args;
  if (process.platform === 'darwin') {
    command = 'open';
    args = [url];
  } else if (process.platform === 'win32') {
    command = 'cmd';
    args = ['/c', 'start', '', url];
  } else {
    command = 'xdg-open';
    args = [url];
  }

  try {
    const child = spawn(command, args, { stdio: 'ignore', detached: true, windowsHide: true });
    child.once('error', () => {});
    child.unref();
  } catch {
    // Opening a browser is best-effort; the URL is printed regardless.
  }
}

async function waitForReady(port, host, child) {
  const startedAt = Date.now();
  const deadline = startedAt + READY_TIMEOUT_MS;
  let lastProgressAt = 0;
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) return null;
    const health = await fetchHealth(port, host);
    if (health) return health;
    const elapsed = Date.now() - startedAt;
    if (elapsed - lastProgressAt >= 5000) {
      lastProgressAt = elapsed;
      console.log(
        `zoedit-studio: waiting for the dashboard to become ready (${Math.round(elapsed / 1000)}s)...`,
      );
    }
    await delay(POLL_INTERVAL_MS);
  }
  return null;
}

function stopChild(signal) {
  if (!serverProcess) return;
  if (serverProcess.exitCode !== null || serverProcess.signalCode !== null) return;
  try {
    if (process.platform !== 'win32' && serverProcess.pid) {
      process.kill(-serverProcess.pid, signal);
    } else {
      serverProcess.kill(signal);
    }
  } catch {
    // The process may already be gone.
  }
}

function shutdown(code) {
  if (shuttingDown) return;
  shuttingDown = true;
  if (!serverProcess || serverProcess.exitCode !== null || serverProcess.signalCode !== null) {
    clearRuntimeState(serverProcess?.pid);
    process.exit(code);
    return;
  }
  stopChild('SIGTERM');
  const forceTimer = setTimeout(() => {
    stopChild('SIGKILL');
    clearRuntimeState(serverProcess.pid);
    process.exit(code);
  }, 3000);
  forceTimer.unref();
  serverProcess.once('exit', () => {
    clearRuntimeState(serverProcess.pid);
    process.exit(code);
  });
}

function printUpdateHelp() {
  console.log(`zoedit-studio update

Safely update Zoedit Studio from the official main branch.

The update command:
  1. Aborts if core source files have uncommitted changes.
  2. Resets only runtime-generated files: src/data.json and src/generated/.
  3. Runs: git pull --ff-only origin main
  4. Installs dependencies, rebuilds the app, and refreshes the global CLI.
  5. Preserves ~/.zoedit-studio/ preferences and out/ exports.

Usage:
  zoedit-studio update
`);
}

function runGit(args, capture = false) {
  const result = spawnSync('git', args, {
    cwd: PROJECT_ROOT,
    encoding: 'utf8',
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    env: {
      ...process.env,
      GIT_TERMINAL_PROMPT: '0',
      GCM_INTERACTIVE: 'Never',
    },
    windowsHide: true,
  });
  if (result.error) {
    if (result.error.code === 'ENOENT') {
      fail('git is required to update. Install Git, then run `zoedit-studio update` again.');
    }
    fail(`could not run git: ${result.error.message}`);
  }
  return result;
}

function runUpdateStep(label, command, args, options = {}) {
  console.log(`zoedit-studio: ${label}...`);
  const result = options.npm
    ? runNpmSync(args, { cwd: PROJECT_ROOT, stdio: 'inherit', ...options })
    : spawnSync(command, args, {
        cwd: options.cwd ?? PROJECT_ROOT,
        stdio: 'inherit',
        env: { ...process.env, ...(options.env ?? {}) },
        windowsHide: true,
      });
  if (result.error) {
    fail(`${label} failed: ${result.error.message}`);
  }
  if (result.status !== 0) {
    fail(`${label} failed (exit ${result.status ?? 'unknown'}).`);
  }
}

function runUpdate() {
  const inside = runGit(['rev-parse', '--is-inside-work-tree'], true);
  if (inside.status !== 0 || inside.stdout.trim() !== 'true') {
    fail('updates require a Git clone of Zoedit Studio. Reinstall with `npm install -g .` from a cloned repository.');
  }

  const status = runGit(
    [
      'status',
      '--porcelain',
      '--untracked-files=all',
      '--',
      '.',
      ':(exclude)src/data.json',
      ':(exclude)src/generated',
      ':(exclude)src/generated/**',
    ],
    true,
  );
  if (status.status !== 0) {
    fail('could not read the Git working tree status. Run `git status` manually and try again.');
  }
  const coreChanges = status.stdout.trim();
  if (coreChanges) {
    console.error('zoedit-studio: uncommitted changes were found outside src/data.json and src/generated/:');
    console.error(coreChanges);
    fail(
      'aborting update to protect your edits. Commit or stash these changes, then run `zoedit-studio update` again.',
    );
  }

  const branchResult = runGit(['rev-parse', '--abbrev-ref', 'HEAD'], true);
  const branch = branchResult.status === 0 ? branchResult.stdout.trim() : '';
  if (branch !== 'main') {
    fail(
      `you are on branch "${branch || 'detached HEAD'}". Switch to main with \`git switch main\`, or run \`git pull --ff-only origin main\` manually from your custom branch.`,
    );
  }

  console.log('zoedit-studio: resetting runtime-generated scenes...');
  runGit(['reset', '--quiet', 'HEAD', '--', 'src/data.json', 'src/generated']);
  runGit(['checkout', '--', 'src/data.json', 'src/generated']);
  runGit(['clean', '-fd', '--', 'src/generated']);

  console.log('zoedit-studio: pulling the latest version from origin/main...');
  const pull = runGit(['pull', '--ff-only', 'origin', 'main']);
  if (pull.status !== 0) {
    fail(
      'could not update from GitHub. Check your internet connection and that origin/main is reachable, then retry. If you use a fork or custom remote, run `git pull --ff-only origin main` manually.',
    );
  }

  const localEnv = {
    npm_config_global: 'false',
    npm_config_prefix: PROJECT_ROOT,
    npm_config_production: 'false',
  };
  runUpdateStep('installing project dependencies', 'npm', ['install', '--no-audit', '--no-fund', '--loglevel=error'], {
    npm: true,
    cwd: PROJECT_ROOT,
    env: { ...localEnv, ZOEDIT_SKIP_DASHBOARD_INSTALL: '1' },
  });
  runUpdateStep(
    'installing dashboard dependencies',
    'npm',
    ['install', '--prefix', DASHBOARD_DIR, '--legacy-peer-deps', '--include=dev', '--no-audit', '--no-fund', '--loglevel=error'],
    {
      npm: true,
      cwd: PROJECT_ROOT,
      env: { ...localEnv, npm_config_prefix: DASHBOARD_DIR },
    },
  );
  runUpdateStep('building the Remotion project', 'npm', ['run', 'build'], {
    npm: true,
    cwd: PROJECT_ROOT,
    env: localEnv,
  });
  runUpdateStep('building the dashboard', 'npm', ['--prefix', DASHBOARD_DIR, 'run', 'build'], {
    npm: true,
    cwd: PROJECT_ROOT,
    env: { ...localEnv, npm_config_prefix: DASHBOARD_DIR },
  });
  runUpdateStep('refreshing the global zoedit-studio command', 'npm', ['install', '-g', '.'], {
    npm: true,
    cwd: PROJECT_ROOT,
    env: {
      npm_config_production: 'false',
    },
  });

  const version = readVersion();
  const state = readRuntimeState();
  console.log('');
  console.log(`  Zoedit Studio updated to v${version}.`);
  if (state && isProcessRunning(state.serverPid)) {
    console.log('  A dashboard instance is currently running. Stop it and restart with `zoedit-studio`.');
  }
  console.log('');
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv[0] === 'update') {
    if (argv.slice(1).includes('--help') || argv.slice(1).includes('-h')) {
      printUpdateHelp();
      return;
    }
    if (argv.length > 1) {
      fail('the update command does not accept extra options (try `zoedit-studio update --help`).');
    }
    runUpdate();
    return;
  }

  const options = parseArgs(argv);

  if (options.help) {
    printHelp();
    return;
  }

  if (options.version) {
    console.log(readVersion());
    return;
  }

  process.once('SIGHUP', () => shutdown(129));
  process.once('SIGINT', () => shutdown(130));
  process.once('SIGTERM', () => shutdown(143));

  if (process.stdin.isTTY) {
    process.stdin.on('end', () => shutdown(0));
    process.stdin.on('close', () => shutdown(0));
    process.stdin.resume();
  }

  checkNodeVersion();
  console.log('zoedit-studio: checking local dependencies...');
  ensureRuntimeDependencies();
  checkMediaTools();

  const resolution = await resolveServerPort(options.port, options.host);
  const url = `http://localhost:${resolution.port}`;

  if (resolution.existing) {
    await printBanner(options, resolution.port, true);
    if (shouldOpenBrowser(options)) openBrowser(url);
    return;
  }

  const remotionPort = await resolveRemotionPort(options.host, [resolution.port]);
  console.log(`Starting Zoedit Studio on port ${resolution.port}...`);

  serverProcess = spawnServer(resolution.port, options.host, remotionPort);
  writeRuntimeState({
    launcherPid: process.pid,
    serverPid: serverProcess.pid ?? null,
    port: resolution.port,
    remotionPort,
    host: options.host,
    startedAt: new Date().toISOString(),
  });
  serverProcess.once('error', (error) => {
    clearRuntimeState(serverProcess?.pid);
    console.error(`zoedit-studio: failed to start dashboard server: ${error.message}`);
    process.exit(1);
  });
  serverProcess.once('exit', (code, signal) => {
    clearRuntimeState(serverProcess?.pid);
    if (shuttingDown) return;
    const reason = signal ? `signal ${signal}` : `code ${code ?? 1}`;
    console.error(`zoedit-studio: dashboard server exited (${reason})`);
    process.exit(code ?? 1);
  });

  const health = await waitForReady(resolution.port, options.host, serverProcess);
  if (!health) {
    console.error(`zoedit-studio: dashboard server did not become ready within ${Math.round(READY_TIMEOUT_MS / 1000)}s. Check that dependencies installed correctly and review the server output above.`);
    shutdown(1);
    return;
  }

  await printBanner(options, resolution.port, false);
  if (shouldOpenBrowser(options)) openBrowser(url);
}

main().catch((error) => {
  console.error(`zoedit-studio: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
