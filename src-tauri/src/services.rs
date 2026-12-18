use super::{err, Server};
use std::{
    io::Write,
    process::{Command, Stdio},
    time::Duration,
};
use tauri_plugin_updater::UpdaterExt;
use wait_timeout::ChildExt;

pub fn process(program: &str) -> Command {
    let mut c = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x08000000);
    }
    c.stdin(Stdio::null());
    c
}

fn ssh_result(message: &str) -> String {
    let m = message.to_lowercase();
    let text = if m.contains("identification has changed") {
        "Clé du serveur modifiée. Vérifie son empreinte avec l’administrateur."
    } else if m.contains("host key verification") || m.contains("not known") {
        "Identité du serveur inconnue. Vérifie son empreinte lors d’une connexion interactive."
    } else if m.contains("permission denied") {
        "Serveur joignable. Authentification par clé refusée ou mot de passe requis."
    } else if m.contains("resolve hostname") {
        "Nom d’hôte introuvable."
    } else if m.contains("connection refused") {
        "Connexion refusée sur ce port."
    } else if m.contains("timed out") {
        "Délai de connexion dépassé."
    } else {
        return format!(
            "Connexion non confirmée. {}",
            message.chars().take(350).collect::<String>()
        );
    };
    text.into()
}
#[tauri::command]
pub async fn test_ssh(server: Server) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let args = server.command()?;
        let mut c = process("ssh");
        #[cfg(test)]
        c.args(["-F", "none"]);
        c.args([
            "-T",
            "-o",
            "BatchMode=yes",
            "-o",
            "ConnectTimeout=6",
            "-o",
            "ConnectionAttempts=1",
            "-o",
            "StrictHostKeyChecking=yes",
            "-o",
            "UpdateHostKeys=no",
            "-o",
            "ClearAllForwardings=yes",
            "-o",
            "RemoteCommand=none",
        ])
        .args(&args.get_argv()[1..])
        .arg("exit 0")
        .env("LC_ALL", "C")
        .stdout(Stdio::null())
        .stderr(Stdio::piped());
        let mut child = c
            .spawn()
            .map_err(|e| format!("OpenSSH indisponible · {e}"))?;
        if child
            .wait_timeout(Duration::from_secs(10))
            .map_err(err)?
            .is_none()
        {
            let _ = child.kill();
            let _ = child.wait();
            return Err("Délai de connexion dépassé.".to_string());
        }
        let out = child.wait_with_output().map_err(err)?;
        if out.status.success() {
            Ok("Connexion SSH et authentification réussies.".into())
        } else {
            Err(ssh_result(&String::from_utf8_lossy(&out.stderr)))
        }
    })
    .await
    .map_err(err)?
}

#[tauri::command]
pub async fn account(provider: String, mode: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut c = process("git");
        c.arg("credential-manager");
        let gitlab = provider == "gitlab";
        match (provider.as_str(), mode.as_str()) {
            ("github", "list") => {
                c.args(["github", "list"]);
            }
            ("github", "browser") => {
                c.args(["github", "login", "--browser"]);
            }
            ("gitlab", "browser" | "select") => {
                c = process("git");
                if mode == "browser" {
                    c.args(["-c", "credential.gitLabAuthModes=browser"]);
                }
                c.args(["credential-manager", "get"])
                    .stdin(Stdio::piped())
                    .stdout(Stdio::piped());
            }
            _ => return Err("Fournisseur ou mode inconnu".to_string()),
        }
        c.current_dir(dirs::home_dir().ok_or("Dossier personnel absent")?);
        if gitlab {
            let mut child = c.spawn().map_err(err)?;
            child
                .stdin
                .take()
                .ok_or("Entrée GCM indisponible")?
                .write_all(b"protocol=https\nhost=gitlab.com\n\n")
                .map_err(err)?;
            // Keep the credential inside the GCM-to-GCM pipe, out of the webview and logs.
            let mut store = process("git")
                .args(["credential-manager", "store"])
                .current_dir(dirs::home_dir().ok_or("Dossier personnel absent")?)
                .stdin(child.stdout.take().ok_or("Sortie GCM indisponible")?)
                .stdout(Stdio::null())
                .spawn()
                .map_err(err)?;
            let stored = store.wait().map_err(err)?;
            if !child.wait().map_err(err)?.success() || !stored.success() {
                return Err(
                    "GitLab · connexion annulée ou Git Credential Manager indisponible".into(),
                );
            }
        } else {
            let out = c.output().map_err(err)?;
            if !out.status.success() {
                return Err(
                    "Connexion impossible. Vérifie Git Credential Manager ou réessaie.".into(),
                );
            }
            if mode == "list" {
                return Ok(String::from_utf8_lossy(&out.stdout).trim().to_owned());
            }
        }
        Ok("Compte HTTPS disponible via Git Credential Manager.".into())
    })
    .await
    .map_err(err)?
}

#[tauri::command]
pub async fn update_app(
    app: tauri::AppHandle,
    install: Option<String>,
) -> Result<Option<String>, String> {
    if app
        .config()
        .plugins
        .0
        .get("updater")
        .and_then(|v| v.get("pubkey"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .is_empty()
    {
        return Err("Cette compilation ne contient pas de clé de mise à jour. Utilise les installateurs GitHub Releases.".into());
    }
    let updater = app
        .updater_builder()
        .timeout(Duration::from_secs(if install.is_some() {
            180
        } else {
            15
        }))
        .build()
        .map_err(err)?;
    let candidate = match updater.check().await {
        Ok(candidate) => candidate,
        Err(tauri_plugin_updater::Error::ReleaseNotFound) => {
            return Err(
                "Aucune mise à jour publiée n’est accessible pour le moment sur GitHub Releases."
                    .into(),
            );
        }
        Err(e) => {
            return Err(format!(
                "Impossible de vérifier les mises à jour sur GitHub. {e}"
            ))
        }
    };
    if let Some(update) = candidate {
        let expected = format!(
            "https://github.com/srihane/stermi/releases/download/v{}/",
            update.version
        );
        if !update.download_url.as_str().starts_with(&expected) {
            return Err("Adresse de téléchargement inattendue. Mise à jour interrompue.".into());
        }
        if let Some(requested) = install {
            if requested != update.version {
                return Err(
                    "La version disponible a changé. Vérifie à nouveau les mises à jour.".into(),
                );
            }
            update
                .download_and_install(|_, _| {}, || {})
                .await
                .map_err(|e| format!("Échec de la mise à jour. {e}"))?;
            app.restart();
        }
        return Ok(Some(update.version));
    }
    if install.is_some() {
        return Err("Cette version n’est plus disponible.".into());
    }
    Ok(None)
}
#[test]
fn distinguishes_ssh_failures() {
    assert!(ssh_result("Permission denied").contains("joignable"));
    assert!(ssh_result("Host key verification failed").contains("inconnue"));
    assert!(ssh_result("REMOTE HOST IDENTIFICATION HAS CHANGED!").contains("modifiée"));
}
#[test]
fn rejects_non_ssh_service() {
    use std::net::TcpListener;
    let socket = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = socket.local_addr().unwrap().port();
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        if let Ok((mut client, _)) = socket.accept() {
            let _ = client.write_all(b"Not an SSH service\r\n");
            let _ = tx.send(());
        }
    });
    let result = tauri::async_runtime::block_on(test_ssh(Server {
        host: "127.0.0.1".into(),
        port: Some(port),
        user: String::new(),
    }));
    assert!(result.is_err());
    rx.recv_timeout(Duration::from_secs(2))
        .expect("OpenSSH did not reach the local test service");
}
