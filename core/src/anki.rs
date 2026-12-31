//! Reviews that you did in Anki, on this computer or on a phone that syncs with it. They count like answers
//! in a German break. Anki's own file is only ever read.
use crate::history::{History, Value};
use crate::os::dir;
use std::fs;
use std::path::{Path, PathBuf};

/// Anki has one collection for each profile. Empty if you do not use it.
pub fn collections() -> Vec<PathBuf> {
    let folder = dir("XDG_DATA_HOME", ".local/share").map(|d| d.join("Anki2"));
    let profiles = folder.ok().and_then(|f| fs::read_dir(f).ok());
    profiles
        .into_iter()
        .flatten()
        .flatten()
        .map(|profile| profile.path().join("collection.anki2"))
        .filter(|file| file.is_file())
        .collect()
}

/// Anki keeps its file to itself while it is open. What is not yet in it is in a second one until it closes.
fn open_now(collection: &Path) -> bool {
    let recent = collection.with_extension("anki2-wal");
    fs::metadata(recent).is_ok_and(|m| m.len() > 0)
}

/// As an address for SQLite, which then neither locks nor writes anything.
fn untouched(path: &Path) -> String {
    let plain = |b: u8| b.is_ascii_alphanumeric() || b"/-_.".contains(&b);
    let mut address = String::from("file:");
    for b in path.as_os_str().as_encoded_bytes() {
        if plain(*b) {
            address.push(char::from(*b));
        } else {
            address += &format!("%{b:02X}");
        }
    }
    address + "?immutable=1"
}

impl History {
    /// Takes over the reviews of the last month that are not here yet: when, and whether you knew it.
    pub fn anki(&self, collections: &[PathBuf]) -> Result<(), String> {
        for path in collections.iter().filter(|c| !open_now(c)) {
            let address = untouched(path);
            self.db.run("ATTACH ? AS anki", &[Value::Text(&address)])?;
            // Without an answer it was only moved to another day. Phones send theirs late, so the time of
            // the newest one says nothing.
            let taken = self.db.run(
                "INSERT INTO answers SELECT id / 1000 * 1000, 'anki:' || id, ease > 1 FROM anki.revlog
                 WHERE ease > 0 AND id > (unixepoch('now') - 30 * 86400) * 1000
                 AND 'anki:' || id NOT IN (SELECT card FROM answers)",
                &[],
            );
            self.db.run("DETACH anki", &[])?;
            taken?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::history::{now, scratch};
    use crate::os::random;

    #[test]
    fn reviews_are_taken_over_once() {
        let folder = std::env::temp_dir().join(format!("headrise #1 {}", random(4).unwrap()));
        fs::create_dir_all(&folder).unwrap();
        let path = folder.join("collection.anki2");
        let h = scratch();
        let anki = |sql: &str| {
            let file = Value::Text(path.to_str().unwrap());
            h.db.run("ATTACH ? AS made", &[file]).unwrap();
            h.db.script(sql).unwrap();
            h.db.script("DETACH made").unwrap();
        };
        let at = now();
        let old = at - 40 * 86_400_000;
        anki(&format!(
            "CREATE TABLE made.revlog (id INTEGER PRIMARY KEY, ease INTEGER);
             INSERT INTO made.revlog VALUES ({at}, 3), ({at} - 1, 1), ({at} - 2, 0), ({old}, 3)"
        ));
        let count = || {
            let sql = "SELECT count(*) || ' ' || sum(right) FROM answers";
            h.db.run(sql, &[]).unwrap().unwrap()
        };
        let all = [path.clone()];
        h.anki(&all).unwrap();
        h.anki(&all).unwrap();
        assert_eq!(count(), "2 1");
        // One from before, that a phone sent later.
        anki(&format!("INSERT INTO made.revlog VALUES ({at} - 5000, 4)"));
        // Not while Anki is open.
        let recent = folder.join("collection.anki2-wal");
        fs::write(&recent, "x").unwrap();
        h.anki(&all).unwrap();
        assert_eq!(count(), "2 1");
        fs::remove_file(recent).unwrap();
        h.anki(&all).unwrap();
        assert_eq!(count(), "3 2");
        assert!(h.anki(&[folder.join("none")]).is_err());
        h.anki(&all).unwrap();
        fs::remove_dir_all(folder).unwrap();
    }
}
