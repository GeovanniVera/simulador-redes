//! Pure Rust Ubuntu Linux CLI interpreter for NetPulse.

use crate::ip::mask_to_prefix;
use crate::simulation::{NetworkSimulation, SendPacketOptions, NETPLAN_CONFIG_PATH};
use crate::types::{CommandExecutionResult, NodeType, PacketResult, Protocol};
use crate::vfs::{resolve_vfs_path, VfsEntryKind};

pub fn format_prompt_path(cwd: &str) -> String {
    if cwd == "/root" {
        "~".to_string()
    } else if let Some(rest) = cwd.strip_prefix("/root/") {
        format!("~/{rest}")
    } else {
        cwd.to_string()
    }
}

fn empty_result(ok: bool) -> CommandExecutionResult {
    CommandExecutionResult {
        ok,
        output: Vec::new(),
        mutated_network: false,
        clear_terminal: false,
        new_cwd: None,
        open_editor_path: None,
        editor_content: None,
        editor_is_new: false,
        packets: Vec::new(),
    }
}

pub fn execute_terminal_command(
    command_string: &str,
    node_id: &str,
    sim: &mut NetworkSimulation,
    cwd: &str,
    now: u64,
) -> CommandExecutionResult {
    let trimmed = command_string.trim();
    if trimmed.is_empty() {
        return empty_result(true);
    }

    let mut tokens: Vec<&str> = trimmed.split_whitespace().collect();
    if tokens.first().is_some_and(|t| t.eq_ignore_ascii_case("sudo")) {
        tokens.remove(0);
        if tokens.is_empty() {
            let mut res = empty_result(false);
            res.output = vec![
                "Uso: sudo <comando>   (ej. sudo netplan apply, sudo nano /etc/netplan/01-netcfg.yaml)"
                    .to_string(),
            ];
            return res;
        }
    }

    let cmd = tokens[0].to_lowercase();
    let args = &tokens[1..];

    if sim.get_node(node_id).is_none() {
        let mut res = empty_result(false);
        res.output = vec![format!("[ERR] Sesión inválida: el nodo \"{node_id}\" no existe.")];
        return res;
    }

    match cmd.as_str() {
        "help" => {
            let mut res = empty_result(true);
            res.output = vec![
                "Comandos Ubuntu disponibles:".into(),
                "  Archivos y /etc:".into(),
                "    ls [-la] [ruta]             Lista archivos y directorios".into(),
                "    cd [ruta]                   Cambia de directorio".into(),
                "    pwd                         Muestra el directorio actual".into(),
                "    cat <archivo>               Muestra el contenido de un archivo".into(),
                "    nano <archivo>              Abre el editor en terminal".into(),
                "  Red Ubuntu (Netplan & iproute2):".into(),
                "    ip a | ip r | ip link       Interfaces, rutas y estado físico".into(),
                "    netplan apply | get         Valida y aplica /etc/netplan/01-netcfg.yaml".into(),
                "  Diagnóstico y Hardware:".into(),
                "    ping [-c N] <ip|host>       Envía N paquetes ICMP y resuelve DNS".into(),
                "    dig <dominio>               Consulta registro A al servidor DNS (:53)".into(),
                "    ss -tulnp                   Puertos TCP/UDP en escucha".into(),
                "    systemctl status <unidad>   Estado de un servicio".into(),
                "    free [-h]                   Uso de memoria RAM del nodo".into(),
                "    lscpu                       Información de CPU y slots NIC".into(),
                "    ethtool <interfaz>          Velocidad negociada y enlace físico".into(),
                "    whoami | hostname | clear   Utilidades".into(),
            ];
            res
        }
        "clear" => {
            let mut res = empty_result(true);
            res.clear_terminal = true;
            res
        }
        "whoami" => {
            let mut res = empty_result(true);
            res.output = vec!["root".to_string()];
            res
        }
        "hostname" => {
            let mut res = empty_result(true);
            let hn = sim.get_node(node_id).map(|n| n.hostname.clone()).unwrap_or_default();
            res.output = vec![hn];
            res
        }
        "pwd" => {
            let mut res = empty_result(true);
            res.output = vec![cwd.to_string()];
            res
        }
        "cd" => {
            let target = args.first().copied().unwrap_or("~");
            let next_path = resolve_vfs_path(cwd, target, "/root");
            let Some(vfs) = sim.get_node_vfs(node_id) else {
                return empty_result(false);
            };
            if vfs.is_dir(&next_path) {
                let mut res = empty_result(true);
                res.new_cwd = Some(next_path);
                res
            } else {
                let mut res = empty_result(false);
                res.output = vec![format!("bash: cd: {target}: No existe el archivo o directorio")];
                res
            }
        }
        "ls" => {
            let mut show_long = false;
            let mut target_arg = None;
            for &arg in args {
                if arg.starts_with('-') {
                    if arg.contains('l') || arg.contains('a') {
                        show_long = true;
                    }
                } else {
                    target_arg = Some(arg);
                }
            }
            let target_path = target_arg
                .map(|t| resolve_vfs_path(cwd, t, "/root"))
                .unwrap_or_else(|| cwd.to_string());
            let Some(vfs) = sim.get_node_vfs(node_id) else {
                return empty_result(false);
            };
            let Some(entries) = vfs.list_dir(&target_path) else {
                let mut res = empty_result(false);
                res.output = vec![format!(
                    "ls: no se puede acceder a '{}': No existe el archivo o directorio",
                    target_arg.unwrap_or(".")
                )];
                return res;
            };
            let mut res = empty_result(true);
            if show_long {
                res.output.push(format!("total {}", entries.len()));
                for e in entries {
                    let kind_char = if e.kind == VfsEntryKind::Dir { 'd' } else { '-' };
                    let suffix = if e.kind == VfsEntryKind::Dir { "/" } else { "" };
                    res.output.push(format!(
                        "{kind_char}rw-r--r-- 1 root root {:>6} {}{}",
                        e.size, e.name, suffix
                    ));
                }
            } else {
                let line = entries
                    .into_iter()
                    .map(|e| {
                        if e.kind == VfsEntryKind::Dir {
                            format!("{}/", e.name)
                        } else {
                            e.name
                        }
                    })
                    .collect::<Vec<_>>()
                    .join("  ");
                if !line.is_empty() {
                    res.output.push(line);
                }
            }
            res
        }
        "cat" => {
            let Some(&target) = args.first() else {
                let mut res = empty_result(false);
                res.output = vec!["Uso: cat <archivo>".to_string()];
                return res;
            };
            let resolved = resolve_vfs_path(cwd, target, "/root");
            let Some(vfs) = sim.get_node_vfs(node_id) else {
                return empty_result(false);
            };
            if vfs.is_dir(&resolved) {
                let mut res = empty_result(false);
                res.output = vec![format!("cat: {target}: Es un directorio")];
                return res;
            }
            if let Some(content) = vfs.read_file(&resolved) {
                let mut res = empty_result(true);
                res.output = content.lines().map(str::to_string).collect();
                res
            } else {
                let mut res = empty_result(false);
                res.output = vec![format!("cat: {target}: No existe el archivo o directorio")];
                res
            }
        }
        "nano" => {
            let Some(&target) = args.first() else {
                let mut res = empty_result(false);
                res.output = vec!["Uso: nano <archivo>".to_string()];
                return res;
            };
            let resolved = resolve_vfs_path(cwd, target, "/root");
            let Some(vfs) = sim.get_node_vfs(node_id) else {
                return empty_result(false);
            };
            let existing = vfs.read_file(&resolved);
            let mut res = empty_result(true);
            res.open_editor_path = Some(resolved);
            res.editor_content = Some(existing.unwrap_or("").to_string());
            res.editor_is_new = existing.is_none();
            res
        }
        "free" => {
            let node = sim.get_node(node_id).unwrap();
            let tel = node.compute_hardware_telemetry(sim.node_traffic_mbps(node_id));
            let free_mb = tel.total_ram_mb.saturating_sub(tel.used_ram_mb);
            let mut res = empty_result(true);
            res.output = vec![
                "               total        used        free      shared  buff/cache   available".into(),
                format!(
                    "Mem:         {:>6}M     {:>6}M     {:>6}M          0M         64M     {:>6}M",
                    tel.total_ram_mb, tel.used_ram_mb, free_mb, free_mb
                ),
                "Swap:             0M          0M          0M".into(),
            ];
            res
        }
        "lscpu" => {
            let node = sim.get_node(node_id).unwrap();
            let tel = node.compute_hardware_telemetry(sim.node_traffic_mbps(node_id));
            let mut res = empty_result(true);
            res.output = vec![
                "Architecture:            x86_64".into(),
                format!("CPU(s):                  {}", node.hardware.cpu_cores),
                format!("CPU MHz:                 {}", node.hardware.cpu_mhz),
                format!("CPU Load:                {:.1}%", tel.cpu_load_pct),
                format!("RAM Total:               {} MB", node.hardware.ram_mb),
                format!(
                    "NIC Slots:               {}/{} en uso",
                    tel.used_nic_slots, tel.total_nic_slots
                ),
            ];
            res
        }
        "ethtool" => {
            let iface_name = args.first().copied().unwrap_or("eth0");
            let node = sim.get_node(node_id).unwrap();
            let Some(iface) = node.interfaces.iter().find(|i| i.name == iface_name) else {
                let mut res = empty_result(false);
                res.output = vec![format!("Cannot get device settings for {iface_name}: No such device")];
                return res;
            };
            let link_up = iface
                .link_id
                .as_deref()
                .and_then(|lid| sim.get_link(lid))
                .is_some_and(|l| l.connected);
            let mut res = empty_result(true);
            res.output = vec![
                format!("Settings for {}:", iface.name),
                format!("        Speed: {}Mb/s", iface.speed_mbps),
                "        Duplex: Full".into(),
                format!("        Link detected: {}", if link_up { "yes" } else { "no" }),
            ];
            res
        }
        "ip" => handle_ip_cmd(args, node_id, sim),
        "netplan" => handle_netplan_cmd(args, node_id, sim),
        "ping" => handle_ping_cmd(args, node_id, sim, now),
        "dig" => handle_dig_cmd(args, node_id, sim, now),
        "ss" => {
            let node = sim.get_node(node_id).unwrap();
            let mut res = empty_result(true);
            res.output.push("Netid State  Local Address:Port   Process".into());
            for svc in &node.services {
                if svc.enabled {
                    let proto = if svc.protocol == Protocol::Tcp { "tcp" } else { "udp" };
                    let bind_ip = node.primary_ip().unwrap_or("0.0.0.0");
                    res.output.push(format!(
                        "{:<5} LISTEN {:<20} users:((\"{}\"))",
                        proto,
                        format!("{bind_ip}:{}", svc.port),
                        svc.name.to_lowercase()
                    ));
                }
            }
            res
        }
        "systemctl" => {
            if args.len() < 2 {
                let mut res = empty_result(false);
                res.output = vec!["Uso: systemctl status|start|stop <servicio>".into()];
                return res;
            }
            let action = args[0].to_lowercase();
            let svc_name = args[1];
            match action.as_str() {
                "status" => {
                    let node = sim.get_node(node_id).unwrap();
                    let Some(svc) = node
                        .services
                        .iter()
                        .find(|s| s.name.eq_ignore_ascii_case(svc_name) || s.id == svc_name)
                    else {
                        let mut res = empty_result(false);
                        res.output = vec![format!("Unit {svc_name}.service could not be found.")];
                        return res;
                    };
                    let mut res = empty_result(true);
                    let active = if svc.enabled { "active (running)" } else { "inactive (dead)" };
                    res.output = vec![
                        format!("● {}.service - {} ({:?}:{})", svc.name.to_lowercase(), svc.name, svc.protocol, svc.port),
                        format!("   Active: {active}  | RAM: {} MB", svc.ram_mb),
                    ];
                    res
                }
                "start" | "stop" => {
                    let enable = action == "start";
                    match sim.toggle_service(node_id, svc_name, enable) {
                        Ok(()) => {
                            let mut res = empty_result(true);
                            res.mutated_network = true;
                            res.output = vec![format!("Servicio {svc_name} {}.", if enable { "iniciado" } else { "detenido" })];
                            res
                        }
                        Err(e) => {
                            let mut res = empty_result(false);
                            res.output = vec![format!("[ERR] {e}")];
                            res
                        }
                    }
                }
                _ => {
                    let mut res = empty_result(false);
                    res.output = vec![format!("Subcomando systemctl no soportado: {action}")];
                    res
                }
            }
        }
        _ => {
            let mut res = empty_result(false);
            res.output = vec![format!("bash: {cmd}: orden no encontrada (escribe 'help')")];
            res
        }
    }
}

