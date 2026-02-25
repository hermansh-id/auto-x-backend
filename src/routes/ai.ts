import { Hono } from "hono";
import Anthropic from "@anthropic-ai/sdk";
import { db } from "../db";
import { accountsTable } from "../db/schema";
import { eq } from "drizzle-orm";

const ai = new Hono();
const client = new Anthropic();

const DEFAULT_SYSTEM =
  "You are helping craft a reply to a tweet. Be concise and natural. Reply in the same language as the tweet. Keep it under 280 characters. Do not use hashtags. Output only the reply text itself, no preamble.";

const toneInstructions: Record<string, string> = {
  casual: "Write in a relaxed, friendly, conversational tone.",
  professional: "Write in a polished, professional, and respectful tone.",
  empathetic: "Write in a warm, understanding, and empathetic tone.",
  funny: "Write in a witty, humorous, and lighthearted tone.",
};

// POST /ai/generate-reply
ai.post("/generate-reply", async (c) => {
  const { postContent, username, tone = "casual", accountId } = await c.req.json<{
    postContent: string;
    username: string;
    tone?: string;
    accountId?: string;
  }>();

  if (!postContent?.trim()) {
    return c.json({ error: "postContent is required" }, 400);
  }

  // Fetch account persona if accountId provided
  let persona: string | null = null;
  if (accountId) {
    const [account] = await db
      .select({ persona: accountsTable.persona })
      .from(accountsTable)
      .where(eq(accountsTable.accountId, accountId));
    persona = account?.persona ?? null;
  }

  const toneGuide = toneInstructions[tone] ?? toneInstructions.casual;
  const systemPrompt = persona
    ? `${persona}\n\n${toneGuide} Reply in the same language as the tweet. Keep it under 280 characters. Do not use hashtags. Output only the reply text itself, no preamble.`
    : `${DEFAULT_SYSTEM} ${toneGuide}`;

  const message = await client.messages.create({
    model: "claude-haiku-4-5-20251001",
    max_tokens: 280,
    system: systemPrompt,
    messages: [
      {
        role: "user",
        content: `Tweet by @${username}:\n"${postContent}"\n\nReply:`,
      },
    ],
  });

  const text =
    message.content[0].type === "text" ? message.content[0].text.trim() : "";

  return c.json({ text });
});

export default ai;
