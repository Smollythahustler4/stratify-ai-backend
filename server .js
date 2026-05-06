/**

- server.js — Stratify AI API
- ─────────────────────────────────────────────────────────────────────────────
- Middleware order (do NOT reorder):
- 1. Sentry request handler
- 1. Request ID
- 1. Helmet (secure headers)
- 1. CORS
- 1. Morgan logger
- 1. Body parsers
- 1. Rate limiter
- 1. Auth (API key)
- 1. Routes
- 1. Sentry error handler
- 1. Global error handler
- 1. 404 handler
   */

require(“dotenv”).config();
const express = require(“express”);
const cors    = require(“cors”);
const helmet  = require(“helmet”);

const config = require(”./utils/config”);

const { initSentry, sentryErrorHandler } = require(”./middleware/sentry”);
const { requestId }                      = require(”./middleware/requestId”);
const { createLogger }                   = require(”./middleware/logger”);
const { rateLimiter }                    = require(”./middleware/rateLimiter”);
const { authenticate }                   = require(”./middleware/auth”);
const { fail, CODES }                    = require(”./utils/respond”);

const healthRoutes   = require(”./routes/health”);
const cleanRoutes    = require(”./routes/clean”);
const downloadRoutes = require(”./routes/download”);
const formatsRoutes  = require(”./routes/formats”);

const app = express();

// 1. Sentry
initSentry(app);

// 2. Request ID
app.use(requestId);

// 3. Helmet
app.use(helmet({
crossOriginResourcePolicy: { policy: “cross-origin” },
contentSecurityPolicy: false,
}));

// 4. CORS
app.use(cors({
origin:         config.corsOrigin,
methods:        [“GET”, “POST”, “OPTIONS”],
allowedHeaders: [“Content-Type”, “x-api-key”, “Authorization”, “x-request-id”],
exposedHeaders: [“X-Request-ID”, “Content-Disposition”],
}));
app.options(”*”, cors());

// 5. Logger
app.use(createLogger());

// 6. Body parsers
app.use(express.json({ limit: “1mb” }));
app.use(express.urlencoded({ extended: true, limit: “1mb” }));

// 7. Rate limiter
app.use(rateLimiter);

// 8. Auth
app.use(authenticate);

// 9. Routes
app.use(”/api”, healthRoutes);
app.use(”/api”, cleanRoutes);
app.use(”/api”, downloadRoutes);
app.use(”/api”, formatsRoutes);

// Root info
app.get(”/”, (req, res) => {
res.json({
product:     “Stratify AI API”,
version:     “1.0.0”,
status:      “running”,
environment: config.env,
endpoints: {
health:   “GET  /api/health”,
formats:  “GET  /api/formats          — list all supported file types”,
clean:    “POST /api/clean            — upload any file for cleaning”,
download: “GET  /api/download/:fileId — download cleaned file”,
},
note: “All endpoints except /api/health require the x-api-key header.”,
});
});

// 10. Sentry error handler
sentryErrorHandler(app);

// 11. Global error handler
app.use((err, req, res, _next) => {
console.error(`[ERROR] ${req.id} —`, err.message);

if (err.code === “LIMIT_FILE_SIZE”) {
return fail(res, `File too large. Max size is ${config.maxFileSizeMb} MB.`, 413, CODES.FILE_TOO_LARGE, req);
}
if (err.status) {
return fail(res, err.message, err.status, CODES.BAD_REQUEST, req);
}
return fail(
res,
config.isProd ? “An unexpected error occurred.” : err.message,
500, CODES.SERVER_ERROR, req
);
});

// 12. 404
app.use((req, res) => {
fail(res, `Route not found: ${req.method} ${req.path}`, 404, CODES.NOT_FOUND, req);
});

// ─────────────────────────────────────────────────────────────────────────────
// Start
// ─────────────────────────────────────────────────────────────────────────────
const server = app.listen(config.port, () => {
const pad = (s) => String(s).substring(0, 36).padEnd(36);
console.log(`╔════════════════════════════════════════════════════╗ ║         Stratify AI API  v1.0.0                   ║ ╠════════════════════════════════════════════════════╣ ║  Port      : ${pad(config.port)}  ║ ║  Env       : ${pad(config.env)}  ║ ║  Auth      : ${pad(config.apiKey ? "✅ API key required" : "⚠️  Open (no API_KEY set)")}  ║ ║  AI mode   : ${pad(config.anthropicApiKey ? "✅ Claude AI enabled" : "⚠️  Rule-based only")}  ║ ║  Sentry    : ${pad(config.sentryDsn ? "✅ Error tracking on" : "⚠️  Disabled")}  ║ ║  CORS      : ${pad(config.corsOrigin)}  ║ ║  Max file  : ${pad(config.maxFileSizeMb + " MB")}  ║ ╚════════════════════════════════════════════════════╝`);
});

// ─────────────────────────────────────────────────────────────────────────────
// Graceful shutdown
// ─────────────────────────────────────────────────────────────────────────────
function shutdown(signal) {
console.log(`\n[SHUTDOWN] ${signal} — closing gracefully...`);
server.close((err) => {
if (err) { console.error(”[SHUTDOWN] Error:”, err.message); process.exit(1); }
console.log(”[SHUTDOWN] Done. 👋”);
process.exit(0);
});
setTimeout(() => { console.error(”[SHUTDOWN] Force exit.”); process.exit(1); }, 10_000);
}

process.on(“SIGTERM”,            () => shutdown(“SIGTERM”));
process.on(“SIGINT”,             () => shutdown(“SIGINT”));
process.on(“unhandledRejection”, (r) => console.error(”[UNHANDLED REJECTION]”, r));
process.on(“uncaughtException”,  (e) => { console.error(”[UNCAUGHT EXCEPTION]”, e.message); shutdown(“uncaughtException”); });

module.exports = app;
