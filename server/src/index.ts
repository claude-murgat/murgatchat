import http from "node:http";
import { pathToFileURL, fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import express from "express";
import helmet from "helmet";
import cors from "cors";
import authRouter, { ensureOwner, ensureLowercaseIdentifiers } from "./routes/auth.ts";
import ssoRouter from "./routes/sso.ts";
import usersRouter from "./routes/users.ts";
import channelsRouter, {
  ensureDefaultChannel,
  ensureSalonAdmins,
  ensureSelfDms,
} from "./routes/channels.ts";
import uploadsRouter from "./routes/uploads.ts";
import searchRouter, { ensureSearchIndex } from "./routes/search.ts";
import bugReportsRouter from "./routes/bugReports.ts";
import supportRouter from "./routes/support.ts";
import relaisRouter from "./routes/relais.ts";
import gifsRouter from "./routes/gifs.ts";
import claudeRouter from "./routes/claude.ts";
import pollsRouter from "./routes/polls.ts";
import mcpRouter from "./routes/mcp.ts";
import { setupSocket, dispatchScheduledMessages } from "./socket.ts";
import { prisma } from "./db.ts";
import { sweepOrphanAttachments } from "./sweep.ts";
import { checkDiskSpace } from "./diskAlert.ts";
import { initWebPush } from "./webpush.ts";

const PORT = parseInt(process.env.PORT || "4000", 10);
const CORS_ORIGIN = process.env.CORS_ORIGIN || "*";

// Version advertised to clients for the in-app update prompt. Set CLIENT_VERSION
// to the version you just published (e.g. "0.5.3") so older clients prompt to
// update. Without it we fall back to the server package version, which is lower
// than any shipped client → no prompt (safe default / feature off).
function serverPackageVersion() {
  try {
    const p = join(dirname(fileURLToPath(import.meta.url)), "..", "package.json");
    return JSON.parse(readFileSync(p, "utf8")).version || "0.0.0";
  } catch {
    return "0.0.0";
  }
}
const CLIENT_VERSION = process.env.CLIENT_VERSION || serverPackageVersion();
// Where the desktop "Download" button and release notes point.
const DOWNLOAD_URL =
  process.env.DOWNLOAD_URL || "https://github.com/claude-murgat/murgatchat/releases/latest";

// Build the HTTP + Socket.IO server without listening, so tests can boot it on
// an ephemeral port (or drive the Express app directly via supertest).
export function createServer() {
  // VAPID keys must be ready before any /auth/web-push/* route can serve.
  initWebPush();

  const app = express();
  // Security headers. This is a JSON/file API consumed cross-origin by the web
  // app (and it serves uploaded images embedded there), so:
  //   - CSP is left to nginx on the web origin (the API renders no HTML);
  //   - Cross-Origin-Resource-Policy must allow cross-origin so avatars/uploads
  //     load in the web app served from a different origin.
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: "cross-origin" },
      crossOriginEmbedderPolicy: false,
    })
  );
  app.use(cors({ origin: CORS_ORIGIN }));
  app.use(express.json({ limit: "1mb" }));

  const server = http.createServer(app);
  const io = setupSocket(server, CORS_ORIGIN);

  app.use((req, _res, next) => {
    req.io = io;
    next();
  });

  // Public probe used by the login screen's "Tester" button. Also exposes
  // `needsBootstrap` so a fresh deploy can hint "no admin yet — create one"
  // in the UI without anyone having to find the empty-invitation-code trick.
  app.get("/health", async (_req, res) => {
    let needsBootstrap = false;
    try {
      needsBootstrap = (await prisma.user.count()) === 0;
    } catch {
      // DB unreachable: keep ok:true so the user still sees the server is up
      // (the misleading flag won't be needed if /health itself is failing).
    }
    res.json({ ok: true, needsBootstrap });
  });

  // Public: the client compares its baked version to this and prompts to update
  // (web → refresh, desktop → download installer, mobile → info banner).
  app.get("/version", (_req, res) => {
    res.json({ version: CLIENT_VERSION, downloadUrl: DOWNLOAD_URL });
  });
  // Connexion Keycloak (SSO) : /auth/sso/config, start, callback, exchange…
  app.use("/auth/sso", ssoRouter);
  app.use("/auth", authRouter);
  app.use("/users", usersRouter);
  app.use("/channels", channelsRouter);
  app.use("/polls", pollsRouter);
  app.use("/uploads", uploadsRouter);
  app.use("/search", searchRouter);
  app.use("/bug-reports", bugReportsRouter);
  app.use("/support", supportRouter);
  // Messages privés des petites apps, par le relais de la plateforme de déploiement.
  app.use("/relais", relaisRouter);
  app.use("/gifs", gifsRouter);
  app.use("/claude", claudeRouter);
  // Serveur MCP distant (connecteur Claude, issue #587) : le routeur gère sa
  // propre authentification par jeton (MCP_TOKEN) et son compte propriétaire.
  app.use("/mcp", mcpRouter);

  // Test-only: reset the DB to a virgin state (then recreate the default channel,
  // exactly like startup) so each e2e spec can bootstrap its own admin against the
  // shared stack without contending for the one-time bootstrap. Gated behind
  // E2E_TEST_MODE (set only in docker-compose.e2e.yml) → never exists in prod/dev.
  if (process.env.E2E_TEST_MODE === "1") {
    app.post("/test/reset", async (_req, res) => {
      try {
        const rows = await prisma.$queryRaw<{ tablename: string }[]>`
          SELECT tablename FROM pg_tables
          WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
        const names = rows.map((r) => `"${r.tablename}"`).join(", ");
        if (names) {
          await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${names} RESTART IDENTITY CASCADE`);
        }
        await ensureDefaultChannel();
        res.json({ ok: true });
      } catch (e) {
        // `e` est `unknown` (catch strict) : cast d'accès uniquement, l'expression
        // et son comportement à l'exécution sont strictement inchangés.
        res.status(500).json({ error: String((e as { message?: string })?.message || e) });
      }
    });

    // Test-only : vider le nom d'un salon pour simuler un salon historique sans
    // nom (plus créable depuis que POST /channels refuse un nom vide, #509) et
    // vérifier le nommage obligatoire à son ouverture. Même garde E2E_TEST_MODE.
    app.post("/test/blank-channel-name", async (req, res) => {
      try {
        const id = String((req.body as { channelId?: string })?.channelId || "");
        if (!id) return res.status(400).json({ error: "channelId_required" });
        await prisma.channel.update({ where: { id }, data: { name: "" } });
        res.json({ ok: true });
      } catch (e) {
        res.status(500).json({ error: String((e as { message?: string })?.message || e) });
      }
    });
  }

  return { app, server, io };
}

