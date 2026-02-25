import { type BrowserContext } from "playwright";
import { db } from "../db";
import { scrapedPostsTable } from "../db/schema";

interface RawPost {
  postId: string;
  username: string;
  displayName: string;
  content: string;
  isVerified: boolean;
  postedAt: Date;
}

export async function scrapeTimeline(
  context: BrowserContext,
  accountId: string,
  limit: number = 20
): Promise<RawPost[]> {
  const pages = context.pages();
  const page = pages.length > 0 ? pages[0] : await context.newPage();

  await page.goto("https://x.com/home", { waitUntil: "domcontentloaded" });

  // Wait for tweets to load
  await page.waitForSelector('[data-testid="tweet"]', { timeout: 15_000 });
  await page.waitForTimeout(1500);

  const posts = await page.evaluate((maxPosts) => {
    const results: RawPost[] = [];
    const tweetEls = document.querySelectorAll('[data-testid="tweet"]');

    for (const el of Array.from(tweetEls).slice(0, maxPosts)) {
      try {
        // Display name & username
        const userNameEl = el.querySelector('[data-testid="User-Name"]');
        const displayName =
          userNameEl?.querySelector("span")?.textContent?.trim() ?? "";
        const userHref =
          userNameEl?.querySelector("a[href]")?.getAttribute("href") ?? "";
        const username = userHref.replace("/", "");

        // Blue verified checkmark — X Premium / legacy verified
        // X.com renders it as an SVG inside the User-Name section
        const isVerified = !!(
          userNameEl?.querySelector('[data-testid="icon-verified"]') ||
          userNameEl?.querySelector('svg[aria-label*="erified"]') ||
          userNameEl?.querySelector('[aria-label*="erified"]')
        );

        // Content
        const contentEl = el.querySelector('[data-testid="tweetText"]');
        const content = contentEl?.textContent?.trim() ?? "";
        if (!content) continue;

        // Timestamp
        const timeEl = el.querySelector("time");
        const datetime = timeEl?.getAttribute("datetime") ?? "";

        // Post ID from status link
        const statusLink = el.querySelector('a[href*="/status/"]');
        const href = statusLink?.getAttribute("href") ?? "";
        const postId = href.split("/status/")[1]?.split("/")[0] ?? "";
        if (!postId) continue;

        results.push({ postId, username, displayName, content, isVerified, postedAt: new Date(datetime) });
      } catch {
        // Skip malformed tweets
      }
    }
    return results;
  }, limit) as RawPost[];

  // Upsert into DB (ignore duplicates)
  for (const post of posts) {
    await db
      .insert(scrapedPostsTable)
      .values({
        postId: post.postId,
        accountId,
        username: post.username,
        displayName: post.displayName,
        content: post.content,
        isVerified: post.isVerified,
        postedAt: new Date(post.postedAt),
        scrapedAt: new Date(),
      })
      .onConflictDoNothing();
  }

  console.log(`✓ Scraped ${posts.length} posts for [${accountId}]`);
  return posts;
}
