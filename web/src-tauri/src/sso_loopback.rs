// Retour de la connexion Keycloak vers l'app de bureau : un mini serveur HTTP
// sur 127.0.0.1 (jamais 0.0.0.0), port éphémère, qui attend UNE requête
// `GET /sso?sso_login=…&sso_code=…` (ou `sso_error=…`), celle du navigateur du
// système renvoyé par le serveur du chat après Keycloak. Il répond par une
// petite page en français, rend le résultat et s'arrête. Toute autre adresse
// (favicon…) reçoit un 404 et l'attente continue, 15 minutes au plus.
//
// Pur std, sans Tauri : la colle (commandes, évènement, fenêtre) est dans
// sso.rs. Testable seul :
//   rustc --edition 2021 --test sso_loopback.rs -o /tmp/t && /tmp/t
//
// Le port est joignable par toutes les sessions de la machine (TSE partagé) :
//   - seul le retour de NOTRE connexion arrête l'attente : son `sso_login`,
//     donné par le front après POST /auth/sso/start (Pending::expect) ; un
//     autre `GET /sso` reçoit une page d'erreur et l'attente continue ;
//   - chaque connexion a 5 s en tout pour envoyer sa requête (et jamais
//     au-delà de l'échéance de l'écoute) : un client qui envoie un octet de
//     temps en temps ne bloque pas l'écoute ;
//   - le front revérifie `sso_login`, et le code ne s'échange qu'avec le secret
//     qu'il garde.

use std::io::{ErrorKind, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

/// Durée d'attente maximale. Le serveur peut renvoyer le résultat jusqu'à
/// ≈ 14 min après POST /auth/sso/start : 10 min pour revenir de Keycloak, 2 min
/// pour « Connecter » sur la page de confirmation, puis 2 min pendant lesquelles
/// un nouvel envoi du formulaire renvoie le même code. 15 min, avec un peu de
/// marge ; même durée que SSO_TIMEOUT_MS côté front (web/src/sso.ts).
pub const LISTEN_FOR: Duration = Duration::from_secs(15 * 60);
/// Taille maximale d'une requête (ligne de requête + en-têtes).
pub const MAX_REQUEST_BYTES: usize = 8 * 1024;
/// Temps total laissé à une connexion pour envoyer sa requête (toutes lectures
/// comprises) : une connexion muette ou trop lente (préconnexion du navigateur,
/// client malveillant) ne garde pas l'écoute plus longtemps.
pub const REQUEST_TIMEOUT: Duration = Duration::from_secs(5);
// Écriture de la réponse (quelques Ko, partis d'un coup en pratique).
const WRITE_TIMEOUT: Duration = Duration::from_secs(3);
// Intervalle entre deux essais d'accept (écoute non bloquante) : de quoi voir
// passer l'annulation et l'échéance.
const POLL_EVERY: Duration = Duration::from_millis(100);

/// Résultat rapporté par le navigateur : `sso_login`, `sso_code`, `sso_error`.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Callback {
    pub login: Option<String>,
    pub code: Option<String>,
    pub error: Option<String>,
}

/// Une écoute en cours, partagée entre son fil et les commandes du front.
#[derive(Debug, Default)]
pub struct Pending {
    stop: AtomicBool,
    // `sso_login` de la connexion attendue ; tant qu'il manque, aucun retour
    // n'est accepté (le navigateur ne peut pas encore avoir l'adresse Keycloak).
    expected_login: Mutex<Option<String>>,
}

impl Pending {
    /// Arrête l'écoute (annulation, nouvelle connexion lancée).
    pub fn stop(&self) {
        self.stop.store(true, Ordering::SeqCst);
    }

    pub fn stopped(&self) -> bool {
        self.stop.load(Ordering::SeqCst)
    }

    /// La connexion attendue : seul un retour avec ce `sso_login` sera rendu.
    pub fn expect(&self, login: String) {
        *self.expected_login.lock().unwrap_or_else(|p| p.into_inner()) = Some(login);
    }

    fn expected(&self) -> Option<String> {
        self.expected_login.lock().unwrap_or_else(|p| p.into_inner()).clone()
    }
}

