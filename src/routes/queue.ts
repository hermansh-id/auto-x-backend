import { Hono } from "hono";
import { db } from "../db";
import { replyQueueTable, accountsTable } from "../db/schema";
import { eq, and, asc } from "drizzle-orm";
import { getSession } from "../session";
import { sendReply } from "../reply";
import { getSetting, acquireLock, releaseLock } from "../guardrails";

const queue = new Hono();

// In-memory runner state — prevents parallel runs
let isRunning = false;
let runningAccountId: string | null = null;

// GET /queue?accountId=...
queue.get("/", async (c) => {
  const accountId = c.req.query("accountId");

  const rows = accountId
    ? await db
        .select()
        .from(replyQueueTable)
        .where(eq(replyQueueTable.accountId, accountId))
        .orderBy(asc(replyQueueTable.createdAt))
    : await db
        .select()
        .from(replyQueueTable)
        .orderBy(asc(replyQueueTable.createdAt));

  return c.json(rows);
});

// GET /queue/status
queue.get("/status", (c) => {
  return c.json({ isRunning, runningAccountId });
});

// POST /queue — add item
queue.post("/", async (c) => {
  const { accountId, postId, postUsername, postContent, text } =
    await c.req.json<{
      accountId: string;
      postId: string;
      postUsername: string;
      postContent: string;
      text: string;
    }>();

  if (!accountId || !postId || !text?.trim()) {
    return c.json({ error: "accountId, postId, and text are required" }, 400);
  }

  const [item] = await db
    .insert(replyQueueTable)
    .values({
      accountId,
      postId,
      postUsername,
      postContent,
      text: text.trim(),
      status: "pending",
      createdAt: new Date(),
    })
    .returning();

  return c.json(item, 201);
});

// DELETE /queue/:id
queue.delete("/:id", async (c) => {
  const id = parseInt(c.req.param("id"));
  await db.delete(replyQueueTable).where(eq(replyQueueTable.id, id));
  return c.json({ success: true });
});

// POST /queue/run — process all pending items for an account sequentially
queue.post("/run", async (c) => {
  const { accountId } = await c.req.json<{ accountId: string }>();

  if (!accountId) return c.json({ error: "accountId is required" }, 400);

  if (isRunning) {
    return c.json(
      { error: `Queue already running for account [${runningAccountId}]` },
      409
    );
  }

  const context = getSession(accountId);
  if (!context) {
    return c.json({ error: "No active browser session. Open one first." }, 400);
  }

  const pending = await db
    .select()
    .from(replyQueueTable)
    .where(
      and(
        eq(replyQueueTable.accountId, accountId),
        eq(replyQueueTable.status, "pending")
      )
    )
    .orderBy(asc(replyQueueTable.createdAt));

  if (pending.length === 0) {
    return c.json({ message: "No pending items in queue.", processed: 0 });
  }

  // Run in background — respond immediately
  isRunning = true;
  runningAccountId = accountId;

  (async () => {
    const cooldownMs = (await getSetting("action_cooldown_s", 75)) * 1000;

    for (const item of pending) {
      // Mark as sending
      await db
        .update(replyQueueTable)
        .set({ status: "sending" })
        .where(eq(replyQueueTable.id, item.id));

      try {
        const result = await sendReply(context, item.postId, item.text);

        if (result.success) {
          await db
            .update(replyQueueTable)
            .set({ status: "sent", sentAt: new Date() })
            .where(eq(replyQueueTable.id, item.id));
        } else {
          await db
            .update(replyQueueTable)
            .set({ status: "failed", error: result.message })
            .where(eq(replyQueueTable.id, item.id));
        }
      } catch (err) {
        await db
          .update(replyQueueTable)
          .set({ status: "failed", error: String(err) })
          .where(eq(replyQueueTable.id, item.id));
      }

      // Wait cooldown between replies (skip after last item)
      if (item !== pending[pending.length - 1]) {
        await Bun.sleep(cooldownMs);
      }
    }

    isRunning = false;
    runningAccountId = null;
    console.log(`✓ Queue finished for account ${accountId}`);
  })();

  return c.json({ message: `Queue started. Processing ${pending.length} item(s).`, total: pending.length });
});

export default queue;
