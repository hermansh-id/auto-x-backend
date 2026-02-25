import { Hono } from "hono";
import { db } from "../db";
import { actionLogsTable, accountsTable } from "../db/schema";
import { eq, desc } from "drizzle-orm";

const logs = new Hono();

// GET /logs?accountId=...&limit=50
logs.get("/", async (c) => {
  const accountId = c.req.query("accountId");
  const limit = Math.min(parseInt(c.req.query("limit") ?? "50"), 200);

  const query = db
    .select({
      id: actionLogsTable.id,
      accountId: actionLogsTable.accountId,
      action: actionLogsTable.action,
      details: actionLogsTable.details,
      timestamp: actionLogsTable.timestamp,
      nickname: accountsTable.nickname,
    })
    .from(actionLogsTable)
    .leftJoin(accountsTable, eq(actionLogsTable.accountId, accountsTable.accountId))
    .orderBy(desc(actionLogsTable.timestamp))
    .limit(limit);

  const rows = accountId
    ? await query.where(eq(actionLogsTable.accountId, accountId))
    : await query;

  return c.json(rows);
});

export default logs;
