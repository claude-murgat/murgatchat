// Connexion Keycloak (OIDC) : configuration, échanges avec Keycloak et réglage
// « connexion par mot de passe ». Les routes sont dans routes/sso.ts.
//
// Modèle « courtier » : le serveur du chat est le SEUL client Keycloak (client
// confidentiel, code d'autorisation + PKCE S256, client_secret_post) et la
// seule adresse de retour enregistrée chez Keycloak est KEYCLOAK_REDIRECT_URI.
// Les clients (web, app de bureau, Android) ne parlent jamais à Keycloak : ils
// reçoivent au bout du compte le JWT habituel du chat (signToken), si bien que
// sockets, pièces jointes (?token=) et push fonctionnent sans changement.
//
// Les adresses de Keycloak sont construites à partir de ses chemins fixes, sans
// lecture du document de découverte : `authorize` sur KEYCLOAK_URL (vue par le
// navigateur), `token`, `certs` et l'API d'admin sur KEYCLOAK_INTERNAL_URL (vue
// par le serveur ; par défaut la même).
import crypto from "node:crypto";
import { createRemoteJWKSet, jwtVerify } from "jose";
import type { JWTPayload } from "jose";
import { prisma } from "./db.ts";

export type SsoClient = "web" | "desktop" | "android";

export interface KeycloakConfig {
  realm: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  /** Émetteur attendu des jetons : KEYCLOAK_URL + "/realms/" + KEYCLOAK_REALM. */
  issuer: string;
  authorizeUrl: string;
  tokenUrl: string;
  certsUrl: string;
  adminUsersUrl: string;
  adminRoles: AdminRoles;
  trustUnverifiedEmail: boolean;
}

/** Rôles Keycloak qui donnent isAdmin : de royaume, ou de client (client → rôles). */
export interface AdminRoles {
  realm: string[];
  client: Array<{ client: string; role: string }>;
}

const KEYCLOAK_TIMEOUT_MS = 10_000;
// Seuls des algorithmes ASYMÉTRIQUES : jamais "none" ni HS* (un HS256 signé
// avec la clé publique serait sinon accepté par une implémentation naïve).
const SIGNING_ALGS = [
  "RS256", "RS384", "RS512",
  "PS256", "PS384", "PS512",
  "ES256", "ES384", "ES512",
  "EdDSA", "Ed25519",
];

const trimSlash = (s: string) => s.replace(/\/+$/, "");
// Une valeur qui commence par « # » est un commentaire mal placé : dans un .env,
// `VAR=   # commentaire` donne à VAR la valeur « # commentaire » (docker compose
// ne retire un commentaire en fin de ligne qu'après une valeur). Aucune de ces
// variables ne commence par « # » : elle compte pour vide.
const env = (name: string) => {
  const value = (process.env[name] || "").trim();
  return value.startsWith("#") ? "" : value;
};

/** Variable booléenne : "1", "true", "yes", "on" (casse indifférente). */
export function envFlag(name: string): boolean {
  return ["1", "true", "yes", "on"].includes(env(name).toLowerCase());
}

/**
 * KEYCLOAK_ADMIN_ROLES : séparés par des espaces ou des virgules ; "x" = rôle
 * de royaume x, "c:r" = rôle r du client c. Vide = "admin-apps <clientId>:admin".
 */
export function parseAdminRoles(raw: string, clientId: string): AdminRoles {
  const spec = raw.trim() || `admin-apps ${clientId}:admin`;
  const roles: AdminRoles = { realm: [], client: [] };
  for (const item of spec.split(/[\s,]+/).filter(Boolean)) {
    // Dernier « : » : un identifiant de client peut en contenir (urn:…).
    const i = item.lastIndexOf(":");
    if (i > 0 && i < item.length - 1) {
      roles.client.push({ client: item.slice(0, i), role: item.slice(i + 1) });
    } else if (i === -1) {
      roles.realm.push(item);
    }
  }
  return roles;
}

