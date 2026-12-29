//! Keep the latest isolated turn in memory. Never reset the index or restore from HEAD.
use crate::sites::RestoreReport;
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    process::Command,
};

const UNSAFE: &str =
    "These files changed or couldn’t be verified. Undo stopped to protect your work.";
type Image = Option<Vec<u8>>;
const SNAPSHOT_LIMIT: usize = 32 * 1024 * 1024;

pub struct Turn {
    pub token: String,
    root: PathBuf,
    before: HashMap<PathBuf, Image>,
    after: HashMap<PathBuf, Image>,
    ignored: Vec<PathBuf>,
    index: Vec<u8>,
}

fn git(root: &Path, env: &str, args: &[&str]) -> Result<Vec<u8>, String> {
    let out = Command::new("git")
        .env("PATH", env)
        .current_dir(root)
        .args(args)
        .output()
        .map_err(|_| UNSAFE)?;
    if !out.status.success() {
        return Err(UNSAFE.into());
    }
    Ok(out.stdout)
}

fn image(path: &Path) -> Result<Image, String> {
    use std::os::unix::fs::MetadataExt;
    if path.parent().and_then(|p| p.canonicalize().ok()).as_deref() != path.parent() {
        return Err(UNSAFE.into());
    }
    match path.symlink_metadata() {
        Ok(m) if m.is_file() && m.nlink() == 1 && m.len() <= 4 * 1024 * 1024 => {
            fs::read(path).map(Some).map_err(|_| UNSAFE.into())
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        _ => Err(UNSAFE.into()),
    }
}

impl Turn {
    pub fn begin(path: &str, env: &str, token: String) -> Result<Self, String> {
        let root = Path::new(path).canonicalize().map_err(|_| UNSAFE)?;
        let index = git(&root, env, &["ls-files", "-s", "-z", "--", "."])?;
        let paths = git(
            &root,
            env,
            &["ls-files", "-co", "--exclude-standard", "-z", "--", "."],
        )?;
        let mut before = HashMap::new();
        // A later change to .gitignore must not make an existing file look newly created.
        let ignored = git(
            &root,
            env,
            &[
                "ls-files",
                "-o",
                "--ignored",
                "--exclude-standard",
                "--directory",
                "-z",
                "--",
                ".",
            ],
        )?;
        let ignored = std::str::from_utf8(&ignored)
            .map_err(|_| UNSAFE)?
            .split_terminator('\0')
            .map(|rel| root.join(rel))
            .collect();
        let mut budget = SNAPSHOT_LIMIT;
        for rel in std::str::from_utf8(&paths)
            .map_err(|_| UNSAFE)?
            .split_terminator('\0')
        {
            let path = root.join(rel);
            // Unsupported files stay unavailable. They must never be treated as new files.
            let data = if budget == 0 {
                None
            } else {
                image(&path).ok().flatten().filter(|v| v.len() <= budget)
            };
            budget -= data.as_ref().map_or(0, Vec::len);
            before.insert(path, data);
        }
        Ok(Self {
            token,
            root,
            before,
            after: HashMap::new(),
            ignored,
            index,
        })
    }

    pub fn finish(
        &mut self,
        files: &[String],
        created: &[String],
        env: &str,
    ) -> Result<(), String> {
        if !self.after.is_empty()
            || self.index != git(&self.root, env, &["ls-files", "-s", "-z", "--", "."])?
        {
            return Err(UNSAFE.into());
        }
        let mut after = HashMap::new();
        let mut budget = SNAPSHOT_LIMIT;
        for f in files {
            let path = self.root.join(f);
            let rel = path.strip_prefix(&self.root).map_err(|_| UNSAFE)?;
            if rel
                .components()
                .any(|c| !matches!(c, std::path::Component::Normal(_)))
            {
                return Err(UNSAFE.into());
            }
            match self.before.get(&path) {
                Some(Some(_)) => (),
                None if created.iter().any(|name| self.root.join(name) == path)
                    && !self.ignored.iter().any(|prefix| path.starts_with(prefix)) =>
                {
                    let name = rel.to_str().ok_or(UNSAFE)?;
                    if git(
                        &self.root,
                        env,
                        &[
                            "--literal-pathspecs",
                            "ls-files",
                            "-o",
                            "--exclude-standard",
                            "-z",
                            "--",
                            name,
                        ],
                    )? != format!("{name}\0").as_bytes()
                    {
                        return Err(UNSAFE.into());
                    }
                }
                _ => return Err(UNSAFE.into()),
            }
            let data = image(&path)?;
            budget = budget
                .checked_sub(data.as_ref().map_or(0, Vec::len))
                .ok_or(UNSAFE)?;
            after.insert(path, data);
        }
        self.before.retain(|p, _| after.contains_key(p));
        self.ignored.clear();
        self.after = after;
        Ok(())
    }

    pub fn restore(&self, env: &str) -> Result<RestoreReport, String> {
        if self.after.is_empty()
            || self.index != git(&self.root, env, &["ls-files", "-s", "-z", "--", "."])?
        {
            return Err(UNSAFE.into());
        }
        // Check the whole set before writing even one file.
        for (path, expected) in &self.after {
            if &image(path)? != expected {
                return Err(UNSAFE.into());
            }
        }
        let mut report = RestoreReport::default();
        for path in self.after.keys() {
            let name = path
                .strip_prefix(&self.root)
                .unwrap()
                .to_string_lossy()
                .into_owned();
            if let Some(Some(bytes)) = self.before.get(path) {
                fs::write(path, bytes).map_err(|e| e.to_string())?;
                report.restored.push(name);
            } else {
                fs::remove_file(path).map_err(|e| e.to_string())?;
                report.deleted.push(name);
            }
        }
        Ok(report)
    }
}

#[test]
fn restores_prior_edits_and_refuses_later_edits() {
    let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
    fs::create_dir(&dir).unwrap();
    let env = std::env::var("PATH").unwrap();
    git(&dir, &env, &["init", "-q"]).unwrap();
    let file = dir.join("home");
    fs::write(&file, "first").unwrap();
    git(&dir, &env, &["add", "home"]).unwrap();
    fs::write(&file, "second").unwrap();
    let mut turn = Turn::begin(dir.to_str().unwrap(), &env, "turn".into()).unwrap();
    fs::write(&file, "third").unwrap();
    fs::write(dir.join("new"), "new").unwrap();
    turn.finish(&["home".into(), "new".into()], &["new".into()], &env)
        .unwrap();
    fs::write(&file, "owner").unwrap();
    assert!(turn.restore(&env).is_err());
    assert!(dir.join("new").exists());
    assert_eq!(fs::read_to_string(&file).unwrap(), "owner");
    fs::write(&file, "third").unwrap();
    turn.restore(&env).unwrap();
    assert_eq!(fs::read_to_string(file).unwrap(), "second");
    assert!(!dir.join("new").exists());
    fs::write(dir.join(".gitignore"), "private/\n").unwrap();
    fs::create_dir(dir.join("private")).unwrap();
    let secret = dir.join("private/notes");
    fs::write(&secret, "keep").unwrap();
    let mut turn = Turn::begin(dir.to_str().unwrap(), &env, "turn".into()).unwrap();
    fs::remove_file(dir.join(".gitignore")).unwrap();
    assert!(turn
        .finish(&["private/notes".into()], &["private/notes".into()], &env)
        .is_err());
    assert_eq!(fs::read_to_string(secret).unwrap(), "keep");
    fs::remove_dir_all(dir).unwrap();
}