fn handle_ip_cmd(args: &[&str], node_id: &str, sim: &NetworkSimulation) -> CommandExecutionResult {
    let sub = args.first().copied().unwrap_or("a").to_lowercase();
    let node = sim.get_node(node_id).unwrap();
    let mut res = empty_result(true);

    if sub.starts_with('a') || sub == "link" {
        res.output.push("1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536 state UNKNOWN".into());
        if sub != "link" {
            res.output.push("    inet 127.0.0.1/8 scope host lo".into());
        }
        for (idx, iface) in node.interfaces.iter().enumerate() {
            let link_up = iface
                .link_id
                .as_deref()
                .and_then(|lid| sim.get_link(lid))
                .is_some_and(|l| l.connected);
            let state = if iface.enabled && link_up { "UP" } else { "DOWN" };
            res.output.push(format!(
                "{}: {}: <BROADCAST,MULTICAST,{}> mtu 1500 state {} speed {}Mb/s",
                idx + 2,
                iface.name,
                state,
                state,
                iface.speed_mbps
            ));
            res.output.push(format!("    link/ether {} brd ff:ff:ff:ff:ff:ff", iface.mac));
            if sub != "link"
                && let (Some(ip), Some(mask)) = (&iface.ip, &iface.subnet_mask)
                && let Some(pfx) = mask_to_prefix(mask)
            {
                res.output.push(format!("    inet {ip}/{pfx} scope global {}", iface.name));
            }
        }
        return res;
    }

    if sub.starts_with('r') {
        if node.routes.is_empty() && node.node_type != NodeType::Switch {
            res.output.push("(sin rutas configuradas)".into());
        } else {
            for r in &node.routes {
                let dest = if r.destination == "0.0.0.0/0" {
                    "default"
                } else {
                    &r.destination
                };
                res.output.push(format!(
                    "{dest} via {} dev {} proto static metric {}",
                    r.gateway, r.interface_name, r.metric
                ));
            }
        }
        return res;
    }

    res.ok = false;
    res.output = vec![format!("Object \"{sub}\" is unknown, try \"ip help\".")];
    res
}

