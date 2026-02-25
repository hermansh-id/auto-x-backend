import { db } from "../db";
import { actionLogsTable, settingsTable } from "../db/schema";
import { eq, desc, and } from "drizzle-orm";

// One account can act at a time — prevents parallelism
let activeAccountId: string | null = null;

export async function getSetting(key: string, fallback: number): Promise<number> {
  const [row] = await db
    .select()
    .from(settingsTable)
    .where(eq(settingsTable.key, key));
  return row ? parseInt(row.value) : fallback;
}

export async function checkGuardrails(
  accountId: string,
  action: string
): Promise<{ allowed: boolean; reason?: string }> {
  // Sequential processing: one account at a time
  if (activeAccountId && activeAccountId !== accountId) {
    return {
      allowed: false,
      reason: `Account [${activeAccountId}] is currently active. Wait until it finishes.`,
    };
  }

  // Cooldown only applies to reply_sent — not login/scrape events
  const cooldownSeconds = await getSetting("action_cooldown_s", 75);
  const [lastLog] = await db
    .select()
    .from(actionLogsTable)
    .where(
      and(
        eq(actionLogsTable.accountId, accountId),
        eq(actionLogsTable.action, "reply_sent")
      )
    )
    .orderBy(desc(actionLogsTable.timestamp))
    .limit(1);

  if (lastLog) {
    const elapsed = (Date.now() - new Date(lastLog.timestamp).getTime()) / 1000;
    if (elapsed < cooldownSeconds) {
      const remaining = Math.ceil(cooldownSeconds - elapsed);
      return {
        allowed: false,
        reason: `Cooldown active. Wait ${remaining}s before next action.`,
      };
    }
  }

  return { allowed: true };
}

export function acquireLock(accountId: string) {
  activeAccountId = accountId;
}

export function releaseLock() {
  activeAccountId = null;
}

export async function logAction(
  accountId: string,
  action: string,
  details?: string
) {
  await db.insert(actionLogsTable).values({
    accountId,
    action,
    details: details ?? null,
    timestamp: new Date(),
  });
}

export async function getTypingDelay(): Promise<number> {
  return getSetting("typing_delay_ms", 60);
}

// Gaussian-like random delay around the base typing delay
export function typingDelay(baseMs: number): number {
  const jitter = (Math.random() - 0.5) * baseMs * 0.6;
  return Math.max(20, Math.round(baseMs + jitter));
}
