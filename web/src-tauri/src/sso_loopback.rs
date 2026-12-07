// Retour de la connexion Keycloak vers l'app de bureau : un mini serveur HTTP
// sur 127.0.0.1 (jamais 0.0.0.0), port éphémère, qui attend UNE requête
// `GET /sso?sso_login=…&sso_code=…` (ou `sso_error=…`), celle du navigateur du
// système renvoyé par le serveur du chat après Keycloak. Il répond par une
// petite page en français, rend le résultat et s'arrête. Toute autre adresse
// (favicon…) reçoit un 404 et l'attente continue, 10 minutes au plus.
//
// Pur std, sans Tauri : la colle (commandes, évènement, fenêtre) est dans
// sso.rs. Testable seul :
//   rustc --edition 2021 --test sso_loopback.rs -o /tmp/t && /tmp/t
//
// Le port est joignable par toutes les sessions de la machine (TSE partagé) :
// ce qu'il reçoit n'est qu'un candidat. Le front ne l'accepte que pour SA
// connexion (sso_login), et le code ne s'échange qu'avec le secret qu'il garde.

use std::io::{ErrorKind, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

/// Durée d'attente maximale (celle d'une connexion lancée côté serveur).
pub const LISTEN_FOR: Duration = Duration::from_secs(10 * 60);
/// Taille maximale d'une requête (ligne de requête + en-têtes).
pub const MAX_REQUEST_BYTES: usize = 8 * 1024;
// Lecture et écriture d'une connexion : une connexion ouverte sans rien envoyer
// (préconnexion du navigateur) ne bloque pas l'attente plus longtemps.
const IO_TIMEOUT: Duration = Duration::from_secs(3);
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
        "disabled" => "Ce compte est désactivé dans le chat. Contacte un administrateur.",
        "email_unverified" => {
            "Ton adresse e-mail n'est pas vérifiée dans Keycloak. Contacte l'informatique."
        }
        "email_missing" => "Ton compte Keycloak n'a pas d'adresse e-mail. Contacte l'informatique.",
        "conflict" => {
            "Ce compte Keycloak est déjà relié à un autre compte du chat. Contacte un administrateur."
        }
        _ => "La connexion Keycloak a échoué. Réessaie.",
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
/// connexion s'il s'agit du retour attendu (`GET /sso?…`).
pub fn handle_request(raw: &[u8]) -> (Vec<u8>, Option<Callback>) {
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
    let page = match (&cb.error, &cb.code) {
        (None, Some(_)) => html_page(
            "Connexion réussie",
            "Connexion réussie. Tu peux fermer cet onglet et revenir dans Chat.",
        ),
        (error, _) => html_page(
            "Connexion impossible",
            &format!(
                "{} Tu peux fermer cet onglet et revenir dans Chat.",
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

/// Une connexion acceptée : lit, répond, et rend le résultat s'il y en a un.
fn handle_connection(mut stream: TcpStream) -> Option<Callback> {
    // Sous Windows, la socket acceptée hérite du mode non bloquant de l'écoute.
    let _ = stream.set_nonblocking(false);
    let _ = stream.set_read_timeout(Some(IO_TIMEOUT));
    let _ = stream.set_write_timeout(Some(IO_TIMEOUT));
    let (raw, complete) = match read_request(&mut stream) {
        Ok(read) => read,
        Err(_) => return None, // rien reçu dans le délai
    };
    if raw.is_empty() {
        return None; // connexion fermée sans requête
    }
    let (response, cb) = if complete {
        handle_request(&raw)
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
/// jusqu'à ce que `stop` passe à vrai (annulation, nouvelle connexion lancée).
/// Rend le premier `GET /sso?…` reçu ; None à l'échéance ou à l'annulation.
pub fn serve(listener: &TcpListener, deadline: Instant, stop: &AtomicBool) -> Option<Callback> {
    if listener.set_nonblocking(true).is_err() {
        return None;
    }
    while !stop.load(Ordering::SeqCst) && Instant::now() < deadline {
        match listener.accept() {
            Ok((stream, _)) => {
                if let Some(cb) = handle_connection(stream) {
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
    use std::sync::Arc;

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
        let (resp, cb) = handle_request(b"GET /sso?sso_login=L&sso_code=C HTTP/1.1\r\nHost: x\r\n\r\n");
        assert!(resp.starts_with(b"HTTP/1.1 200 OK\r\n"));
        assert!(body_of(&resp).contains("Connexion réussie. Tu peux fermer cet onglet et revenir dans Chat."));
        assert_eq!(cb, Some(Callback { login: Some("L".into()), code: Some("C".into()), error: None }));

        let (resp, cb) = handle_request(b"GET /sso?sso_login=L&sso_error=cancelled HTTP/1.1\r\n\r\n");
        assert!(body_of(&resp).contains("Connexion annulée."));
        assert_eq!(cb.unwrap().error.as_deref(), Some("cancelled"));

        // Code d'erreur inconnu : message générique, jamais la valeur reçue.
        let (resp, cb) =
            handle_request(b"GET /sso?sso_login=L&sso_error=%3Cb%3Ex%3C%2Fb%3E HTTP/1.1\r\n\r\n");
        let body = body_of(&resp);
        assert!(body.contains("La connexion Keycloak a échoué."));
        assert!(!body.contains("<b>x"));
        assert!(cb.is_some());
    }

    #[test]
    fn other_requests_are_not_callbacks() {
        let (resp, cb) = handle_request(b"GET /favicon.ico HTTP/1.1\r\n\r\n");
        assert!(resp.starts_with(b"HTTP/1.1 404 "));
        assert_eq!(cb, None);
        let (resp, cb) = handle_request(b"GET /sso/x?sso_code=C HTTP/1.1\r\n\r\n");
        assert!(resp.starts_with(b"HTTP/1.1 404 "));
        assert_eq!(cb, None);
        let (resp, cb) = handle_request(b"POST /sso?sso_code=C HTTP/1.1\r\n\r\n");
        assert!(resp.starts_with(b"HTTP/1.1 405 "));
        assert_eq!(cb, None);
        let (resp, cb) = handle_request(b"\x16\x03\x01 garbage\r\n\r\n");
        assert!(resp.starts_with(b"HTTP/1.1 400 "));
        assert_eq!(cb, None);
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
        s.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
        s.write_all(request).unwrap();
        let mut out = Vec::new();
        let _ = s.read_to_end(&mut out);
        String::from_utf8_lossy(&out).into_owned()
    }

    #[test]
    fn serve_ignores_other_paths_then_returns_the_callback() {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let stop = Arc::new(AtomicBool::new(false));
        let flag = stop.clone();
        let server = std::thread::spawn(move || {
            serve(&listener, Instant::now() + Duration::from_secs(20), &flag)
        });

        // Préconnexion muette du navigateur : n'empêche pas la suite.
        let idle = TcpStream::connect((Ipv4Addr::LOCALHOST, port)).unwrap();
        drop(idle);
        assert!(exchange(port, b"GET /favicon.ico HTTP/1.1\r\n\r\n").starts_with("HTTP/1.1 404 "));
        // Exactement la limite, sans fin d'en-têtes : tout est lu, puis refusé.
        let mut too_long = b"GET /sso?sso_code=C HTTP/1.1\r\nX: ".to_vec();
        too_long.resize(MAX_REQUEST_BYTES, b'a');
        assert!(exchange(port, &too_long).starts_with("HTTP/1.1 431 "));
        let page = exchange(
            port,
            b"GET /sso?sso_login=abc&sso_code=d%2Be HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n",
        );
        assert!(page.starts_with("HTTP/1.1 200 OK"));
        assert!(page.contains("Connexion réussie"));

        let cb = server.join().unwrap().expect("retour reçu");
        assert_eq!(cb.login.as_deref(), Some("abc"));
        assert_eq!(cb.code.as_deref(), Some("d+e"));
        // L'écoute est terminée : plus personne au bout du port.
        assert!(!stop.load(Ordering::SeqCst));
    }

    #[test]
    fn serve_stops_on_cancel_and_on_deadline() {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let stop = Arc::new(AtomicBool::new(false));
        let flag = stop.clone();
        let started = Instant::now();
        let server = std::thread::spawn(move || {
            serve(&listener, Instant::now() + Duration::from_secs(30), &flag)
        });
        std::thread::sleep(Duration::from_millis(200));
        stop.store(true, Ordering::SeqCst);
        assert_eq!(server.join().unwrap(), None);
        assert!(started.elapsed() < Duration::from_secs(5));

        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let never = AtomicBool::new(false);
        let started = Instant::now();
        assert_eq!(serve(&listener, Instant::now() + Duration::from_millis(300), &never), None);
        assert!(started.elapsed() >= Duration::from_millis(300));
        assert!(started.elapsed() < Duration::from_secs(5));
    }
}
