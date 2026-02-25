import { Hono } from "hono";
import { db } from "../db";
import { accountsTable, actionLogsTable } from "../db/schema";
import { eq } from "drizzle-orm";
import {
  getProfilePath,
  profileExists,
  openAndCheckSession,
  waitForManualLogin,
  closeSession,
  isSessionOpen,
  listActiveSessions,
} from "../session";

const accounts = new Hono();

// GET /accounts
accounts.get("/", async (c) => {
  const rows = await db.select().from(accountsTable);
  const active = listActiveSessions();

  return c.json(
    rows.map((a) => ({
      ...a,
      sessionOpen: active.includes(a.accountId),
      hasProfile: profileExists(a.accountId),
    }))
  );
});

// POST /accounts
accounts.post("/", async (c) => {
  const { accountId, nickname } = await c.req.json<{
    accountId: string;
    nickname: string;
  }>();

  if (!accountId || !nickname) {
    return c.json({ error: "accountId and nickname are required" }, 400);
  }

  const [account] = await db
    .insert(accountsTable)
    .values({
      accountId,
      nickname,
      profilePath: getProfilePath(accountId),
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    .returning();

  return c.json(account, 201);
});

// DELETE /accounts/:id
accounts.delete("/:id", async (c) => {
  const id = parseInt(c.req.param("id"));
  const [account] = await db
    .select()
    .from(accountsTable)
    .where(eq(accountsTable.id, id));

  if (!account) return c.json({ error: "Account not found" }, 404);

  await closeSession(account.accountId);
  await db.delete(accountsTable).where(eq(accountsTable.id, id));
  return c.json({ success: true });
});

// POST /accounts/:id/login
// Opens browser → navigates to x.com → returns status immediately.
// If needs login: browser stays open on login page, user logs in manually.
accounts.post("/:id/login", async (c) => {
  const id = parseInt(c.req.param("id"));
  const [account] = await db
    .select()
    .from(accountsTable)
    .where(eq(accountsTable.id, id));

  if (!account) return c.json({ error: "Account not found" }, 404);

  if (isSessionOpen(account.accountId)) {
    return c.json({ status: "already_open", message: "Browser already open" });
  }

  // Open browser and check — this is awaited so browser is visible before response
  let alreadyLoggedIn = false;
  try {
    alreadyLoggedIn = await openAndCheckSession(account.accountId);
  } catch (err) {
    return c.json({ error: `Failed to open browser: ${err}` }, 500);
  }

  if (alreadyLoggedIn) {
    await db
      .update(accountsTable)
      .set({ isActive: true, updatedAt: new Date() })
      .where(eq(accountsTable.id, id));

    await db.insert(actionLogsTable).values({
      accountId: account.accountId,
      action: "session_restored",
      timestamp: new Date(),
    });

    return c.json({
      status: "restored",
      message: "Session restored from saved profile",
    });
  }

  // Needs login — navigate to login page and wait in background
  waitForManualLogin(account.accountId, async () => {
    await db
      .update(accountsTable)
      .set({ isActive: true, updatedAt: new Date() })
      .where(eq(accountsTable.id, id));

    await db.insert(actionLogsTable).values({
      accountId: account.accountId,
      action: "login_success",
      timestamp: new Date(),
    });
  });

  return c.json({
    status: "login_required",
    message: "Browser opened. Complete login manually in the browser window.",
  });
});

// POST /accounts/:id/close
accounts.post("/:id/close", async (c) => {
  const id = parseInt(c.req.param("id"));
  const [account] = await db
    .select()
    .from(accountsTable)
    .where(eq(accountsTable.id, id));

  if (!account) return c.json({ error: "Account not found" }, 404);

  await closeSession(account.accountId);
  await db
    .update(accountsTable)
    .set({ isActive: false, updatedAt: new Date() })
    .where(eq(accountsTable.id, id));

  return c.json({ success: true });
});

// PATCH /accounts/:id/persona
accounts.patch("/:id/persona", async (c) => {
  const id = parseInt(c.req.param("id"));
  const { persona } = await c.req.json<{ persona: string }>();

  const [account] = await db
    .select()
    .from(accountsTable)
    .where(eq(accountsTable.id, id));

  if (!account) return c.json({ error: "Account not found" }, 404);

  await db
    .update(accountsTable)
    .set({ persona: persona?.trim() || null, updatedAt: new Date() })
    .where(eq(accountsTable.id, id));

  return c.json({ success: true });
});

// GET /accounts/:id/status
accounts.get("/:id/status", async (c) => {
  const id = parseInt(c.req.param("id"));
  const [account] = await db
    .select()
    .from(accountsTable)
    .where(eq(accountsTable.id, id));

  if (!account) return c.json({ error: "Account not found" }, 404);

  return c.json({
    accountId: account.accountId,
    nickname: account.nickname,
    sessionOpen: isSessionOpen(account.accountId),
    hasProfile: profileExists(account.accountId),
    isActive: account.isActive,
  });
});

export default accounts;