fn handle_netplan_cmd(
    args: &[&str],
    node_id: &str,
    sim: &mut NetworkSimulation,
) -> CommandExecutionResult {
    let sub = args.first().copied().unwrap_or("").to_lowercase();
    match sub.as_str() {
        "apply" | "try" => {
            let applied = sim.apply_netplan(node_id);
            let mut res = empty_result(applied.ok);
            res.mutated_network = applied.ok;
            for w in applied.warnings {
                res.output.push(format!("[WARN] {w}"));
            }
            res.output.push(applied.message);
            res
        }
        "get" => {
            let content = sim
                .get_node_vfs(node_id)
                .and_then(|v| v.read_file(NETPLAN_CONFIG_PATH))
                .unwrap_or("(sin archivo netplan)");
            let mut res = empty_result(true);
            res.output = content.lines().map(str::to_string).collect();
            res
        }
        _ => {
            let mut res = empty_result(false);
            res.output = vec!["Uso: netplan apply | netplan get".into()];
            res
        }
    }
}

fn handle_ping_cmd(
    args: &[&str],
    node_id: &str,
    sim: &NetworkSimulation,
    now: u64,
) -> CommandExecutionResult {
    let mut count: u32 = 4;
    let mut target: Option<&str> = None;
    let mut i = 0;
    while i < args.len() {
        if args[i] == "-c" && i + 1 < args.len() {
            count = args[i + 1].parse().unwrap_or(4).clamp(1, 10);
            i += 2;
        } else {
            target = Some(args[i]);
            i += 1;
        }
    }
    let Some(target_raw) = target else {
        let mut res = empty_result(false);
        res.output = vec!["Uso: ping [-c N] <ip|hostname>".into()];
        return res;
    };

    let dns_res = sim.resolve_name(node_id, target_raw, now);
    let mut packets: Vec<PacketResult> = Vec::new();
    if let Some(pkt) = dns_res.dns_packet.clone() {
        packets.push(pkt);
    }
    if !dns_res.ok {
        let mut res = empty_result(false);
        res.output = vec![format!(
            "ping: {target_raw}: {}",
            dns_res.reason.unwrap_or_else(|| "Nombre o servicio desconocido".into())
        )];
        res.packets = packets;
        return res;
    }

    let resolved_ip = dns_res.resolved_ip.unwrap();
    let mut res = empty_result(true);
    res.output.push(format!("PING {target_raw} ({resolved_ip}) 56(84) bytes of data."));

    let mut received = 0u32;
    for seq in 1..=count {
        let pkt = sim.send_packet(SendPacketOptions {
            source_id: node_id.to_string(),
            target_ip: resolved_ip.clone(),
            port: None,
            check_service: false,
            seq: Some(seq),
            simulate_loss: true,
            now: now + (seq as u64 * 100),
        });
        if pkt.ok {
            received += 1;
            res.output.push(format!(
                "64 bytes from {resolved_ip}: icmp_seq={seq} ttl={} time={:.1} ms",
                pkt.ttl.unwrap_or(64),
                pkt.latency_ms
            ));
        } else {
            res.output.push(format!("From {resolved_ip} icmp_seq={seq} {}", pkt.reason));
        }
        packets.push(pkt);
    }

    let loss = ((count - received) * 100) / count.max(1);
    res.output.push(format!("--- {target_raw} ping statistics ---"));
    res.output.push(format!(
        "{count} packets transmitted, {received} received, {loss}% packet loss"
    ));
    res.ok = received > 0;
    res.packets = packets;
    res
}

