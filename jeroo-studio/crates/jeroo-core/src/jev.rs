//! `.jev` island maps: 24 text rows of 24 characters, row 0 at the top.
//! `.` clear, `N` net, `W` water, `F` flower. CRLF or LF, an optional
//! trailing blank line. Anything else is an error that names row and column.

use crate::island::{Cell, Island, SIZE};
use thiserror::Error;

#[derive(Debug, Error, PartialEq, Eq)]
pub enum JevError {
    #[error("map has {found} rows; a .jev map must have exactly 24")]
    RowCount { found: usize },
    #[error("row {row} has {found} characters; every row must have exactly 24")]
    RowLength { row: usize, found: usize },
    #[error("unknown character {ch:?} at row {row}, column {col}; expected one of . N W F")]
    UnknownChar { row: usize, col: usize, ch: char },
}

pub fn parse(text: &str) -> Result<Island, JevError> {
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let mut lines: Vec<&str> = text
        .split('\n')
        .map(|l| l.strip_suffix('\r').unwrap_or(l))
        .collect();
    // Allow trailing blank lines (a final newline yields one empty piece).
    while lines.last().is_some_and(|l| l.is_empty()) {
        lines.pop();
    }
    if lines.len() != SIZE {
        return Err(JevError::RowCount { found: lines.len() });
    }
    let mut island = Island::new();
    for (r, line) in lines.iter().enumerate() {
        let chars: Vec<char> = line.chars().collect();
        // Check characters first so a bad glyph is reported precisely.
        for (c, &ch) in chars.iter().enumerate().take(SIZE) {
            match Cell::from_char(ch) {
                Some(cell) => island.set((r as i32, c as i32), cell),
                None => return Err(JevError::UnknownChar { row: r, col: c, ch }),
            }
        }
        if chars.len() != SIZE {
            return Err(JevError::RowLength {
                row: r,
                found: chars.len(),
            });
        }
    }
    Ok(island)
}

/// Write a map with LF line endings and a trailing newline.
pub fn write(island: &Island) -> String {
    let mut s = String::with_capacity(SIZE * (SIZE + 1));
    for row in island.rows() {
        s.push_str(&row);
        s.push('\n');
    }
    s
}

#[cfg(test)]
mod tests {
    use super::*;

    fn blank() -> String {
        format!("{}\n", ".".repeat(24)).repeat(24)
    }

    #[test]
    fn roundtrip_blank() {
        let t = blank();
        assert_eq!(write(&parse(&t).unwrap()), t);
    }

    #[test]
    fn crlf_and_no_trailing_newline() {
        let t = blank().replace('\n', "\r\n");
        assert!(parse(&t).is_ok());
        let t2 = blank();
        assert!(parse(t2.trim_end()).is_ok());
    }

    #[test]
    fn unknown_char_names_row_and_col() {
        let mut rows: Vec<String> = (0..24).map(|_| ".".repeat(24)).collect();
        rows[3].replace_range(7..8, "J");
        let e = parse(&rows.join("\n")).unwrap_err();
        assert_eq!(
            e,
            JevError::UnknownChar {
                row: 3,
                col: 7,
                ch: 'J'
            }
        );
        assert_eq!(
            e.to_string(),
            "unknown character 'J' at row 3, column 7; expected one of . N W F"
        );
    }

    #[test]
    fn wrong_sizes() {
        let rows: Vec<String> = (0..23).map(|_| ".".repeat(24)).collect();
        assert_eq!(
            parse(&rows.join("\n")).unwrap_err(),
            JevError::RowCount { found: 23 }
        );
        let mut rows: Vec<String> = (0..24).map(|_| ".".repeat(24)).collect();
        rows[5].push('.');
        assert_eq!(
            parse(&rows.join("\n")).unwrap_err(),
            JevError::RowLength { row: 5, found: 25 }
        );
        let rows: Vec<String> = (0..25).map(|_| ".".repeat(24)).collect();
        assert_eq!(
            parse(&rows.join("\n")).unwrap_err(),
            JevError::RowCount { found: 25 }
        );
    }
}