// Relue à chaque appel (quelques lectures de process.env) : les tests changent
// la configuration à chaud, et rien ne la met en cache par erreur.
export function ssoConfig(): KeycloakConfig | null {
  const url = trimSlash(env("KEYCLOAK_URL"));
  const realm = env("KEYCLOAK_REALM");
  const clientId = env("KEYCLOAK_CLIENT_ID");
  const clientSecret = process.env.KEYCLOAK_CLIENT_SECRET || "";
  const redirectUri = env("KEYCLOAK_REDIRECT_URI");
  if (!url || !realm || !clientId || !clientSecret || !redirectUri) return null;
  const internal = trimSlash(env("KEYCLOAK_INTERNAL_URL")) || url;
  const realmPath = `/realms/${encodeURIComponent(realm)}`;
  const oidc = `${realmPath}/protocol/openid-connect`;
  return {
    realm,
    clientId,
    clientSecret,
    redirectUri,
    issuer: `${url}/realms/${realm}`,
    authorizeUrl: `${url}${oidc}/auth`,
    tokenUrl: `${internal}${oidc}/token`,
    certsUrl: `${internal}${oidc}/certs`,
    adminUsersUrl: `${internal}/admin${realmPath}/users`,
    adminRoles: parseAdminRoles(env("KEYCLOAK_ADMIN_ROLES"), clientId),
    trustUnverifiedEmail: envFlag("KEYCLOAK_TRUST_UNVERIFIED_EMAIL"),
  };
}

// ── Petits outils cryptographiques ─────────────────────────────────────────

/** 32 octets aléatoires en base64url (identifiants, secrets, PKCE, nonce). */
export const randomToken = () => crypto.randomBytes(32).toString("base64url");

export const sha256Hex = (s: string) => crypto.createHash("sha256").update(s).digest("hex");

/** PKCE S256 : base64url(sha256(verifier)). */
export const pkceChallenge = (verifier: string) =>
  crypto.createHash("sha256").update(verifier).digest("base64url");

/** `value` a-t-elle l'empreinte `expectedHex` ? Comparaison en temps constant. */
export function hashMatches(value: string, expectedHex: string | null | undefined): boolean {
  if (!expectedHex) return false;
  const a = Buffer.from(sha256Hex(value), "hex");
  const b = Buffer.from(expectedHex, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ── Adresse de retour (returnTo) ───────────────────────────────────────────

export const ANDROID_RETURN_TO = "com.charlesmurgat.chat://sso";

/** Origines web permises : celle d'APP_URL + SSO_RETURN_ORIGINS (virgules). */
function webOrigins(): Set<string> {
  const origins = new Set<string>();
  for (const raw of [env("APP_URL"), ...env("SSO_RETURN_ORIGINS").split(",")]) {
    if (!raw.trim()) continue;
    try {
      const { origin } = new URL(raw.trim());
      if (origin && origin !== "null") origins.add(origin);
    } catch {
      // Valeur invalide : ignorée.
    }
  }
  return origins;
}

/**
 * Valide `returnTo` pour ce type de client et renvoie la forme à stocker, ou
 * null. Comparaisons EXACTES sur l'URL analysée, jamais par préfixe :
 *   - web : origine d'APP_URL ou de SSO_RETURN_ORIGINS, chemin libre (requête
 *     et fragment retirés) ;
 *   - desktop : exactement http://127.0.0.1:<port>/sso, 1024 ≤ port ≤ 65535 ;
 *   - android : exactement com.charlesmurgat.chat://sso.
 */
export function normalizeReturnTo(raw: string, client: SsoClient): string | null {
  if (client === "android") return raw === ANDROID_RETURN_TO ? raw : null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.username || u.password) return null;
  if (client === "desktop") {
    const port = Number(u.port);
    if (u.protocol !== "http:" || u.hostname !== "127.0.0.1" || u.pathname !== "/sso") return null;
    if (!Number.isInteger(port) || port < 1024 || port > 65535) return null;
    // Égalité stricte avec la forme canonique : écarte « ? » ou « # » vides,
    // port écrit 05000, hôte 127.1… que l'analyse d'URL normaliserait.
    const canonical = `http://127.0.0.1:${port}/sso`;
    return raw === canonical ? canonical : null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  if (!webOrigins().has(u.origin)) return null;
  return `${u.origin}${u.pathname}`;
}

/** Ajoute `params` à la requête de `returnTo` (une adresse déjà validée). */
export function withQuery(returnTo: string, params: Record<string, string>): string {
  const u = new URL(returnTo);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  return u.href;
}

// ── Échange du code et vérification des jetons ─────────────────────────────

/** Échec attendu, renvoyé tel quel au client dans `sso_error`. */
export class SsoFailure extends Error {
  readonly reason: string;
  constructor(reason: string, detail?: string) {
    super(detail || reason);
    this.reason = reason;
  }
}

export interface KeycloakIdentity {
  sub: string;
  email: string | null;
  emailVerified: boolean;
  preferredUsername: string | null;
  name: string | null;
  givenName: string | null;
  familyName: string | null;
  realmRoles: string[];
  /** Rôles de client, par identifiant de client. */
  clientRoles: Record<string, string[]>;
}

// Un jeu de clés distant par adresse : jose met les clés en cache et les
// recharge quand un `kid` inconnu apparaît (rotation des clés de Keycloak).
const jwksByUrl = new Map<string, ReturnType<typeof createRemoteJWKSet>>();
function jwks(url: string) {
  let set = jwksByUrl.get(url);
  if (!set) {
    set = createRemoteJWKSet(new URL(url), { timeoutDuration: KEYCLOAK_TIMEOUT_MS });
    jwksByUrl.set(url, set);
  }
  return set;
}

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const strings = (v: unknown) =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];

/** Réponse JSON d'un POST de formulaire vers Keycloak (délai de 10 s). */
async function postForm(url: string, form: Record<string, string>) {
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      accept: "application/json",
    },
    body: new URLSearchParams(form),
    signal: AbortSignal.timeout(KEYCLOAK_TIMEOUT_MS),
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: res.status, ok: res.ok, body };
}

