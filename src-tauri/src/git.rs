use std::{
    path::{Path, PathBuf},
    process::Command,
};

#[derive(serde::Serialize)]
pub struct Repo {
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
        .filter_map(|s| Some((s.get(..2)?.trim().into(), s.get(3..)?.into())))
        .collect();
    let log = git(dir, &["log", "-8", "--format=%h %s"]).unwrap_or_default();
    let commits = log
        .lines()
        .filter_map(|s| s.split_once(' '))
        .map(|(h, s)| (h.into(), s.into()))
        .collect();
    Ok(Repo {
        branch,
        files,
        commits,
    })
}
#[tauri::command]
pub async fn status(cwd: PathBuf) -> Result<Repo, String> {
    inspect(&cwd)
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
    git(&dir, &["add", "."]).unwrap();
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
    std::fs::remove_dir_all(dir).unwrap();
}
