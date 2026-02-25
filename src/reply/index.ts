import { type BrowserContext } from "playwright";
import { db } from "../db";
import { scrapedPostsTable } from "../db/schema";
import { eq } from "drizzle-orm";

export async function sendReply(
  context: BrowserContext,
  postId: string,
  text: string
): Promise<{ success: boolean; message: string }> {
  const post = await getPost(postId);
  if (!post) {
    return { success: false, message: "Tweet not found in DB. Fetch timeline first." };
  }

  const pages = context.pages();
  const page = pages.length > 0 ? pages[0] : await context.newPage();

  const tweetUrl = `https://x.com/${post.username}/status/${post.postId}`;
  console.log(`→ Navigating to tweet: ${tweetUrl}`);

  await page.goto(tweetUrl, { waitUntil: "domcontentloaded", timeout: 20_000 });
  await page.waitForSelector('[data-testid="tweet"]', { timeout: 10_000 });
  await page.waitForTimeout(1000);
  await page.bringToFront();

  // Click the Reply button on the tweet
  const replyBtn = page.locator('[data-testid="reply"]').first();
  try {
    await replyBtn.waitFor({ timeout: 10_000 });
    await replyBtn.click();
  } catch {
    return { success: false, message: "Reply button not found." };
  }

  await page.waitForTimeout(1000);

  // Wait for reply compose box to open
  const replyBox = page.locator('[data-testid="tweetTextarea_0"]').first();
  try {
    await replyBox.waitFor({ timeout: 10_000 });
    await replyBox.click();
  } catch {
    return { success: false, message: "Reply box did not open." };
  }

  await page.waitForTimeout(500);

  // Insert text via execCommand — fires native input events that Draft.js expects
  await page.evaluate((t) => {
    document.execCommand("insertText", false, t);
  }, text);

  await page.waitForTimeout(500);

  // Click send button via JS to bypass any overlay interception
  const sendBtn = page.locator('[data-testid="tweetButton"]').first();
  try {
    await sendBtn.waitFor({ timeout: 5_000 });
    await page.evaluate(() => {
      const btn = document.querySelector('[data-testid="tweetButton"]') as HTMLElement;
      btn?.click();
    });
  } catch {
    return { success: false, message: "Send button not found." };
  }

  await page.waitForTimeout(1500);
  console.log(`✓ Reply sent to post ${postId}`);
  return { success: true, message: "Reply sent!" };
}

async function getPost(postId: string) {
  const [post] = await db
    .select()
    .from(scrapedPostsTable)
    .where(eq(scrapedPostsTable.postId, postId));
  return post ?? null;
}
