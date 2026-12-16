#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]
mod git;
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
        "PowerShell" => cmd.arg("-NoLogo"),
        "Git Bash" => cmd.args(["--login", "-i"]),
        "bash" | "zsh" => cmd.arg("-l"),
        _ => (),
    }
    Ok(cmd)
}

#[tauri::command]
async fn open_session(
    id: u32,
    profile: usize,
    server: Option<Server>,
    cwd: PathBuf,
    cols: u16,
    rows: u16,
    output: Channel<Vec<u8>>,
    sessions: State<'_, Sessions>,
) -> Result<(), String> {
    let mut cmd = match server {
        Some(server) => server.command()?,
        None => local_shell(profile)?,
    };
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
    sessions.lock().unwrap().remove(&id);
}
#[tauri::command]
fn smoke_mode() -> bool {
    cfg!(debug_assertions) && std::env::args().any(|a| a == "--smoke")
}
#[tauri::command]
fn finish_smoke(app: tauri::AppHandle, ok: bool) {
    if smoke_mode() {
        app.exit(if ok { 0 } else { 1 });
    }
}
fn main() {
    tauri::Builder::default()
        .manage(Sessions::default())
        .on_window_event(|w, e| {
            if matches!(e, tauri::WindowEvent::Destroyed) {
                w.state::<Sessions>().lock().unwrap().clear()
            }
        })
        .invoke_handler(tauri::generate_handler![
            smoke_mode,
            finish_smoke,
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
