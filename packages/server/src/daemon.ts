import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const WINSTON_DIR = path.join(os.homedir(), '.winston');
const PID_FILE = path.join(WINSTON_DIR, 'winston.pid');
const LOG_FILE = path.join(WINSTON_DIR, 'winston.log');

export function ensureWinstonDir() {
  if (!fs.existsSync(WINSTON_DIR)) {
    fs.mkdirSync(WINSTON_DIR, { recursive: true });
  }
}

export function writePidFile(pid: number) {
  ensureWinstonDir();
  fs.writeFileSync(PID_FILE, String(pid));
}

export function readPidFile(): number | null {
  if (!fs.existsSync(PID_FILE)) return null;
  const pid = parseInt(fs.readFileSync(PID_FILE, 'utf-8').trim(), 10);
  if (isNaN(pid)) return null;
  return pid;
}

export function removePidFile() {
  if (fs.existsSync(PID_FILE)) {
    fs.unlinkSync(PID_FILE);
  }
}

export function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export function startDaemon() {
  const existing = readPidFile();
  if (existing && isRunning(existing)) {
    console.log(`Winston is already running (PID ${existing})`);
    return;
  }

  ensureWinstonDir();

  // Resolve the actual script entry point
  const __filename = fileURLToPath(import.meta.url);
  const ext = __filename.endsWith('.ts') ? '.ts' : '.js';
  const entryScript = path.resolve(path.dirname(__filename), `index${ext}`);

  const logFd = fs.openSync(LOG_FILE, 'a');

  const subcommand = ext === '.ts' ? 'dev' : 'serve';
  const bin = ext === '.ts' ? 'npx' : 'node';
  const args = ext === '.ts' ? ['tsx', entryScript, subcommand] : [entryScript, subcommand];

  const child = spawn(bin, args, {
    detached: true,
    stdio: ['ignore', logFd, logFd],
    cwd: process.cwd(),
    env: { ...process.env },
  });

  child.unref();
  fs.closeSync(logFd);

  if (child.pid) {
    writePidFile(child.pid);
    console.log(`Winston daemon started (PID ${child.pid})`);
    console.log(`Log file: ${LOG_FILE}`);
  }
}

export function stopDaemon() {
  const pid = readPidFile();
  if (!pid || !isRunning(pid)) {
    console.log('Winston is not running');
    removePidFile();
    return;
  }

  process.kill(pid, 'SIGTERM');
  removePidFile();
  console.log(`Winston daemon stopped (PID ${pid})`);
}

export function statusDaemon() {
  const pid = readPidFile();
  if (!pid) {
    console.log('Winston is not running (no PID file)');
    return;
  }

  if (isRunning(pid)) {
    console.log(`Winston is running (PID ${pid})`);
  } else {
    console.log(`Winston is not running (stale PID file for ${pid})`);
    removePidFile();
  }
}
