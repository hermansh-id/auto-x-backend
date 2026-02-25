import { Hono } from "hono";
import { db } from "../db";
import { accountsTable, scrapedPostsTable } from "../db/schema";
import { eq } from "drizzle-orm";
import { getSession } from "../session";
import { checkGuardrails, acquireLock, releaseLock, logAction } from "../guardrails";

const interact = new Hono();

// POST /interact — like or retweet a post
interact.post("/", async (c) => {
  const { accountId, postId, action } = await c.req.json<{
    accountId: string;
    postId: string;
    action: "like" | "retweet";
  }>();

  if (!accountId || !postId || !["like", "retweet"].includes(action)) {
    return c.json({ error: "accountId, postId, and action (like|retweet) are required" }, 400);
  }

  const [account] = await db
    .select()
    .from(accountsTable)
    .where(eq(accountsTable.accountId, accountId));
  if (!account) return c.json({ error: "Account not found" }, 404);

  const [post] = await db
    .select()
    .from(scrapedPostsTable)
    .where(eq(scrapedPostsTable.postId, postId));
  if (!post) return c.json({ error: "Post not found in DB. Fetch timeline first." }, 404);

  const context = getSession(accountId);
  if (!context) return c.json({ error: "No active browser session. Open one first." }, 400);

  const guard = await checkGuardrails(accountId, action);
  if (!guard.allowed) return c.json({ error: guard.reason }, 429);

  acquireLock(accountId);
  try {
    const pages = context.pages();
    const page = pages.length > 0 ? pages[0] : await context.newPage();

    const tweetUrl = `https://x.com/${post.username}/status/${post.postId}`;
    await page.goto(tweetUrl, { waitUntil: "domcontentloaded", timeout: 20_000 });
    await page.waitForSelector('[data-testid="tweet"]', { timeout: 10_000 });
    await page.waitForTimeout(800);

    if (action === "like") {
      const likeBtn = page.locator('[data-testid="like"]').first();
      await likeBtn.waitFor({ timeout: 8_000 });
      await page.evaluate(() => {
        const btn = document.querySelector('[data-testid="like"]') as HTMLElement;
        btn?.click();
      });
    } else {
      // Retweet: click retweet icon → confirm in menu
      const rtBtn = page.locator('[data-testid="retweet"]').first();
      await rtBtn.waitFor({ timeout: 8_000 });
      await page.evaluate(() => {
        const btn = document.querySelector('[data-testid="retweet"]') as HTMLElement;
        btn?.click();
      });
      // Confirm retweet in the popup menu
      const confirmBtn = page.locator('[data-testid="retweetConfirm"]').first();
      await confirmBtn.waitFor({ timeout: 5_000 });
      await page.evaluate(() => {
        const btn = document.querySelector('[data-testid="retweetConfirm"]') as HTMLElement;
        btn?.click();
      });
    }

    await page.waitForTimeout(1000);
    await logAction(accountId, action, JSON.stringify({ postId }));

    return c.json({ success: true, message: `${action} done!` });
  } catch (err) {
    return c.json({ success: false, message: String(err) }, 500);
  } finally {
    releaseLock();
  }
});

export default interact;
