//! Modular hardware assembly, power budget, BIOS/POST, and OS ISO installation engine.

use crate::types::{
    ChassisKind, ComponentSpec, CpuSocket, FormFactor, HardwareSpec, InstalledOs,
    NetworkInterface, NodeType, OsEdition, OsIsoImage, PsuFormFactor, RamType, StorageInterface,
};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct InstalledComponent {
    pub asset_id: String,
    pub catalog_id: String,
    pub name: String,
    pub spec: ComponentSpec,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct InstalledStorage {
    pub component: InstalledComponent,
    pub interface: StorageInterface,
    pub capacity_gb: u32,
    pub read_mbps: u32,
    pub tdp_watts: u16,
    pub installed_os: Option<InstalledOs>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct StorageSlotEntry {
    pub slot_name: String,
    pub accepted_interface: StorageSlotKind,
    pub drive: Option<InstalledStorage>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum StorageSlotKind {
    Sata,
    M2Nvme,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct NodeHardwareBuild {
    pub chassis: Option<InstalledComponent>,
    pub motherboard: Option<InstalledComponent>,
    pub psu: Option<InstalledComponent>,
    pub cpu: Option<InstalledComponent>,
    pub ram_slots: Vec<Option<InstalledComponent>>,
    pub storage_slots: Vec<StorageSlotEntry>,
    pub pcie_nics: Vec<Option<InstalledComponent>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "code", rename_all = "SCREAMING_SNAKE_CASE")]
pub enum PostErrorCode {
    NoChassis,
    NoMotherboard,
    NoPsu,
    InsufficientPower { required_w: u16, available_w: u16 },
    NoCpu,
    CpuEccMismatch,
    NoRam,
    NoBootableDevice,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct BiosState {
    pub power_on: bool,
    pub post_passed: bool,
    pub post_errors: Vec<PostErrorCode>,
    pub mounted_iso: Option<OsIsoImage>,
    pub boot_order: Vec<String>,
    pub booted_os: Option<InstalledOs>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorkbenchBuild {
    pub id: String,
    pub name: String,
    pub target_type: NodeType,
    pub build: NodeHardwareBuild,
    pub total_cost: u32,
}

/// Generates physical network interfaces from motherboard onboard NICs + installed PCIe NICs.
pub fn build_interfaces_from_hardware(build: &NodeHardwareBuild) -> Vec<NetworkInterface> {
    let mut ifaces = Vec::new();
    if let Some(ComponentSpec::Motherboard {
        onboard_nics,
        onboard_nic_speed_mbps,
        ..
    }) = build.motherboard.as_ref().map(|m| &m.spec)
    {
        for i in 0..*onboard_nics {
            let name = format!("eth{}", ifaces.len());
            ifaces.push(NetworkInterface {
                id: name.clone(),
                name,
                mac: format!("02:10:00:00:01:{:02x}", i & 0xff),
                speed_mbps: *onboard_nic_speed_mbps,
                ip: None,
                subnet_mask: None,
                enabled: true,
                link_id: None,
            });
        }
    }
    for (slot_idx, nic_opt) in build.pcie_nics.iter().enumerate() {
        if let Some(nic) = nic_opt {
            if let ComponentSpec::Nic { speed_mbps, .. } = nic.spec {
                let name = format!("eth{}", ifaces.len());
                ifaces.push(NetworkInterface {
                    id: name.clone(),
                    name,
                    mac: format!("02:20:00:00:02:{:02x}", slot_idx & 0xff),
                    speed_mbps,
                    ip: None,
                    subnet_mask: None,
                    enabled: true,
                    link_id: None,
                });
            }
        }
    }
    ifaces
}

pub fn builtin_os_isos() -> Vec<OsIsoImage> {
    vec![
        OsIsoImage {
            id: "iso-ubuntu-desktop-lite".into(),
            name: "Ubuntu Desktop 24.04 LTS (NetPulse Lite)".into(),
            edition: OsEdition::UbuntuDesktopLite,
            version: "24.04-lite".into(),
            min_ram_mb: 1024,
            min_storage_gb: 16,
        },
        OsIsoImage {
            id: "iso-ubuntu-server-lite".into(),
            name: "Ubuntu Server 24.04 LTS (NetPulse Lite)".into(),
            edition: OsEdition::UbuntuServerLite,
            version: "24.04-lite".into(),
            min_ram_mb: 512,
            min_storage_gb: 16,
        },
    ]
}

impl NodeHardwareBuild {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn chassis_kind(&self) -> Option<ChassisKind> {
        match self.chassis.as_ref().map(|c| &c.spec) {
            Some(ComponentSpec::Chassis { kind, .. }) => Some(*kind),
            _ => None,
        }
    }

    pub fn install_chassis(&mut self, comp: InstalledComponent) -> Result<(), String> {
        if !matches!(comp.spec, ComponentSpec::Chassis { .. }) {
            return Err("El componente no es un gabinete/chasis válido.".into());
        }
        if self.chassis.is_some() {
            return Err("El nodo ya tiene un gabinete instalado.".into());
        }
        self.chassis = Some(comp);
        Ok(())
    }

    pub fn install_motherboard(&mut self, comp: InstalledComponent) -> Result<(), String> {
        let (supported_ff, _) = match self.chassis.as_ref().map(|c| &c.spec) {
            Some(ComponentSpec::Chassis {
                supported_form_factors,
                psu_form_factor,
                ..
            }) => (supported_form_factors, psu_form_factor),
            _ => return Err("Debes instalar primero un gabinete.".into()),
        };

        if self.motherboard.is_some() {
            return Err("Ya existe una placa base instalada en este gabinete.".into());
        }

        let (form_factor, ram_slots, pcie_slots, sata_slots, nvme_slots) = match &comp.spec {
            ComponentSpec::Motherboard {
                form_factor,
                ram_slots,
                pcie_slots,
                sata_slots,
                nvme_slots,
                ..
            } => (
                *form_factor,
                *ram_slots,
                *pcie_slots,
                *sata_slots,
                *nvme_slots,
            ),
            _ => return Err("El componente no es una placa base (PCB).".into()),
        };

        if !supported_ff.contains(&form_factor) {
            return Err(format!(
                "Factor de forma {:?} incompatible con el gabinete.",
                form_factor
            ));
        }

        self.ram_slots = vec![None; ram_slots as usize];
        self.pcie_nics = vec![None; pcie_slots as usize];
        self.storage_slots = Vec::new();
        for idx in 0..nvme_slots {
            self.storage_slots.push(StorageSlotEntry {
                slot_name: format!("M2_{}", idx),
                accepted_interface: StorageSlotKind::M2Nvme,
                drive: None,
            });
        }
        for idx in 0..sata_slots {
            self.storage_slots.push(StorageSlotEntry {
                slot_name: format!("SATA_{}", idx),
                accepted_interface: StorageSlotKind::Sata,
                drive: None,
            });
        }

        self.motherboard = Some(comp);
        Ok(())
    }

    pub fn install_psu(&mut self, comp: InstalledComponent) -> Result<(), String> {
        let required_ff: PsuFormFactor = match self.chassis.as_ref().map(|c| &c.spec) {
            Some(ComponentSpec::Chassis {
                psu_form_factor, ..
            }) => *psu_form_factor,
            _ => return Err("Debes instalar primero un gabinete.".into()),
        };

        let psu_ff = match &comp.spec {
            ComponentSpec::Psu { form_factor, .. } => *form_factor,
            _ => return Err("El componente no es una fuente de poder (PSU).".into()),
        };

        if psu_ff != required_ff {
            return Err(format!(
                "Fuente {:?} incompatible con el gabinete (requiere {:?}).",
                psu_ff, required_ff
            ));
        }

        self.psu = Some(comp);
        Ok(())
    }

    pub fn install_cpu(&mut self, comp: InstalledComponent) -> Result<(), String> {
        let mb_socket: CpuSocket = match self.motherboard.as_ref().map(|m| &m.spec) {
            Some(ComponentSpec::Motherboard { socket, .. }) => *socket,
            _ => return Err("Debes instalar primero una placa base.".into()),
        };

        let cpu_socket = match &comp.spec {
            ComponentSpec::Cpu { socket, .. } => *socket,
            _ => return Err("El componente no es un procesador (CPU).".into()),
        };

        if cpu_socket != mb_socket {
            return Err(format!(
                "Socket {:?} incompatible con la placa base ({:?}).",
                cpu_socket, mb_socket
            ));
        }

        self.cpu = Some(comp);
        Ok(())
    }

    pub fn install_ram(&mut self, comp: InstalledComponent) -> Result<usize, String> {
        let (mb_ram_type, max_ram_mb) = match self.motherboard.as_ref().map(|m| &m.spec) {
            Some(ComponentSpec::Motherboard {
                ram_type,
                max_ram_mb,
                ..
            }) => (*ram_type, *max_ram_mb),
            _ => return Err("Debes instalar primero una placa base.".into()),
        };

        let (ram_type, capacity_mb) = match &comp.spec {
            ComponentSpec::Ram {
                ram_type,
                capacity_mb,
                ..
            } => (*ram_type, *capacity_mb),
            _ => return Err("El componente no es un módulo de memoria RAM.".into()),
        };

        if ram_type != mb_ram_type {
            return Err(format!(
                "Memoria {:?} incompatible con la placa base (requiere {:?}).",
                ram_type, mb_ram_type
            ));
        }

        let current_ram = self.total_ram_mb();
        if current_ram.saturating_add(capacity_mb) > max_ram_mb {
            return Err(format!(
                "Supera el límite máximo de RAM de la placa ({} MB).",
                max_ram_mb
            ));
        }

        let free_idx = self
            .ram_slots
            .iter()
            .position(|slot| slot.is_none())
            .ok_or_else(|| "No hay slots DIMM disponibles en la placa base.".to_string())?;

        self.ram_slots[free_idx] = Some(comp);
        Ok(free_idx)
    }

    pub fn install_storage(&mut self, comp: InstalledComponent) -> Result<String, String> {
        if self.motherboard.is_none() {
            return Err("Debes instalar primero una placa base.".into());
        }

        let (interface, capacity_gb, read_mbps, tdp_watts) = match &comp.spec {
            ComponentSpec::Storage {
                interface,
                capacity_gb,
                read_mbps,
                tdp_watts,
            } => (*interface, *capacity_gb, *read_mbps, *tdp_watts),
            _ => return Err("El componente no es una unidad de almacenamiento.".into()),
        };

        let needed_kind = match interface {
            StorageInterface::M2Nvme => StorageSlotKind::M2Nvme,
            StorageInterface::SataHdd | StorageInterface::SataSsd => StorageSlotKind::Sata,
        };

        if needed_kind == StorageSlotKind::Sata {
            let sata_bays = match self.chassis.as_ref().map(|c| &c.spec) {
                Some(ComponentSpec::Chassis {
                    drive_bays_sata, ..
                }) => *drive_bays_sata as usize,
                _ => 0,
            };
            let used_sata = self
                .storage_slots
                .iter()
                .filter(|s| s.accepted_interface == StorageSlotKind::Sata && s.drive.is_some())
                .count();
            if used_sata >= sata_bays {
                return Err("No hay bahías SATA libres en el gabinete.".into());
            }
        }

        let slot = self
            .storage_slots
            .iter_mut()
            .find(|s| s.accepted_interface == needed_kind && s.drive.is_none())
            .ok_or_else(|| {
                format!(
                    "No hay puertos {:?} disponibles en la placa base.",
                    needed_kind
                )
            })?;

        let slot_name = slot.slot_name.clone();
        slot.drive = Some(InstalledStorage {
            component: comp,
            interface,
            capacity_gb,
            read_mbps,
            tdp_watts,
            installed_os: None,
        });
        Ok(slot_name)
    }

    pub fn install_nic(&mut self, comp: InstalledComponent) -> Result<usize, String> {
        if self.motherboard.is_none() {
            return Err("Debes instalar primero una placa base.".into());
        }
        if !matches!(comp.spec, ComponentSpec::Nic { .. }) {
            return Err("El componente no es una tarjeta de red (NIC).".into());
        }

        let free_idx = self
            .pcie_nics
            .iter()
            .position(|slot| slot.is_none())
            .ok_or_else(|| "No hay ranuras PCIe disponibles en la placa base.".to_string())?;

        self.pcie_nics[free_idx] = Some(comp);
        Ok(free_idx)
    }

    pub fn total_ram_mb(&self) -> u32 {
        self.ram_slots
            .iter()
            .flatten()
            .filter_map(|c| match &c.spec {
                ComponentSpec::Ram { capacity_mb, .. } => Some(*capacity_mb),
                _ => None,
            })
            .sum()
    }

    pub fn psu_capacity_watts(&self) -> u16 {
        match self.psu.as_ref().map(|p| &p.spec) {
            Some(ComponentSpec::Psu { watts, .. }) => *watts,
            _ => 0,
        }
    }

    pub fn total_power_draw_watts(&self) -> u16 {
        let mut total: u16 = 0;
        if let Some(ComponentSpec::Motherboard { tdp_watts, .. }) =
            self.motherboard.as_ref().map(|m| &m.spec)
        {
            total = total.saturating_add(*tdp_watts);
        }
        if let Some(ComponentSpec::Cpu { tdp_watts, .. }) = self.cpu.as_ref().map(|c| &c.spec) {
            total = total.saturating_add(*tdp_watts);
        }
        for ram in self.ram_slots.iter().flatten() {
            if let ComponentSpec::Ram { tdp_watts, .. } = ram.spec {
                total = total.saturating_add(tdp_watts);
            }
        }
        for slot in &self.storage_slots {
            if let Some(drive) = &slot.drive {
                total = total.saturating_add(drive.tdp_watts);
            }
        }
        for nic in self.pcie_nics.iter().flatten() {
            if let ComponentSpec::Nic { tdp_watts, .. } = nic.spec {
                total = total.saturating_add(tdp_watts);
            }
        }
        total
    }

    pub fn effective_hardware_spec(&self, cost: u32) -> HardwareSpec {
        let (cpu_cores, cpu_mhz) = match self.cpu.as_ref().map(|c| &c.spec) {
            Some(ComponentSpec::Cpu { cores, mhz, .. }) => (*cores, *mhz),
            _ => (0, 0),
        };
        let onboard_nics = match self.motherboard.as_ref().map(|m| &m.spec) {
            Some(ComponentSpec::Motherboard { onboard_nics, .. }) => *onboard_nics,
            _ => 0,
        };
        let pcie_nic_count = self.pcie_nics.iter().flatten().count() as u8;
        let base_os_ram_mb = match self.chassis_kind() {
            Some(ChassisKind::RackServer) => 512,
            _ => 384,
        };

        HardwareSpec {
            cpu_cores,
            cpu_mhz,
            ram_mb: self.total_ram_mb(),
            base_os_ram_mb,
            nic_slots: onboard_nics.saturating_add(pcie_nic_count),
            cost,
        }
    }

    pub fn power_on_and_post(&self, bios: &mut BiosState) -> Result<(), Vec<PostErrorCode>> {
        let mut errors = Vec::new();

        if self.chassis.is_none() {
            errors.push(PostErrorCode::NoChassis);
        }
        if self.motherboard.is_none() {
            errors.push(PostErrorCode::NoMotherboard);
        }
        if self.psu.is_none() {
            errors.push(PostErrorCode::NoPsu);
        } else {
            let required_w = self.total_power_draw_watts();
            let available_w = self.psu_capacity_watts();
            if required_w > available_w {
                errors.push(PostErrorCode::InsufficientPower {
                    required_w,
                    available_w,
                });
            }
        }

        if self.cpu.is_none() {
            errors.push(PostErrorCode::NoCpu);
        } else if let (
            Some(ComponentSpec::Motherboard {
                ram_type: RamType::Ddr4Ecc,
                ..
            }),
            Some(ComponentSpec::Cpu {
                supports_ecc: false,
                ..
            }),
        ) = (
            self.motherboard.as_ref().map(|m| &m.spec),
            self.cpu.as_ref().map(|c| &c.spec),
        ) {
            errors.push(PostErrorCode::CpuEccMismatch);
        }

        if self.total_ram_mb() == 0 {
            errors.push(PostErrorCode::NoRam);
        }

        bios.booted_os = None;
        if errors.is_empty() {
            bios.power_on = true;
            bios.post_passed = true;
            bios.post_errors.clear();
            if bios.boot_order.is_empty() {
                bios.boot_order = self
                    .storage_slots
                    .iter()
                    .filter(|s| s.drive.is_some())
                    .map(|s| s.slot_name.clone())
                    .collect();
            }
            Ok(())
        } else {
            // If PSU is missing or overloaded, system cannot stay powered on.
            bios.power_on = !errors.iter().any(|e| {
                matches!(
                    e,
                    PostErrorCode::NoPsu | PostErrorCode::InsufficientPower { .. }
                )
            });
            bios.post_passed = false;
            bios.post_errors = errors.clone();
            Err(errors)
        }
    }

    pub fn mount_iso(&self, bios: &mut BiosState, iso: OsIsoImage) -> Result<(), String> {
        if !bios.power_on || !bios.post_passed {
            return Err("El equipo debe superar el POST de la BIOS antes de montar una ISO.".into());
        }
        bios.mounted_iso = Some(iso);
        Ok(())
    }

    pub fn install_os_from_iso(
        &mut self,
        bios: &mut BiosState,
        slot_name: &str,
        hostname: &str,
    ) -> Result<InstalledOs, String> {
        if !bios.power_on || !bios.post_passed {
            return Err("El equipo no ha superado el POST de la BIOS.".into());
        }

        let iso = bios
            .mounted_iso
            .clone()
            .ok_or_else(|| "No hay ninguna imagen ISO montada en la BIOS.".to_string())?;

        let ram_mb = self.total_ram_mb();
        if ram_mb < iso.min_ram_mb {
            return Err(format!(
                "RAM insuficiente para {}: requiere {} MB (instalado: {} MB).",
                iso.name, iso.min_ram_mb, ram_mb
            ));
        }

        let slot = self
            .storage_slots
            .iter_mut()
            .find(|s| s.slot_name == slot_name)
            .ok_or_else(|| format!("Puerto de almacenamiento '{}' no encontrado.", slot_name))?;

        let drive = slot
            .drive
            .as_mut()
            .ok_or_else(|| format!("No hay disco conectado en '{}'.", slot_name))?;

        if drive.capacity_gb < iso.min_storage_gb {
            return Err(format!(
                "Espacio insuficiente en {}: requiere {} GB (disco: {} GB).",
                slot_name, iso.min_storage_gb, drive.capacity_gb
            ));
        }

        let installed = InstalledOs {
            edition: iso.edition,
            version: iso.version,
            hostname: hostname.to_string(),
            mount_root: "/".into(),
        };
        drive.installed_os = Some(installed.clone());
        Ok(installed)
    }

    pub fn boot_os(&self, bios: &mut BiosState) -> Result<InstalledOs, PostErrorCode> {
        if !bios.power_on || !bios.post_passed {
            return Err(bios
                .post_errors
                .first()
                .cloned()
                .unwrap_or(PostErrorCode::NoMotherboard));
        }

        for slot_name in &bios.boot_order {
            if let Some(drive) = self
                .storage_slots
                .iter()
                .find(|s| &s.slot_name == slot_name)
                .and_then(|s| s.drive.as_ref())
            {
                if let Some(os) = &drive.installed_os {
                    bios.booted_os = Some(os.clone());
                    return Ok(os.clone());
                }
            }
        }

        for slot in &self.storage_slots {
            if let Some(os) = slot.drive.as_ref().and_then(|d| d.installed_os.as_ref()) {
                bios.booted_os = Some(os.clone());
                return Ok(os.clone());
            }
        }

        Err(PostErrorCode::NoBootableDevice)
    }
}

/// Helper to validate whether a Motherboard form factor fits a NodeType context.
pub fn is_valid_chassis_for_node(kind: ChassisKind, is_server: bool) -> bool {
    match (kind, is_server) {
        (ChassisKind::RackServer, true) => true,
        (ChassisKind::DesktopTower, false) => true,
        _ => false,
    }
}

/// Returns form factor label for UI/diagnostics.
pub fn form_factor_label(ff: FormFactor) -> &'static str {
    match ff {
        FormFactor::Atx => "ATX",
        FormFactor::Matx => "Micro-ATX",
        FormFactor::Rack1u => "Rack 1U",
        FormFactor::Rack2u => "Rack 2U",
        FormFactor::Embedded => "Embebido",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn comp(id: &str, name: &str, spec: ComponentSpec) -> InstalledComponent {
        InstalledComponent {
            asset_id: format!("AST-{}", id),
            catalog_id: id.into(),
            name: name.into(),
            spec,
        }
    }

    fn server_chassis() -> InstalledComponent {
        comp(
            "chassis-rack-2u",
            "Chasis Rack 2U",
            ComponentSpec::Chassis {
                kind: ChassisKind::RackServer,
                supported_form_factors: vec![FormFactor::Rack2u, FormFactor::Atx],
                psu_form_factor: PsuFormFactor::RackRedundant,
                drive_bays_sata: 4,
                rack_units: Some(2),
            },
        )
    }

    fn desktop_chassis() -> InstalledComponent {
        comp(
            "chassis-desktop-atx",
            "Gabinete Torre ATX",
            ComponentSpec::Chassis {
                kind: ChassisKind::DesktopTower,
                supported_form_factors: vec![FormFactor::Atx, FormFactor::Matx],
                psu_form_factor: PsuFormFactor::Atx,
                drive_bays_sata: 2,
                rack_units: None,
            },
        )
    }

    fn server_pcb() -> InstalledComponent {
        comp(
            "mb-server-xeon-c256",
            "Placa Servidor Supermicro X12",
            ComponentSpec::Motherboard {
                form_factor: FormFactor::Rack2u,
                socket: CpuSocket::Lga1200,
                ram_type: RamType::Ddr4Ecc,
                ram_slots: 4,
                max_ram_mb: 131072,
                pcie_slots: 3,
                sata_slots: 4,
                nvme_slots: 2,
                onboard_nics: 2,
                onboard_nic_speed_mbps: 1000,
                tdp_watts: 55,
            },
        )
    }

    fn desktop_pcb() -> InstalledComponent {
        comp(
            "mb-desktop-b560",
            "Placa ASUS B560",
            ComponentSpec::Motherboard {
                form_factor: FormFactor::Matx,
                socket: CpuSocket::Lga1200,
                ram_type: RamType::Ddr4,
                ram_slots: 4,
                max_ram_mb: 65536,
                pcie_slots: 1,
                sata_slots: 2,
                nvme_slots: 1,
                onboard_nics: 1,
                onboard_nic_speed_mbps: 1000,
                tdp_watts: 35,
            },
        )
    }

    #[test]
    fn builds_xeon_server_passes_post_installs_iso_and_boots() {
        let mut build = NodeHardwareBuild::new();
        build.install_chassis(server_chassis()).unwrap();
        build.install_motherboard(server_pcb()).unwrap();
        build
            .install_psu(comp(
                "psu-rack-650w",
                "PSU 650W",
                ComponentSpec::Psu {
                    watts: 650,
                    form_factor: PsuFormFactor::RackRedundant,
                },
            ))
            .unwrap();
        build
            .install_cpu(comp(
                "cpu-xeon-4c",
                "Xeon E-2324G",
                ComponentSpec::Cpu {
                    socket: CpuSocket::Lga1200,
                    cores: 4,
                    mhz: 3100,
                    tdp_watts: 80,
                    supports_ecc: true,
                },
            ))
            .unwrap();
        build
            .install_ram(comp(
                "ram-samsung-16g",
                "16GB DDR4 ECC",
                ComponentSpec::Ram {
                    ram_type: RamType::Ddr4Ecc,
                    capacity_mb: 16384,
                    speed_mhz: 3200,
                    tdp_watts: 7,
                },
            ))
            .unwrap();
        let slot = build
            .install_storage(comp(
                "nvme-samsung-500g",
                "NVMe 500GB",
                ComponentSpec::Storage {
                    interface: StorageInterface::M2Nvme,
                    capacity_gb: 500,
                    read_mbps: 3100,
                    tdp_watts: 5,
                },
            ))
            .unwrap();
        assert_eq!(slot, "M2_0");

        let mut bios = BiosState::default();
        build.power_on_and_post(&mut bios).unwrap();
        assert!(bios.power_on);
        assert!(bios.post_passed);
        assert_eq!(build.boot_os(&mut bios), Err(PostErrorCode::NoBootableDevice));

        let server_iso = builtin_os_isos()
            .into_iter()
            .find(|i| i.edition == OsEdition::UbuntuServerLite)
            .unwrap();
        build.mount_iso(&mut bios, server_iso).unwrap();
        let installed = build
            .install_os_from_iso(&mut bios, "M2_0", "srv-rack-01")
            .unwrap();
        assert_eq!(installed.edition, OsEdition::UbuntuServerLite);

        let booted = build.boot_os(&mut bios).unwrap();
        assert_eq!(booted.hostname, "srv-rack-01");
        assert_eq!(build.total_ram_mb(), 16384);
        assert_eq!(build.total_power_draw_watts(), 147);
    }

    #[test]
    fn enforces_ddr4_vs_ddr4_ecc_and_socket_compatibility() {
        let mut srv = NodeHardwareBuild::new();
        srv.install_chassis(server_chassis()).unwrap();
        srv.install_motherboard(server_pcb()).unwrap();

        // Standard DDR4 rejected on ECC server motherboard
        let err = srv
            .install_ram(comp(
                "ram-kingston-2g",
                "2GB DDR4",
                ComponentSpec::Ram {
                    ram_type: RamType::Ddr4,
                    capacity_mb: 2048,
                    speed_mhz: 2666,
                    tdp_watts: 4,
                },
            ))
            .unwrap_err();
        assert!(err.contains("incompatible"));

        // SP3 CPU rejected on LGA1200 motherboard
        let cpu_err = srv
            .install_cpu(comp(
                "cpu-epyc-8c",
                "EPYC 8C",
                ComponentSpec::Cpu {
                    socket: CpuSocket::Sp3,
                    cores: 8,
                    mhz: 3500,
                    tdp_watts: 120,
                    supports_ecc: true,
                },
            ))
            .unwrap_err();
        assert!(cpu_err.contains("Socket"));
    }

    #[test]
    fn post_detects_insufficient_psu_power_and_cpu_ecc_mismatch() {
        let mut pc = NodeHardwareBuild::new();
        pc.install_chassis(desktop_chassis()).unwrap();
        pc.install_motherboard(desktop_pcb()).unwrap();
        pc.install_psu(comp(
            "psu-atx-200w",
            "PSU 150W",
            ComponentSpec::Psu {
                watts: 150,
                form_factor: PsuFormFactor::Atx,
            },
        ))
        .unwrap();
        // High-wattage CPU + motherboard + NICs exceeding 150W
        pc.install_cpu(comp(
            "cpu-hot",
            "CPU 125W",
            ComponentSpec::Cpu {
                socket: CpuSocket::Lga1200,
                cores: 6,
                mhz: 3600,
                tdp_watts: 125,
                supports_ecc: false,
            },
        ))
        .unwrap();
        pc.install_ram(comp(
            "ram-8g",
            "8GB DDR4",
            ComponentSpec::Ram {
                ram_type: RamType::Ddr4,
                capacity_mb: 8192,
                speed_mhz: 3200,
                tdp_watts: 5,
            },
        ))
        .unwrap();

        let mut bios = BiosState::default();
        let errors = pc.power_on_and_post(&mut bios).unwrap_err();
        assert!(!bios.power_on);
        assert!(errors
            .iter()
            .any(|e| matches!(e, PostErrorCode::InsufficientPower { .. })));

        // Check ECC CPU mismatch on server PCB
        let mut srv = NodeHardwareBuild::new();
        srv.install_chassis(server_chassis()).unwrap();
        srv.install_motherboard(server_pcb()).unwrap();
        srv.install_psu(comp(
            "psu-rack-650w",
            "PSU 650W",
            ComponentSpec::Psu {
                watts: 650,
                form_factor: PsuFormFactor::RackRedundant,
            },
        ))
        .unwrap();
        srv.install_cpu(comp(
            "cpu-i5-11400",
            "Core i5",
            ComponentSpec::Cpu {
                socket: CpuSocket::Lga1200,
                cores: 6,
                mhz: 2600,
                tdp_watts: 65,
                supports_ecc: false,
            },
        ))
        .unwrap();
        srv.install_ram(comp(
            "ram-samsung-4g",
            "4GB ECC",
            ComponentSpec::Ram {
                ram_type: RamType::Ddr4Ecc,
                capacity_mb: 4096,
                speed_mhz: 3200,
                tdp_watts: 5,
            },
        ))
        .unwrap();

        let mut srv_bios = BiosState::default();
        let srv_errors = srv.power_on_and_post(&mut srv_bios).unwrap_err();
        assert!(srv_errors.contains(&PostErrorCode::CpuEccMismatch));
    }
}
