use serde::{Deserialize, Serialize};
use sim_core::{
    builtin_os_isos, create_seed_simulation, execute_terminal_command, AssetRecord, CatalogItem,
    CommandExecutionResult, Employee, HardwareTelemetry, NetworkHealthSnapshot, NetworkLink,
    NetworkNode, NetworkSimulation, OsIsoImage, ServerRack, Ticket, TicketValidationResult,
    WorkbenchBuild,
};
use sim_missions::{load_catalog_from_file, load_manual_from_dir, ManualModule};
use sim_storage::{SaveSlotSummary, Storage, UserProfile};
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{Manager, State};

#[derive(Serialize, Deserialize)]
struct PersistedGameState {
    sim: NetworkSimulation,
    budget: u32,
}

struct AppState {
    sim: Mutex<NetworkSimulation>,
    storage: Mutex<Storage>,
    active_user: Mutex<Option<UserProfile>>,
    budget: Mutex<u32>,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

#[derive(Serialize)]
struct NodeView {
    #[serde(flatten)]
    node: NetworkNode,
    telemetry: HardwareTelemetry,
}

#[derive(Serialize)]
struct SimulationSnapshotView {
    nodes: Vec<NodeView>,
    links: Vec<NetworkLink>,
    employees: Vec<Employee>,
    tickets: Vec<Ticket>,
    assets: Vec<AssetRecord>,
    workbench_builds: Vec<WorkbenchBuild>,
    racks: Vec<ServerRack>,
    health: NetworkHealthSnapshot,
    budget: u32,
}

#[derive(Serialize)]
struct SessionPayload {
    user: UserProfile,
    state: SimulationSnapshotView,
    read_manual_topics: Vec<String>,
}

fn build_snapshot(sim: &NetworkSimulation, budget: u32) -> SimulationSnapshotView {
    let nodes = sim
        .nodes()
        .into_iter()
        .map(|n| {
            let traffic = sim.node_traffic_mbps(&n.id);
            let telemetry = n.compute_hardware_telemetry(traffic);
            NodeView {
                node: n.clone(),
                telemetry,
            }
        })
        .collect();

    SimulationSnapshotView {
        nodes,
        links: sim.links().into_iter().cloned().collect(),
        employees: sim.employees().into_iter().cloned().collect(),
        tickets: sim.tickets().into_iter().cloned().collect(),
        assets: sim.assets().to_vec(),
        workbench_builds: sim.workbench_builds().to_vec(),
        racks: sim.racks().to_vec(),
        health: sim.get_health_snapshot(),
        budget,
    }
}

fn autosave(state: &AppState) -> Result<(), String> {
    let active = state.active_user.lock().map_err(|e| e.to_string())?;
    let Some(user) = active.as_ref() else {
        return Ok(());
    };
    let sim = state.sim.lock().map_err(|e| e.to_string())?;
    let budget = *state.budget.lock().map_err(|e| e.to_string())?;
    let payload = PersistedGameState {
        sim: sim.clone(),
        budget,
    };
    let json = serde_json::to_string(&payload).map_err(|e| e.to_string())?;
    let storage = state.storage.lock().map_err(|e| e.to_string())?;
    storage
        .save_snapshot(&user.id, "default", "autosave", &json)
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn health_check() -> &'static str {
    "sim-backend-ready"
}

#[tauri::command]
fn list_users(state: State<'_, AppState>) -> Result<Vec<UserProfile>, String> {
    let storage = state.storage.lock().map_err(|e| e.to_string())?;
    storage.list_users().map_err(|e| e.to_string())
}

#[tauri::command]
fn get_session_user(state: State<'_, AppState>) -> Result<Option<UserProfile>, String> {
    let user = state.active_user.lock().map_err(|e| e.to_string())?;
    Ok(user.clone())
}

#[tauri::command]
fn register_user(
    state: State<'_, AppState>,
    username: String,
    display_name: String,
    password: String,
) -> Result<SessionPayload, String> {
    let user = {
        let storage = state.storage.lock().map_err(|e| e.to_string())?;
        storage
            .register_user(&username, &display_name, &password)
            .map_err(|e| e.to_string())?
    };

    let fresh_sim = create_seed_simulation();
    let initial_budget = 2500;
    let snap = build_snapshot(&fresh_sim, initial_budget);

    {
        let mut sim = state.sim.lock().map_err(|e| e.to_string())?;
        *sim = fresh_sim;
    }
    {
        let mut budget = state.budget.lock().map_err(|e| e.to_string())?;
        *budget = initial_budget;
    }
    {
        let mut active = state.active_user.lock().map_err(|e| e.to_string())?;
        *active = Some(user.clone());
    }

    autosave(&state)?;

    Ok(SessionPayload {
        user,
        state: snap,
        read_manual_topics: Vec::new(),
    })
}

#[tauri::command]
fn login_user(
    state: State<'_, AppState>,
    username: String,
    password: String,
) -> Result<SessionPayload, String> {
    let (user, saved, read_topics) = {
        let storage = state.storage.lock().map_err(|e| e.to_string())?;
        let user = storage
            .authenticate_user(&username, &password)
            .map_err(|e| e.to_string())?;
        let saved = storage
            .load_snapshot(&user.id, "default", "autosave")
            .map_err(|e| e.to_string())?;
        let read_topics = storage
            .get_read_manual_topics(&user.id)
            .map_err(|e| e.to_string())?;
        (user, saved, read_topics)
    };

    let mut persisted = saved
        .and_then(|slot| serde_json::from_str::<PersistedGameState>(&slot.snapshot_json).ok())
        .unwrap_or_else(|| PersistedGameState {
            sim: create_seed_simulation(),
            budget: 2500,
        });
    persisted.sim.backfill_initial_racks_and_assets();

    let snap = build_snapshot(&persisted.sim, persisted.budget);

    {
        let mut sim = state.sim.lock().map_err(|e| e.to_string())?;
        *sim = persisted.sim;
    }
    {
        let mut budget = state.budget.lock().map_err(|e| e.to_string())?;
        *budget = persisted.budget;
    }
    {
        let mut active = state.active_user.lock().map_err(|e| e.to_string())?;
        *active = Some(user.clone());
    }

    Ok(SessionPayload {
        user,
        state: snap,
        read_manual_topics: read_topics,
    })
}

#[tauri::command]
fn logout_user(state: State<'_, AppState>) -> Result<(), String> {
    autosave(&state)?;
    let mut active = state.active_user.lock().map_err(|e| e.to_string())?;
    *active = None;
    Ok(())
}

#[tauri::command]
fn list_save_slots(
    state: State<'_, AppState>,
    user_id: String,
) -> Result<Vec<SaveSlotSummary>, String> {
    let storage = state.storage.lock().map_err(|e| e.to_string())?;
    storage
        .list_save_slots(&user_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn load_save_slot(
    state: State<'_, AppState>,
    user_id: String,
    mission_id: String,
    slot_name: String,
) -> Result<SessionPayload, String> {
    let (user, saved, read_topics) = {
        let storage = state.storage.lock().map_err(|e| e.to_string())?;
        let user = storage
            .get_user_by_id(&user_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "Usuario no encontrado.".to_string())?;
        let saved = storage
            .load_snapshot(&user_id, &mission_id, &slot_name)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| format!("Savepoint '{slot_name}' no encontrado."))?;
        let read_topics = storage
            .get_read_manual_topics(&user.id)
            .map_err(|e| e.to_string())?;
        (user, saved, read_topics)
    };

    let mut persisted: PersistedGameState = serde_json::from_str(&saved.snapshot_json)
        .map_err(|e| format!("Error leyendo snapshot guardado: {e}"))?;
    persisted.sim.backfill_initial_racks_and_assets();

    let snap = build_snapshot(&persisted.sim, persisted.budget);

    {
        let mut sim = state.sim.lock().map_err(|e| e.to_string())?;
        *sim = persisted.sim;
    }
    {
        let mut budget = state.budget.lock().map_err(|e| e.to_string())?;
        *budget = persisted.budget;
    }
    {
        let mut active = state.active_user.lock().map_err(|e| e.to_string())?;
        *active = Some(user.clone());
    }

    Ok(SessionPayload {
        user,
        state: snap,
        read_manual_topics: read_topics,
    })
}

#[tauri::command]
fn save_named_slot(
    state: State<'_, AppState>,
    slot_name: String,
) -> Result<SaveSlotSummary, String> {
    let clean_name = slot_name.trim();
    if clean_name.is_empty() {
        return Err("El nombre del savepoint no puede estar vacío.".to_string());
    }

    let user = {
        let active = state.active_user.lock().map_err(|e| e.to_string())?;
        active
            .clone()
            .ok_or_else(|| "No hay una sesión de usuario activa.".to_string())?
    };

    let json = {
        let sim = state.sim.lock().map_err(|e| e.to_string())?;
        let budget = *state.budget.lock().map_err(|e| e.to_string())?;
        let payload = PersistedGameState {
            sim: sim.clone(),
            budget,
        };
        serde_json::to_string(&payload).map_err(|e| e.to_string())?
    };

    let storage = state.storage.lock().map_err(|e| e.to_string())?;
    let slot = storage
        .save_snapshot(&user.id, "default", clean_name, &json)
        .map_err(|e| e.to_string())?;

    Ok(SaveSlotSummary {
        id: slot.id,
        user_id: slot.user_id,
        mission_id: slot.mission_id,
        slot_name: slot.slot_name,
        updated_at: slot.updated_at,
    })
}

#[tauri::command]
fn delete_save_slot(state: State<'_, AppState>, slot_id: String) -> Result<bool, String> {
    let storage = state.storage.lock().map_err(|e| e.to_string())?;
    storage
        .delete_save_slot(&slot_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn exit_app(app: tauri::AppHandle, state: State<'_, AppState>) {
    let _ = autosave(&state);
    app.exit(0);
}

#[tauri::command]
fn set_user_theme(state: State<'_, AppState>, theme: String) -> Result<(), String> {
    let mut active = state.active_user.lock().map_err(|e| e.to_string())?;
    if let Some(user) = active.as_mut() {
        user.theme = theme.clone();
        let storage = state.storage.lock().map_err(|e| e.to_string())?;
        storage
            .set_user_theme(&user.id, &theme)
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn get_simulation_state(state: State<'_, AppState>) -> Result<SimulationSnapshotView, String> {
    let sim = state.sim.lock().map_err(|e| e.to_string())?;
    let budget = *state.budget.lock().map_err(|e| e.to_string())?;
    Ok(build_snapshot(&sim, budget))
}

#[derive(Serialize)]
struct TerminalResponse {
    result: CommandExecutionResult,
    state: SimulationSnapshotView,
}

#[tauri::command]
fn run_terminal_command(
    state: State<'_, AppState>,
    node_id: String,
    command: String,
    cwd: String,
) -> Result<TerminalResponse, String> {
    let (result, snap) = {
        let mut sim = state.sim.lock().map_err(|e| e.to_string())?;
        let budget = *state.budget.lock().map_err(|e| e.to_string())?;
        let result = execute_terminal_command(&command, &node_id, &mut sim, &cwd, now_ms());
        let snap = build_snapshot(&sim, budget);
        (result, snap)
    };
    if result.mutated_network {
        autosave(&state)?;
    }
    Ok(TerminalResponse {
        result,
        state: snap,
    })
}

#[tauri::command]
fn save_vfs_file(
    state: State<'_, AppState>,
    node_id: String,
    path: String,
    content: String,
) -> Result<usize, String> {
    let lines = {
        let mut sim = state.sim.lock().map_err(|e| e.to_string())?;
        let vfs = sim
            .get_node_vfs_mut(&node_id)
            .ok_or_else(|| format!("Nodo desconocido: {node_id}"))?;
        let lines = content.lines().count();
        vfs.write_file(&path, content);
        lines
    };
    autosave(&state)?;
    Ok(lines)
}

#[derive(Serialize)]
struct TicketValidationResponse {
    validation: TicketValidationResult,
    state: SimulationSnapshotView,
}

#[tauri::command]
fn validate_ticket(
    state: State<'_, AppState>,
    ticket_id: String,
) -> Result<TicketValidationResponse, String> {
    let (validation, snap) = {
        let mut sim = state.sim.lock().map_err(|e| e.to_string())?;
        let validation = sim.validate_ticket(&ticket_id, now_ms());
        let budget = *state.budget.lock().map_err(|e| e.to_string())?;
        let snap = build_snapshot(&sim, budget);
        (validation, snap)
    };
    autosave(&state)?;
    Ok(TicketValidationResponse {
        validation,
        state: snap,
    })
}

#[tauri::command]
fn toggle_service(
    state: State<'_, AppState>,
    node_id: String,
    service_id: String,
    enabled: bool,
) -> Result<SimulationSnapshotView, String> {
    let snap = {
        let mut sim = state.sim.lock().map_err(|e| e.to_string())?;
        sim.toggle_service(&node_id, &service_id, enabled)?;
        let budget = *state.budget.lock().map_err(|e| e.to_string())?;
        build_snapshot(&sim, budget)
    };
    autosave(&state)?;
    Ok(snap)
}

#[tauri::command]
fn reset_scenario(state: State<'_, AppState>) -> Result<SimulationSnapshotView, String> {
    let snap = {
        let mut sim = state.sim.lock().map_err(|e| e.to_string())?;
        *sim = create_seed_simulation();
        let mut budget = state.budget.lock().map_err(|e| e.to_string())?;
        *budget = 2500;
        build_snapshot(&sim, *budget)
    };
    autosave(&state)?;
    Ok(snap)
}

#[tauri::command]
fn get_read_manual_topics(
    state: State<'_, AppState>,
    user_id: String,
) -> Result<Vec<String>, String> {
    let storage = state.storage.lock().map_err(|e| e.to_string())?;
    storage
        .get_read_manual_topics(&user_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn mark_manual_topic_read(
    state: State<'_, AppState>,
    user_id: String,
    topic_id: String,
    read: bool,
) -> Result<(), String> {
    let storage = state.storage.lock().map_err(|e| e.to_string())?;
    storage
        .mark_manual_topic_read(&user_id, &topic_id, read)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn get_manual_modules() -> Vec<ManualModule> {
    let candidates = [
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../content/manual"),
        PathBuf::from("content/manual"),
    ];
    for path in candidates {
        if path.exists() {
            return load_manual_from_dir(path);
        }
    }
    Vec::new()
}

fn load_catalog_items() -> Result<Vec<CatalogItem>, String> {
    let candidates = [
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../content/catalog.toml"),
        PathBuf::from("content/catalog.toml"),
    ];
    for path in candidates {
        if path.exists() {
            return load_catalog_from_file(path).map(|c| c.items);
        }
    }
    Err("No se encontró content/catalog.toml".into())
}

#[tauri::command]
fn get_hardware_catalog() -> Result<Vec<CatalogItem>, String> {
    load_catalog_items()
}

#[derive(Serialize)]
struct AssetActionResponse {
    message: String,
    state: SimulationSnapshotView,
}

#[tauri::command]
fn buy_catalog_item(
    state: State<'_, AppState>,
    catalog_id: String,
    date_label: String,
) -> Result<AssetActionResponse, String> {
    let items = load_catalog_items()?;
    let item = items
        .into_iter()
        .find(|i| i.id == catalog_id)
        .ok_or_else(|| format!("Artículo no encontrado en catálogo: {catalog_id}"))?;

    let (asset, snap) = {
        let budget = *state.budget.lock().map_err(|e| e.to_string())?;
        let mut sim = state.sim.lock().map_err(|e| e.to_string())?;
        let asset = sim.add_purchased_asset(&item, &date_label);
        let snap = build_snapshot(&sim, budget);
        (asset, snap)
    };
    autosave(&state)?;
    Ok(AssetActionResponse {
        message: format!("Comprado {} ({}) -> enviado al Almacén.", asset.name, asset.id),
        state: snap,
    })
}

#[tauri::command]
fn install_asset(
    state: State<'_, AppState>,
    asset_id: String,
    node_id: String,
    date_label: String,
) -> Result<AssetActionResponse, String> {
    let (message, snap) = {
        let mut sim = state.sim.lock().map_err(|e| e.to_string())?;
        let message = sim.install_asset(&asset_id, &node_id, &date_label)?;
        let budget = *state.budget.lock().map_err(|e| e.to_string())?;
        let snap = build_snapshot(&sim, budget);
        (message, snap)
    };
    autosave(&state)?;
    Ok(AssetActionResponse { message, state: snap })
}

#[tauri::command]
fn uninstall_asset(
    state: State<'_, AppState>,
    asset_id: String,
) -> Result<AssetActionResponse, String> {
    let (message, snap) = {
        let mut sim = state.sim.lock().map_err(|e| e.to_string())?;
        let message = sim.uninstall_asset(&asset_id)?;
        let budget = *state.budget.lock().map_err(|e| e.to_string())?;
        let snap = build_snapshot(&sim, budget);
        (message, snap)
    };
    autosave(&state)?;
    Ok(AssetActionResponse { message, state: snap })
}

#[tauri::command]
fn mount_rack_asset(
    state: State<'_, AppState>,
    asset_id: String,
    rack_u: u8,
    date_label: String,
) -> Result<AssetActionResponse, String> {
    let (message, snap) = {
        let mut sim = state.sim.lock().map_err(|e| e.to_string())?;
        let message = sim.mount_rack_asset(&asset_id, rack_u, &date_label)?;
        let budget = *state.budget.lock().map_err(|e| e.to_string())?;
        let snap = build_snapshot(&sim, budget);
        (message, snap)
    };
    autosave(&state)?;
    Ok(AssetActionResponse { message, state: snap })
}

#[tauri::command]
fn move_node(
    state: State<'_, AppState>,
    node_id: String,
    x: f32,
    y: f32,
) -> Result<(), String> {
    {
        let mut sim = state.sim.lock().map_err(|e| e.to_string())?;
        sim.move_node(&node_id, x, y)?;
    }
    autosave(&state)?;
    Ok(())
}

#[tauri::command]
fn disconnect_link(
    state: State<'_, AppState>,
    link_id: String,
) -> Result<AssetActionResponse, String> {
    let (message, snap) = {
        let mut sim = state.sim.lock().map_err(|e| e.to_string())?;
        let message = sim.disconnect_link(&link_id)?;
        let budget = *state.budget.lock().map_err(|e| e.to_string())?;
        let snap = build_snapshot(&sim, budget);
        (message, snap)
    };
    autosave(&state)?;
    Ok(AssetActionResponse { message, state: snap })
}

#[tauri::command]
fn connect_cable_asset(
    state: State<'_, AppState>,
    asset_id: String,
    from_node_id: String,
    to_node_id: String,
    date_label: String,
) -> Result<AssetActionResponse, String> {
    let (message, snap) = {
        let mut sim = state.sim.lock().map_err(|e| e.to_string())?;
        let message = sim.connect_cable_asset(&asset_id, &from_node_id, &to_node_id, &date_label)?;
        let budget = *state.budget.lock().map_err(|e| e.to_string())?;
        let snap = build_snapshot(&sim, budget);
        (message, snap)
    };
    autosave(&state)?;
    Ok(AssetActionResponse { message, state: snap })
}

#[tauri::command]
fn get_os_isos() -> Vec<OsIsoImage> {
    builtin_os_isos()
}

#[tauri::command]
fn create_node_from_chassis(
    state: State<'_, AppState>,
    asset_id: String,
    rack_u: Option<u8>,
    date_label: String,
) -> Result<AssetActionResponse, String> {
    let (message, snap) = {
        let mut sim = state.sim.lock().map_err(|e| e.to_string())?;
        let message = sim.create_node_from_chassis(&asset_id, rack_u, &date_label)?;
        let budget = *state.budget.lock().map_err(|e| e.to_string())?;
        let snap = build_snapshot(&sim, budget);
        (message, snap)
    };
    autosave(&state)?;
    Ok(AssetActionResponse { message, state: snap })
}

#[tauri::command]
fn install_component_on_node(
    state: State<'_, AppState>,
    asset_id: String,
    target_node_id: String,
    date_label: String,
) -> Result<AssetActionResponse, String> {
    let (message, snap) = {
        let mut sim = state.sim.lock().map_err(|e| e.to_string())?;
        let message = sim.install_component_on_node(&asset_id, &target_node_id, &date_label)?;
        let budget = *state.budget.lock().map_err(|e| e.to_string())?;
        let snap = build_snapshot(&sim, budget);
        (message, snap)
    };
    autosave(&state)?;
    Ok(AssetActionResponse { message, state: snap })
}

#[tauri::command]
fn power_on_node_bios(
    state: State<'_, AppState>,
    node_id: String,
) -> Result<AssetActionResponse, String> {
    let (message, snap) = {
        let mut sim = state.sim.lock().map_err(|e| e.to_string())?;
        let message = sim.power_on_node_bios(&node_id)?;
        let budget = *state.budget.lock().map_err(|e| e.to_string())?;
        let snap = build_snapshot(&sim, budget);
        (message, snap)
    };
    autosave(&state)?;
    Ok(AssetActionResponse { message, state: snap })
}

#[tauri::command]
fn power_off_node(
    state: State<'_, AppState>,
    node_id: String,
) -> Result<AssetActionResponse, String> {
    let (message, snap) = {
        let mut sim = state.sim.lock().map_err(|e| e.to_string())?;
        let message = sim.power_off_node(&node_id)?;
        let budget = *state.budget.lock().map_err(|e| e.to_string())?;
        let snap = build_snapshot(&sim, budget);
        (message, snap)
    };
    autosave(&state)?;
    Ok(AssetActionResponse { message, state: snap })
}

#[tauri::command]
fn unmount_rack_node(
    state: State<'_, AppState>,
    node_id: String,
) -> Result<AssetActionResponse, String> {
    let (message, snap) = {
        let mut sim = state.sim.lock().map_err(|e| e.to_string())?;
        let message = sim.unmount_rack_node(&node_id)?;
        let budget = *state.budget.lock().map_err(|e| e.to_string())?;
        let snap = build_snapshot(&sim, budget);
        (message, snap)
    };
    autosave(&state)?;
    Ok(AssetActionResponse { message, state: snap })
}

#[tauri::command]
fn mount_iso_on_node(
    state: State<'_, AppState>,
    node_id: String,
    iso_id: String,
) -> Result<AssetActionResponse, String> {
    let (message, snap) = {
        let mut sim = state.sim.lock().map_err(|e| e.to_string())?;
        let message = sim.mount_iso_on_node(&node_id, &iso_id)?;
        let budget = *state.budget.lock().map_err(|e| e.to_string())?;
        let snap = build_snapshot(&sim, budget);
        (message, snap)
    };
    autosave(&state)?;
    Ok(AssetActionResponse { message, state: snap })
}

#[tauri::command]
fn start_workbench_build(
    state: State<'_, AppState>,
    chassis_asset_id: String,
    date_label: String,
) -> Result<AssetActionResponse, String> {
    let (message, snap) = {
        let mut sim = state.sim.lock().map_err(|e| e.to_string())?;
        let message = sim.start_workbench_build(&chassis_asset_id, &date_label)?;
        let budget = *state.budget.lock().map_err(|e| e.to_string())?;
        let snap = build_snapshot(&sim, budget);
        (message, snap)
    };
    autosave(&state)?;
    Ok(AssetActionResponse { message, state: snap })
}

#[tauri::command]
fn install_component_on_workbench(
    state: State<'_, AppState>,
    asset_id: String,
    workbench_id: String,
    date_label: String,
) -> Result<AssetActionResponse, String> {
    let (message, snap) = {
        let mut sim = state.sim.lock().map_err(|e| e.to_string())?;
        let message = sim.install_component_on_workbench(&asset_id, &workbench_id, &date_label)?;
        let budget = *state.budget.lock().map_err(|e| e.to_string())?;
        let snap = build_snapshot(&sim, budget);
        (message, snap)
    };
    autosave(&state)?;
    Ok(AssetActionResponse { message, state: snap })
}

#[tauri::command]
fn remove_component_from_workbench(
    state: State<'_, AppState>,
    workbench_id: String,
    slot_key: String,
) -> Result<AssetActionResponse, String> {
    let (message, snap) = {
        let mut sim = state.sim.lock().map_err(|e| e.to_string())?;
        let message = sim.remove_component_from_workbench(&workbench_id, &slot_key)?;
        let budget = *state.budget.lock().map_err(|e| e.to_string())?;
        let snap = build_snapshot(&sim, budget);
        (message, snap)
    };
    autosave(&state)?;
    Ok(AssetActionResponse { message, state: snap })
}

#[tauri::command]
fn add_rack_from_asset(
    state: State<'_, AppState>,
    asset_id: String,
    date_label: String,
) -> Result<AssetActionResponse, String> {
    let (message, snap) = {
        let mut sim = state.sim.lock().map_err(|e| e.to_string())?;
        let message = sim.add_rack_from_asset(&asset_id, &date_label)?;
        let budget = *state.budget.lock().map_err(|e| e.to_string())?;
        let snap = build_snapshot(&sim, budget);
        (message, snap)
    };
    autosave(&state)?;
    Ok(AssetActionResponse { message, state: snap })
}

#[tauri::command]
fn remove_rack(
    state: State<'_, AppState>,
    rack_id: String,
) -> Result<AssetActionResponse, String> {
    let (message, snap) = {
        let mut sim = state.sim.lock().map_err(|e| e.to_string())?;
        let message = sim.remove_rack(&rack_id)?;
        let budget = *state.budget.lock().map_err(|e| e.to_string())?;
        let snap = build_snapshot(&sim, budget);
        (message, snap)
    };
    autosave(&state)?;
    Ok(AssetActionResponse { message, state: snap })
}

#[tauri::command]
fn deploy_workbench_to_network(
    state: State<'_, AppState>,
    workbench_id: String,
    rack_id: Option<String>,
    rack_u: Option<u8>,
    date_label: String,
) -> Result<AssetActionResponse, String> {
    let (message, snap) = {
        let mut sim = state.sim.lock().map_err(|e| e.to_string())?;
        let message = sim.deploy_workbench_to_network(
            &workbench_id,
            rack_id.as_deref(),
            rack_u,
            &date_label,
        )?;
        let budget = *state.budget.lock().map_err(|e| e.to_string())?;
        let snap = build_snapshot(&sim, budget);
        (message, snap)
    };
    autosave(&state)?;
    Ok(AssetActionResponse { message, state: snap })
}

#[tauri::command]
fn install_os_on_node(
    state: State<'_, AppState>,
    node_id: String,
    slot_name: String,
) -> Result<AssetActionResponse, String> {
    let (message, snap) = {
        let mut sim = state.sim.lock().map_err(|e| e.to_string())?;
        let message = sim.install_os_on_node(&node_id, &slot_name)?;
        let budget = *state.budget.lock().map_err(|e| e.to_string())?;
        let snap = build_snapshot(&sim, budget);
        (message, snap)
    };
    autosave(&state)?;
    Ok(AssetActionResponse { message, state: snap })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("netpulse-sim"));
            std::fs::create_dir_all(&data_dir)?;
            let db_path = data_dir.join("netpulse.db");
            let storage = Storage::open(&db_path)?;

            app.manage(AppState {
                sim: Mutex::new(create_seed_simulation()),
                storage: Mutex::new(storage),
                active_user: Mutex::new(None),
                budget: Mutex::new(2500),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            health_check,
            list_users,
            get_session_user,
            register_user,
            login_user,
            logout_user,
            list_save_slots,
            load_save_slot,
            save_named_slot,
            delete_save_slot,
            exit_app,
            set_user_theme,
            get_simulation_state,
            run_terminal_command,
            save_vfs_file,
            validate_ticket,
            toggle_service,
            reset_scenario,
            get_read_manual_topics,
            mark_manual_topic_read,
            get_manual_modules,
            get_hardware_catalog,
            buy_catalog_item,
            install_asset,
            uninstall_asset,
            mount_rack_asset,
            connect_cable_asset,
            disconnect_link,
            move_node,
            get_os_isos,
            create_node_from_chassis,
            install_component_on_node,
            power_on_node_bios,
            mount_iso_on_node,
            install_os_on_node,
            power_off_node,
            unmount_rack_node,
            start_workbench_build,
            install_component_on_workbench,
            remove_component_from_workbench,
            deploy_workbench_to_network,
            add_rack_from_asset,
            remove_rack,
        ])
        .run(tauri::generate_context!())
        .expect("error while running NetPulse Tauri application");
}