/// L'écoute en cours de l'app (une seule à la fois), repérée par son port.
/// Les commandes du front nomment le port de LEUR connexion : une connexion
/// abandonnée dont la fin arrive en retard (`sso_loopback_cancel` de son
/// `finally`) n'arrête jamais l'écoute d'une connexion lancée depuis.
pub struct Slot {
    current: Mutex<Option<(u16, Arc<Pending>)>>,
}

impl Default for Slot {
    fn default() -> Self {
        Self::new()
    }
}

impl Slot {
    pub const fn new() -> Self {
        Slot { current: Mutex::new(None) }
    }

    fn lock(&self) -> MutexGuard<'_, Option<(u16, Arc<Pending>)>> {
        self.current.lock().unwrap_or_else(|p| p.into_inner())
    }

    /// Arrête l'écoute en cours, quelle qu'elle soit (une autre va s'ouvrir).
    pub fn stop_current(&self) {
        if let Some((_, waiting)) = self.lock().take() {
            waiting.stop();
        }
    }

    /// Nouvelle écoute sur `port` ; une précédente encore là est arrêtée.
    pub fn replace(&self, port: u16, waiting: Arc<Pending>) {
        if let Some((_, old)) = self.lock().replace((port, waiting)) {
            old.stop();
        }
    }

    /// Arrête l'écoute du port `port`, si c'est toujours l'écoute en cours.
    pub fn cancel(&self, port: u16) -> bool {
        let mut current = self.lock();
        if current.as_ref().is_some_and(|(p, _)| *p == port) {
            if let Some((_, waiting)) = current.take() {
                waiting.stop();
            }
            return true;
        }
        false
    }

    /// La connexion attendue par l'écoute du port `port` ; faux si cette écoute
    /// n'est plus celle en cours.
    pub fn expect(&self, port: u16, login: String) -> bool {
        match self.lock().as_ref() {
            Some((p, waiting)) if *p == port => {
                waiting.expect(login);
                true
            }
            _ => false,
        }
    }

    /// Fin de l'écoute `waiting` (retour reçu, échéance, arrêt) : oubliée si
    /// c'est toujours l'écoute en cours (pas une plus récente).
    pub fn release(&self, waiting: &Arc<Pending>) {
        let mut current = self.lock();
        if current.as_ref().is_some_and(|(_, w)| Arc::ptr_eq(w, waiting)) {
            *current = None;
        }
    }
}

/// « GET /sso?a=b HTTP/1.1 » → (« GET », « /sso?a=b »).
pub fn parse_request_line(line: &str) -> Option<(&str, &str)> {
    let mut parts = line.split(' ');
    let method = parts.next()?;
    let target = parts.next()?;
    let version = parts.next()?;
    if parts.next().is_some()
        || method.is_empty()
        || !method.bytes().all(|b| b.is_ascii_uppercase())
        || !target.starts_with('/')
        || !version.starts_with("HTTP/")
    {
        return None;
    }
    Some((method, target))
}

fn hex_value(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

/// Décodage d'un composant de requête : `%XX` et `+` (espace). Un `%` mal formé
/// reste tel quel ; des octets non UTF-8 deviennent U+FFFD.
pub fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'+' => out.push(b' '),
            b'%' if i + 2 < bytes.len() => {
                match (hex_value(bytes[i + 1]), hex_value(bytes[i + 2])) {
                    (Some(h), Some(l)) => {
                        out.push(h * 16 + l);
                        i += 3;
                        continue;
                    }
                    _ => out.push(b'%'),
                }
            }
            b => out.push(b),
        }
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Paires clé/valeur décodées d'une chaîne de requête (sans le « ? »).
pub fn parse_query(query: &str) -> Vec<(String, String)> {
    query
        .split('&')
        .filter(|pair| !pair.is_empty())
        .map(|pair| {
            let (k, v) = pair.split_once('=').unwrap_or((pair, ""));
            (percent_decode(k), percent_decode(v))
        })
        .collect()
}

