import { useEffect, useState } from "react";
import { api } from "../api.ts";
import type { KeycloakStatus, SsoConfig, SsoDirectory, SsoDirectoryUser } from "../types.ts";

// Onglet « Keycloak » du panneau d'administration (connexion Keycloak active) :
// chaque compte du chat face à l'annuaire Keycloak, pour repérer ceux qui n'y
// ont pas encore de compte (export CSV pour l'informatique) avant de couper la
// connexion par mot de passe — l'interrupteur est ici aussi.

const SECTION_TITLE = "text-[11px] font-semibold uppercase tracking-wide text-slate-400";

const STATUS_LABEL: Record<KeycloakStatus, string> = {
  linked: "Relié",
  found: "Dans Keycloak, pas encore relié",
  unverified: "E-mail non vérifié",
  disabled: "Désactivé dans Keycloak",
  missing: "Absent de Keycloak",
  unknown: "Inconnu",
};

const STATUS_TONE: Record<KeycloakStatus, string> = {
  linked: "text-green-800 bg-green-100",
  found: "text-blue-800 bg-blue-100",
  unverified: "text-amber-800 bg-amber-100",
  disabled: "text-slate-700 bg-slate-200",
  missing: "text-red-800 bg-red-100",
  unknown: "text-slate-600 bg-slate-100",
};

// Les cas à traiter d'abord.
const STATUS_ORDER: KeycloakStatus[] = ["missing", "unverified", "disabled", "found", "linked", "unknown"];

const METHOD_LABEL: Record<string, string> = { password: "mot de passe", keycloak: "Keycloak" };

function lastLogin(u: SsoDirectoryUser) {
  if (!u.lastLoginAt) return "";
  return new Date(u.lastLoginAt).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
}

