import { chromium, type BrowserContext } from "playwright";
import path from "path";
import fs from "fs";

const activeSessions = new Map<string, BrowserContext>();
const PROFILES_DIR = path.join(import.meta.dir, "../../automation/profiles");

export function getProfilePath(accountId: string): string {
  return path.join(PROFILES_DIR, accountId);
}

export function profileExists(accountId: string): boolean {
  const p = getProfilePath(accountId);
  return fs.existsSync(p) && fs.readdirSync(p).length > 0;
}

export function isSessionOpen(accountId: string): boolean {
  return activeSessions.has(accountId);
}

export function getSession(accountId: string): BrowserContext | undefined {
  return activeSessions.get(accountId);
}

export function listActiveSessions(): string[] {
  return Array.from(activeSessions.keys());
}

function clearStaleLocks(profilePath: string) {
  // Chrome leaves these lockfiles behind if it crashes or is force-closed
  const lockFiles = [
    "SingletonLock",
    "SingletonCookie",
    "SingletonSocket",
    "lockfile",
  ];
  for (const f of lockFiles) {
    const p = path.join(profilePath, f);
    if (fs.existsSync(p)) {
      fs.rmSync(p, { force: true });
      console.log(`✓ Cleared stale lock: ${f}`);
    }
  }
}

async function launchContext(accountId: string): Promise<BrowserContext> {
  const profilePath = getProfilePath(accountId);
  fs.mkdirSync(profilePath, { recursive: true });

  // Clear leftover Chrome lock files before launching
  clearStaleLocks(profilePath);

  const context = await chromium.launchPersistentContext(profilePath, {
    channel: "chrome",
    headless: false,
    viewport: { width: 1280, height: 900 },
    locale: "en-US",
    args: [
      "--disable-blink-features=AutomationControlled",
      "--no-first-run",
      "--no-default-browser-check",
    ],
    ignoreDefaultArgs: ["--enable-automation"],
  });

  await context.addInitScript(() => {
    Object.defineProperty(navigator, "webdriver", { get: () => undefined });
  });

  activeSessions.set(accountId, context);

  context.on("close", () => {
    activeSessions.delete(accountId);
    console.log(`✗ Browser closed for [${accountId}]`);
  });

  console.log(`✓ Browser opened for [${accountId}]`);
  return context;
}

/**
 * Opens browser with saved profile and checks if session is still valid.
 * Returns true if already logged in (home page loaded), false if needs login.
 */
export async function openAndCheckSession(accountId: string): Promise<boolean> {
  let context: BrowserContext;

  if (isSessionOpen(accountId)) {
    context = activeSessions.get(accountId)!;
  } else {
    context = await launchContext(accountId);
  }

  let page;
  try {
    const pages = context.pages();
    page = pages.length > 0 ? pages[0] : await context.newPage();
  } catch {
    // Context was stale — remove and relaunch
    activeSessions.delete(accountId);
    context = await launchContext(accountId);
    page = await context.newPage();
  }

  await page.goto("https://x.com/home", { waitUntil: "domcontentloaded", timeout: 15_000 });
  await page.waitForTimeout(2000);

  const loggedIn = page.url().includes("x.com/home");
  console.log(`→ [${accountId}] session check: ${loggedIn ? "already logged in" : "needs login"}`);
  return loggedIn;
}

/**
 * After openAndCheckSession returns false, call this to navigate to login page
 * and wait (up to 3 min) for manual login to complete.
 * Runs in background — caller does not need to await.
 */
export async function waitForManualLogin(
  accountId: string,
  onSuccess: () => void
): Promise<void> {
  const context = activeSessions.get(accountId);
  if (!context) return;

  const pages = context.pages();
  const page = pages.length > 0 ? pages[0] : await context.newPage();

  await page.goto("https://x.com/login", { waitUntil: "domcontentloaded" });
  console.log(`→ [${accountId}] Waiting for manual login (3 min timeout)...`);

  try {
    await page.waitForURL("**/home", { timeout: 180_000 });
    console.log(`✓ [${accountId}] Login successful`);
    onSuccess();
  } catch {
    console.log(`✗ [${accountId}] Login timed out`);
  }
}

export async function closeSession(accountId: string): Promise<void> {
  const context = activeSessions.get(accountId);
  if (context) {
    await context.close();
    activeSessions.delete(accountId);
  }
}
