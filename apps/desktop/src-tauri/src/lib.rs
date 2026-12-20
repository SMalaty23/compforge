//! CompForge desktop shell.
//!
//! The webview does all the work with the TypeScript engine. Rust hands it the raw bytes
//! of the compdata and database files, and writes the files of an export into a new
//! folder. The reference data is only ever read: an export never lands inside it and
//! never replaces a file that is already there (CLAUDE.md section 0.2).

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::ipc::{InvokeBody, Request, Response};

/// What the app can load: the two folders and the `.txt` files in them (names without `.txt`).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DataListing {
    compdata_dir: String,
    db_dir: String,
    compdata: Vec<String>,
    db: Vec<String>,
}

/// True when `dir` looks like the repository's `reference/` folder.
fn is_reference_root(dir: &Path) -> bool {
    dir.join("stock").join("compobj.txt").is_file()
}

/// Where the reference data lives.
///
/// 1. `COMPFORGE_REFERENCE`, when it is set.
/// 2. A `reference/` folder next to or above the program or the working directory.
/// 3. The repository this program was built from.
///
/// There is no folder picker: the app works on the reference data it finds, and a project
/// is what the Builder adds on top of it.
fn reference_root() -> PathBuf {
    if let Some(dir) = std::env::var_os("COMPFORGE_REFERENCE") {
        return PathBuf::from(dir);
    }
    let mut starts: Vec<PathBuf> = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            starts.push(parent.to_path_buf());
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        starts.push(cwd);
    }
    for start in starts {
        for dir in start.ancestors() {
            let candidate = dir.join("reference");
            if is_reference_root(&candidate) {
                return candidate;
            }
        }
    }
    Path::new(env!("CARGO_MANIFEST_DIR")).join("..").join("..").join("..").join("reference")
}

fn data_dir(kind: &str) -> Result<PathBuf, String> {
    match kind {
        "compdata" => Ok(reference_root().join("stock")),
        "db" => Ok(reference_root().join("db")),
        other => Err(format!("unknown data kind \"{other}\" (known: compdata, db)")),
    }
}

/// A file name the webview may ask for: letters, digits and underscores only.
/// No dots, slashes or drive letters, so a request can never leave its folder.
fn is_safe_name(name: &str) -> bool {
    !name.is_empty() && name.len() <= 64 && name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
}

/// Names (without `.txt`) of the text files in a folder, sorted. A missing folder is an empty list.
fn list_txt(dir: &Path) -> Vec<String> {
    let mut names: Vec<String> = Vec::new();
    let Ok(entries) = fs::read_dir(dir) else {
        return names;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let is_txt = path
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| e.eq_ignore_ascii_case("txt"));
        if !is_txt {
            continue;
        }
        if let Some(stem) = path.file_stem().and_then(|s| s.to_str()) {
            if is_safe_name(stem) {
                names.push(stem.to_string());
            }
        }
    }
    names.sort();
    names
}

/// Find `<name>.txt` in a folder whatever its letter case (the stock files are lower case,
/// the database exports are mixed case).
fn find_txt(dir: &Path, name: &str) -> Option<PathBuf> {
    let entries = fs::read_dir(dir).ok()?;
    for entry in entries.flatten() {
        let path = entry.path();
        let stem_matches = path
            .file_stem()
            .and_then(|s| s.to_str())
            .is_some_and(|s| s.eq_ignore_ascii_case(name));
        let is_txt = path
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| e.eq_ignore_ascii_case("txt"));
        if stem_matches && is_txt && path.is_file() {
            return Some(path);
        }
    }
    None
}

#[tauri::command]
async fn list_data() -> Result<DataListing, String> {
    let compdata_dir = data_dir("compdata")?;
    let db_dir = data_dir("db")?;
    Ok(DataListing {
        compdata: list_txt(&compdata_dir),
        db: list_txt(&db_dir),
        compdata_dir: compdata_dir.display().to_string(),
        db_dir: db_dir.display().to_string(),
    })
}

/// The raw bytes of one file. The webview decodes them itself, exactly like the engine's
/// own loader does, so a file that is not valid UTF-8 is not silently changed on the way.
#[tauri::command]
async fn read_data_file(kind: String, name: String) -> Result<Response, String> {
    if !is_safe_name(&name) {
        return Err(format!("\"{name}\" is not a data file name"));
    }
    let dir = data_dir(&kind)?;
    let path = find_txt(&dir, &name).ok_or_else(|| format!("{name}.txt is not in {}", dir.display()))?;
    let bytes = fs::read(&path).map_err(|e| format!("could not read {}: {e}", path.display()))?;
    Ok(Response::new(bytes))
}