/**
 * Échange le code d'autorisation contre les jetons, les vérifie et en tire
 * l'identité. Lève une erreur (jamais de jeton dans son message) si quoi que
 * ce soit cloche.
 */
export async function exchangeCode(
  cfg: KeycloakConfig,
  code: string,
  verifier: string,
  nonce: string
): Promise<KeycloakIdentity> {
  const res = await postForm(cfg.tokenUrl, {
    grant_type: "authorization_code",
    code,
    redirect_uri: cfg.redirectUri,
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    code_verifier: verifier,
  });
  if (!res.ok) {
    throw new Error(`token endpoint ${res.status} ${str(res.body.error) || ""}`.trim());
  }
  const idToken = str(res.body.id_token);
  const accessToken = str(res.body.access_token);
  if (!idToken || !accessToken) throw new Error("token endpoint: missing id_token/access_token");

  const keys = jwks(cfg.certsUrl);
  const { payload: id } = await jwtVerify(idToken, keys, {
    issuer: cfg.issuer,
    audience: cfg.clientId,
    algorithms: SIGNING_ALGS,
    requiredClaims: ["sub", "exp"],
  });
  if (typeof id.nonce !== "string" || id.nonce !== nonce) throw new Error("id_token: bad nonce");
  // Jeton d'accès : signature et émetteur, émis pour NOTRE client (azp) — son
  // `aud` désigne les API visées, pas nous. C'est lui qui porte les rôles.
  const { payload: access } = await jwtVerify(accessToken, keys, {
    issuer: cfg.issuer,
    algorithms: SIGNING_ALGS,
    requiredClaims: ["exp"],
  });
  if (access.azp !== cfg.clientId) throw new Error("access_token: bad azp");
  if (access.sub !== undefined && access.sub !== id.sub) throw new Error("access_token: sub mismatch");
  return identityFrom(id, access);
}

function identityFrom(id: JWTPayload, access: JWTPayload): KeycloakIdentity {
  const realmAccess = access.realm_access as { roles?: unknown } | undefined;
  const resourceAccess = (access.resource_access || {}) as Record<string, { roles?: unknown }>;
  const clientRoles: Record<string, string[]> = {};
  if (resourceAccess && typeof resourceAccess === "object") {
    for (const [client, v] of Object.entries(resourceAccess)) clientRoles[client] = strings(v?.roles);
  }
  return {
    sub: id.sub as string,
    email: str(id.email)?.toLowerCase() ?? null,
    emailVerified: id.email_verified === true,
    preferredUsername: str(id.preferred_username),
    name: str(id.name),
    givenName: str(id.given_name),
    familyName: str(id.family_name),
    realmRoles: strings(realmAccess?.roles),
    clientRoles,
  };
}

/** L'identité porte-t-elle un des rôles de KEYCLOAK_ADMIN_ROLES ? */
export function hasAdminRole(identity: KeycloakIdentity, roles: AdminRoles): boolean {
  if (roles.realm.some((r) => identity.realmRoles.includes(r))) return true;
  return roles.client.some(({ client, role }) => (identity.clientRoles[client] || []).includes(role));
}

// ── Annuaire Keycloak (onglet « Keycloak » du panneau d'admin) ─────────────
//
// Compte de service du client (client_credentials, mêmes identifiants), qui doit
// avoir le rôle realm-management « view-users ». Jeton gardé jusqu'à 30 s avant
// son expiration ; liste gardée 5 min en mémoire (`refresh` la recharge).

export interface KeycloakUser {
  id: string;
  username: string | null;
  email: string | null;
  emailVerified: boolean;
  enabled: boolean;
}

export type KeycloakDirectory =
  | { available: true; users: KeycloakUser[] }
  | { available: false; reason: string };

const DIRECTORY_TTL_MS = 5 * 60_000;
let serviceToken: { key: string; token: string; expiresAt: number } | null = null;
let directoryCache: { key: string; at: number; users: KeycloakUser[] } | null = null;

