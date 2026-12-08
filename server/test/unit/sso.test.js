import { describe, it, expect, afterEach } from "vitest";
import {
  envFlag,
  hashMatches,
  normalizeReturnTo,
  parseAdminRoles,
  sha256Hex,
  ssoConfig,
  withQuery,
} from "../../src/sso.ts";
import { baseUsername } from "../../src/routes/sso.ts";

describe("parseAdminRoles", () => {
  it("defaults to the realm role admin-apps and the client role <clientId>:admin", () => {
    expect(parseAdminRoles("", "murgatchat")).toEqual({
      realm: ["admin-apps"],
      client: [{ client: "murgatchat", role: "admin" }],
    });
  });

  it("splits on spaces and commas; c:r is a client role", () => {
    expect(parseAdminRoles(" a, b  other:boss,urn:x:admin ", "c")).toEqual({
      realm: ["a", "b"],
      client: [
        { client: "other", role: "boss" },
        { client: "urn:x", role: "admin" },
      ],
    });
  });
});

describe("ssoConfig", () => {
  const NAMES = [
    "KEYCLOAK_URL",
    "KEYCLOAK_INTERNAL_URL",
    "KEYCLOAK_REALM",
    "KEYCLOAK_CLIENT_ID",
    "KEYCLOAK_CLIENT_SECRET",
    "KEYCLOAK_REDIRECT_URI",
    "KEYCLOAK_ADMIN_ROLES",
    "PASSWORD_LOGIN_FORCE",
  ];
  afterEach(() => {
    for (const k of NAMES) delete process.env[k];
  });

  it("treats a value starting with # as empty (comment after an empty value in .env)", () => {
    // `KEYCLOAK_INTERNAL_URL=   # commentaire` dans un .env : docker compose
    // donne « # commentaire » pour valeur.
    Object.assign(process.env, {
      KEYCLOAK_URL: "https://auth.example.test",
      KEYCLOAK_INTERNAL_URL: "# Keycloak vu par le serveur s'il diffère de KEYCLOAK_URL",
      KEYCLOAK_REALM: "charlesmurgat",
      KEYCLOAK_CLIENT_ID: "murgatchat",
      KEYCLOAK_CLIENT_SECRET: "s",
      KEYCLOAK_REDIRECT_URI: "https://api.example.test/auth/sso/callback",
      KEYCLOAK_ADMIN_ROLES: "# vide = « admin-apps murgatchat:admin »",
      PASSWORD_LOGIN_FORCE: "# 1 = mot de passe toujours permis",
    });
    const cfg = ssoConfig();
    expect(cfg.tokenUrl).toBe(
      "https://auth.example.test/realms/charlesmurgat/protocol/openid-connect/token"
    );
    expect(cfg.adminUsersUrl).toBe("https://auth.example.test/admin/realms/charlesmurgat/users");
    expect(cfg.adminRoles).toEqual(parseAdminRoles("", "murgatchat"));
    expect(envFlag("PASSWORD_LOGIN_FORCE")).toBe(false);
    process.env.KEYCLOAK_URL = "# à remplir";
    expect(ssoConfig()).toBeNull();
  });
});

describe("normalizeReturnTo", () => {
  afterEach(() => {
    delete process.env.SSO_RETURN_ORIGINS;
  });

  it("keeps the web origin + path only", () => {
    expect(normalizeReturnTo("http://localhost:5173/a/b?c=1#d", "web")).toBe(
      "http://localhost:5173/a/b"
    );
    expect(normalizeReturnTo("https://chat.example.test/", "web")).toBeNull();
    process.env.SSO_RETURN_ORIGINS = "https://chat.example.test/ignored-path, not a url";
    expect(normalizeReturnTo("https://chat.example.test/", "web")).toBe(
      "https://chat.example.test/"
    );
  });

  it("accepts only the canonical desktop loopback and the Android scheme", () => {
    expect(normalizeReturnTo("http://127.0.0.1:4242/sso", "desktop")).toBe(
      "http://127.0.0.1:4242/sso"
    );
    expect(normalizeReturnTo("http://127.0.0.1:04242/sso", "desktop")).toBeNull();
    expect(normalizeReturnTo("http://127.0.0.1:4242/sso#", "desktop")).toBeNull();
    expect(normalizeReturnTo("com.charlesmurgat.chat://sso", "android")).toBe(
      "com.charlesmurgat.chat://sso"
    );
    expect(normalizeReturnTo("COM.charlesmurgat.chat://sso", "android")).toBeNull();
  });
});

describe("baseUsername", () => {
  it("normalizes preferred_username (local part of an email, accents, 30 chars)", () => {
    expect(baseUsername({ preferredUsername: "Jean.Dupont@x.test", email: null })).toBe("jean.dupont");
    expect(baseUsername({ preferredUsername: "Hélène Côté", email: null })).toBe("helene-cote");
    expect(baseUsername({ preferredUsername: "a@b@c", email: null })).toBe("a-b-c");
    expect(baseUsername({ preferredUsername: "z".repeat(31), email: null })).toBe("z".repeat(30));
    expect(baseUsername({ preferredUsername: "Q", email: "qa.team@x.test" })).toBe("qa.team");
    expect(baseUsername({ preferredUsername: null, email: null })).toBe("utilisateur");
  });
});

describe("helpers", () => {
  it("withQuery merges into the return address, custom schemes included", () => {
    expect(withQuery("http://localhost:5173/app", { sso_login: "a", sso_code: "b" })).toBe(
      "http://localhost:5173/app?sso_login=a&sso_code=b"
    );
    expect(withQuery("com.charlesmurgat.chat://sso", { sso_login: "a", sso_error: "cancelled" })).toBe(
      "com.charlesmurgat.chat://sso?sso_login=a&sso_error=cancelled"
    );
  });

  it("hashMatches compares sha256 hashes", () => {
    expect(hashMatches("secret", sha256Hex("secret"))).toBe(true);
    expect(hashMatches("other", sha256Hex("secret"))).toBe(false);
    expect(hashMatches("secret", null)).toBe(false);
    expect(hashMatches("secret", "abc")).toBe(false);
  });
});