fn handle_dig_cmd(
    args: &[&str],
    node_id: &str,
    sim: &NetworkSimulation,
    now: u64,
) -> CommandExecutionResult {
    let Some(&query) = args.first() else {
        let mut res = empty_result(false);
        res.output = vec!["Uso: dig <dominio>".into()];
        return res;
    };

    let dns_res = sim.resolve_name(node_id, query, now);
    let mut res = empty_result(dns_res.ok);
    if let Some(pkt) = dns_res.dns_packet {
        res.packets.push(pkt);
    }
    if dns_res.ok {
        let ip = dns_res.resolved_ip.unwrap_or_default();
        res.output = vec![
            format!(";; QUESTION SECTION:\n;{query}.\t\tIN\tA"),
            format!(";; ANSWER SECTION:\n{query}.\t\t300\tIN\tA\t{ip}"),
            format!(
                ";; SERVER: {}#53",
                dns_res.dns_server_ip.unwrap_or_else(|| "local-hosts".into())
            ),
        ];
    } else {
        res.output = vec![format!(
            ";; connection timed out / NXDOMAIN: {}",
            dns_res.reason.unwrap_or_default()
        )];
    }
    res
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::simulation::create_seed_simulation;

    #[test]
    fn configures_pc05_via_netplan_and_resolves_ticket() {
        let mut sim = create_seed_simulation();
        let res_before = sim.validate_ticket("TKT-001", 100);
        assert!(!res_before.passed);

        let yaml = "\
network:
  version: 2
  ethernets:
    eth0:
      dhcp4: false
      addresses:
        - 192.168.10.25/24
      routes:
        - to: default
          via: 192.168.10.1
      nameservers:
        addresses:
          - 192.168.10.50
";
        sim.get_node_vfs_mut("pc-05")
            .unwrap()
            .write_file(NETPLAN_CONFIG_PATH, yaml);

        let apply_res = execute_terminal_command("sudo netplan apply", "pc-05", &mut sim, "/root", 200);
        assert!(apply_res.ok, "{:?}", apply_res.output);

        let ping_res = execute_terminal_command("ping -c 2 tickets.vertice.local", "pc-05", &mut sim, "/root", 300);
        assert!(ping_res.ok, "{:?}", ping_res.output);

        let res_after = sim.validate_ticket("TKT-001", 400);
        assert!(res_after.passed, "{}", res_after.message);
    }

    #[test]
    fn hardware_ram_and_cpu_commands_work() {
        let mut sim = create_seed_simulation();
        let free_res = execute_terminal_command("free -h", "srv-01", &mut sim, "/root", 100);
        assert!(free_res.ok);
        assert!(free_res.output.iter().any(|l| l.contains("4096M")));

        let cpu_res = execute_terminal_command("lscpu", "srv-01", &mut sim, "/root", 100);
        assert!(cpu_res.ok);
        assert!(cpu_res.output.iter().any(|l| l.contains("CPU(s):")));
    }
}
