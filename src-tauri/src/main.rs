#![cfg_attr(
    all(target_os = "windows", not(debug_assertions)),
    windows_subsystem = "windows"
)]
mod git;
mod services;
use portable_pty::{native_pty_system, ChildKiller, CommandBuilder, MasterPty, PtySize};
use std::{
    collections::HashMap,
    io::{Read, Write},
    path::PathBuf,
    sync::Mutex,
    thread,
};
use tauri::{ipc::Channel, Manager, State};

struct Session {
    master: Box<dyn MasterPty + Send>,
    input: Box<dyn Write + Send>,
    killer: Box<dyn ChildKiller + Send + Sync>,
    #[cfg(target_os = "macos")]
    pid: Option<u32>,
}
impl Drop for Session {
    fn drop(&mut self) {
        let _ = self.killer.kill();
    }
}
type Sessions = Mutex<HashMap<u32, Session>>;
fn size(cols: u16, rows: u16) -> PtySize {
    PtySize {
        rows: rows.clamp(2, 500),
        cols: cols.clamp(2, 1000),
        pixel_width: 0,
        pixel_height: 0,
    }
}
fn err(e: impl ToString) -> String {
    e.to_string()
}

#[tauri::command]
fn profiles() -> Vec<(String, String)> {
    #[cfg(windows)]
    {
        let mut list = vec![
            ("PowerShell".into(), "powershell.exe".into()),
            ("CMD".into(), "cmd.exe".into()),
        ];
        if let Some(dir) = std::env::var_os("ProgramFiles") {
            let pwsh = PathBuf::from(dir).join("PowerShell/7/pwsh.exe");
            if pwsh.is_file() {
                list.push(("PowerShell 7".into(), pwsh.to_string_lossy().into()))
            }
        }
        if let Some(dir) = std::env::var_os("SystemRoot") {
            let wsl = PathBuf::from(dir).join("System32/wsl.exe");
            if wsl.is_file() {
                list.push(("WSL".into(), wsl.to_string_lossy().into()))
            }
        }
        for base in ["ProgramFiles", "LOCALAPPDATA"]
            .iter()
            .filter_map(std::env::var_os)
        {
            for rel in ["Git/bin/bash.exe", "Programs/Git/bin/bash.exe"] {
                let p = PathBuf::from(&base).join(rel);
                if p.is_file() {
                    list.push(("Git Bash".into(), p.to_string_lossy().into()));
                    return list;
                }
            }
        }
        list
    }
    #[cfg(not(windows))]
    {
        vec![
            ("zsh".into(), "/bin/zsh".into()),
            ("bash".into(), "/bin/bash".into()),
        ]
    }
}
#[tauri::command]
fn home() -> PathBuf {
    dirs::home_dir().unwrap_or_default()
}
#[tauri::command]
async fn folder() -> Option<PathBuf> {
    rfd::AsyncFileDialog::new()
        .pick_folder()
        .await
        .map(|p| p.path().into())
}

#[derive(serde::Deserialize)]
struct Server {
    host: String,
    user: String,
    port: Option<u16>,
}

impl Server {
    fn sftp(&self) -> Result<CommandBuilder, String> {
        self.command()?;
        let mut cmd = CommandBuilder::new("sftp");
        if let Some(port) = self.port {
            cmd.arg("-P");
            cmd.arg(port.to_string())
        }
        if !self.user.is_empty() {
            cmd.arg("-o");
            cmd.arg(format!("User={}", self.user))
        }
        if self.host.contains(':') {
            cmd.arg(format!("[{}]", self.host))
        } else {
            cmd.arg(&self.host)
        }
        Ok(cmd)
    }
    fn command(&self) -> Result<CommandBuilder, String> {
        let valid = |c: char| c.is_ascii_alphanumeric() || "._-".contains(c);
        if self.host.is_empty()
            || self.host.starts_with('-')
            || !(self.host.chars().all(valid) || self.host.parse::<std::net::Ipv6Addr>().is_ok())
            || self.user.starts_with('-')
            || !self.user.chars().all(valid)
            || self.port == Some(0)
        {
            return Err("Adresse, utilisateur ou port SSH invalide".into());
        }
        let mut cmd = CommandBuilder::new("ssh");
        if let Some(port) = self.port {
            cmd.arg("-p");
            cmd.arg(port.to_string());
        }
        if !self.user.is_empty() {
            cmd.arg("-l");
            cmd.arg(&self.user);
        }
        cmd.arg(&self.host);
        Ok(cmd)
    }
}

