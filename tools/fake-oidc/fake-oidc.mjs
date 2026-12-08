#!/usr/bin/env node
// Faux Keycloak (fournisseur OpenID Connect) pour les tests du chat : tests du
// serveur (démarré dans le processus) et e2e (service oidc-e2e, en ligne de
// commande). AUCUNE dépendance : node:http et node:crypto seulement.
//
// Imite le strict nécessaire de Keycloak, aux mêmes chemins :
//   GET  /realms/<realm>/protocol/openid-connect/auth   page de connexion
//        (un bouton par compte de test, data-testid="fake-oidc-user-<username>",
//        et « Annuler » qui revient avec error=access_denied ; login_hint=<username>
//        choisit le compte sans page) ;
//   POST /realms/<realm>/protocol/openid-connect/token  authorization_code (PKCE
//        S256 obligatoire) et client_credentials ; client_secret_post ou basic ;
//   GET  /realms/<realm>/protocol/openid-connect/certs  JWKS (une clé RS256) ;
//   GET  /realms/<realm>/.well-known/openid-configuration ;
//   GET  /admin/realms/<realm>/users  annuaire (jeton client_credentials) ;
//   GET  /health.
// Pilotage des tests (sur ce faux seulement) :
//   POST /__fake/users            remplace les comptes (tableau JSON, ou { users }) ;
//   POST /__fake/admin-forbidden  { forbidden: boolean } : l'annuaire répond 403.
//
// Compte de test : { sub, username, email, emailVerified, enabled, firstName,
// lastName, realmRoles: string[], clientRoles: { <clientId>: string[] } } —
// `clientRoles` donné comme simple tableau = rôles du client configuré.
//
// Usage en ligne de commande (variables d'environnement) :
//   PORT=9001 ISSUER_BASE=http://localhost:9001 REALM=charlesmurgat \
//   CLIENT_ID=murgatchat CLIENT_SECRET=… USERS_JSON='[…]' node fake-oidc.mjs
import http from "node:http";
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";

const CODE_TTL_MS = 60_000;
const TOKEN_TTL_S = 300;

const b64url = (data) => Buffer.from(data).toString("base64url");

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function normalizeUser(u, clientId) {
  const clientRoles = Array.isArray(u.clientRoles)
    ? { [clientId]: u.clientRoles }
    : { ...(u.clientRoles || {}) };
  return {
    sub: String(u.sub || crypto.randomUUID()),
    username: String(u.username || u.sub || "user"),
    email: u.email ?? null,
    emailVerified: u.emailVerified !== false,
    enabled: u.enabled !== false,
    firstName: u.firstName ?? null,
    lastName: u.lastName ?? null,
    realmRoles: Array.isArray(u.realmRoles) ? u.realmRoles : [],
    clientRoles,
  };
}

/**
 * Démarre le faux fournisseur. `issuerBase` = adresse vue par le navigateur
 * (défaut : http://<host>:<port> une fois à l'écoute). `host` null = toutes les
 * interfaces, IPv4 et IPv6 (comme `server.listen(port)`).
 * @returns {Promise<{ url: string, issuer: string, port: number, close: () => Promise<void>,
 *   setUsers: (users: object[]) => void, setAdminForbidden: (forbidden: boolean) => void,
 *   setTamper: (tamper: object | null) => void, revokeServiceTokens: () => void,
 *   stats: { tokenRequests: number, clientCredentials: number, adminRequests: number } }>}
 */
