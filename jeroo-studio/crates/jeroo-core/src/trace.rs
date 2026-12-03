//! Structured trace of a run, one event per primitive action. Drives the
//! animation in the UI and lets playback scrub in both directions.
//! Jeroo ids are 0-based indexes in creation order.

use crate::island::Dir;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WarnKind {
    /// plant() with no flowers in the pouch.
    PlantNoFlower,
    /// plant() on a cell that already holds a flower.
    PlantOnFlower,
    /// pick() where there is no flower (unverified behaviour: no-op).
    PickNoFlower,
    /// toss() with no flowers (unverified behaviour: no-op).
    TossNoFlower,
    /// give() with no flowers (unverified behaviour: no-op).
    GiveNoFlower,
    /// give() with no Jeroo in that direction (unverified behaviour: no-op).
    GiveNoJeroo,
}

impl WarnKind {
    pub fn message(self) -> &'static str {
        match self {
            WarnKind::PlantNoFlower => "plant() with no flowers in the pouch",
            WarnKind::PlantOnFlower => "plant() on a cell that already has a flower",
            WarnKind::PickNoFlower => "pick() where there is no flower",
            WarnKind::TossNoFlower => "toss() with no flowers in the pouch",
            WarnKind::GiveNoFlower => "give() with no flowers in the pouch",
            WarnKind::GiveNoJeroo => "give() with no Jeroo in that direction",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CrashCause {
    Net,
    Water,
    Jeroo,
    OffIsland,
}

impl CrashCause {
    pub fn message(self) -> &'static str {
        match self {
            CrashCause::Net => "hopped into a net",
            CrashCause::Water => "hopped into the water",
            CrashCause::Jeroo => "hopped onto another Jeroo",
            CrashCause::OffIsland => "hopped off the island into the sea",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case", tag = "type")]
pub enum Event {
    Spawn {
        jeroo: u8,
        name: String,
        at: (u8, u8),
        dir: Dir,
        flowers: i64,
    },
    Hop {
        jeroo: u8,
        from: (u8, u8),
        to: (u8, u8),
    },
    Turn {
        jeroo: u8,
        from: Dir,
        to: Dir,
    },
    Pick {
        jeroo: u8,
        at: (u8, u8),
    },
    Plant {
        jeroo: u8,
        at: (u8, u8),
    },
    Toss {
        jeroo: u8,
        target: (i16, i16),
        net_removed: bool,
    },
    Give {
        from: u8,
        to: u8,
    },
    Warn {
        jeroo: u8,
        kind: WarnKind,
        at: (u8, u8),
    },
    Crash {
        jeroo: u8,
        cause: CrashCause,
        at: (i16, i16),
    },
    /// A statement began executing (for editor highlighting).
    Line {
        method: String,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TraceStep {
    /// 1-based source line responsible for this event.
    pub line: u32,
    #[serde(flatten)]
    pub event: Event,
}
