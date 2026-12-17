//! Polls metadata for known C: cache roots and keeps a rolling, local change history.

use super::{
    chain_has_reparse, classify, discover_seeds, is_reparse, normalize, now_ms, under, Seed,
};
use rusqlite::{params, Connection, OptionalExtension, Transaction};
use serde::Serialize;
use std::collections::HashMap;
use std::fs;
use std::io;
use std::os::windows::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::sync::{mpsc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

const DRIVE: &str = "c:\\";
const WINDOW_MS: u64 = 24 * 60 * 60 * 1000;
const REFRESH_INTERVAL: Duration = Duration::from_secs(5 * 60);
const MAX_ROOTS: usize = 32;
const MAX_ROOT_ENTRIES: usize = 20_000;
const MAX_SCAN_ENTRIES: usize = 100_000;
const SCAN_BUDGET: Duration = Duration::from_secs(8);
const EXAMPLE_LIMIT: usize = 5;

const SCHEMA: &str = "
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS cache_roots (
        root TEXT PRIMARY KEY,
        baseline_ms INTEGER NOT NULL,
        scanned_ms INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS cache_files (
        root TEXT REFERENCES cache_roots(root) ON DELETE CASCADE,
        path TEXT COLLATE NOCASE,
        size INTEGER NOT NULL,
        created INTEGER NOT NULL,
        missing_ms INTEGER,
        PRIMARY KEY (root, path)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS cache_changes (
        root TEXT,
        path TEXT COLLATE NOCASE,
        observed_ms INTEGER,
        before_size INTEGER,
        PRIMARY KEY (root, path, observed_ms),
        FOREIGN KEY (root, path) REFERENCES cache_files(root, path) ON DELETE CASCADE
            DEFERRABLE INITIALLY DEFERRED
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS cache_changes_time ON cache_changes(observed_ms);
    CREATE TEMP TABLE snapshot (
        path TEXT COLLATE NOCASE PRIMARY KEY,
        size INTEGER NOT NULL,
        created INTEGER NOT NULL,
        restored INTEGER NOT NULL
    ) WITHOUT ROWID;
";

struct ObservedFile {
    path: String,
    size: u64,
    created: u64,
}

#[derive(Clone)]
struct Restored {
    created: u64,
    at_ms: u64,
}

#[derive(Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct ChangeTotals {
    new_files: u64,
    new_bytes: u64,
    grown_files: u64,
    grown_bytes: u64,
}

impl ChangeTotals {
    fn add(&mut self, other: &Self) {
        self.new_files += other.new_files;
        self.new_bytes = self.new_bytes.saturating_add(other.new_bytes);
        self.grown_files += other.grown_files;
        self.grown_bytes = self.grown_bytes.saturating_add(other.grown_bytes);
    }

    fn bytes(&self) -> u64 {
        self.new_bytes.saturating_add(self.grown_bytes)
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct GrowthExample {
    path: String,
    new_file: bool,
    added_bytes: u64,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct GrowthRoot {
    path: String,
    current_bytes: u64,
    compared: bool,
    changes: ChangeTotals,
    examples: Vec<GrowthExample>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct GrowthGroup {
    label: String,
    kind: &'static str,
    changes: ChangeTotals,
    roots: Vec<GrowthRoot>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct GrowthReport {
    scanned_ms: u64,
    baseline_ms: u64,
    compared_roots: usize,
    skipped_roots: usize,
    changes: ChangeTotals,
    groups: Vec<GrowthGroup>,
}

#[derive(Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct GrowthStatus {
    scanning: bool,
    report: Option<GrowthReport>,
    error: Option<String>,
}

struct GrowthState {
    status: Mutex<GrowthStatus>,
    wake: mpsc::SyncSender<()>,
    restored: Mutex<HashMap<String, Restored>>,
}

pub(crate) fn start(app: AppHandle) {
    let (wake, requests) = mpsc::sync_channel(1);
    app.manage(GrowthState {
        status: Mutex::new(GrowthStatus::default()),
        wake,
        restored: Mutex::new(HashMap::new()),
    });
    std::thread::spawn(move || {
        // Let the main window start first. An explicit refresh can wake this delay.
        let _ = requests.recv_timeout(Duration::from_secs(3));
        loop {
            let state = app.state::<GrowthState>();
            publish(&app, &state, |status| status.scanning = true);
            let result = scan(&app, &state);
            publish(&app, &state, |status| {
                status.scanning = false;
                match result {
                    Ok(report) => {
                        status.report = Some(report);
                        status.error = None;
                    }
                    Err(error) => status.error = Some(error),
                }
            });
            if let Err(mpsc::RecvTimeoutError::Disconnected) =
                requests.recv_timeout(REFRESH_INTERVAL)
            {
                break;
            }
        }
    });
}

fn publish(app: &AppHandle, state: &GrowthState, update: impl FnOnce(&mut GrowthStatus)) {
    if let Ok(mut status) = state.status.lock() {
        update(&mut status);
        let _ = app.emit_to("main", "cleanup://cache-growth", &*status);
    }
}

pub(crate) fn request_refresh(app: &AppHandle) {
    if let Some(state) = app.try_state::<GrowthState>() {
        let _ = state.wake.try_send(());
    }
}

pub(crate) fn record_restore(app: &AppHandle, paths: &[PathBuf]) {
    if let Some(state) = app.try_state::<GrowthState>() {
        let at_ms = now_ms();
        if let Ok(mut restored) = state.restored.lock() {
            for path in paths {
                let key = normalize(path);
                if under(&key, DRIVE) {
                    if let Ok(meta) = fs::symlink_metadata(path) {
                        restored.insert(
                            key,
                            Restored {
                                created: meta.creation_time(),
                                at_ms,
                            },
                        );
                    }
                }
            }
        }
        let _ = state.wake.try_send(());
    }
}

#[tauri::command]
pub(crate) fn cleanup_cache_growth(app: AppHandle) -> GrowthStatus {
    app.try_state::<GrowthState>()
        .and_then(|state| state.status.lock().ok().map(|status| status.clone()))
        .unwrap_or_default()
}

#[tauri::command]
pub(crate) fn cleanup_refresh_cache_growth(app: AppHandle) {
    request_refresh(&app);
}

fn scan(app: &AppHandle, state: &GrowthState) -> Result<GrowthReport, String> {
    let data = app
        .path()
        .app_data_dir()
        .map_err(|_| "无法定位缓存观察数据目录")?;
    fs::create_dir_all(&data).map_err(|_| "无法创建缓存观察数据目录")?;
    let mut db = Connection::open(data.join("cache-growth.db")).map_err(database_error)?;
    db.busy_timeout(Duration::from_secs(2))
        .map_err(database_error)?;
    db.execute_batch(SCHEMA).map_err(database_error)?;
    let data = normalize(&data);
    let seeds = watch_roots(discover_seeds(Some(DRIVE)), &data);
    let skipped = seeds.len().saturating_sub(MAX_ROOTS);
    let deadline = Instant::now() + SCAN_BUDGET;
    let mut budget = MAX_SCAN_ENTRIES;
    let mut observed = Vec::new();
    for seed in seeds.into_iter().take(MAX_ROOTS) {
        let files = read_snapshot(&seed.path, &data, &mut budget, deadline);
        observed.push((seed, files));
    }
    let at = now_ms();
    let cutoff = at.saturating_sub(WINDOW_MS);
    let restored = state
        .restored
        .lock()
        .map_err(|_| "无法读取缓存观察状态")?
        .clone();
    let report =
        update_report(&mut db, observed, skipped, &restored, at, cutoff).map_err(database_error)?;
    if let Ok(mut restores) = state.restored.lock() {
        restores.retain(|_, value| value.at_ms > cutoff);
    }
    Ok(report)
}

fn database_error(error: rusqlite::Error) -> String {
    format!(
        "近期缓存记录读写失败（{}）",
        error
            .sqlite_error_code()
            .map_or_else(|| "数据库错误".to_string(), |code| format!("{code:?}"))
    )
}

fn watch_roots(seeds: Vec<Seed>, excluded: &str) -> Vec<Seed> {
    let paths: Vec<_> = seeds.iter().map(|seed| normalize(&seed.path)).collect();
    seeds
        .into_iter()
        .zip(&paths)
        .filter_map(|(seed, path)| {
            (!under(path, excluded)
                && !paths
                    .iter()
                    .any(|parent| parent != path && under(path, parent)))
            .then_some(seed)
        })
        .collect()
}

/// Only a completed snapshot can replace the previous baseline for this location.
fn read_snapshot(
    root: &Path,
    excluded: &str,
    budget: &mut usize,
    deadline: Instant,
) -> Option<Vec<ObservedFile>> {
    if *budget == 0 || Instant::now() >= deadline || chain_has_reparse(root) {
        return None;
    }
    let mut dirs = vec![root.to_path_buf()];
    let mut files = Vec::new();
    let mut entries_seen = 0;
    while let Some(dir) = dirs.pop() {
        if Instant::now() >= deadline {
            return None;
        }
        let meta = match fs::symlink_metadata(&dir) {
            Ok(meta) => meta,
            Err(error) if error.kind() == io::ErrorKind::NotFound && dir != root => continue,
            Err(_) => return None,
        };
        if is_reparse(&meta) || !meta.is_dir() {
            if dir == root {
                return None;
            }
            continue;
        }
        let entries = fs::read_dir(&dir).ok()?;
        for entry in entries {
            if *budget == 0 || entries_seen == MAX_ROOT_ENTRIES || Instant::now() >= deadline {
                return None;
            }
            *budget -= 1;
            entries_seen += 1;
            let path = entry.ok()?.path();
            let meta = match fs::symlink_metadata(&path) {
                Ok(meta) => meta,
                Err(error) if error.kind() == io::ErrorKind::NotFound => continue,
                Err(_) => return None,
            };
            if is_reparse(&meta) || classify(&path).is_err() {
                continue;
            }
            if meta.is_dir() && !under(&normalize(&path), excluded) {
                dirs.push(path);
            } else if meta.is_file() {
                files.push(ObservedFile {
                    path: path.to_string_lossy().into_owned(),
                    size: meta.len(),
                    created: meta.creation_time(),
                });
            }
        }
    }
    Some(files)
}

fn update_report(
    db: &mut Connection,
    observed: Vec<(Seed, Option<Vec<ObservedFile>>)>,
    skipped: usize,
    restored: &HashMap<String, Restored>,
    at: u64,
    cutoff: u64,
) -> rusqlite::Result<GrowthReport> {
    let tx = db.transaction()?;
    tx.execute(
        "DELETE FROM cache_changes WHERE observed_ms <= ?1",
        [cutoff],
    )?;
    tx.execute("DELETE FROM cache_files WHERE missing_ms <= ?1", [cutoff])?;
    tx.execute("DELETE FROM cache_roots WHERE scanned_ms < ?1", [cutoff])?;

    let mut report = GrowthReport {
        scanned_ms: at,
        baseline_ms: at,
        compared_roots: 0,
        skipped_roots: skipped,
        changes: ChangeTotals::default(),
        groups: Vec::new(),
    };
    for (seed, files) in observed {
        let Some(files) = files else {
            report.skipped_roots += 1;
            continue;
        };
        let root = normalize(&seed.path);
        let (baseline_ms, compared) = update_snapshot(&tx, &root, &files, restored, at, cutoff)?;
        let details = summarize_root(&tx, &root, &seed.path, files, compared)?;
        report.baseline_ms = report.baseline_ms.min(baseline_ms);
        report.compared_roots += usize::from(compared);
        report.changes.add(&details.changes);
        if let Some(group) = report
            .groups
            .iter_mut()
            .find(|group| group.label == seed.label && group.kind == seed.kind)
        {
            group.changes.add(&details.changes);
            group.roots.push(details);
        } else {
            report.groups.push(GrowthGroup {
                label: seed.label,
                kind: seed.kind,
                changes: details.changes.clone(),
                roots: vec![details],
            });
        }
    }
    report
        .groups
        .sort_by_key(|group| std::cmp::Reverse(group.changes.bytes()));
    tx.commit()?;
    Ok(report)
}

fn update_snapshot(
    tx: &Transaction<'_>,
    root: &str,
    files: &[ObservedFile],
    restored: &HashMap<String, Restored>,
    at: u64,
    cutoff: u64,
) -> rusqlite::Result<(u64, bool)> {
    let previous: Option<(u64, u64)> = tx
        .query_row(
            "SELECT baseline_ms, scanned_ms FROM cache_roots WHERE root = ?1",
            [root],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;
    if let Some((baseline, scanned)) = previous {
        if scanned >= at {
            return Ok((baseline, false));
        }
    }

    let baseline = previous.map_or(at, |(baseline, _)| baseline);
    tx.execute("DELETE FROM snapshot", [])?;
    {
        let mut insert = tx.prepare("INSERT OR REPLACE INTO snapshot VALUES (?1, ?2, ?3, ?4)")?;
        for file in files {
            let is_restore = !restored.is_empty()
                && restored
                    .get(&normalize(Path::new(&file.path)))
                    .is_some_and(|value| value.created == file.created && value.at_ms > cutoff);
            insert.execute(params![file.path, file.size, file.created, is_restore])?;
        }
    }

    tx.execute(
        "INSERT INTO cache_roots VALUES (?1, ?2, ?3)
         ON CONFLICT(root) DO UPDATE SET scanned_ms = excluded.scanned_ms",
        params![root, baseline, at],
    )?;
    if previous.is_some() {
        tx.execute(
            "DELETE FROM cache_changes WHERE root = ?1 AND path IN (
                SELECT s.path FROM snapshot s JOIN cache_files f
                  ON f.root = ?1 AND f.path = s.path WHERE f.created <> s.created
            )",
            [root],
        )?;
        tx.execute(
            "INSERT INTO cache_changes (root, path, observed_ms, before_size)
             SELECT ?1, s.path, ?2, CASE WHEN f.created = s.created THEN f.size END
             FROM snapshot s LEFT JOIN cache_files f ON f.root = ?1 AND f.path = s.path
             WHERE (f.created = s.created AND f.size <> s.size)
                OR (s.restored = 0 AND (f.path IS NULL OR f.created <> s.created))",
            params![root, at],
        )?;
    }
    tx.execute(
        "UPDATE cache_files SET missing_ms = ?2
         WHERE root = ?1 AND missing_ms IS NULL
           AND path NOT IN (SELECT path FROM snapshot)",
        params![root, at],
    )?;
    tx.execute(
        "INSERT INTO cache_files (root, path, size, created)
         SELECT ?1, path, size, created FROM snapshot WHERE true
         ON CONFLICT(root, path) DO UPDATE SET size = excluded.size, created = excluded.created, missing_ms = NULL
         WHERE size <> excluded.size OR created <> excluded.created OR missing_ms IS NOT NULL",
        [root],
    )?;
    Ok((baseline, previous.is_some()))
}

fn summarize_root(
    tx: &Transaction<'_>,
    root: &str,
    path: &Path,
    files: Vec<ObservedFile>,
    compared: bool,
) -> rusqlite::Result<GrowthRoot> {
    let mut result = GrowthRoot {
        path: path.to_string_lossy().into_owned(),
        current_bytes: files
            .iter()
            .map(|file| file.size)
            .fold(0, u64::saturating_add),
        compared,
        changes: ChangeTotals::default(),
        examples: Vec::new(),
    };
    let mut query = tx.prepare(
        "WITH first_observation AS (
            SELECT path, MIN(observed_ms) AS at FROM cache_changes WHERE root = ?1 GROUP BY path
         )
         SELECT f.path, f.size, c.before_size
         FROM first_observation o JOIN cache_changes c
              ON c.root = ?1 AND c.path = o.path AND c.observed_ms = o.at
         JOIN cache_files f ON f.root = ?1 AND f.path = o.path
         WHERE f.missing_ms IS NULL AND (c.before_size IS NULL OR f.size > c.before_size)
         ORDER BY f.size - COALESCE(c.before_size, 0) DESC, f.path",
    )?;
    let mut rows = query.query([root])?;
    while let Some(row) = rows.next()? {
        let size: u64 = row.get(1)?;
        let before: Option<u64> = row.get(2)?;
        let added = size - before.unwrap_or(0);
        let is_new = before.is_none();
        if is_new {
            result.changes.new_files += 1;
            result.changes.new_bytes = result.changes.new_bytes.saturating_add(added);
        } else {
            result.changes.grown_files += 1;
            result.changes.grown_bytes = result.changes.grown_bytes.saturating_add(added);
        }
        if result.examples.len() < EXAMPLE_LIMIT {
            result.examples.push(GrowthExample {
                path: row.get(0)?,
                new_file: is_new,
                added_bytes: added,
            });
        }
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    const ROOT: &str = r"C:\Example\Cache";

    fn seed(path: &str) -> Seed {
        Seed {
            path: PathBuf::from(path),
            label: "缓存".to_string(),
            kind: "app-cache",
            risk: "caution",
            note: "",
        }
    }

    fn file(name: &str, size: u64, created: u64) -> ObservedFile {
        ObservedFile {
            path: format!("{ROOT}\\{name}"),
            size,
            created,
        }
    }

    fn memory_db() -> Connection {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch(SCHEMA).unwrap();
        db
    }

    fn observe(
        db: &mut Connection,
        at: u64,
        files: Option<Vec<ObservedFile>>,
        restored: &HashMap<String, Restored>,
    ) -> GrowthReport {
        update_report(
            db,
            vec![(seed(ROOT), files)],
            0,
            restored,
            at,
            at.saturating_sub(WINDOW_MS),
        )
        .unwrap()
    }

    #[test]
    fn baseline_new_files_growth_and_shrink_use_rolling_sizes() {
        let mut db = memory_db();
        let restored = HashMap::new();
        let baseline = observe(&mut db, 1, Some(vec![file("old.bin", 100, 10)]), &restored);
        assert_eq!(baseline.compared_roots, 0);
        assert_eq!(baseline.changes.bytes(), 0);

        let growth = observe(
            &mut db,
            2,
            Some(vec![file("old.bin", 160, 10), file("new.bin", 80, 11)]),
            &restored,
        );
        assert_eq!(
            (growth.changes.new_files, growth.changes.new_bytes),
            (1, 80)
        );
        assert_eq!(
            (growth.changes.grown_files, growth.changes.grown_bytes),
            (1, 60)
        );
        assert_eq!(growth.groups[0].roots[0].current_bytes, 240);

        let shrunk = observe(
            &mut db,
            3,
            Some(vec![file("old.bin", 135, 10), file("new.bin", 80, 11)]),
            &restored,
        );
        assert_eq!(shrunk.changes.grown_bytes, 35);
        let expired = observe(
            &mut db,
            WINDOW_MS + 2,
            Some(vec![file("old.bin", 135, 10), file("new.bin", 80, 11)]),
            &restored,
        );
        assert_eq!(expired.changes.new_files, 0);
        assert_eq!(expired.changes.grown_files, 0);
    }

    #[test]
    fn incomplete_snapshot_preserves_last_complete_baseline() {
        let mut db = memory_db();
        let restored = HashMap::new();
        observe(&mut db, 1, Some(vec![file("old.bin", 100, 10)]), &restored);
        let incomplete = observe(&mut db, 2, None, &restored);
        assert_eq!(incomplete.skipped_roots, 1);
        assert!(incomplete.groups.is_empty());

        let growth = observe(&mut db, 3, Some(vec![file("old.bin", 130, 10)]), &restored);
        assert_eq!(growth.changes.new_files, 0);
        assert_eq!(growth.changes.grown_bytes, 30);
    }

    #[test]
    fn removing_and_restoring_cache_does_not_create_growth() {
        let mut db = memory_db();
        let mut restored = HashMap::new();
        observe(&mut db, 1, Some(vec![file("old.bin", 100, 10)]), &restored);
        let grown = observe(&mut db, 2, Some(vec![file("old.bin", 200, 10)]), &restored);
        assert_eq!(grown.changes.grown_bytes, 100);

        let removed = observe(&mut db, 3, Some(vec![]), &restored);
        assert_eq!(removed.changes.bytes(), 0);
        let same_file = observe(&mut db, 4, Some(vec![file("old.bin", 200, 10)]), &restored);
        assert_eq!(
            (same_file.changes.new_files, same_file.changes.grown_bytes),
            (0, 100)
        );

        let cross_volume_restore = file("old.bin", 200, 13);
        restored.insert(
            normalize(Path::new(&cross_volume_restore.path)),
            Restored {
                created: 13,
                at_ms: 5,
            },
        );
        let restored_report = observe(&mut db, 5, Some(vec![cross_volume_restore]), &restored);
        assert_eq!(restored_report.changes.bytes(), 0);

        let resized = observe(&mut db, 6, Some(vec![file("old.bin", 280, 13)]), &restored);
        assert_eq!(
            (resized.changes.new_files, resized.changes.grown_bytes),
            (0, 80)
        );
    }

    #[test]
    fn long_gap_establishes_fresh_baseline_and_nested_roots_are_deduped() {
        let mut db = memory_db();
        observe(
            &mut db,
            1,
            Some(vec![file("old.bin", 100, 10)]),
            &HashMap::new(),
        );
        let after_gap = observe(
            &mut db,
            WINDOW_MS + 2,
            Some(vec![file("new.bin", 200, 11)]),
            &HashMap::new(),
        );
        assert_eq!(after_gap.compared_roots, 0);
        assert_eq!(after_gap.changes.new_files, 0);
        let roots = watch_roots(
            vec![
                seed(r"C:\Example\Cache\Code Cache"),
                seed(ROOT),
                seed(r"C:\Example\CacheSibling"),
            ],
            r"c:\appdata",
        );
        assert_eq!(roots.len(), 2);
        assert_eq!(roots[0].path, Path::new(ROOT));
    }
}
