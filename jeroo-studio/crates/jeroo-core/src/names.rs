//! Assignment and file name cleaning (docs/PLAN.md §5.5).

/// Strip an upload-id prefix such as `964d6f54-` (8+ hex chars then `-`).
pub fn strip_upload_prefix(name: &str) -> &str {
    if let Some((head, rest)) = name.split_once('-') {
        if head.len() >= 8 && head.chars().all(|c| c.is_ascii_hexdigit()) && !rest.is_empty() {
            return rest;
        }
    }
    name
}

/// Assignment name from a PDF file name: drop the upload prefix, the
/// extension, a leading lab number such as `02b.` or `05d.`, and a trailing
/// version suffixes such as `_1` or `_2_1`
/// (matching the folder names in the course zip).
/// `964d6f54-02b.Beautify.pdf` -> `Beautify`, `05d.Real_Maze_1.pdf` -> `Real_Maze`.
pub fn assignment_name(pdf_file: &str) -> String {
    let base = pdf_file.rsplit(['/', '\\']).next().unwrap_or(pdf_file);
    let base = strip_upload_prefix(base);
    let stem = base
        .strip_suffix(".pdf")
        .or_else(|| base.strip_suffix(".PDF"))
        .unwrap_or(base);
    let stem = match stem.split_once('.') {
        Some((lab, rest)) if is_lab_number(lab) && !rest.is_empty() => rest,
        _ => stem,
    };
    let mut stem = stem;
    while let Some((head, tail)) = stem.rsplit_once('_') {
        if head.is_empty() || tail.is_empty() || !tail.chars().all(|c| c.is_ascii_digit()) {
            break;
        }
        stem = head;
    }
    stem.to_string()
}

fn is_lab_number(s: &str) -> bool {
    let digits = s.chars().take_while(|c| c.is_ascii_digit()).count();
    digits > 0 && s[digits..].chars().all(|c| c.is_ascii_alphabetic()) && s.len() - digits <= 2
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cleans_names() {
        assert_eq!(assignment_name("964d6f54-02b.Beautify.pdf"), "Beautify");
        assert_eq!(assignment_name("05d.Real_Maze_1.pdf"), "Real_Maze");
        assert_eq!(assignment_name("05b.Maze_Four_2.pdf"), "Maze_Four");
        assert_eq!(assignment_name("05a.Harvester_2_1.pdf"), "Harvester");
        assert_eq!(assignment_name("Plain.pdf"), "Plain");
        assert_eq!(strip_upload_prefix("7f530570-MazeFour.jev"), "MazeFour.jev");
        assert_eq!(strip_upload_prefix("Maze-Four.jev"), "Maze-Four.jev");
    }
}
