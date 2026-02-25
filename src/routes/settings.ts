import { Hono } from "hono";
import { db } from "../db";
import { settingsTable } from "../db/schema";
import { eq } from "drizzle-orm";

const settings = new Hono();

const ALLOWED_KEYS = ["typing_delay_ms", "action_cooldown_s", "posts_per_fetch"];

// GET /settings — all settings as key-value map
settings.get("/", async (c) => {
  const rows = await db.select().from(settingsTable);
  const result = Object.fromEntries(rows.map((r) => [r.key, parseInt(r.value)]));
  return c.json(result);
});

// PATCH /settings — update one or more settings
settings.patch("/", async (c) => {
  const body = await c.req.json<Record<string, number>>();

  for (const [key, value] of Object.entries(body)) {
    if (!ALLOWED_KEYS.includes(key)) continue;

    await db
      .insert(settingsTable)
      .values({ key, value: String(value) })
      .onConflictDoUpdate({ target: settingsTable.key, set: { value: String(value) } });
  }

  return c.json({ success: true });
});

export default settings;
