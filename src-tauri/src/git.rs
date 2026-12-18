use std::{
    path::{Path, PathBuf},
    process::Command,
};

#[derive(serde::Serialize)]
pub struct Repo {
    branches: Vec<String>,
    root: String,
    branch: String,
    files: Vec<(String, String)>,
    commits: Vec<(String, String)>,
}
fn git(dir: &Path, args: &[&str]) -> Result<String, String> {
    let mut c = Command::new("git");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x08000000);
    }
    let out = c
        .current_dir(dir)
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("LC_ALL", "C")
        .args(args)
        .output()
        .map_err(|e| format!("Git indisponible · {e}"))?;
    if !out.status.success() {
        let msg = String::from_utf8_lossy(&out.stderr);
        return Err(if msg.contains("not a git repository") {
            "Aucun dépôt Git dans ce dossier.".into()
        } else {
            msg.trim().into()
        });
    }
    Ok(String::from_utf8_lossy(&out.stdout).into())
}
fn inspect(dir: &Path) -> Result<Repo, String> {
    let data = git(
        dir,
        &["status", "--porcelain=v1", "-z", "--branch", "--no-renames"],
    )?;
    let mut records = data.split_terminator('\0');
    let root = git(dir, &["rev-parse", "--show-toplevel"])?
        .trim_end()
        .to_owned();
    let branches = git(dir, &["branch", "--format=%(refname:short)"])
        .unwrap_or_default()
        .lines()
        .map(String::from)
        .collect();
    let branch = records
        .next()
        .unwrap_or("")
        .trim_start_matches("## ")
        .split("...")
        .next()
        .unwrap_or("")
        .trim_start_matches("No commits yet on ")
        .to_string();
    let files = records
        .filter_map(|s| Some((s.get(..2)?.into(), s.get(3..)?.into())))
        .collect();
    let log = git(dir, &["log", "-8", "--format=%h %s"]).unwrap_or_default();
    let commits = log
        .lines()
        .filter_map(|s| s.split_once(' '))
        .map(|(h, s)| (h.into(), s.into()))
        .collect();
    Ok(Repo {
        root,
        branches,
        branch,
        files,
        commits,
    })
}
#[tauri::command]
pub async fn operation(cwd: PathBuf, action: String, value: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || run(&cwd, &action, &value))
        .await
        .map_err(|e| e.to_string())?
}
fn run(dir: &Path, action: &str, value: &str) -> Result<String, String> {
    let args: &[&str] = match action {
        "diff" => &[
            "--literal-pathspecs",
            "diff",
            "--no-ext-diff",
            "--no-textconv",
            "--",
            value,
        ],
        "cached" => &[
            "--literal-pathspecs",
            "diff",
            "--cached",
            "--no-ext-diff",
            "--no-textconv",
            "--",
            value,
        ],
        "stage" => &["--literal-pathspecs", "add", "--", value],
        "unstage" => &["--literal-pathspecs", "restore", "--staged", "--", value],
        "commit" if !value.trim().is_empty() => &["commit", "-m", value],
        "switch" if !value.starts_with('-') => &["switch", "--", value],
        "new" if !value.starts_with('-') => &["switch", "-c", value],
        "fetch" => &["fetch"],
        "pull" => &["pull", "--ff-only"],
        "push" => &["push"],
        "graph" => &["log", "--graph", "--oneline", "--decorate", "--all", "-80"],
        "stash" => &["stash", "push", "-m", value],
        "stashes" => &["stash", "list"],
        "apply" => &["stash", "apply"],
        _ => return Err("Opération inconnue ou argument invalide".into()),
    };
    git(dir, args)
}
#[tauri::command]
pub async fn status(cwd: PathBuf) -> Result<Repo, String> {
    tauri::async_runtime::spawn_blocking(move || inspect(&cwd))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn clone_repo(url: String) -> Result<Option<PathBuf>, String> {
    let remote = url.trim();
    let path = remote
        .strip_prefix("https://github.com/")
        .or_else(|| remote.strip_prefix("https://gitlab.com/"))
        .or_else(|| remote.strip_prefix("git@github.com:"))
        .or_else(|| remote.strip_prefix("git@gitlab.com:"))
        .ok_or("Choisis une URL GitHub ou GitLab HTTPS ou SSH.")?;
    if !path.contains('/')
        || path.split('/').any(|s| {
            s.is_empty()
                || s == "."
                || s == ".."
                || !s
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || "_.-".contains(c))
        })
    {
        return Err("Chemin de dépôt invalide.".into());
    }
    let name = path.rsplit('/').next().unwrap().trim_end_matches(".git");
    if name.is_empty() || name.starts_with('.') || name.starts_with('-') {
        return Err("Nom de dépôt invalide".into());
    }
    let Some(folder) = rfd::AsyncFileDialog::new()
        .set_title("Dossier parent du dépôt")
        .pick_folder()
        .await
    else {
        return Ok(None);
    };
    let dest = folder.path().join(name);
    if dest.exists() {
        return Err("Ce dossier existe déjà.".into());
    }
    let remote = remote.to_string();
    tauri::async_runtime::spawn_blocking(move || {
        git(
            folder.path(),
            &[
                "clone",
                "--",
                &remote,
                dest.to_str().ok_or("Chemin invalide")?,
            ],
        )?;
        Ok(Some(dest))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[test]
fn repository() {
    let dir = std::env::temp_dir().join(format!("stermi-test-{}", std::process::id()));
    std::fs::create_dir(&dir).unwrap();
    git(&dir, &["init", "-b", "main"]).unwrap();
    std::fs::write(dir.join("été test.txt"), "abc").unwrap();
    let repo = inspect(&dir).unwrap();
    assert_eq!(repo.branch, "main");
    assert_eq!(repo.files[0], ("??".into(), "été test.txt".into()));
    run(&dir, "stage", "été test.txt").unwrap();
    assert!(run(&dir, "cached", "été test.txt")
        .unwrap()
        .contains("+abc"));
    git(
        &dir,
        &[
            "-c",
            "user.name=Tests",
            "-c",
            "user.email=test@example.invalid",
            "-c",
            "commit.gpgSign=false",
            "-c",
            "core.hooksPath=disabled",
            "commit",
            "-m",
            "Premier",
        ],
    )
    .unwrap();
    let repo = inspect(&dir).unwrap();
    assert!(repo.files.is_empty());
    assert_eq!(repo.commits[0].1, "Premier");
    run(&dir, "new", "demo").unwrap();
    run(&dir, "switch", "main").unwrap();
    assert_eq!(inspect(&dir).unwrap().branches.len(), 2);
    std::fs::remove_dir_all(dir).unwrap();
}