export function startServer() {
  const { server, io } = createServer();

  setInterval(() => {
    dispatchScheduledMessages(io).catch((e) =>
      console.error("dispatchScheduledMessages error", e)
    );
  }, 10_000);

  // Hourly sweep of orphan blobs + abandoned uploads. First pass is delayed
  // 5 min so we don't wipe in-flight files right after a restart.
  const runSweep = () =>
    sweepOrphanAttachments()
      .then(({ filesDeleted, rowsDeleted }) => {
        if (filesDeleted + rowsDeleted > 0) {
          console.log(`[sweep] cleaned ${filesDeleted} blob(s) + ${rowsDeleted} row(s)`);
        }
      })
      .catch((e) => console.error("[sweep] error:", e.message));
  setTimeout(runSweep, 5 * 60_000);
  setInterval(runSweep, 60 * 60_000);

  // Disque presque plein → avertissement dans support-dev, à la même cadence.
  const runDiskCheck = () =>
    checkDiskSpace(io).catch((e) => console.error("[disk] error:", e.message));
  setTimeout(runDiskCheck, 5 * 60_000);
  setInterval(runDiskCheck, 60 * 60_000);

  server.listen(PORT, () => {
    console.log(`Chat server listening on :${PORT}`);
    ensureDefaultChannel()
      .then((c) => console.log(`Default channel ready: ${c.name} (${c.id})`))
      .catch((e) => console.error("ensureDefaultChannel error", e));
    // Admins du salon : chaque salon qui n'en a pas d'actif (tous, au premier
    // démarrage après la migration 20261029150000 ; en 1.6.2, ceux dont le seul
    // admin est un compte désactivé) en reçoit un — son créateur s'il en est
    // encore membre actif, sinon le plus ancien membre actif. Sans message de
    // service, idempotent ; les clients déjà reconnectés reçoivent channel:members.
    ensureSalonAdmins(io)
      .then((n) => n > 0 && console.log(`Salon admins ready: ${n} salon(s) backfilled`))
      .catch((e) => console.error("ensureSalonAdmins error", e));
    // « Mes notes » d'office pour chaque compte, y compris ceux qui ne l'avaient
    // jamais ouverte. Idempotent.
    ensureSelfDms(io)
      .then((n) => n > 0 && console.log(`Self-DMs ready: ${n} created`))
      .catch((e) => console.error("ensureSelfDms error", e));
    // Backfill `isOwner` for pre-existing deployments: if there's at least
    // one admin but no owner, the oldest admin is promoted.
    ensureOwner()
      .then((o) => o && console.log(`Owner ready: ${o.username} (${o.id})`))
      .catch((e) => console.error("ensureOwner error", e));
    // Lowercase legacy mixed-case usernames + emails so case-insensitive login
    // works for accounts created before this rollout. Collision-safe + no-op once done.
    ensureLowercaseIdentifiers().catch((e) =>
      console.error("ensureLowercaseIdentifiers error", e)
    );
    // Idempotent: creates the GIN expression index on Message.searchableBody
    // if it doesn't already exist. No-op after the first boot post-rollout.
    ensureSearchIndex()
      .then(() => console.log("Search index ready"))
      .catch((e) => console.error("ensureSearchIndex error", e));
  });

  return { server, io };
}

// Only auto-start when run directly (node src/index.js), not when imported.
const invokedDirectly =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  startServer();
}
