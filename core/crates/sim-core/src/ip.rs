//! IPv4 parsing, subnet mask validation, and network calculations.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ParsedIp {
    pub octets: [u8; 4],
    pub uint32: u32,
}

impl ParsedIp {
    pub fn normalized(&self) -> String {
        format!(
            "{}.{}.{}.{}",
            self.octets[0], self.octets[1], self.octets[2], self.octets[3]
        )
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ParsedSubnetMask {
    pub uint32: u32,
    pub prefix: u8,
}

impl ParsedSubnetMask {
    pub fn normalized(&self) -> String {
        uint32_to_ipv4(self.uint32)
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedCidr {
    pub ip: String,
    pub prefix: u8,
    pub mask: String,
}

/// Parses a strict dotted-quad IPv4 address.
/// Rejects leading zeros (e.g. "192.168.01.1"), missing octets, and out-of-range values.
pub fn parse_ipv4(value: &str) -> Option<ParsedIp> {
    let trimmed = value.trim();
    let parts: Vec<&str> = trimmed.split('.').collect();
    if parts.len() != 4 {
        return None;
    }

    let mut octets = [0u8; 4];
    for (idx, part) in parts.iter().enumerate() {
        if part.is_empty() || part.len() > 3 || !part.chars().all(|c| c.is_ascii_digit()) {
            return None;
        }
        if part.len() > 1 && part.starts_with('0') {
            return None;
        }
        let octet: u8 = part.parse().ok()?;
        octets[idx] = octet;
    }

    let uint32 = ((octets[0] as u32) << 24)
        | ((octets[1] as u32) << 16)
        | ((octets[2] as u32) << 8)
        | (octets[3] as u32);

    Some(ParsedIp { octets, uint32 })
}

pub fn is_valid_ip(value: &str) -> bool {
    parse_ipv4(value).is_some()
}

/// Parses a valid contiguous IPv4 subnet mask (e.g. 255.255.255.0 -> prefix 24).
/// Rejects non-contiguous masks such as 255.0.255.0 or 0.0.0.0.
pub fn parse_subnet_mask(value: &str) -> Option<ParsedSubnetMask> {
    let parsed = parse_ipv4(value)?;
    let mask = parsed.uint32;
    if mask == 0 {
        return None;
    }

    let inverted = !mask;
    let is_contiguous = (inverted.wrapping_add(1) & inverted) == 0;
    if !is_contiguous {
        return None;
    }

    let prefix = mask.leading_ones() as u8;
    Some(ParsedSubnetMask {
        uint32: mask,
        prefix,
    })
}

pub fn mask_to_prefix(mask: &str) -> Option<u8> {
    parse_subnet_mask(mask).map(|m| m.prefix)
}

pub fn prefix_to_mask(prefix: u8) -> Option<String> {
    if !(1..=32).contains(&prefix) {
        return None;
    }
    let mask_uint = if prefix == 32 {
        u32::MAX
    } else {
        u32::MAX << (32 - prefix)
    };
    Some(uint32_to_ipv4(mask_uint))
}

pub fn parse_cidr(value: &str) -> Option<ParsedCidr> {
    let trimmed = value.trim();
    let (ip_part, prefix_part) = trimmed.split_once('/')?;
    if prefix_part.is_empty()
        || prefix_part.len() > 2
        || !prefix_part.chars().all(|c| c.is_ascii_digit())
    {
        return None;
    }
    let parsed_ip = parse_ipv4(ip_part)?;
    let prefix: u8 = prefix_part.parse().ok()?;
    let mask = prefix_to_mask(prefix)?;
    Some(ParsedCidr {
        ip: parsed_ip.normalized(),
        prefix,
        mask,
    })
}

pub fn uint32_to_ipv4(value: u32) -> String {
    format!(
        "{}.{}.{}.{}",
        (value >> 24) & 255,
        (value >> 16) & 255,
        (value >> 8) & 255,
        value & 255
    )
}

pub fn get_network_address(ip: &str, mask: &str) -> Option<String> {
    let parsed_ip = parse_ipv4(ip)?;
    let parsed_mask = parse_subnet_mask(mask)?;
    Some(uint32_to_ipv4(parsed_ip.uint32 & parsed_mask.uint32))
}

pub fn is_same_subnet(ip_a: &str, ip_b: &str, mask: &str) -> bool {
    match (get_network_address(ip_a, mask), get_network_address(ip_b, mask)) {
        (Some(a), Some(b)) => a == b,
        _ => false,
    }
}

pub fn is_usable_host_ip(ip: &str, mask: &str) -> bool {
    let Some(parsed_ip) = parse_ipv4(ip) else {
        return false;
    };
    let Some(parsed_mask) = parse_subnet_mask(mask) else {
        return false;
    };
    if parsed_mask.prefix >= 31 {
        return true;
    }
    let network = parsed_ip.uint32 & parsed_mask.uint32;
    let broadcast = network | !parsed_mask.uint32;
    parsed_ip.uint32 != network && parsed_ip.uint32 != broadcast
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_ipv4_strictly() {
        assert!(is_valid_ip("192.168.10.20"));
        assert!(!is_valid_ip("192.168.010.20"));
        assert!(!is_valid_ip("256.0.0.1"));
        assert!(!is_valid_ip("10.0.0"));
    }

    #[test]
    fn validates_subnet_masks_and_cidr() {
        assert_eq!(mask_to_prefix("255.255.255.0"), Some(24));
        assert_eq!(mask_to_prefix("255.0.255.0"), None);
        assert_eq!(prefix_to_mask(24).as_deref(), Some("255.255.255.0"));
        let cidr = parse_cidr("192.168.10.50/24").unwrap();
        assert_eq!(cidr.mask, "255.255.255.0");
    }

    #[test]
    fn checks_subnet_and_usable_host() {
        assert!(is_same_subnet("192.168.10.20", "192.168.10.1", "255.255.255.0"));
        assert!(!is_same_subnet("192.168.10.20", "192.168.20.1", "255.255.255.0"));
        assert!(!is_usable_host_ip("192.168.10.0", "255.255.255.0"));
        assert!(!is_usable_host_ip("192.168.10.255", "255.255.255.0"));
        assert!(is_usable_host_ip("192.168.10.25", "255.255.255.0"));
    }
}
