import { isUsableHostIp, maskToPrefix, parseCidr, parseIpv4 } from './ip';

export interface NetplanConfigInput {
  ip: string | null;
  subnetMask: string | null;
  gateway: string | null;
  dns: string | null;
  dhcp4?: boolean;
}

export interface ParsedNetplanResult {
  ok: boolean;
  error?: string;
  warnings?: string[];
  config?: {
    interfaceName: string;
    dhcp4: boolean;
    ip: string | null;
    subnetMask: string | null;
    prefix: number | null;
    gateway: string | null;
    dns: string | null;
  };
}

/** Generates a standard Ubuntu Netplan v2 YAML file (/etc/netplan/01-netcfg.yaml). */
export function generateNetplanYaml(input: NetplanConfigInput): string {
  const lines: string[] = [
    '# Configuracion de red Ubuntu (Netplan v2)',
    '# Edita con: nano /etc/netplan/01-netcfg.yaml',
    '# Aplica con: netplan apply',
    'network:',
    '  version: 2',
    '  renderer: networkd',
    '  ethernets:',
    '    eth0:',
    `      dhcp4: ${input.dhcp4 ? 'true' : 'false'}`,
  ];

  const prefix = maskToPrefix(input.subnetMask);
  if (input.ip && prefix !== null) {
    lines.push('      addresses:');
    lines.push(`        - ${input.ip}/${prefix}`);
  } else {
    lines.push('      # Sin IP asignada: quita "#" (o usa Ctrl+/) en las lineas siguientes');
    lines.push('      #addresses:');
    lines.push('      #  - 192.168.10.21/24');
  }

  if (input.gateway) {
    lines.push('      routes:');
    lines.push('        - to: default');
    lines.push(`          via: ${input.gateway}`);
  } else if (!input.ip) {
    lines.push('      #routes:');
    lines.push('      #  - to: default');
    lines.push('      #    via: 192.168.10.1');
  }

  if (input.dns) {
    lines.push('      nameservers:');
    lines.push('        addresses:');
    lines.push(`          - ${input.dns}`);
  } else if (!input.ip) {
    lines.push('      #nameservers:');
    lines.push('      #  addresses:');
    lines.push('      #    - 192.168.10.50');
  }

  return `${lines.join('\n')}\n`;
}

function stripInlineComment(line: string): string {
  const hashIdx = line.indexOf('#');
  return hashIdx >= 0 ? line.slice(0, hashIdx) : line;
}

