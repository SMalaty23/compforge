//! CompForge desktop shell.
//!
//! The webview does all the work with the TypeScript engine. Rust only hands it the raw
//! bytes of the compdata and database files. Everything here is read-only: nothing is
//! written, and the originals are never touched (CLAUDE.md section 0.2).

use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::ipc::Response;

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
/// M1 is read-only on the stock data, so there is no folder picker yet. The Builder (M3)
/// brings project files that name their own folders.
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
        .invoke_handler(tauri::generate_handler![list_data, read_data_file, start_route])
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