// Cellule CSV (séparateur « ; », pour Excel en français). Une valeur qui
// commencerait par = + - @ serait prise pour une formule : préfixée d'une apostrophe.
function csvCell(value: string) {
  const v = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[";\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

// Compte du chat actif (un compte désactivé dans le chat ne se connecte plus,
// de toute façon : ni à créer chez Keycloak, ni à compter parmi ceux qui
// perdront l'accès).
const isActive = (u: SsoDirectoryUser) => u.status !== "disabled";

// Ce qui empêchera un compte ACTIF de se connecter une fois le mot de passe
// coupé : pas de compte Keycloak, adresse non vérifiée (connexion refusée),
// compte Keycloak désactivé.
const LOCKOUT: KeycloakStatus[] = ["missing", "unverified", "disabled"];

// Les comptes actifs « Absent de Keycloak », à créer par l'informatique (les
// comptes désactivés dans le chat n'y figurent pas : personne à recréer). BOM
// UTF-8 : sans lui, Excel lit les accents de travers.
function exportMissing(users: SsoDirectoryUser[]) {
  const header = ["nom", "e-mail", "identifiant", "dernière connexion", "méthode"];
  const rows = users
    .filter((u) => u.keycloak === "missing" && isActive(u))
    .map((u) => [
      u.displayName,
      u.email,
      u.username,
      lastLogin(u),
      u.lastLoginMethod ? METHOD_LABEL[u.lastLoginMethod] : "",
    ]);
  const csv = [header, ...rows].map((r) => r.map(csvCell).join(";")).join("\r\n") + "\r\n";
  const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `chat-absents-keycloak-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface KeycloakPanelProps {
  sso: SsoConfig;
  onSsoChange: (config: SsoConfig) => void;
}

export default function KeycloakPanel({ sso, onSsoChange }: KeycloakPanelProps) {
  const [dir, setDir] = useState<SsoDirectory | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [todoOnly, setTodoOnly] = useState(false);
  const [confirmOff, setConfirmOff] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  async function load(refresh: boolean) {
    setLoading(true);
    setError(null);
    try {
      setDir(await api.ssoDirectory(refresh));
    } catch (e) {
      setError((e instanceof Error && e.message) || "Erreur de chargement");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    api.ssoDirectory().then(
      (d) => {
        if (cancelled) return;
        setDir(d);
        setLoading(false);
      },
      (e: Error) => {
        if (cancelled) return;
        setError(e.message || "Erreur de chargement");
        setLoading(false);
      }
    );
    return () => {
      cancelled = true;
    };
  }, []);

  async function savePasswordLogin(passwordLogin: boolean) {
    setSaving(true);
    setNotice(null);
    setError(null);
    try {
      const res = await api.setPasswordLogin(passwordLogin);
      onSsoChange({ ...sso, passwordLogin: res.passwordLogin });
      // Coupée mais toujours permise : secours PASSWORD_LOGIN_FORCE côté serveur.
      if (!passwordLogin && res.passwordLogin) {
        setNotice(
          "Le serveur force la connexion par mot de passe (PASSWORD_LOGIN_FORCE) : elle reste permise tant que cette variable est posée."
        );
      }
    } catch (e) {
      setError((e instanceof Error && e.message) || "Erreur");
    } finally {
      setSaving(false);
      setConfirmOff(false);
    }
  }

  const users = dir?.users ?? [];
  const counts = new Map<KeycloakStatus, number>();
  for (const u of users) counts.set(u.keycloak, (counts.get(u.keycloak) ?? 0) + 1);
  const todo = users.filter((u) => u.keycloak !== "linked");
  const shown = (todoOnly ? todo : users)
    .slice()
    .sort((a, b) => STATUS_ORDER.indexOf(a.keycloak) - STATUS_ORDER.indexOf(b.keycloak));
  // Avant de couper le mot de passe : qui, parmi les comptes actifs, ne pourra
  // plus se connecter, par raison.
  const lockout = new Map<KeycloakStatus, number>();
  for (const u of users) {
    if (isActive(u) && LOCKOUT.includes(u.keycloak)) {
      lockout.set(u.keycloak, (lockout.get(u.keycloak) ?? 0) + 1);
    }
  }
  const missingActive = lockout.get("missing") ?? 0;
  // Annuaire pas chargé ou indisponible : impossible de dire qui perdra l'accès.
  const directoryUnknown = !dir || !dir.available;

  return (
    <div className="flex-1 overflow-y-auto p-4 space-y-5 min-w-0">
      <section className="flex items-center gap-3">
        <div className="flex-1 min-w-0">
          <div className="text-sm font-medium">
            Connexion par mot de passe : {sso.passwordLogin ? "activée" : "désactivée"}
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            {sso.passwordLogin
              ? "Chacun peut encore se connecter avec son mot de passe ou avec Keycloak."
              : "Seul le bouton « Se connecter avec Keycloak » permet de se connecter."}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={sso.passwordLogin}
          aria-label="Connexion par mot de passe"
          disabled={saving}
          onClick={() => (sso.passwordLogin ? setConfirmOff(true) : savePasswordLogin(true))}
          className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50 ${
            sso.passwordLogin ? "bg-aubergine-600" : "bg-slate-300"
          }`}
        >
          <span
            className={`absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition-transform ${
              sso.passwordLogin ? "translate-x-5" : ""
            }`}
          />
        </button>
      </section>
      {notice && <div className="text-sm text-amber-800">{notice}</div>}

      <section>
        <div className="flex items-center gap-2 flex-wrap">
          <h3 className={`${SECTION_TITLE} flex-1`}>Comptes du chat dans Keycloak</h3>
          <button
            onClick={() => load(true)}
            disabled={loading}
            className="text-xs px-2 py-1 rounded border border-slate-300 text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            Actualiser
          </button>
          <button
            onClick={() => exportMissing(users)}
            disabled={!missingActive}
            className="text-xs px-2 py-1 rounded border border-slate-300 text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            Exporter les absents (CSV)
          </button>
        </div>

        {dir && !dir.available && (
          <div className="mt-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            <div className="font-semibold">Annuaire Keycloak indisponible</div>
            <div className="opacity-90 mt-0.5">{dir.reason || "Raison inconnue."}</div>
          </div>
        )}
        {error && <div className="mt-2 text-sm text-red-600">{error}</div>}

        {dir && (
          <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Comptes par statut">
            {STATUS_ORDER.filter((s) => counts.get(s)).map((s) => (
              <li
                key={s}
                className={`text-xs font-medium rounded-sm px-2 py-0.5 ${STATUS_TONE[s]}`}
              >
                {STATUS_LABEL[s]} : {counts.get(s)}
              </li>
            ))}
          </ul>
        )}

        <div className="mt-3 flex gap-1 text-xs" role="group" aria-label="Filtre">
          <button
            onClick={() => setTodoOnly(false)}
            aria-pressed={!todoOnly}
            className={`px-2 py-1 rounded border ${
              !todoOnly ? "border-aubergine-600 text-aubergine-800 font-semibold" : "border-slate-300 text-slate-600"
            }`}
          >
            Tous ({users.length})
          </button>
          <button
            onClick={() => setTodoOnly(true)}
            aria-pressed={todoOnly}
            className={`px-2 py-1 rounded border ${
              todoOnly ? "border-aubergine-600 text-aubergine-800 font-semibold" : "border-slate-300 text-slate-600"
            }`}
          >
            À traiter ({todo.length})
          </button>
        </div>

        {loading && !dir && <div className="mt-3 text-sm text-slate-500">Chargement…</div>}
        {dir && shown.length === 0 && (
          <div className="mt-3 text-sm text-slate-500">
            {todoOnly ? "Rien à traiter : tous les comptes sont reliés." : "Aucun compte."}
          </div>
        )}
        {shown.length > 0 && (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-slate-500 border-b border-slate-200">
                  <th className="py-1.5 pr-3 font-medium">Nom</th>
                  <th className="py-1.5 pr-3 font-medium">E-mail</th>
                  <th className="py-1.5 pr-3 font-medium">Statut</th>
                  <th className="py-1.5 font-medium">Dernière connexion</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {shown.map((u) => (
                  <tr key={u.id} className={u.status === "disabled" ? "text-slate-400" : ""}>
                    <td className="py-1.5 pr-3">
                      <div className="font-medium">{u.displayName}</div>
                      <div className="text-xs text-slate-500">@{u.username}</div>
                    </td>
                    <td className="py-1.5 pr-3 break-all">{u.email}</td>
                    <td className="py-1.5 pr-3">
                      <span
                        className={`text-[11px] font-semibold rounded-sm px-1.5 py-0.5 whitespace-nowrap ${STATUS_TONE[u.keycloak]}`}
                      >
                        {STATUS_LABEL[u.keycloak]}
                      </span>
                    </td>
                    <td className="py-1.5 text-xs text-slate-600 whitespace-nowrap">
                      {u.lastLoginAt ? (
                        <>
                          {lastLogin(u)}
                          {u.lastLoginMethod && (
                            <div className="text-slate-400">{METHOD_LABEL[u.lastLoginMethod]}</div>
                          )}
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {confirmOff && (
        <div
          className="fixed inset-0 bg-black/50 grid place-items-stretch sm:place-items-center z-60 p-0 sm:p-4"
          onClick={() => setConfirmOff(false)}
        >
          <div
            role="dialog"
            aria-label="Désactiver la connexion par mot de passe"
            className="bg-white rounded-xl shadow-2xl w-full max-w-md p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-bold text-lg mb-2">Désactiver la connexion par mot de passe ?</h3>
            <div className="text-sm text-slate-700 space-y-2">
              <p>
                Seul le bouton « Se connecter avec Keycloak » permettra de se connecter. Les
                sessions déjà ouvertes restent ouvertes.
              </p>
              <p>
                Les anciennes versions de l'app de bureau — y compris l'installation partagée du
                TSE tant qu'un administrateur ne l'a pas mise à jour — et les anciens APK Android
                n'ont pas ce bouton : elles ne pourront plus se connecter.
              </p>
              {directoryUnknown ? (
                <p className="font-medium text-red-700">
                  L'annuaire Keycloak n'a pas pu être vérifié : impossible de savoir qui ne
                  pourra plus se connecter.
                </p>
              ) : (
                lockout.size > 0 && (
                  <div className="font-medium text-red-700">
                    <p>Ces comptes actifs ne pourront plus se connecter :</p>
                    <ul className="list-disc pl-5 mt-1">
                      {LOCKOUT.filter((st) => lockout.get(st)).map((st) => (
                        <li key={st}>
                          {STATUS_LABEL[st]} : {lockout.get(st)}
                        </li>
                      ))}
                    </ul>
                  </div>
                )
              )}
            </div>
            <div className="flex justify-end gap-2 mt-4">
              <button
                onClick={() => setConfirmOff(false)}
                className="px-3 py-1.5 rounded-md border border-slate-300 text-sm"
              >
                Annuler
              </button>
              <button
                onClick={() => savePasswordLogin(false)}
                disabled={saving}
                className="px-3 py-1.5 rounded-md bg-red-600 text-white text-sm disabled:opacity-50"
              >
                {saving ? "…" : "Désactiver"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