/// Le résultat de la connexion dans la requête (première valeur non vide de chaque clé).
pub fn callback_from_query(query: &str) -> Callback {
    let mut cb = Callback::default();
    for (key, value) in parse_query(query) {
        let slot = match key.as_str() {
            "sso_login" => &mut cb.login,
            "sso_code" => &mut cb.code,
            "sso_error" => &mut cb.error,
            _ => continue,
        };
        if slot.is_none() && !value.is_empty() {
            *slot = Some(value);
        }
    }
    cb
}

/// Échappe le texte pour l'insérer dans du HTML (contenu ou attribut).
pub fn escape_html(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            c => out.push(c),
        }
    }
    out
}

/// Message affiché pour un `sso_error` (mêmes textes que l'app, web/src/sso.ts).
pub fn error_message(code: &str) -> &'static str {
    match code {
        "cancelled" => "Connexion annulée.",
        "disabled" => "Ce compte est désactivé dans le chat. Contactez un administrateur.",
        "email_unverified" => {
            "Votre adresse e-mail n'est pas vérifiée dans Keycloak. Contactez l'informatique."
        }
        "email_missing" => "Votre compte Keycloak n'a pas d'adresse e-mail. Contactez l'informatique.",
        "conflict" => {
            "Ce compte Keycloak est déjà relié à un autre compte du chat. Contactez un administrateur."
        }
        "email_mismatch" => {
            "L'adresse de votre compte Keycloak ne correspond pas à celle de votre compte du chat : il n'a pas été relié. Contactez un administrateur."
        }
        _ => "La connexion Keycloak a échoué. Réessayez.",
    }
}

/// Petite page autonome (aucune ressource externe), claire ou sombre selon le système.
pub fn html_page(title: &str, message: &str) -> String {
    format!(
        "<!doctype html>\n<html lang=\"fr\">\n<head>\n<meta charset=\"utf-8\">\n\
<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n\
<meta name=\"referrer\" content=\"no-referrer\">\n<title>{title}</title>\n<style>\n\
body {{ margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; \
padding: 16px; box-sizing: border-box; font-family: system-ui, -apple-system, \"Segoe UI\", sans-serif; \
background: #f4f4f5; color: #1d1c1d; }}\n\
main {{ max-width: 420px; background: #fff; border-radius: 12px; padding: 24px 28px; \
box-shadow: 0 1px 4px rgba(0, 0, 0, 0.08); }}\n\
h1 {{ font-size: 1.15rem; margin: 0 0 8px; }}\np {{ margin: 0; line-height: 1.5; }}\n\
@media (prefers-color-scheme: dark) {{ body {{ background: #1a1d21; color: #e8e8e8; }} \
main {{ background: #222529; }} }}\n</style>\n</head>\n\
<body><main><h1>{title}</h1><p>{message}</p></main></body>\n</html>\n",
        title = escape_html(title),
        message = escape_html(message),
    )
}

/// Réponse HTTP complète (la connexion est fermée ensuite).
pub fn http_response(status: &str, body: &str) -> Vec<u8> {
    format!(
        "HTTP/1.1 {status}\r\n\
Content-Type: text/html; charset=utf-8\r\n\
Content-Length: {}\r\n\
Cache-Control: no-store\r\n\
Referrer-Policy: no-referrer\r\n\
X-Content-Type-Options: nosniff\r\n\
Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'\r\n\
Connection: close\r\n\r\n{body}",
        body.len()
    )
    .into_bytes()
}

fn simple(status: &str, title: &str, message: &str) -> Vec<u8> {
    http_response(status, &html_page(title, message))
}

