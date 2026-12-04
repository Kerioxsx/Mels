//! Island pictures read from a lab PDF (engine `vision.read`, M6). The
//! goal is built from them in M7; for now they are read, shown, corrected
//! and taught. User corrections are taught examples: the engine learns
//! from them and reads every picture again.

use crate::project::{fingerprint, Assignment};
use crate::verify::CrossCheck;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct FigJeroo {
    pub row: i32,
    pub col: i32,
    pub dir: String,
    #[serde(default)]
    pub confidence: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Figure {
    pub page: u32,
    /// Order of the picture on its page.
    pub index: u32,
    /// "start", "end" or "unknown".
    pub role: String,
    #[serde(default)]
    pub caption: String,
    /// The .jev the picture was matched to.
    #[serde(default)]
    pub map: Option<String>,
    /// 24 rows of `. N W F` (`?` outside the picture).
    pub rows: Vec<String>,
    #[serde(default)]
    pub jeroos: Vec<FigJeroo>,
    /// Per-cell confidence 0..1, 24x24.
    #[serde(default)]
    pub confidence: Vec<Vec<f32>>,
    /// Map cells read with low confidence.
    #[serde(default)]
    pub uncertain: Vec<[i32; 2]>,
    /// Tile looks learned from the matched map (else color rules or teaching).
    #[serde(default)]
    pub calibrated: bool,
    /// `{dr, dc, score, margin, ambiguous}`: map cell (r, c) is lattice
    /// cell (r + dr, c + dc) of the picture.
    #[serde(default)]
    pub align: Value,
    /// `{pitch, ox, oy, cols, rows, confidence}` in image pixels.
    #[serde(default)]
    pub lattice: Value,
    #[serde(default)]
    pub bbox: Vec<f64>,
    /// PNG (base64) of the picture; sent to the UI, never stored.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub image: Option<String>,
}

/// A taught or corrected cell, in picture-lattice coordinates.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Example {
    pub page: u32,
    pub index: u32,
    pub r: i32,
    pub c: i32,
    /// "clear", "net", "water", "flower", or "jeroo_N" / "jeroo_E" / ...
    pub cls: String,
}

pub const CLASSES: &[&str] = &[
    "clear", "net", "water", "flower", "jeroo_N", "jeroo_E", "jeroo_S", "jeroo_W",
];

/// What the pictures were read from: PDF, maps and taught examples.
pub fn source_key(a: &Assignment) -> Option<String> {
    let pdf = a.pdf.as_ref()?;
    let mut bytes = pdf.data.clone();
    let mut maps: Vec<_> = a.maps.iter().collect();
    maps.sort_by(|x, y| x.name.cmp(&y.name));
    for m in maps {
        bytes.extend(m.name.as_bytes());
        bytes.extend(&m.data);
    }
    bytes.extend(serde_json::to_vec(&a.examples).unwrap_or_default());
    Some(fingerprint(&bytes))
}

/// Read the assignment's pictures (with taught examples applied) and store
/// them, without images, on the assignment. Returns them with images when
/// asked (for the UI).
pub fn read_pictures(
    a: &mut Assignment,
    cc: &dyn CrossCheck,
    images: bool,
) -> Result<Vec<Figure>, String> {
    let pdf = a.pdf.as_ref().ok_or("no PDF")?;
    let maps: serde_json::Map<String, Value> = a
        .maps
        .iter()
        .map(|m| (m.name.clone(), Value::String(m.text())))
        .collect();
    let v = cc.vision_read(&pdf.data, &Value::Object(maps), &json!(a.examples), images)?;
    let figs: Vec<Figure> = serde_json::from_value(v["figures"].clone())
        .map_err(|e| format!("bad vision reply: {e}"))?;
    a.figures = figs
        .iter()
        .map(|f| Figure {
            image: None,
            ..f.clone()
        })
        .collect();
    a.figures_from = source_key(a);
    crate::goals::refresh(a);
    a.figures_note = v["notes"].as_array().filter(|n| !n.is_empty()).map(|n| {
        n.iter()
            .filter_map(Value::as_str)
            .collect::<Vec<_>>()
            .join("; ")
    });
    Ok(figs)
}

/// One-line summary for notes and the checks list.
pub fn summary(figs: &[Figure]) -> String {
    let starts = figs.iter().filter(|f| f.role == "start").count();
    let ends = figs.iter().filter(|f| f.role == "end").count();
    let unsure: usize = figs.iter().map(|f| f.uncertain.len()).sum();
    let mut s = format!("{starts} starting and {ends} ending picture(s)");
    if unsure > 0 {
        s += &format!(", {unsure} cell(s) to check");
    }
    s
}