fn local_shell(profile: usize) -> Result<CommandBuilder, String> {
    let (name, path) = profiles().get(profile).cloned().ok_or("Profil inconnu")?;
    let mut cmd = CommandBuilder::new(path);
    match name.as_str() {
        "PowerShell"|"PowerShell 7" => cmd.args(["-NoLogo","-NoExit","-Command",
            r#"$global:StermiOldPrompt = $function:prompt; function global:prompt { if ($PWD.Provider.Name -eq 'FileSystem') { [Console]::Write("$([char]27)]9337;$($PWD.Path)$([char]7)") }; & $global:StermiOldPrompt }"#]),
        "CMD" => cmd.env("PROMPT", r"$E]9337;$P$E\$P$G"),
        "Git Bash" => {
            cmd.args(["--login", "-i"]);
            cmd.env("CHERE_INVOKING","1");
            cmd.env("PROMPT_COMMAND",r#"printf '\033]9337;%s\007' "$(pwd -W)""#);
        },
        "bash" | "zsh" => cmd.arg("-l"),
        _ => (),
    }
    Ok(cmd)
}

#[derive(serde::Deserialize)]
struct SessionOptions {
    id: u32,
    profile: usize,
    server: Option<Server>,
    sftp: bool,
    cwd: PathBuf,
    cols: u16,
    rows: u16,
}

#[tauri::command]
async fn open_session(
    options: SessionOptions,
    output: Channel<Vec<u8>>,
    sessions: State<'_, Sessions>,
) -> Result<(), String> {
    let SessionOptions {
        id,
        profile,
        server,
        sftp,
        cwd,
        cols,
        rows,
    } = options;
    let mut cmd = match server {
        Some(server) if sftp => server.sftp()?,
        Some(server) => server.command()?,
        None => local_shell(profile)?,
    };
    if !cwd.is_dir() {
        return Err("Dossier introuvable. Ouvre un autre dossier.".into());
    }
    cmd.cwd(cwd);
    cmd.env("TERM", "xterm-256color");
    cmd.env("COLORTERM", "truecolor");
    let pair = native_pty_system().openpty(size(cols, rows)).map_err(err)?;
    let mut reader = pair.master.try_clone_reader().map_err(err)?;
    let input = pair.master.take_writer().map_err(err)?;
    let mut child = pair.slave.spawn_command(cmd).map_err(err)?;
    drop(pair.slave);
    let session = Session {
        master: pair.master,
        input,
        killer: child.clone_killer(),
        #[cfg(target_os = "macos")]
        pid: child.process_id(),
    };
    sessions.lock().unwrap().insert(id, session);
    thread::spawn(move || {
        let mut buf = [0; 8192];
        while let Ok(n) = reader.read(&mut buf) {
            if n == 0 || output.send(buf[..n].to_vec()).is_err() {
                break;
            }
        }
        let _ = output.send(vec![]);
    });
    thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}
#[tauri::command]
fn write_session(id: u32, data: String, sessions: State<Sessions>) -> Result<(), String> {
    sessions
        .lock()
        .unwrap()
        .get_mut(&id)
        .ok_or("Session fermée")?
        .input
        .write_all(data.as_bytes())
        .map_err(err)
}
#[tauri::command]
fn resize(id: u32, cols: u16, rows: u16, sessions: State<Sessions>) -> Result<(), String> {
    sessions
        .lock()
        .unwrap()
        .get(&id)
        .ok_or("Session fermée")?
        .master
        .resize(size(cols, rows))
        .map_err(err)
}
#[tauri::command]
fn close_session(id: u32, sessions: State<Sessions>) {
    let removed = sessions.lock().unwrap().remove(&id);
    // Closing a ConPTY can block while its output is being drained.
    if let Some(session) = removed {
        thread::spawn(move || drop(session));
    }
}
#[tauri::command]
async fn session_dir(id: u32, app: tauri::AppHandle) -> Option<String> {
    let sessions = app.state::<Sessions>();
    #[cfg(target_os = "macos")]
    {
        let pid = sessions.lock().ok()?.get(&id)?.pid?;
        let out = services::process("/usr/sbin/lsof")
            .args(["-a", "-p", &pid.to_string(), "-d", "cwd", "-Fn"])
            .output()
            .ok()?;
        String::from_utf8_lossy(&out.stdout)
            .lines()
            .find_map(|s| s.strip_prefix('n').map(String::from))
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (id, sessions);
        None
    }
}
#[tauri::command]
fn smoke_mode() -> bool {
    cfg!(debug_assertions) && std::env::args().any(|a| a == "--smoke")
}
#[tauri::command]
fn smoke_trace(stage: String) {
    if smoke_mode() {
        eprintln!("smoke: {stage}")
    }
}
#[tauri::command]
fn finish_smoke(app: tauri::AppHandle, ok: bool) {
    if smoke_mode() {
        app.exit(if ok { 0 } else { 1 });
    }
}
fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(Sessions::default())
        .on_window_event(|w, e| {
            if matches!(e, tauri::WindowEvent::Destroyed) {
                w.state::<Sessions>().lock().unwrap().clear()
            }
        })
        .invoke_handler(tauri::generate_handler![
            smoke_mode,
            smoke_trace,
            finish_smoke,
            services::test_ssh,
            services::account,
            services::update_app,
            git::operation,
            git::clone_repo,
            session_dir,
            home,
            folder,
            profiles,
            open_session,
            write_session,
            resize,
            close_session,
            git::status
        ])
        .run(tauri::generate_context!())
        .expect("Démarrage impossible");
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn ssh_destinations() {
        for (host, valid) in [
            ("web-prod", true),
            ("::1", true),
            ("example.org", true),
            ("-V", false),
            ("host arg", false),
            ("a;b", false),
            ("", false),
        ] {
            let server = Server {
                host: host.into(),
                user: "sam".into(),
                port: Some(2222),
            };
            assert_eq!(server.command().is_ok(), valid);
        }
    }
    #[test]
    fn interactive_shell() {
        let pair = native_pty_system().openpty(size(90, 25)).unwrap();
        let mut cmd = CommandBuilder::new(if cfg!(windows) { "cmd.exe" } else { "/bin/sh" });
        if cfg!(windows) {
            cmd.args(["/d", "/q"])
        }
        let mut child = pair.slave.spawn_command(cmd).unwrap();
        drop(pair.slave);
        pair.master.resize(size(105, 35)).unwrap();
        assert_eq!(pair.master.get_size().unwrap().cols, 105);
        let mut reader = pair.master.try_clone_reader().unwrap();
        let mut writer = pair.master.take_writer().unwrap();
        writer
            .write_all(if cfg!(windows) {
                b"\x1b[1;1Recho STERMI_%OS%\r"
            } else {
                b"echo STERMI_$(uname)\n"
            })
            .unwrap();
        let (tx, rx) = std::sync::mpsc::channel();
        thread::spawn(move || {
            let mut data = Vec::new();
            let mut buf = [0; 1024];
            while let Ok(n) = reader.read(&mut buf) {
                if n == 0 {
                    break;
                }
                data.extend_from_slice(&buf[..n]);
                if String::from_utf8_lossy(&data).contains(if cfg!(windows) {
                    "STERMI_Windows_NT"
                } else {
                    "STERMI_Darwin"
                }) {
                    let _ = tx.send(());
                    break;
                }
            }
        });
        let ok = rx.recv_timeout(std::time::Duration::from_secs(8));
        let _ = child.kill();
        let _ = child.wait();
        ok.unwrap();
    }
}