/// Traite une requête complète : la réponse à renvoyer, et le résultat de la
/// connexion s'il s'agit du retour attendu (`GET /sso?…` avec le `sso_login`
/// de `expected_login`).
pub fn handle_request(raw: &[u8], expected_login: Option<&str>) -> (Vec<u8>, Option<Callback>) {
    let text = String::from_utf8_lossy(raw);
    let line = text.split("\r\n").next().unwrap_or("");
    let Some((method, target)) = parse_request_line(line) else {
        return (simple("400 Bad Request", "Requête invalide", "Requête invalide."), None);
    };
    let (path, query) = target.split_once('?').unwrap_or((target, ""));
    if path != "/sso" {
        return (simple("404 Not Found", "Introuvable", "Cette page n'existe pas."), None);
    }
    if method != "GET" {
        return (
            simple("405 Method Not Allowed", "Requête invalide", "Méthode non permise."),
            None,
        );
    }
    let cb = callback_from_query(query);
    // Retour d'une autre connexion (autre session du TSE, onglet resté
    // ouvert…) ou requête forgée : refusé, l'attente continue.
    let ours = matches!((expected_login, cb.login.as_deref()), (Some(e), Some(l)) if e == l);
    if !ours {
        return (
            simple(
                "400 Bad Request",
                "Connexion inconnue",
                "Ce retour ne correspond à aucune connexion en cours dans Chat. Recommencez depuis l'application.",
            ),
            None,
        );
    }
    let page = match (&cb.error, &cb.code) {
        (None, Some(_)) => html_page(
            "Connexion réussie",
            "Connexion réussie. Vous pouvez fermer cet onglet et revenir dans Chat.",
        ),
        (error, _) => html_page(
            "Connexion impossible",
            &format!(
                "{} Vous pouvez fermer cet onglet et revenir dans Chat.",
                error_message(error.as_deref().unwrap_or(""))
            ),
        ),
    };
    (http_response("200 OK", &page), Some(cb))
}

/// Fin des en-têtes (ligne vide) reçue ?
fn headers_complete(buf: &[u8]) -> bool {
    buf.windows(4).any(|w| w == b"\r\n\r\n")
}

/// Lit une requête jusqu'à la fin de ses en-têtes, MAX_REQUEST_BYTES au plus.
/// Renvoie aussi si elle est complète (fausse : trop longue ou coupée).
pub fn read_request(stream: &mut impl Read) -> std::io::Result<(Vec<u8>, bool)> {
    let mut buf = Vec::new();
    let mut chunk = [0u8; 1024];
    loop {
        if headers_complete(&buf) {
            return Ok((buf, true));
        }
        if buf.len() >= MAX_REQUEST_BYTES {
            return Ok((buf, false));
        }
        let n = stream.read(&mut chunk)?;
        if n == 0 {
            return Ok((buf, false));
        }
        let room = MAX_REQUEST_BYTES - buf.len();
        buf.extend_from_slice(&chunk[..n.min(room)]);
    }
}

/// Lecture d'une connexion bornée par une échéance GLOBALE : chaque read()
/// n'attend que ce qu'il reste avant `until` (et non un délai par appel, qu'un
/// octet envoyé de temps en temps renouvellerait indéfiniment).
pub struct ReadBefore<'a> {
    pub stream: &'a TcpStream,
    pub until: Instant,
}

impl Read for ReadBefore<'_> {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        let left = self.until.saturating_duration_since(Instant::now());
        if left.is_zero() {
            return Err(ErrorKind::TimedOut.into());
        }
        self.stream.set_read_timeout(Some(left))?;
        (&mut &*self.stream).read(buf)
    }
}

/// Une connexion acceptée : lit (jusqu'à `until`), répond, et rend le résultat
/// s'il s'agit du retour attendu.
fn handle_connection(
    mut stream: TcpStream,
    until: Instant,
    expected_login: Option<&str>,
) -> Option<Callback> {
    // Sous Windows, la socket acceptée hérite du mode non bloquant de l'écoute.
    let _ = stream.set_nonblocking(false);
    let _ = stream.set_write_timeout(Some(WRITE_TIMEOUT));
    let (raw, complete) = match read_request(&mut ReadBefore { stream: &stream, until }) {
        Ok(read) => read,
        Err(_) => return None, // requête pas reçue à temps
    };
    if raw.is_empty() {
        return None; // connexion fermée sans requête
    }
    let (response, cb) = if complete {
        handle_request(&raw, expected_login)
    } else if raw.len() >= MAX_REQUEST_BYTES {
        (
            simple(
                "431 Request Header Fields Too Large",
                "Requête invalide",
                "Requête trop longue.",
            ),
            None,
        )
    } else {
        (simple("400 Bad Request", "Requête invalide", "Requête incomplète."), None)
    };
    let _ = stream.write_all(&response);
    let _ = stream.flush();
    cb
}

