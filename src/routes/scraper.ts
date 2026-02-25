import { Hono } from "hono";
import { db } from "../db";
import { accountsTable, scrapedPostsTable, settingsTable } from "../db/schema";
import { eq, desc } from "drizzle-orm";
import { getSession } from "../session";
import { scrapeTimeline } from "../scraper";
import { checkGuardrails, acquireLock, releaseLock, logAction } from "../guardrails";

const scraper = new Hono();

// GET /scraper/posts?accountId=xxx — fetch cached posts from DB
scraper.get("/posts", async (c) => {
  const accountId = c.req.query("accountId");

  const query = db
    .select()
    .from(scrapedPostsTable)
    .orderBy(desc(scrapedPostsTable.scrapedAt))
    .limit(50);

  const posts = accountId
    ? await db
        .select()
        .from(scrapedPostsTable)
        .where(eq(scrapedPostsTable.accountId, accountId))
        .orderBy(desc(scrapedPostsTable.postedAt))
        .limit(50)
    : await query;

  return c.json(posts);
});

// POST /scraper/fetch — trigger a live scrape
scraper.post("/fetch", async (c) => {
  const { accountId } = await c.req.json<{ accountId: string }>();

  const [account] = await db
    .select()
    .from(accountsTable)
    .where(eq(accountsTable.accountId, accountId));

  if (!account) {
    return c.json({ error: "Account not found" }, 404);
  }

  const context = getSession(accountId);
  if (!context) {
    return c.json({ error: "No active session. Open a browser session first." }, 400);
  }

  const guard = await checkGuardrails(accountId, "scrape");
  if (!guard.allowed) {
    return c.json({ error: guard.reason }, 429);
  }

  // Get posts_per_fetch setting
  const [setting] = await db
    .select()
    .from(settingsTable)
    .where(eq(settingsTable.key, "posts_per_fetch"));
  const limit = setting ? parseInt(setting.value) : 20;

  acquireLock(accountId);
  try {
    const posts = await scrapeTimeline(context, accountId, limit);
    await logAction(accountId, "scrape", `Fetched ${posts.length} posts`);
    return c.json({ count: posts.length, posts });
  } finally {
    releaseLock();
  }
});

export default scraper;