export async function startFakeOidc({
  port = 0,
  host = "127.0.0.1",
  issuerBase,
  realm = "test",
  clientId = "murgatchat",
  clientSecret = "fake-secret",
  users = [],
} = {}) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  // Seconde clé, jamais publiée : sert à fabriquer une signature invalide.
  const { privateKey: rogueKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const kid = crypto.randomBytes(8).toString("hex");
  const jwk = { ...publicKey.export({ format: "jwk" }), kid, alg: "RS256", use: "sig" };

  let accounts = users.map((u) => normalizeUser(u, clientId));
  let adminForbidden = false;
  // Altérations des jetons émis, pour les tests de rejet : { idToken: {…claims},
  // accessToken: {…claims}, badSignature: true }.
  let tamper = null;
  const codes = new Map(); // code → { redirectUri, challenge, nonce, sub, expires }
  const serviceTokens = new Map(); // jeton → expiration (ms)
  const stats = { tokenRequests: 0, clientCredentials: 0, adminRequests: 0 };

  let issuer = "";
  const realmPath = `/realms/${realm}`;
  const oidcPath = `${realmPath}/protocol/openid-connect`;

  function sign(payload, key = privateKey) {
    const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT", kid }));
    const body = b64url(JSON.stringify(payload));
    const sig = crypto.sign("sha256", Buffer.from(`${header}.${body}`), key).toString("base64url");
    return `${header}.${body}.${sig}`;
  }

  function tokensFor(account, nonce) {
    const now = Math.floor(Date.now() / 1000);
    const name = [account.firstName, account.lastName].filter(Boolean).join(" ");
    const idClaims = {
      iss: issuer,
      aud: clientId,
      azp: clientId,
      sub: account.sub,
      typ: "ID",
      nonce,
      iat: now,
      auth_time: now,
      exp: now + TOKEN_TTL_S,
      preferred_username: account.username,
      email_verified: account.emailVerified,
      ...(account.email ? { email: account.email } : {}),
      ...(name ? { name } : {}),
      ...(account.firstName ? { given_name: account.firstName } : {}),
      ...(account.lastName ? { family_name: account.lastName } : {}),
      ...(tamper?.idToken || {}),
    };
    const resourceAccess = {};
    for (const [client, roles] of Object.entries(account.clientRoles)) {
      resourceAccess[client] = { roles };
    }
    const accessClaims = {
      iss: issuer,
      aud: "account",
      azp: clientId,
      sub: account.sub,
      typ: "Bearer",
      iat: now,
      exp: now + TOKEN_TTL_S,
      scope: "openid profile email",
      realm_access: { roles: account.realmRoles },
      resource_access: resourceAccess,
      ...(tamper?.accessToken || {}),
    };
    const key = tamper?.badSignature ? rogueKey : privateKey;
    return {
      access_token: sign(accessClaims, key),
      id_token: sign(idClaims, key),
      token_type: "Bearer",
      expires_in: TOKEN_TTL_S,
      scope: "openid profile email",
    };
  }

  function send(res, status, body, headers = {}) {
    const isJson = typeof body !== "string";
    res.writeHead(status, {
      "content-type": isJson ? "application/json" : "text/html; charset=utf-8",
      "cache-control": "no-store",
      ...headers,
    });
    res.end(isJson ? JSON.stringify(body) : body);
  }

  function redirect(res, target, params) {
    const u = new URL(target);
    for (const [k, v] of Object.entries(params)) if (v !== undefined) u.searchParams.set(k, v);
    res.writeHead(302, { location: u.href, "cache-control": "no-store" });
    res.end();
  }

  async function readBody(req) {
    const chunks = [];
    let size = 0;
    for await (const c of req) {
      size += c.length;
      if (size > 1_000_000) throw new Error("body too large");
      chunks.push(c);
    }
    return Buffer.concat(chunks).toString("utf8");
  }

  function clientAuth(req, form) {
    const header = req.headers.authorization || "";
    if (header.startsWith("Basic ")) {
      const raw = Buffer.from(header.slice(6), "base64").toString("utf8");
      const i = raw.indexOf(":");
      const id = decodeURIComponent(raw.slice(0, i));
      const secret = decodeURIComponent(raw.slice(i + 1));
      return id === clientId && secret === clientSecret;
    }
    return form.get("client_id") === clientId && form.get("client_secret") === clientSecret;
  }

  function loginPage(query, message) {
    const hidden = [...query.entries()]
      .filter(([k]) => k !== "login_hint" && k !== "cancel")
      .map(([k, v]) => `<input type="hidden" name="${escapeHtml(k)}" value="${escapeHtml(v)}">`)
      .join("");
    const buttons = accounts
      .map(
        (a) =>
          `<button type="submit" name="login_hint" value="${escapeHtml(a.username)}" ` +
          `data-testid="fake-oidc-user-${escapeHtml(a.username)}">` +
          `${escapeHtml(a.username)}${a.email ? ` — ${escapeHtml(a.email)}` : ""}</button>`
      )
      .join("");
    return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Faux Keycloak</title>
<style>body{font-family:system-ui,sans-serif;max-width:480px;margin:40px auto;padding:0 16px}
button{display:block;width:100%;margin:6px 0;padding:10px;font-size:1rem;cursor:pointer}</style></head>
<body><h1>Faux Keycloak — ${escapeHtml(realm)}</h1>
${message ? `<p role="alert">${escapeHtml(message)}</p>` : ""}
<form method="get" action="${escapeHtml(`${oidcPath}/auth`)}">${hidden}${buttons}
<button type="submit" name="cancel" value="1" data-testid="fake-oidc-cancel">Annuler</button></form>
</body></html>`;
  }

  function handleAuthorize(req, res, url) {
    const q = url.searchParams;
    const redirectUri = q.get("redirect_uri");
    if (q.get("client_id") !== clientId) return send(res, 400, "client_id inconnu");
    if (!redirectUri) return send(res, 400, "redirect_uri manquant");
    if (q.get("response_type") !== "code") return send(res, 400, "response_type non pris en charge");
    if (q.get("code_challenge_method") !== "S256" || !q.get("code_challenge")) {
      return send(res, 400, "PKCE S256 obligatoire");
    }
    const state = q.get("state") || undefined;
    if (q.get("cancel")) {
      return redirect(res, redirectUri, { error: "access_denied", state, iss: issuer });
    }
    const hint = q.get("login_hint");
    const account = hint ? accounts.find((a) => a.username === hint) : null;
    if (!account) return send(res, 200, loginPage(q, hint ? `Compte inconnu : ${hint}` : ""));
    if (!account.enabled) return send(res, 200, loginPage(q, "Ce compte est désactivé."));
    const code = crypto.randomBytes(24).toString("base64url");
    codes.set(code, {
      redirectUri,
      challenge: q.get("code_challenge"),
      nonce: q.get("nonce") || undefined,
      sub: account.sub,
      expires: Date.now() + CODE_TTL_MS,
    });
    return redirect(res, redirectUri, { code, state, session_state: crypto.randomUUID(), iss: issuer });
  }

  async function handleToken(req, res) {
    stats.tokenRequests += 1;
    const form = new URLSearchParams(await readBody(req));
    if (!clientAuth(req, form)) return send(res, 401, { error: "invalid_client" });
    const grant = form.get("grant_type");
    if (grant === "client_credentials") {
      stats.clientCredentials += 1;
      const now = Math.floor(Date.now() / 1000);
      const token = sign({
        iss: issuer,
        azp: clientId,
        sub: `service-account-${clientId}`,
        typ: "Bearer",
        iat: now,
        exp: now + TOKEN_TTL_S,
      });
      serviceTokens.set(token, Date.now() + TOKEN_TTL_S * 1000);
      return send(res, 200, { access_token: token, token_type: "Bearer", expires_in: TOKEN_TTL_S });
    }
    if (grant !== "authorization_code") return send(res, 400, { error: "unsupported_grant_type" });
    const entry = codes.get(form.get("code") || "");
    codes.delete(form.get("code") || ""); // usage unique, même en cas d'échec
    if (!entry || entry.expires < Date.now()) {
      return send(res, 400, { error: "invalid_grant", error_description: "Code not valid" });
    }
    if (form.get("redirect_uri") !== entry.redirectUri) {
      return send(res, 400, { error: "invalid_grant", error_description: "Incorrect redirect_uri" });
    }
    const verifier = form.get("code_verifier") || "";
    const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
    if (!verifier || challenge !== entry.challenge) {
      return send(res, 400, { error: "invalid_grant", error_description: "PKCE verification failed" });
    }
    const account = accounts.find((a) => a.sub === entry.sub);
    if (!account) return send(res, 400, { error: "invalid_grant", error_description: "User not found" });
    return send(res, 200, tokensFor(account, entry.nonce));
  }

  function handleAdminUsers(req, res, url) {
    stats.adminRequests += 1;
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    const exp = serviceTokens.get(token);
    if (!exp || exp < Date.now()) return send(res, 401, { error: "HTTP 401 Unauthorized" });
    if (adminForbidden) return send(res, 403, { error: "HTTP 403 Forbidden" });
    const q = url.searchParams;
    const max = Math.max(0, parseInt(q.get("max") || "100", 10) || 100);
    const first = Math.max(0, parseInt(q.get("first") || "0", 10) || 0);
    const email = (q.get("email") || "").toLowerCase();
    const exact = q.get("exact") === "true";
    const brief = q.get("briefRepresentation") === "true";
    const list = accounts
      .filter((a) => {
        if (!email) return true;
        const e = (a.email || "").toLowerCase();
        return exact ? e === email : e.includes(email);
      })
      .slice(first, first + max)
      .map((a) => ({
        id: a.sub,
        username: a.username,
        firstName: a.firstName ?? undefined,
        lastName: a.lastName ?? undefined,
        email: a.email ?? undefined,
        emailVerified: a.emailVerified,
        enabled: a.enabled,
        createdTimestamp: 0,
        ...(brief ? {} : { attributes: {}, requiredActions: [] }),
      }));
    return send(res, 200, list);
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || "/", "http://fake");
      const path = url.pathname;
      if (req.method === "GET" && path === "/health") return send(res, 200, { ok: true });
      if (req.method === "GET" && path === `${realmPath}/.well-known/openid-configuration`) {
        return send(res, 200, {
          issuer,
          authorization_endpoint: `${issuer}/protocol/openid-connect/auth`,
          token_endpoint: `${issuer}/protocol/openid-connect/token`,
          jwks_uri: `${issuer}/protocol/openid-connect/certs`,
          response_types_supported: ["code"],
          grant_types_supported: ["authorization_code", "client_credentials"],
          code_challenge_methods_supported: ["S256"],
          id_token_signing_alg_values_supported: ["RS256"],
          token_endpoint_auth_methods_supported: ["client_secret_post", "client_secret_basic"],
        });
      }
      if (req.method === "GET" && path === `${oidcPath}/auth`) return handleAuthorize(req, res, url);
      if (req.method === "POST" && path === `${oidcPath}/token`) return await handleToken(req, res);
      if (req.method === "GET" && path === `${oidcPath}/certs`) return send(res, 200, { keys: [jwk] });
      if (req.method === "GET" && path === `/admin${realmPath}/users`) {
        return handleAdminUsers(req, res, url);
      }
      if (req.method === "POST" && path === "/__fake/users") {
        const body = JSON.parse((await readBody(req)) || "[]");
        api.setUsers(Array.isArray(body) ? body : body.users || []);
        return send(res, 200, { ok: true, users: accounts.length });
      }
      if (req.method === "POST" && path === "/__fake/admin-forbidden") {
        const body = JSON.parse((await readBody(req)) || "{}");
        api.setAdminForbidden(!!body.forbidden);
        return send(res, 200, { ok: true, forbidden: adminForbidden });
      }
      return send(res, 404, { error: "not_found" });
    } catch (e) {
      return send(res, 500, { error: String(e?.message || e) });
    }
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    if (host) server.listen(port, host, resolve);
    else server.listen(port, resolve);
  });
  const actualPort = server.address().port;
  const shownHost = !host || host === "0.0.0.0" || host === "::" ? "localhost" : host;
  const url = (issuerBase || `http://${shownHost}:${actualPort}`).replace(/\/+$/, "");
  issuer = `${url}${realmPath}`;

  const api = {
    url,
    issuer,
    port: actualPort,
    stats,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
    setUsers(list) {
      accounts = (list || []).map((u) => normalizeUser(u, clientId));
    },
    setAdminForbidden(forbidden) {
      adminForbidden = !!forbidden;
    },
    setTamper(value) {
      tamper = value || null;
    },
    revokeServiceTokens() {
      serviceTokens.clear();
    },
  };
  return api;
}

// Lancé directement (service oidc-e2e) : configuration par l'environnement.
const invokedDirectly =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  const port = parseInt(process.env.PORT || "9001", 10);
  const fake = await startFakeOidc({
    port,
    host: process.env.HOST || null,
    issuerBase: process.env.ISSUER_BASE || `http://localhost:${port}`,
    realm: process.env.REALM || "test",
    clientId: process.env.CLIENT_ID || "murgatchat",
    clientSecret: process.env.CLIENT_SECRET || "fake-secret",
    users: JSON.parse(process.env.USERS_JSON || "[]"),
  });
  console.log(`[fake-oidc] ${fake.issuer} (écoute sur le port ${fake.port})`);
  const stop = () => fake.close().then(() => process.exit(0));
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}