/** Oublie jeton de service et annuaire en cache (tests). */
export function resetSsoCaches() {
  serviceToken = null;
  directoryCache = null;
}

class DirectoryError extends Error {}

async function serviceAccountToken(cfg: KeycloakConfig, force: boolean): Promise<string> {
  const key = `${cfg.tokenUrl} ${cfg.clientId}`;
  if (!force && serviceToken && serviceToken.key === key && serviceToken.expiresAt > Date.now()) {
    return serviceToken.token;
  }
  serviceToken = null;
  const res = await postForm(cfg.tokenUrl, {
    grant_type: "client_credentials",
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
  });
  const token = str(res.body.access_token);
  if (!res.ok || !token) {
    throw new DirectoryError(
      `Keycloak refuse le compte de service du client « ${cfg.clientId} » (HTTP ${res.status}). ` +
        "Vérifiez que « Service accounts » est activé sur le client et son secret."
    );
  }
  const ttl = typeof res.body.expires_in === "number" ? res.body.expires_in : 60;
  serviceToken = { key, token, expiresAt: Date.now() + (ttl - 30) * 1000 };
  return token;
}

async function fetchUsers(cfg: KeycloakConfig, token: string) {
  const url = new URL(cfg.adminUsersUrl);
  url.searchParams.set("max", "5000");
  url.searchParams.set("briefRepresentation", "true");
  return fetch(url, {
    headers: { authorization: `Bearer ${token}`, accept: "application/json" },
    signal: AbortSignal.timeout(KEYCLOAK_TIMEOUT_MS),
  });
}

export async function keycloakDirectory(refresh = false): Promise<KeycloakDirectory> {
  const cfg = ssoConfig();
  if (!cfg) {
    return { available: false, reason: "La connexion Keycloak n'est pas configurée sur ce serveur." };
  }
  const key = `${cfg.adminUsersUrl} ${cfg.clientId}`;
  if (!refresh && directoryCache?.key === key && Date.now() - directoryCache.at < DIRECTORY_TTL_MS) {
    return { available: true, users: directoryCache.users };
  }
  try {
    let res = await fetchUsers(cfg, await serviceAccountToken(cfg, false));
    // Jeton révoqué ou expiré plus tôt que prévu : un seul nouvel essai.
    if (res.status === 401) res = await fetchUsers(cfg, await serviceAccountToken(cfg, true));
    if (res.status === 403) {
      return {
        available: false,
        reason:
          "Le compte de service du client Keycloak n'a pas le droit de lister les comptes " +
          "(rôle « view-users » de realm-management manquant).",
      };
    }
    if (!res.ok) {
      return { available: false, reason: `L'annuaire Keycloak a répondu HTTP ${res.status}.` };
    }
    const raw = await res.json();
    if (!Array.isArray(raw)) {
      return { available: false, reason: "Réponse inattendue de l'annuaire Keycloak." };
    }
    const users: KeycloakUser[] = raw
      .filter((u) => u && typeof u.id === "string")
      .map((u) => ({
        id: u.id,
        username: str(u.username),
        email: str(u.email)?.toLowerCase() ?? null,
        emailVerified: u.emailVerified === true,
        enabled: u.enabled !== false,
      }));
    directoryCache = { key, at: Date.now(), users };
    return { available: true, users };
  } catch (e) {
    if (e instanceof DirectoryError) return { available: false, reason: e.message };
    console.warn("[sso] directory unavailable:", e instanceof Error ? e.message : e);
    return { available: false, reason: "Keycloak est injoignable depuis le serveur du chat." };
  }
}

// ── Réglage « connexion par mot de passe » ─────────────────────────────────

const PASSWORD_LOGIN_KEY = "passwordLogin";

/**
 * Connexion par mot de passe permise ? Valeur EFFECTIVE : toujours oui sans
 * Keycloak configuré (rien ne change alors, premier compte compris) ou avec
 * PASSWORD_LOGIN_FORCE=1 (secours, ex. panne de Keycloak) ; sinon le réglage
 * du panneau d'admin, oui par défaut.
 */
export async function passwordLoginEnabled(): Promise<boolean> {
  if (!ssoConfig() || envFlag("PASSWORD_LOGIN_FORCE")) return true;
  const row = await prisma.appSetting.findUnique({ where: { key: PASSWORD_LOGIN_KEY } });
  return row?.value !== false;
}

export async function setPasswordLogin(value: boolean) {
  await prisma.appSetting.upsert({
    where: { key: PASSWORD_LOGIN_KEY },
    update: { value },
    create: { key: PASSWORD_LOGIN_KEY, value },
  });
}
