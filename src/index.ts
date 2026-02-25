import { Hono } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import { initializeDatabase } from "./db";
import accounts from "./routes/accounts";
import scraper from "./routes/scraper";
import reply from "./routes/reply";
import settings from "./routes/settings";
import ai from "./routes/ai";
import logs from "./routes/logs";
import interact from "./routes/interact";
import queue from "./routes/queue";

initializeDatabase();

const app = new Hono();

app.use("*", logger());
app.use(
  "*",
  cors({
    origin: "http://localhost:3000",
    allowMethods: ["GET", "POST", "DELETE", "PATCH", "PUT"],
    allowHeaders: ["Content-Type"],
  })
);

app.get("/", (c) => c.json({ status: "ok", service: "auto-x-backend" }));

app.route("/accounts", accounts);
app.route("/scraper", scraper);
app.route("/reply", reply);
app.route("/settings", settings);
app.route("/ai", ai);
app.route("/logs", logs);
app.route("/interact", interact);
app.route("/queue", queue);

export default {
  port: 3001,
  fetch: app.fetch,
};
