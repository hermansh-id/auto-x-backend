import { Hono } from "hono";
import { db } from "../db";
import { accountsTable } from "../db/schema";
import { eq } from "drizzle-orm";
import { getSession } from "../session";
import { sendReply } from "../reply";
import { checkGuardrails, acquireLock, releaseLock, logAction } from "../guardrails";

const reply = new Hono();

// POST /reply — send a reply directly
reply.post("/", async (c) => {
  const { accountId, postId, text } = await c.req.json<{
    accountId: string;
    postId: string;
    text: string;
  }>();

  if (!accountId || !postId || !text?.trim()) {
    return c.json({ error: "accountId, postId, and text are required" }, 400);
  }

  const [account] = await db
    .select()
    .from(accountsTable)
    .where(eq(accountsTable.accountId, accountId));

  if (!account) return c.json({ error: "Account not found" }, 404);

  const context = getSession(accountId);
  if (!context) {
    return c.json({ error: "No active browser session. Open one first." }, 400);
  }

  const guard = await checkGuardrails(accountId, "reply");
  if (!guard.allowed) {
    return c.json({ error: guard.reason }, 429);
  }

  acquireLock(accountId);
  try {
    const result = await sendReply(context, postId, text);

    if (result.success) {
      await logAction(accountId, "reply_sent", JSON.stringify({ postId, text }));
    }

    return c.json(result);
  } finally {
    releaseLock();
  }
});

export default reply;