/// Attend le retour de la connexion sur `listener` jusqu'à `deadline`, ou
/// jusqu'à l'arrêt de `pending` (annulation, nouvelle connexion lancée).
/// Rend le premier `GET /sso?…` de la connexion attendue (Pending::expect) ;
/// None à l'échéance ou à l'annulation.
pub fn serve(listener: &TcpListener, deadline: Instant, pending: &Pending) -> Option<Callback> {
    if listener.set_nonblocking(true).is_err() {
        return None;
    }
    while !pending.stopped() && Instant::now() < deadline {
        match listener.accept() {
            Ok((stream, _)) => {
                let until = deadline.min(Instant::now() + REQUEST_TIMEOUT);
                let expected = pending.expected();
                if let Some(cb) = handle_connection(stream, until, expected.as_deref()) {
                    return Some(cb);
                }
            }
            Err(e) if e.kind() == ErrorKind::WouldBlock => std::thread::sleep(POLL_EVERY),
            Err(e) if e.kind() == ErrorKind::Interrupted => {}
            // Erreur passagère (connexion avortée…) : on continue d'attendre.
            Err(_) => std::thread::sleep(POLL_EVERY),
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::Ipv4Addr;

    fn expecting(login: &str) -> Arc<Pending> {
        let pending = Arc::new(Pending::default());
        pending.expect(login.to_string());
        pending
    }

    #[test]
    fn request_line_is_parsed_strictly() {
        assert_eq!(
            parse_request_line("GET /sso?sso_login=a HTTP/1.1"),
            Some(("GET", "/sso?sso_login=a"))
        );
        assert_eq!(parse_request_line("GET /sso HTTP/1.0"), Some(("GET", "/sso")));
        assert_eq!(parse_request_line("GET /sso"), None);
        assert_eq!(parse_request_line("GET  /sso HTTP/1.1"), None);
        assert_eq!(parse_request_line("GET http://evil/sso HTTP/1.1"), None);
        assert_eq!(parse_request_line("get /sso HTTP/1.1"), None);
        assert_eq!(parse_request_line("GET /sso FTP/1.1"), None);
        assert_eq!(parse_request_line("GET /sso HTTP/1.1 extra"), None);
        assert_eq!(parse_request_line(""), None);
    }

    #[test]
    fn query_components_are_decoded() {
        assert_eq!(percent_decode("a%2Fb%3D"), "a/b=");
        assert_eq!(percent_decode("Ren%C3%A9+Dupont"), "René Dupont");
        assert_eq!(percent_decode("100%"), "100%");
        assert_eq!(percent_decode("%zz%4"), "%zz%4");
        assert_eq!(percent_decode("%4a"), "J");
        assert_eq!(percent_decode("%FF"), "\u{FFFD}");
        assert_eq!(
            parse_query("a=1&&b=&c&d=x%26y"),
            vec![
                ("a".to_string(), "1".to_string()),
                ("b".to_string(), String::new()),
                ("c".to_string(), String::new()),
                ("d".to_string(), "x&y".to_string()),
            ]
        );
    }

    #[test]
    fn callback_keeps_the_first_non_empty_value() {
        let cb = callback_from_query("sso_login=L1&sso_code=&sso_code=C1&sso_login=L2&other=1");
        assert_eq!(
            cb,
            Callback { login: Some("L1".into()), code: Some("C1".into()), error: None }
        );
        let err = callback_from_query("sso_login=L&sso_error=cancelled");
        assert_eq!(err.error.as_deref(), Some("cancelled"));
        assert_eq!(err.code, None);
        assert_eq!(callback_from_query(""), Callback::default());
    }

    #[test]
    fn html_is_escaped() {
        assert_eq!(
            escape_html("<script>\"a\" & 'b'</script>"),
            "&lt;script&gt;&quot;a&quot; &amp; &#39;b&#39;&lt;/script&gt;"
        );
        let page = html_page("<t>", "<m>");
        assert!(page.contains("<title>&lt;t&gt;</title>"));
        assert!(page.contains("<p>&lt;m&gt;</p>"));
        assert!(!page.contains("<m>"));
    }

    fn body_of(response: &[u8]) -> String {
        let text = String::from_utf8_lossy(response).into_owned();
        let (head, body) = text.split_once("\r\n\r\n").expect("en-têtes");
        let length: usize = head
            .lines()
            .find_map(|l| l.strip_prefix("Content-Length: "))
            .expect("Content-Length")
            .parse()
            .unwrap();
        assert_eq!(length, body.len(), "Content-Length en octets");
        body.to_string()
    }

    #[test]
    fn success_and_error_pages() {
        let (resp, cb) =
            handle_request(b"GET /sso?sso_login=L&sso_code=C HTTP/1.1\r\nHost: x\r\n\r\n", Some("L"));
        assert!(resp.starts_with(b"HTTP/1.1 200 OK\r\n"));
        assert!(body_of(&resp).contains("Connexion réussie. Vous pouvez fermer cet onglet et revenir dans Chat."));
        assert_eq!(cb, Some(Callback { login: Some("L".into()), code: Some("C".into()), error: None }));

        let (resp, cb) =
            handle_request(b"GET /sso?sso_login=L&sso_error=cancelled HTTP/1.1\r\n\r\n", Some("L"));
        assert!(body_of(&resp).contains("Connexion annulée."));
        assert_eq!(cb.unwrap().error.as_deref(), Some("cancelled"));

        // Code d'erreur inconnu : message générique, jamais la valeur reçue.
        let (resp, cb) = handle_request(
            b"GET /sso?sso_login=L&sso_error=%3Cb%3Ex%3C%2Fb%3E HTTP/1.1\r\n\r\n",
            Some("L"),
        );
        let body = body_of(&resp);
        assert!(body.contains("La connexion Keycloak a échoué."));
        assert!(!body.contains("<b>x"));
        assert!(cb.is_some());
    }

    #[test]
    fn email_mismatch_has_its_own_message() {
        let (resp, cb) =
            handle_request(b"GET /sso?sso_login=L&sso_error=email_mismatch HTTP/1.1\r\n\r\n", Some("L"));
        assert!(body_of(&resp).contains("ne correspond pas à celle de votre compte du chat"));
        assert_eq!(cb.unwrap().error.as_deref(), Some("email_mismatch"));
    }

    #[test]
    fn slot_commands_only_touch_their_own_listener() {
        let slot = Slot::new();
        let first = Arc::new(Pending::default());
        slot.replace(5001, first.clone());
        assert!(slot.expect(5001, "L1".into()));
        assert_eq!(first.expected().as_deref(), Some("L1"));

        // Une nouvelle connexion remplace (et arrête) la précédente.
        let second = Arc::new(Pending::default());
        slot.replace(5002, second.clone());
        assert!(first.stopped());
        // Les commandes en retard de la première ne touchent pas la seconde.
        assert!(!slot.expect(5001, "L1-tard".into()));
        assert!(!slot.cancel(5001));
        assert!(!second.stopped());
        assert_eq!(second.expected(), None);
        // La fin du fil de la première n'oublie pas la seconde.
        slot.release(&first);
        assert!(slot.expect(5002, "L2".into()));
        assert_eq!(second.expected().as_deref(), Some("L2"));

        // Annulation de la sienne : arrêtée et oubliée.
        assert!(slot.cancel(5002));
        assert!(second.stopped());
        assert!(!slot.expect(5002, "L2".into()));
        assert!(!slot.cancel(5002));

        // Fin normale : oubliée ; stop_current arrête ce qui reste.
        let third = Arc::new(Pending::default());
        slot.replace(5003, third.clone());
        slot.release(&third);
        assert!(!slot.cancel(5003));
        assert!(!third.stopped());
        let fourth = Arc::new(Pending::default());
        slot.replace(5004, fourth.clone());
        slot.stop_current();
        assert!(fourth.stopped());
        assert!(!slot.expect(5004, "L4".into()));
    }

    #[test]
    fn other_requests_are_not_callbacks() {
        let l = Some("L");
        let (resp, cb) = handle_request(b"GET /favicon.ico HTTP/1.1\r\n\r\n", l);
        assert!(resp.starts_with(b"HTTP/1.1 404 "));
        assert_eq!(cb, None);
        let (resp, cb) = handle_request(b"GET /sso/x?sso_login=L&sso_code=C HTTP/1.1\r\n\r\n", l);
        assert!(resp.starts_with(b"HTTP/1.1 404 "));
        assert_eq!(cb, None);
        let (resp, cb) = handle_request(b"POST /sso?sso_login=L&sso_code=C HTTP/1.1\r\n\r\n", l);
        assert!(resp.starts_with(b"HTTP/1.1 405 "));
        assert_eq!(cb, None);
        let (resp, cb) = handle_request(b"\x16\x03\x01 garbage\r\n\r\n", l);
        assert!(resp.starts_with(b"HTTP/1.1 400 "));
        assert_eq!(cb, None);
    }

    #[test]
    fn only_the_expected_login_is_a_callback() {
        let req = b"GET /sso?sso_login=L&sso_code=C HTTP/1.1\r\n\r\n";
        // Autre connexion, sso_login absent, ou connexion attendue pas encore connue.
        for (raw, expected) in [
            (&req[..], Some("autre")),
            (&b"GET /sso?sso_code=C HTTP/1.1\r\n\r\n"[..], Some("L")),
            (&b"GET /sso HTTP/1.1\r\n\r\n"[..], Some("L")),
            (&req[..], None),
        ] {
            let (resp, cb) = handle_request(raw, expected);
            assert!(resp.starts_with(b"HTTP/1.1 400 "));
            assert!(body_of(&resp).contains("Ce retour ne correspond à aucune connexion en cours"));
            assert_eq!(cb, None);
        }
        assert!(handle_request(req, Some("L")).1.is_some());
    }

    #[test]
    fn read_request_is_capped() {
        let big = vec![b'a'; MAX_REQUEST_BYTES * 2];
        let (buf, complete) = read_request(&mut &big[..]).unwrap();
        assert_eq!(buf.len(), MAX_REQUEST_BYTES);
        assert!(!complete);
        let small = b"GET /sso HTTP/1.1\r\nHost: x\r\n\r\nextra";
        let (_, complete) = read_request(&mut &small[..]).unwrap();
        assert!(complete);
        let cut = b"GET /sso HTTP/1.1\r\nHost";
        let (buf, complete) = read_request(&mut &cut[..]).unwrap();
        assert!(!complete);
        assert_eq!(buf.len(), cut.len());
    }

    fn exchange(port: u16, request: &[u8]) -> String {
        let mut s = TcpStream::connect((Ipv4Addr::LOCALHOST, port)).unwrap();
        s.set_read_timeout(Some(Duration::from_secs(10))).unwrap();
        s.write_all(request).unwrap();
        let mut out = Vec::new();
        let _ = s.read_to_end(&mut out);
        String::from_utf8_lossy(&out).into_owned()
    }

    #[test]
    fn serve_ignores_other_paths_then_returns_the_callback() {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let pending = expecting("abc");
        let shared = pending.clone();
        let server = std::thread::spawn(move || {
            serve(&listener, Instant::now() + Duration::from_secs(20), &shared)
        });

        // Préconnexion muette du navigateur : n'empêche pas la suite.
        let idle = TcpStream::connect((Ipv4Addr::LOCALHOST, port)).unwrap();
        drop(idle);
        assert!(exchange(port, b"GET /favicon.ico HTTP/1.1\r\n\r\n").starts_with("HTTP/1.1 404 "));
        // Exactement la limite, sans fin d'en-têtes : tout est lu, puis refusé.
        let mut too_long = b"GET /sso?sso_code=C HTTP/1.1\r\nX: ".to_vec();
        too_long.resize(MAX_REQUEST_BYTES, b'a');
        assert!(exchange(port, &too_long).starts_with("HTTP/1.1 431 "));
        // Un `GET /sso` d'une autre connexion (autre session du TSE) n'arrête
        // pas l'écoute.
        let other = exchange(port, b"GET /sso?sso_login=pas-moi&sso_error=x HTTP/1.1\r\n\r\n");
        assert!(other.starts_with("HTTP/1.1 400 "));
        assert!(other.contains("Connexion inconnue"));
        let page = exchange(
            port,
            b"GET /sso?sso_login=abc&sso_code=d%2Be HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n",
        );
        assert!(page.starts_with("HTTP/1.1 200 OK"));
        assert!(page.contains("Connexion réussie"));

        let cb = server.join().unwrap().expect("retour reçu");
        assert_eq!(cb.login.as_deref(), Some("abc"));
        assert_eq!(cb.code.as_deref(), Some("d+e"));
        // L'écoute est terminée d'elle-même, sans arrêt demandé.
        assert!(!pending.stopped());
    }

    #[test]
    fn serve_stops_on_cancel_and_on_deadline() {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let pending = Arc::new(Pending::default());
        let shared = pending.clone();
        let started = Instant::now();
        let server = std::thread::spawn(move || {
            serve(&listener, Instant::now() + Duration::from_secs(30), &shared)
        });
        std::thread::sleep(Duration::from_millis(200));
        pending.stop();
        assert_eq!(server.join().unwrap(), None);
        assert!(started.elapsed() < Duration::from_secs(5));

        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let never = Pending::default();
        let started = Instant::now();
        assert_eq!(serve(&listener, Instant::now() + Duration::from_millis(300), &never), None);
        assert!(started.elapsed() >= Duration::from_millis(300));
        assert!(started.elapsed() < Duration::from_secs(5));
    }

    // Client qui envoie un octet toutes les `every`, jusqu'à ce qu'on le coupe.
    fn trickle(port: u16, every: Duration) -> (Arc<AtomicBool>, std::thread::JoinHandle<()>) {
        let done = Arc::new(AtomicBool::new(false));
        let flag = done.clone();
        let mut s = TcpStream::connect((Ipv4Addr::LOCALHOST, port)).unwrap();
        let handle = std::thread::spawn(move || {
            for b in b"GET /sso?sso_login=x".iter().cycle() {
                if flag.load(Ordering::SeqCst) || s.write_all(&[*b]).is_err() {
                    break;
                }
                std::thread::sleep(every);
            }
        });
        (done, handle)
    }

    #[test]
    fn a_request_has_an_overall_time_limit() {
        // Un octet toutes les 50 ms : chaque read() reçoit vite quelque chose,
        // mais la requête entière doit arriver avant l'échéance.
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let (done, client) = trickle(port, Duration::from_millis(50));
        let (stream, _) = listener.accept().unwrap();
        let started = Instant::now();
        let read = read_request(&mut ReadBefore {
            stream: &stream,
            until: Instant::now() + Duration::from_millis(400),
        });
        assert!(read.is_err(), "requête jamais finie : abandonnée");
        assert!(started.elapsed() >= Duration::from_millis(400));
        assert!(started.elapsed() < Duration::from_secs(2));
        done.store(true, Ordering::SeqCst);
        client.join().unwrap();
    }

    #[test]
    fn a_slow_client_neither_holds_the_listener_nor_outlives_it() {
        // Un client lent occupe l'écoute : elle s'arrête quand même à son
        // échéance (bien avant REQUEST_TIMEOUT), sans rien rendre.
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let (done, client) = trickle(port, Duration::from_millis(50));
        let never = Pending::default();
        let started = Instant::now();
        assert_eq!(serve(&listener, Instant::now() + Duration::from_millis(500), &never), None);
        assert!(started.elapsed() < Duration::from_secs(2));
        done.store(true, Ordering::SeqCst);
        client.join().unwrap();

        // Et le vrai retour, arrivé derrière un client lent, passe dès que
        // celui-ci a épuisé ses REQUEST_TIMEOUT.
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let pending = expecting("L");
        let shared = pending.clone();
        let server = std::thread::spawn(move || {
            serve(&listener, Instant::now() + Duration::from_secs(60), &shared)
        });
        let (done, client) = trickle(port, Duration::from_millis(100));
        std::thread::sleep(Duration::from_millis(300));
        let started = Instant::now();
        let page = exchange(port, b"GET /sso?sso_login=L&sso_code=C HTTP/1.1\r\n\r\n");
        assert!(page.starts_with("HTTP/1.1 200 OK"), "{page}");
        assert!(started.elapsed() < REQUEST_TIMEOUT + Duration::from_secs(2));
        assert_eq!(server.join().unwrap().and_then(|cb| cb.code).as_deref(), Some("C"));
        done.store(true, Ordering::SeqCst);
        client.join().unwrap();
    }
}