/// Where exports go (CLAUDE.md section 3).
///
/// 1. `COMPFORGE_EXPORTS`, when it is set.
/// 2. An `exports/` folder next to `reference/`.
fn exports_root() -> Result<PathBuf, String> {
    if let Some(dir) = std::env::var_os("COMPFORGE_EXPORTS") {
        return Ok(PathBuf::from(dir));
    }
    reference_root()
        .parent()
        .map(|dir| dir.join("exports"))
        .ok_or_else(|| "there is no folder next to the reference data to export into; set COMPFORGE_EXPORTS".to_string())
}

/// The name of one export's folder: letters, digits, `-` and `_`. No dots or slashes, so
/// it is always exactly one level under the exports folder.
fn is_export_folder(name: &str) -> bool {
    !name.is_empty() && name.len() <= 64 && name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

/// The folders an export sorts its files into: the compdata files, and the database tables
/// to import in FET. They are the engine's `EXPORT_DIRS`; a test of the app holds the two together.
const EXPORT_SUBFOLDERS: [&str; 2] = ["compdata", "squadfiles"];

/// A file name of an export: a plain name that ends in `.txt` or `.json`.
fn is_export_name(name: &str) -> bool {
    name.rsplit_once('.')
        .is_some_and(|(stem, ext)| is_safe_name(stem) && (ext == "txt" || ext == "json"))
}

/// A file an export may hold: a file name at the top of the export's folder, or in one of
/// the export's own two folders (`compdata/compobj.txt`, written with `/`). Nowhere else,
/// and never deeper.
fn is_export_file(file: &str) -> bool {
    match file.split_once('/') {
        None => is_export_name(file),
        Some((folder, name)) => EXPORT_SUBFOLDERS.contains(&folder) && is_export_name(name),
    }
}

/// `path` with links and `..` resolved as far as it exists, and the part that does not
/// exist yet put back on. It lets two folders be compared before either is made.
fn resolved(path: &Path) -> PathBuf {
    let mut at = if path.is_absolute() {
        path.to_path_buf()
    } else {
        std::env::current_dir().map(|dir| dir.join(path)).unwrap_or_else(|_| path.to_path_buf())
    };
    let mut missing: Vec<std::ffi::OsString> = Vec::new();
    loop {
        if let Ok(real) = fs::canonicalize(&at) {
            return missing.iter().rev().fold(real, |dir, part| dir.join(part));
        }
        let Some(name) = at.file_name().map(|name| name.to_os_string()) else {
            return path.to_path_buf();
        };
        missing.push(name);
        if !at.pop() {
            return path.to_path_buf();
        }
    }
}

/// The file one export call may write: `<exports>/<folder>/<file>`, every name checked,
/// and never inside the reference data. `file` is at the top of the export's folder or in
/// one of its own two folders.
fn export_target(exports: &Path, reference: &Path, folder: &str, file: &str) -> Result<PathBuf, String> {
    if !is_export_folder(folder) {
        return Err(format!("\"{folder}\" is not an export folder name"));
    }
    if !is_export_file(file) {
        return Err(format!("\"{file}\" is not an export file name"));
    }
    let dir = exports.join(folder);
    if resolved(&dir).starts_with(resolved(reference)) {
        return Err(format!("{} is inside the reference data, which is never written to", dir.display()));
    }
    // Part by part, so the path is the system's own whatever it puts between folders.
    Ok(file.split('/').fold(dir, |at, part| at.join(part)))
}

/// Write a file that is not there yet. A file that exists is never replaced.
fn write_new(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| format!("could not make the folder {}: {e}", dir.display()))?;
    }
    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
        .map_err(|e| match e.kind() {
            std::io::ErrorKind::AlreadyExists => format!("{} is already there, and an export never replaces a file", path.display()),
            _ => format!("could not write {}: {e}", path.display()),
        })?;
    file.write_all(bytes).map_err(|e| format!("could not write {}: {e}", path.display()))
}

