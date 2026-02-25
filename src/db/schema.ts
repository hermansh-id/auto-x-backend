import { integer, sqliteTable, text, real } from "drizzle-orm/sqlite-core";

export const accountsTable = sqliteTable("accounts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  accountId: text("account_id").notNull().unique(),
  nickname: text("nickname").notNull(),
  profilePath: text("profile_path").notNull(),
  isActive: integer("is_active", { mode: "boolean" }).default(false),
  persona: text("persona"),
  createdAt: integer("created_at", { mode: "timestamp" })
    .$defaultFn(() => new Date())
    .notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp" })
    .$defaultFn(() => new Date())
    .notNull(),
});

export const actionLogsTable = sqliteTable("action_logs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  accountId: text("account_id").notNull(),
  action: text("action").notNull(),
  details: text("details"),
  timestamp: integer("timestamp", { mode: "timestamp" })
    .$defaultFn(() => new Date())
    .notNull(),
});

export const scrapedPostsTable = sqliteTable("scraped_posts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  postId: text("post_id").notNull().unique(),
  accountId: text("account_id").notNull(),
  username: text("username").notNull(),
  displayName: text("display_name").notNull(),
  content: text("content").notNull(),
  isVerified: integer("is_verified", { mode: "boolean" }).default(false),
  postedAt: integer("posted_at", { mode: "timestamp" }).notNull(),
  scrapedAt: integer("scraped_at", { mode: "timestamp" })
    .$defaultFn(() => new Date())
    .notNull(),
});

export const replyQueueTable = sqliteTable("reply_queue", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  accountId: text("account_id").notNull(),
  postId: text("post_id").notNull(),
  postUsername: text("post_username").notNull(),
  postContent: text("post_content").notNull(),
  text: text("text").notNull(),
  status: text("status").notNull().default("pending"), // pending | sending | sent | failed
  error: text("error"),
  createdAt: integer("created_at", { mode: "timestamp" })
    .$defaultFn(() => new Date())
    .notNull(),
  sentAt: integer("sent_at", { mode: "timestamp" }),
});

export const settingsTable = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

export type Account = typeof accountsTable.$inferSelect;
export type NewAccount = typeof accountsTable.$inferInsert;
export type ActionLog = typeof actionLogsTable.$inferSelect;
export type ScrapedPost = typeof scrapedPostsTable.$inferSelect;
