// Connexion Keycloak de l'app de bureau : les commandes appelées par le front
// (web/src/sso.ts) autour du mini serveur de retour (sso_loopback.rs, pur std).
//
//   sso_loopback_start() -> port : écoute sur 127.0.0.1:<port éphémère> (une
//     écoute précédente encore en attente est arrêtée), puis, dans un fil, attend
//     le retour du navigateur 15 minutes au plus. Reçu : la fenêtre revient au
//     premier plan et l'évènement `sso:callback` porte { login, code, error }.
//   sso_loopback_expect(port, login) : le `loginId` rendu par POST
//     /auth/sso/start, donné AVANT d'ouvrir le navigateur ; seul un retour avec
//     ce `sso_login` arrête l'écoute (le port est joignable par les autres
//     sessions du TSE).
//   sso_loopback_cancel(port) : arrête l'écoute en attente (bouton « Annuler »,
//     fin sans retour).
// `port` : celui que sso_loopback_start a rendu à CETTE connexion ; une
// commande pour un autre port (connexion abandonnée, arrivée en retard) ne
// touche pas l'écoute en cours.
//
// Commandes de l'application (generate_handler!, comme can_self_update) : Tauri 2
// les permet sans entrée de capacité tant que build.rs ne déclare pas de
// manifeste d'application.
use std::net::{Ipv4Addr, TcpListener};
use std::sync::Arc;
use std::time::Instant;

use serde::Serialize;
use tauri::{AppHandle, Emitter};

use crate::sso_loopback::{self, Pending, Slot};
use crate::tray;

/// Charge utile de `sso:callback` (champs du retour, absents = null).
#[derive(Clone, Serialize)]
struct CallbackPayload {
    login: Option<String>,
    code: Option<String>,
    error: Option<String>,
}

// L'écoute en cours (une seule à la fois), repérée par son port.
static PENDING: Slot = Slot::new();

#[tauri::command]
pub fn sso_loopback_start(app: AppHandle) -> Result<u16, String> {
    PENDING.stop_current();
    // Boucle locale seulement (jamais 0.0.0.0), port choisi par le système.
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
        .map_err(|e| format!("écoute locale impossible : {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("écoute locale impossible : {e}"))?
        .port();
    let waiting = Arc::new(Pending::default());
    PENDING.replace(port, waiting.clone());

    std::thread::spawn(move || {
        let deadline = Instant::now() + sso_loopback::LISTEN_FOR;
        let result = sso_loopback::serve(&listener, deadline, &waiting);
        drop(listener); // le port est libéré dès maintenant
        // Oubliée si c'est toujours l'écoute en cours (pas une plus récente).
        PENDING.release(&waiting);
        if let Some(cb) = result {
            tray::show_main_window(&app);
            let payload = CallbackPayload {
                login: cb.login,
                code: cb.code,
                error: cb.error,
            };
            if let Err(e) = app.emit("sso:callback", payload) {
                eprintln!("[desktop] sso:callback emit failed: {e}");
            }
        }
    });
    Ok(port)
}

#[tauri::command]
pub fn sso_loopback_expect(port: u16, login: String) -> Result<(), String> {
    if PENDING.expect(port, login) {
        Ok(())
    } else {
        Err("aucune connexion Keycloak en attente".into())
    }
}

#[tauri::command]
pub fn sso_loopback_cancel(port: u16) {
    PENDING.cancel(port);
}