/// A path as people write it: without the `\\?\` Windows puts in front of a resolved one.
fn plain(path: &Path) -> String {
    let text = path.display().to_string();
    match text.strip_prefix(r"\\?\") {
        Some(rest) if !rest.starts_with(r"UNC\") => rest.to_string(),
        _ => text,
    }
}

fn header<'r>(request: &'r Request<'_>, name: &str) -> Result<&'r str, String> {
    request
        .headers()
        .get(name)
        .and_then(|value| value.to_str().ok())
        .ok_or_else(|| format!("the {name} header is missing"))
}

/// Run the repository's painter on a validated export folder, off the UI thread.
#[tauri::command]
async fn paint_export(folder: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let target = export_target(&exports_root()?, &reference_root(), &folder, "kits.json")?;
        let tool = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../tools/kits/kits.py");
        let python = std::env::var_os("COMPFORGE_PYTHON").unwrap_or_else(|| "python".into());
        let dir = target.parent().unwrap();
        let assets = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../tools/scraper/export_assets.py");
        let result = std::process::Command::new(&python)
            .args(["-X", "utf8"]).arg(assets).arg(dir).arg("--db").arg(reference_root().join("db")).output()
            .map_err(|e| format!("Could not prepare names and logos: {e}"))?;
        if !result.status.success() {
            return Err(String::from_utf8_lossy(&result.stderr).trim().to_string());
        }
        let report = String::from_utf8_lossy(&result.stdout).trim().to_string();
        if !target.exists() && !dir.join("crests.json").exists() {
            return Ok(report);
        }
        let mut cmd = std::process::Command::new(python);
        cmd.args(["-X", "utf8"]).arg(tool);
        for (key, flag) in [("COMPFORGE_KITS_LIBRARY", "--library"), ("COMPFORGE_KITS_SAMPLE", "--sample")] {
            if let Some(value) = std::env::var_os(key) {
                cmd.arg(flag).arg(value);
            }
        }
        let output = cmd.arg("paint").arg(target.parent().unwrap()).output()
            .map_err(|e| format!("Could not start the kit maker: {e}"))?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        Ok(format!("{}\n{}", report, String::from_utf8_lossy(&output.stdout).trim()))
    }).await.map_err(|e| e.to_string())?
}

/// One file of an export. The bytes are the raw body of the call, exactly as they go to
/// disk; the folder and the file name come in two headers. Returns where the file is.
#[tauri::command]
async fn write_export_file(request: Request<'_>) -> Result<String, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("an export file is sent as raw bytes".to_string());
    };
    let folder = header(&request, "x-export-folder")?;
    let file = header(&request, "x-export-file")?;
    let path = export_target(&exports_root()?, &reference_root(), folder, file)?;
    write_new(&path, bytes)?;
    Ok(plain(&fs::canonicalize(&path).unwrap_or(path)))
}

/// An address inside the app, as the router writes it: `#/bracket/UEFA/C223?round=S16`.
fn is_route(value: &str) -> bool {
    value.starts_with("#/") && value.len() <= 256 && value.bytes().all(|b| b.is_ascii_graphic())
}

/// The screen to open on, from `COMPFORGE_START`. It lets a shortcut (or the screenshot
/// script) open the app straight on one competition. Anything that is not an address is ignored.
#[tauri::command]
fn start_route() -> Option<String> {
    std::env::var("COMPFORGE_START").ok().filter(|value| is_route(value))
}

pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![list_data, read_data_file, start_route, write_export_file, paint_export])
        .run(tauri::generate_context!())
        .expect("error while running CompForge");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn safe_names_are_plain_words() {
        assert!(is_safe_name("compobj"));
        assert!(is_safe_name("LanguageStrings1"));
        assert!(is_safe_name("default_teamsheets"));
    }

    #[test]
    fn names_that_could_leave_the_folder_are_refused() {
        for bad in ["", "..", "../compobj", "a/b", "a\\b", "C:compobj", "compobj.txt", "a b", "é"] {
            assert!(!is_safe_name(bad), "{bad:?} should be refused");
        }
        assert!(!is_safe_name(&"a".repeat(65)));
    }

    #[test]
    fn a_start_address_must_look_like_one() {
        assert!(is_route("#/bracket/UEFA/C223?round=S16"));
        assert!(is_route("#/competition/UEFA/ENGL/C201?view=structure&focus=S6/G1"));
        for bad in ["", "#", "bracket", "https://example.com", "#/a b", "#/a\nb", "#/é"] {
            assert!(!is_route(bad), "{bad:?} should be refused");
        }
        assert!(!is_route(&format!("#/{}", "a".repeat(300))));
    }

    #[test]
    fn export_names_are_plain() {
        assert!(is_export_folder("compforge-20261128-154210"));
        for bad in ["", ".", "..", "a/b", "a\\b", "C:x", "a.b", "a b"] {
            assert!(!is_export_folder(bad), "{bad:?} should be refused");
        }
        assert!(!is_export_folder(&"a".repeat(65)));

        for good in ["compobj.txt", "strings_to_add.txt", "project.json"] {
            assert!(is_export_file(good), "{good:?} should be allowed");
        }
        for bad in ["", "compobj", ".txt", "a.exe", "../a.txt", "a/b.txt", "a\\b.txt", "a.txt.exe", "a..txt", "a.b.txt", "a b.txt", "C:a.txt"] {
            assert!(!is_export_file(bad), "{bad:?} should be refused");
        }
    }

    #[test]
    fn an_export_file_is_at_the_top_or_in_one_of_the_two_folders() {
        for good in ["compdata/compobj.txt", "squadfiles/teams.txt", "squadfiles/default_teamsheets.txt"] {
            assert!(is_export_file(good), "{good:?} should be allowed");
        }
        for bad in [
            "other/compobj.txt", "Compdata/compobj.txt", "compdata/", "compdata", "/compobj.txt", "compdata//compobj.txt", "compdata/a/compobj.txt",
            "compdata/../compobj.txt", "../compdata/compobj.txt", "compdata\\compobj.txt", "compdata/compobj", "compdata/a.exe", "squadfiles/a b.txt",
        ] {
            assert!(!is_export_file(bad), "{bad:?} should be refused");
        }
    }

    #[test]
    fn an_export_never_lands_in_the_reference_data() {
        let reference = reference_root();
        assert!(export_target(&reference, &reference, "x", "compobj.txt").is_err());
        assert!(export_target(&reference.join("stock"), &reference, "x", "compobj.txt").is_err());
        // A way round through `..` is seen through as well.
        assert!(export_target(&reference.join("..").join("reference"), &reference, "x", "compobj.txt").is_err());

        let beside = reference.parent().unwrap().join("exports");
        let target = export_target(&beside, &reference, "compforge-test", "compobj.txt").unwrap();
        assert!(target.ends_with(Path::new("exports").join("compforge-test").join("compobj.txt")));
        let sorted = export_target(&beside, &reference, "compforge-test", "compdata/compobj.txt").unwrap();
        assert!(sorted.ends_with(Path::new("exports").join("compforge-test").join("compdata").join("compobj.txt")));
        assert!(export_target(&beside, &reference, "../reference", "compobj.txt").is_err());
        assert!(export_target(&beside, &reference, "compforge-test", "../compobj.txt").is_err());
        assert!(export_target(&beside, &reference, "compforge-test", "compdata/../../reference/stock/compobj.txt").is_err());
    }

    #[test]
    fn an_export_file_is_written_once_and_never_replaced() {
        let dir = std::env::temp_dir().join(format!("compforge-test-{}", std::process::id()));
        let path = dir.join("one").join("compobj.txt");
        write_new(&path, b"0,0,FIFA,FIFA,-1\r\n").unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"0,0,FIFA,FIFA,-1\r\n");

        let again = write_new(&path, b"changed").unwrap_err();
        assert!(again.contains("already there"), "{again}");
        assert_eq!(fs::read(&path).unwrap(), b"0,0,FIFA,FIFA,-1\r\n");
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_written_path_is_shown_the_way_people_write_it() {
        assert_eq!(plain(Path::new(r"\\?\C:\exports\a\compobj.txt")), r"C:\exports\a\compobj.txt");
        assert_eq!(plain(Path::new(r"\\?\UNC\server\share\a.txt")), r"\\?\UNC\server\share\a.txt");
        assert_eq!(plain(Path::new("/home/me/exports/a.txt")), "/home/me/exports/a.txt");
    }

    #[test]
    fn only_two_kinds_of_data_exist() {
        assert!(data_dir("compdata").is_ok());
        assert!(data_dir("db").is_ok());
        assert!(data_dir("../secrets").is_err());
    }

    #[test]
    fn the_stock_fixtures_are_found_and_listed() {
        let dir = data_dir("compdata").unwrap();
        let names = list_txt(&dir);
        assert_eq!(names.len(), 11, "expected the 11 compdata files in {}", dir.display());
        assert!(find_txt(&dir, "COMPOBJ").is_some());
        assert!(find_txt(&data_dir("db").unwrap(), "languagestrings1").is_some());
    }
}
