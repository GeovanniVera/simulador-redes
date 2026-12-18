//! Pure Rust network & hardware simulation engine for NetPulse.

pub mod commands;
pub mod hardware;
pub mod ip;
pub mod netplan;
pub mod simulation;
pub mod types;
pub mod vfs;

pub use commands::{execute_terminal_command, format_prompt_path};
pub use hardware::*;
pub use simulation::{create_seed_simulation, ApplyNetplanResult, NetworkSimulation, SendPacketOptions, SetIpConfigResult, NETPLAN_CONFIG_PATH};
pub use types::*;
pub use vfs::{resolve_vfs_path, NodeVfs, VfsEntry, VfsEntryKind};
