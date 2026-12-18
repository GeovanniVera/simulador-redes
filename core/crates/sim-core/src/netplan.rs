//! Ubuntu Netplan v2 YAML generator and parser.

use crate::ip::{is_usable_host_ip, mask_to_prefix, parse_cidr, parse_ipv4};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NetplanConfigInput {
    pub ip: Option<String>,
    pub subnet_mask: Option<String>,
    pub gateway: Option<String>,
    pub dns: Option<String>,
    pub dhcp4: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ParsedNetplanConfig {
    pub interface_name: String,
    pub dhcp4: bool,
    pub ip: Option<String>,
    pub subnet_mask: Option<String>,
    pub prefix: Option<u8>,
    pub gateway: Option<String>,
    pub dns: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ParsedNetplanResult {
    pub ok: bool,
    pub error: Option<String>,
    pub warnings: Vec<String>,
    pub config: Option<ParsedNetplanConfig>,
}

pub fn generate_netplan_yaml(input: &NetplanConfigInput) -> String {
    let mut lines = vec![
        "# Configuracion de red Ubuntu (Netplan v2)".to_string(),
        "# Edita con: nano /etc/netplan/01-netcfg.yaml".to_string(),
        "# Aplica con: netplan apply".to_string(),
        "network:".to_string(),
        "  version: 2".to_string(),
        "  renderer: networkd".to_string(),
        "  ethernets:".to_string(),
        "    eth0:".to_string(),
        format!("      dhcp4: {}", if input.dhcp4 { "true" } else { "false" }),
    ];

    let prefix = input.subnet_mask.as_deref().and_then(mask_to_prefix);
    if let (Some(ip), Some(pfx)) = (&input.ip, prefix) {
        lines.push("      addresses:".to_string());
        lines.push(format!("        - {ip}/{pfx}"));
    } else {
        lines.push("      # Sin IP asignada: quita \"#\" en las lineas siguientes".to_string());
        lines.push("      #addresses:".to_string());
        lines.push("      #  - 192.168.10.21/24".to_string());
    }

    if let Some(gw) = &input.gateway {
        lines.push("      routes:".to_string());
        lines.push("        - to: default".to_string());
        lines.push(format!("          via: {gw}"));
    } else if input.ip.is_none() {
        lines.push("      #routes:".to_string());
        lines.push("      #  - to: default".to_string());
        lines.push("      #    via: 192.168.10.1".to_string());
    }

    if let Some(dns) = &input.dns {
        lines.push("      nameservers:".to_string());
        lines.push("        addresses:".to_string());
        lines.push(format!("          - {dns}"));
    } else if input.ip.is_none() {
        lines.push("      #nameservers:".to_string());
        lines.push("      #  addresses:".to_string());
        lines.push("      #    - 192.168.10.50".to_string());
    }

    format!("{}\n", lines.join("\n"))
}

fn strip_inline_comment(line: &str) -> &str {
    match line.find('#') {
        Some(idx) => &line[..idx],
        None => line,
    }
}

fn parse_inline_list(raw: &str) -> Vec<String> {
    let trimmed = raw.trim();
    if !trimmed.starts_with('[') || !trimmed.ends_with(']') {
        return Vec::new();
    }
    let inner = trimmed[1..trimmed.len() - 1].trim();
    if inner.is_empty() {
        return Vec::new();
    }
    inner
        .split(',')
        .map(|s| s.trim().trim_matches(|c| c == '\'' || c == '"').to_string())
        .filter(|s| !s.is_empty())
        .collect()
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Section {
    None,
    Addresses,
    Routes,
    Nameservers,
    NameserversAddresses,
}

fn fail(msg: String) -> ParsedNetplanResult {
    ParsedNetplanResult {
        ok: false,
        error: Some(msg),
        warnings: Vec::new(),
        config: None,
    }
}

pub fn parse_netplan_yaml(yaml_content: &str) -> ParsedNetplanResult {
    let normalized = yaml_content.replace("\r\n", "\n");
    let mut warnings = Vec::new();

    let mut has_network_root = false;
    let mut version: Option<u32> = None;
    let mut in_ethernets = false;
    let mut ethernets_indent: isize = -1;
    let mut interface_name: Option<String> = None;
    let mut iface_indent: isize = -1;

    let mut section = Section::None;
    let mut section_indent: isize = -1;

    let mut dhcp4 = false;
    let mut addresses: Vec<String> = Vec::new();
    let mut gateway: Option<String> = None;
    let mut pending_route_default = false;
    let mut dns_addresses: Vec<String> = Vec::new();

    for (i, raw) in normalized.split('\n').enumerate() {
        let line_num = i + 1;
        if raw.contains('\t') {
            return fail(format!(
                "/etc/netplan/01-netcfg.yaml:{line_num}: error de sintaxis YAML — no uses tabulaciones (TAB), usa espacios."
            ));
        }

        let cleaned = strip_inline_comment(raw);
        let content = cleaned.trim();
        if content.is_empty() {
            continue;
        }

        let indent = (cleaned.len() - cleaned.trim_start().len()) as isize;

        if indent == 0 {
            if content == "network:" {
                has_network_root = true;
                in_ethernets = false;
                section = Section::None;
                continue;
            }
            return fail(format!(
                "/etc/netplan/01-netcfg.yaml:{line_num}: clave raíz desconocida \"{content}\". Se esperaba \"network:\"."
            ));
        }

        if !has_network_root {
            return fail(format!(
                "/etc/netplan/01-netcfg.yaml:{line_num}: falta el bloque raíz \"network:\"."
            ));
        }

        if in_ethernets && indent <= ethernets_indent {
            in_ethernets = false;
            interface_name = None;
            section = Section::None;
        }

        if interface_name.is_some() && indent <= iface_indent {
            interface_name = None;
            section = Section::None;
        }

        if section != Section::None && indent <= section_indent {
            section = Section::None;
        }

        if !in_ethernets {
            if let Some(val) = content.strip_prefix("version:") {
                let parsed: Option<u32> = val.trim().parse().ok();
                if parsed != Some(2) {
                    return fail(format!(
                        "/etc/netplan/01-netcfg.yaml:{line_num}: \"version: 2\" requerido."
                    ));
                }
                version = Some(2);
                continue;
            }
            if content.starts_with("renderer:") {
                continue;
            }
            if content == "ethernets:" {
                in_ethernets = true;
                ethernets_indent = indent;
                continue;
            }
            continue;
        }

        if interface_name.is_none() {
            if let Some(iface) = content.strip_suffix(':') {
                interface_name = Some(iface.trim().to_string());
                iface_indent = indent;
                continue;
            }
            return fail(format!(
                "/etc/netplan/01-netcfg.yaml:{line_num}: se esperaba un nombre de interfaz (ej. eth0:)."
            ));
        }

        if content.starts_with("- ") {
            let item = content[2..].trim();
            match section {
                Section::Addresses => {
                    addresses.push(item.trim_matches(|c| c == '\'' || c == '"').to_string());
                }
                Section::NameserversAddresses => {
                    dns_addresses.push(item.trim_matches(|c| c == '\'' || c == '"').to_string());
                }
                Section::Routes => {
                    if item == "to: default" || item == "to: 0.0.0.0/0" {
                        pending_route_default = true;
                    } else if let Some(via) = item.strip_prefix("via:") {
                        gateway = Some(via.trim().to_string());
                    }
                }
                _ => {}
            }
            continue;
        }

        if section == Section::Routes {
            if content == "to: default" || content == "to: 0.0.0.0/0" {
                pending_route_default = true;
                continue;
            }
            if let Some(via) = content.strip_prefix("via:") {
                if pending_route_default {
                    gateway = Some(via.trim().to_string());
                    pending_route_default = false;
                } else {
                    gateway = Some(via.trim().to_string());
                }
                continue;
            }
        }

        if let Some(val) = content.strip_prefix("dhcp4:") {
            let v = val.trim().to_lowercase();
            dhcp4 = v == "true" || v == "yes";
            continue;
        }

        if let Some(val) = content.strip_prefix("addresses:") {
            let v = val.trim();
            if section == Section::Nameservers {
                if v.starts_with('[') {
                    dns_addresses.extend(parse_inline_list(v));
                } else {
                    section = Section::NameserversAddresses;
                    section_indent = indent;
                }
            } else if v.starts_with('[') {
                addresses.extend(parse_inline_list(v));
            } else {
                section = Section::Addresses;
                section_indent = indent;
            }
            continue;
        }

        if content == "routes:" {
            section = Section::Routes;
            section_indent = indent;
            continue;
        }

        if let Some(val) = content.strip_prefix("gateway4:") {
            gateway = Some(val.trim().to_string());
            warnings.push(
                "gateway4 está deprecado en Netplan; considera usar routes: [{ to: default, via: ... }].".to_string(),
            );
            continue;
        }

        if content == "nameservers:" {
            section = Section::Nameservers;
            section_indent = indent;
            continue;
        }
    }

    if !has_network_root {
        return fail("Netplan inválido: falta el bloque raíz \"network:\".".to_string());
    }
    if version != Some(2) {
        return fail("Netplan inválido: falta \"version: 2\".".to_string());
    }
    let Some(iface) = interface_name else {
        return fail("Netplan inválido: falta definir una interfaz bajo \"ethernets:\" (ej. eth0:).".to_string());
    };

    let mut ip: Option<String> = None;
    let mut subnet_mask: Option<String> = None;
    let mut prefix: Option<u8> = None;

    if let Some(first_addr) = addresses.first() {
        let Some(cidr) = parse_cidr(first_addr) else {
            return fail(format!(
                "Dirección CIDR inválida \"{first_addr}\". Formato esperado: IP/PREFIJO (ej. 192.168.10.21/24)."
            ));
        };
        if !is_usable_host_ip(&cidr.ip, &cidr.mask) {
            return fail(format!(
                "La IP \"{}\" no es una dirección de host utilizable en /{}.",
                cidr.ip, cidr.prefix
            ));
        }
        ip = Some(cidr.ip);
        subnet_mask = Some(cidr.mask);
        prefix = Some(cidr.prefix);
    }

    if let Some(gw) = &gateway {
        let Some(parsed) = parse_ipv4(gw) else {
            return fail(format!("Gateway inválido \"{gw}\"."));
        };
        gateway = Some(parsed.normalized());
    }

    let mut dns: Option<String> = None;
    if let Some(first_dns) = dns_addresses.first() {
        let Some(parsed) = parse_ipv4(first_dns) else {
            return fail(format!("Servidor DNS inválido \"{first_dns}\"."));
        };
        dns = Some(parsed.normalized());
    }

    ParsedNetplanResult {
        ok: true,
        error: None,
        warnings,
        config: Some(ParsedNetplanConfig {
            interface_name: iface,
            dhcp4,
            ip,
            subnet_mask,
            prefix,
            gateway,
            dns,
        }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrips_generated_netplan_yaml() {
        let yaml = generate_netplan_yaml(&NetplanConfigInput {
            ip: Some("192.168.10.21".to_string()),
            subnet_mask: Some("255.255.255.0".to_string()),
            gateway: Some("192.168.10.1".to_string()),
            dns: Some("192.168.10.50".to_string()),
            dhcp4: false,
        });
        let parsed = parse_netplan_yaml(&yaml);
        assert!(parsed.ok, "{:?}", parsed.error);
        let cfg = parsed.config.unwrap();
        assert_eq!(cfg.interface_name, "eth0");
        assert_eq!(cfg.ip.as_deref(), Some("192.168.10.21"));
        assert_eq!(cfg.subnet_mask.as_deref(), Some("255.255.255.0"));
        assert_eq!(cfg.gateway.as_deref(), Some("192.168.10.1"));
        assert_eq!(cfg.dns.as_deref(), Some("192.168.10.50"));
    }
}