function parseInlineList(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('[') || !trimmed.endsWith(']')) return [];
  const inner = trimmed.slice(1, -1).trim();
  if (!inner) return [];
  return inner
    .split(',')
    .map((item) => item.trim().replace(/^['"]|['"]$/g, ''))
    .filter(Boolean);
}

/**
 * Parses Ubuntu Netplan v2 YAML supporting:
 * - addresses: [192.168.10.21/24] or multiline "- 192.168.10.21/24"
 * - routes: - to: default / via: 192.168.10.1 (and legacy gateway4: 192.168.10.1)
 * - nameservers: addresses: [...] or multiline "- 192.168.10.50"
 * - validates tabs, version: 2, CIDR format, and usable host IP
 */
export function parseNetplanYaml(yamlContent: string): ParsedNetplanResult {
  const rawLines = yamlContent.replace(/\r\n/g, '\n').split('\n');
  const warnings: string[] = [];

  let hasNetworkRoot = false;
  let version: number | null = null;
  let inEthernets = false;
  let ethernetsIndent = -1;
  let interfaceName: string | null = null;
  let ifaceIndent = -1;

  let section: 'none' | 'addresses' | 'routes' | 'nameservers' | 'nameservers_addresses' = 'none';
  let sectionIndent = -1;

  let dhcp4 = false;
  const addresses: string[] = [];
  let gateway: string | null = null;
  let pendingRouteDefault = false;
  const dnsAddresses: string[] = [];

  for (let i = 0; i < rawLines.length; i += 1) {
    const lineNum = i + 1;
    const raw = rawLines[i]!;

    if (raw.includes('\t')) {
      return {
        ok: false,
        error: `/etc/netplan/01-netcfg.yaml:${lineNum}: error de sintaxis YAML — no uses tabulaciones (TAB), usa espacios.`,
      };
    }

    const cleaned = stripInlineComment(raw);
    if (cleaned.trim().length === 0) continue;

    const indent = cleaned.length - cleaned.trimStart().length;
    const content = cleaned.trim();

    if (indent === 0) {
      if (content === 'network:') {
        hasNetworkRoot = true;
        inEthernets = false;
        section = 'none';
        continue;
      }
      return {
        ok: false,
        error: `/etc/netplan/01-netcfg.yaml:${lineNum}: clave raíz desconocida "${content}". Se esperaba "network:".`,
      };
    }

    if (!hasNetworkRoot) {
      return {
        ok: false,
        error: `/etc/netplan/01-netcfg.yaml:${lineNum}: falta el bloque raíz "network:".`,
      };
    }

    if (inEthernets && indent <= ethernetsIndent) {
      inEthernets = false;
      interfaceName = null;
      section = 'none';
    }

    if (interfaceName && indent <= ifaceIndent) {
      interfaceName = null;
      section = 'none';
    }

    if (section !== 'none' && indent <= sectionIndent && !content.startsWith('-')) {
      if (section === 'nameservers_addresses' && content === 'addresses:') {
        // stay handled below
      } else {
        section = 'none';
        pendingRouteDefault = false;
      }
    }

    // Top-level keys under network:
    if (!inEthernets) {
      if (content.startsWith('version:')) {
        const val = Number(content.slice('version:'.length).trim());
        if (val !== 2) {
          return {
            ok: false,
            error: `/etc/netplan/01-netcfg.yaml:${lineNum}: versión de Netplan inválida (usa "version: 2").`,
          };
        }
        version = val;
        continue;
      }
      if (content.startsWith('renderer:')) {
        continue;
      }
      if (content === 'ethernets:') {
        inEthernets = true;
        ethernetsIndent = indent;
        continue;
      }
      continue;
    }

    // Inside ethernets:, detect interface name (e.g. eth0:)
    if (!interfaceName) {
      if (!content.endsWith(':')) {
        return {
          ok: false,
          error: `/etc/netplan/01-netcfg.yaml:${lineNum}: se esperaba nombre de interfaz (ej. "eth0:").`,
        };
      }
      interfaceName = content.slice(0, -1).trim();
      ifaceIndent = indent;
      section = 'none';
      continue;
    }

    // Inside interface (e.g. eth0:)
    if (section === 'addresses') {
      if (content.startsWith('-')) {
        const val = content.slice(1).trim().replace(/^['"]|['"]$/g, '');
        if (val) addresses.push(val);
        continue;
      }
      section = 'none';
    }

    if (section === 'routes') {
      if (content.startsWith('-')) {
        const item = content.slice(1).trim();
        if (item.startsWith('to:')) {
          const toVal = item.slice('to:'.length).trim().replace(/^['"]|['"]$/g, '');
          pendingRouteDefault = toVal === 'default' || toVal === '0.0.0.0/0';
        } else if (item.startsWith('via:')) {
          gateway = item.slice('via:'.length).trim().replace(/^['"]|['"]$/g, '');
        }
        continue;
      }
      if (content.startsWith('to:')) {
        const toVal = content.slice('to:'.length).trim().replace(/^['"]|['"]$/g, '');
        pendingRouteDefault = toVal === 'default' || toVal === '0.0.0.0/0';
        continue;
      }
      if (content.startsWith('via:')) {
        const viaVal = content.slice('via:'.length).trim().replace(/^['"]|['"]$/g, '');
        if (pendingRouteDefault || gateway === null) {
          gateway = viaVal;
        }
        continue;
      }
      section = 'none';
      pendingRouteDefault = false;
    }

    if (section === 'nameservers') {
      if (content.startsWith('addresses:')) {
        const rest = content.slice('addresses:'.length).trim();
        if (rest.startsWith('[')) {
          dnsAddresses.push(...parseInlineList(rest));
          section = 'none';
        } else {
          section = 'nameservers_addresses';
          sectionIndent = indent;
        }
        continue;
      }
      section = 'none';
    }

    if (section === 'nameservers_addresses') {
      if (content.startsWith('-')) {
        const val = content.slice(1).trim().replace(/^['"]|['"]$/g, '');
        if (val) dnsAddresses.push(val);
        continue;
      }
      section = 'none';
    }

    // Standard keys inside interface
    if (content.startsWith('dhcp4:')) {
      const val = content.slice('dhcp4:'.length).trim().toLowerCase();
      if (val === 'true' || val === 'yes') {
        dhcp4 = true;
      } else if (val === 'false' || val === 'no') {
        dhcp4 = false;
      } else {
        return {
          ok: false,
          error: `/etc/netplan/01-netcfg.yaml:${lineNum}: valor inválido para dhcp4 ("${val}"), usa true o false.`,
        };
      }
      continue;
    }

    if (content.startsWith('addresses:')) {
      const rest = content.slice('addresses:'.length).trim();
      if (rest.startsWith('[')) {
        addresses.push(...parseInlineList(rest));
        section = 'none';
      } else {
        section = 'addresses';
        sectionIndent = indent;
      }
      continue;
    }

    if (content.startsWith('routes:')) {
      section = 'routes';
      sectionIndent = indent;
      pendingRouteDefault = false;
      continue;
    }

    if (content.startsWith('gateway4:')) {
      const val = content.slice('gateway4:'.length).trim().replace(/^['"]|['"]$/g, '');
      gateway = val || null;
      warnings.push('Aviso Netplan: `gateway4` está deprecado en Ubuntu 22.04+; usa `routes: - to: default / via: <ip>`.');
      continue;
    }

    if (content.startsWith('nameservers:')) {
      section = 'nameservers';
      sectionIndent = indent;
      continue;
    }

    if (!content.includes(':')) {
      return {
        ok: false,
        error: `/etc/netplan/01-netcfg.yaml:${lineNum}: sintaxis YAML inválida en "${content}".`,
      };
    }
  }

  if (!hasNetworkRoot) {
    return {
      ok: false,
      error: '/etc/netplan/01-netcfg.yaml: falta el bloque raíz "network:".',
    };
  }

  if (version !== 2) {
    return {
      ok: false,
      error: '/etc/netplan/01-netcfg.yaml: falta "version: 2" dentro de "network:".',
    };
  }

  if (!interfaceName) {
    return {
      ok: false,
      error: '/etc/netplan/01-netcfg.yaml: no se encontró ninguna interfaz bajo "ethernets:" (ej. eth0:).',
    };
  }

  // Validate primary IPv4 CIDR if provided
  let ip: string | null = null;
  let subnetMask: string | null = null;
  let prefix: number | null = null;

  if (addresses.length > 0) {
    const parsed = parseCidr(addresses[0]!);
    if (!parsed) {
      return {
        ok: false,
        error: `/etc/netplan/01-netcfg.yaml: dirección CIDR inválida "${addresses[0]}". Ejemplo válido: 192.168.10.21/24.`,
      };
    }
    if (!isUsableHostIp(parsed.ip, parsed.mask)) {
      return {
        ok: false,
        error: `/etc/netplan/01-netcfg.yaml: ${parsed.ip}/${parsed.prefix} es dirección de red o broadcast, no válida para un host.`,
      };
    }
    ip = parsed.ip;
    subnetMask = parsed.mask;
    prefix = parsed.prefix;
  }

  // Validate gateway IP if provided
  let normalizedGw: string | null = null;
  if (gateway) {
    const parsedGw = parseIpv4(gateway);
    if (!parsedGw) {
      return {
        ok: false,
        error: `/etc/netplan/01-netcfg.yaml: gateway inválido "${gateway}". Usa una dirección IPv4 válida.`,
      };
    }
    normalizedGw = parsedGw.normalized;
  }

  // Validate primary DNS if provided
  let normalizedDns: string | null = null;
  if (dnsAddresses.length > 0) {
    const parsedDns = parseIpv4(dnsAddresses[0]!);
    if (!parsedDns) {
      return {
        ok: false,
        error: `/etc/netplan/01-netcfg.yaml: servidor DNS inválido "${dnsAddresses[0]}".`,
      };
    }
    normalizedDns = parsedDns.normalized;
  }

  return {
    ok: true,
    warnings,
    config: {
      interfaceName,
      dhcp4,
      ip,
      subnetMask,
      prefix,
      gateway: normalizedGw,
      dns: normalizedDns,
    },
  };
}
