/**
 * Locate and launch a Chromium-family browser with a private profile.
 *
 * The profile directory is the login: it lives outside the workspace, keeps
 * the Aliyun session between DSH restarts, and is never read by the browser
 * half of this plugin.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Standard install locations per platform, in preference order. An explicit
 * `chromePath` always wins over this list.
 * @returns {Array<[string, string]>} [display name, executable]
 */
export function browserCandidates() {
  if (process.platform === 'darwin') {
    return [
      ['Google Chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'],
      ['Google Chrome Canary', '/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary'],
      ['Microsoft Edge', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'],
      ['Chromium', '/Applications/Chromium.app/Contents/MacOS/Chromium'],
      ['Brave', '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser'],
      ['Vivaldi', '/Applications/Vivaldi.app/Contents/MacOS/Vivaldi'],
      ['Google Chrome', path.join(os.homedir(), 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome')],
      ['Microsoft Edge', path.join(os.homedir(), 'Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge')],
    ];
  }

  if (process.platform === 'win32') {
    const programFiles = process.env['ProgramFiles'] ?? 'C:\\Program Files';
    const programFilesX86 = process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)';
    const localAppData = process.env['LOCALAPPDATA'] ?? path.join(os.homedir(), 'AppData', 'Local');
    // Join with Windows separators even when this file is read elsewhere.
    const under = (root, ...rest) => path.win32.join(root, ...rest);
    return [
      ['Google Chrome', under(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe')],
      ['Google Chrome', under(programFilesX86, 'Google', 'Chrome', 'Application', 'chrome.exe')],
      ['Google Chrome', under(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe')],
      ['Microsoft Edge', under(programFilesX86, 'Microsoft', 'Edge', 'Application', 'msedge.exe')],
      ['Microsoft Edge', under(programFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe')],
      ['Microsoft Edge', under(localAppData, 'Microsoft', 'Edge', 'Application', 'msedge.exe')],
      ['Chromium', under(programFiles, 'Chromium', 'Application', 'chrome.exe')],
      ['Chromium', under(localAppData, 'Chromium', 'Application', 'chrome.exe')],
      ['Brave', under(programFiles, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe')],
      ['Brave', under(localAppData, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe')],
      ['Vivaldi', under(programFiles, 'Vivaldi', 'Application', 'vivaldi.exe')],
      ['Vivaldi', under(localAppData, 'Vivaldi', 'Application', 'vivaldi.exe')],
    ];
  }

  return [
    ['Google Chrome', '/usr/bin/google-chrome'],
    ['Google Chrome', '/usr/bin/google-chrome-stable'],
    ['Chromium', '/usr/bin/chromium'],
    ['Chromium', '/usr/bin/chromium-browser'],
    ['Chromium', '/snap/bin/chromium'],
    ['Microsoft Edge', '/usr/bin/microsoft-edge'],
    ['Microsoft Edge', '/usr/bin/microsoft-edge-stable'],
    ['Brave', '/usr/bin/brave-browser'],
    ['Vivaldi', '/usr/bin/vivaldi'],
  ];
}

/**
 * @returns {{name: string, executable: string}|undefined}
 */
export function findBrowser(explicitPath) {
  if (explicitPath) {
    if (existsSync(explicitPath)) return { name: path.basename(explicitPath), executable: explicitPath };
    return undefined;
  }
  for (const [name, executable] of browserCandidates()) {
    try {
      if (existsSync(executable)) return { name, executable };
    } catch {
      /* unreadable candidate: keep looking */
    }
  }
  return undefined;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** True when something answers the DevTools HTTP endpoint on this port. */
export async function probeDevtools(port, timeoutMs = 1200) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/json/version`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    return response.ok;
  } catch {
    return false;
  }
}

function devtoolsPortFile(userDataDir) {
  return path.join(userDataDir, 'DevToolsActivePort');
}

/**
 * Read the DevTools endpoint a running browser advertises in its profile.
 * @returns {{port: number, wsPath: string}|undefined}
 */
export function readDevtoolsPort(userDataDir) {
  try {
    const lines = readFileSync(devtoolsPortFile(userDataDir), 'utf8').split('\n');
    const port = Number.parseInt(lines[0] ?? '', 10);
    const wsPath = (lines[1] ?? '').trim();
    if (Number.isInteger(port) && port > 0 && wsPath !== '') return { port, wsPath };
  } catch {
    /* not running, or the file is mid-write */
  }
  return undefined;
}

/**
 * Launch the browser with a fixed profile and a debugging port, then wait for
 * the port file. Returns once DevTools is reachable.
 */
export async function launchBrowser({ executable, userDataDir, url, headless = false, timeoutMs = 25000 }) {
  mkdirSync(userDataDir, { recursive: true });

  // A browser already serving this profile (a window the user still has open)
  // is reused, and the caller must not close it: it is not ours.
  const existing = readDevtoolsPort(userDataDir);
  if (existing && (await probeDevtools(existing.port))) {
    return { ...existing, adopted: true };
  }

  const before = (() => {
    try {
      return statSync(devtoolsPortFile(userDataDir)).mtimeMs;
    } catch {
      return 0;
    }
  })();

  const args = [
    `--user-data-dir=${userDataDir}`,
    '--remote-debugging-port=0',
    '--remote-allow-origins=*',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-timer-throttling',
  ];
  if (headless) args.push('--headless=new', '--disable-gpu', '--mute-audio');
  else args.push('--window-size=1280,900');
  args.push(url);

  const child = spawn(executable, args, { detached: true, stdio: 'ignore' });
  child.unref();

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const info = readDevtoolsPort(userDataDir);
    // A port file left by an earlier run names a dead port; only a port that
    // answers belongs to the browser this call is paired with.
    if (info && (await probeDevtools(info.port))) return { ...info, child, adopted: false };
    await sleep(200);
  }
  throw new Error(
    `Browser did not expose a reachable DevTools port within ${timeoutMs}ms` +
      (before > 0 ? ' (the profile still held a stale port file)' : ''),
  );
}