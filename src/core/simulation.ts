import {
  getNetworkAddress,
  isSameSubnet,
  isUsableHostIp,
  parseIpv4,
  parseSubnetMask,
} from './ip';
import { generateNetplanYaml, parseNetplanYaml } from './netplan';
import { NodeVfs } from './vfs';
import type {
  DnsResolutionResult,
  Employee,
  LinkHealthState,
  NetworkHealthSnapshot,
  NetworkLink,
  NetworkNode,
  NodeStatus,
  PacketResult,
  SimulationErrorCode,
  Ticket,
  TicketValidationResult,
} from './types';

interface PathResult {
  nodeIds: string[];
  links: NetworkLink[];
}

interface AdjacencyEdge {
  link: NetworkLink;
  neighborId: string;
}

export interface SendPacketOptions {
  sourceId: string;
  targetIp: string;
  port?: number | null;
  checkService?: boolean;
  /** Optional ICMP sequence number used for realistic congestion loss & jitter. */
  seq?: number;
  /** When true, congested links can drop packets (PACKET_LOST). */
  simulateLoss?: boolean;
  now?: number;
}

export interface SetIpConfigResult {
  ok: boolean;
  errorCode?: SimulationErrorCode;
  message: string;
}

export interface ApplyNetplanResult {
  ok: boolean;
  message: string;
  warnings: string[];
}

export const NETPLAN_CONFIG_PATH = '/etc/netplan/01-netcfg.yaml';

function cloneNode(node: NetworkNode): NetworkNode {
  return {
    ...node,
    services: node.services.map((service) => ({ ...service })),
    blockedPorts: [...node.blockedPorts],
  };
}

function cloneLink(link: NetworkLink): NetworkLink {
  return { ...link };
}

function cloneEmployee(employee: Employee): Employee {
  return { ...employee };
}

function cloneTicket(ticket: Ticket): Ticket {
  return {
    ...ticket,
    requirements: [...ticket.requirements],
    manualRefs: ticket.manualRefs?.map((ref) => ({ ...ref })),
    validation: { ...ticket.validation },
    lastValidation: ticket.lastValidation
      ? {
          ...ticket.lastValidation,
          packetResult: ticket.lastValidation.packetResult
            ? {
                ...ticket.lastValidation.packetResult,
                path: [...ticket.lastValidation.packetResult.path],
                linkIds: [...ticket.lastValidation.packetResult.linkIds],
              }
            : undefined,
        }
      : undefined,
  };
}

function buildErrorPacket(params: {
  sourceId: string;
  targetId?: string | null;
  targetIp: string;
  port: number | null;
  errorCode: SimulationErrorCode;
  reason: string;
  path?: string[];
  linkIds?: string[];
  timestamp: number;
}): PacketResult {
  return {
    ok: false,
    status: 'ERROR',
    errorCode: params.errorCode,
    reason: params.reason,
    latencyMs: 0,
    path: params.path ?? [params.sourceId],
    linkIds: params.linkIds ?? [],
    sourceId: params.sourceId,
    targetId: params.targetId ?? null,
    targetIp: params.targetIp,
    port: params.port,
    timestamp: params.timestamp,
  };
}

/**
 * Pure TypeScript network simulation engine:
 * - BFS shortest-path routing over undirected physical links
 * - IPv4 / subnet mask / gateway validation
 * - Firewall & service port checks
 * - Ticket validation and topology health snapshots
 */
export class NetworkSimulation {
  private readonly nodes = new Map<string, NetworkNode>();
  private readonly nodeOrder: string[] = [];
  private readonly links = new Map<string, NetworkLink>();
  private readonly linkOrder: string[] = [];
  private readonly employees = new Map<string, Employee>();
  private readonly employeeOrder: string[] = [];
  private readonly tickets = new Map<string, Ticket>();
  private readonly ticketOrder: string[] = [];
  private readonly vfsMap = new Map<string, NodeVfs>();
  private readonly dnsZone = new Map<string, string>();

  constructor(
    nodes: NetworkNode[] = [],
    links: NetworkLink[] = [],
    employees: Employee[] = [],
    tickets: Ticket[] = [],
    dnsRecords: Record<string, string> = {},
  ) {
    for (const node of nodes) {
      const cloned = cloneNode(node);
      this.nodes.set(node.id, cloned);
      this.nodeOrder.push(node.id);
      if (cloned.type === 'PC' || cloned.type === 'SERVER' || cloned.type === 'ROUTER') {
        this.vfsMap.set(node.id, this.createInitialNodeVfs(cloned));
      }
    }
    for (const link of links) {
      this.links.set(link.id, cloneLink(link));
      this.linkOrder.push(link.id);
    }
    for (const employee of employees) {
      this.employees.set(employee.id, cloneEmployee(employee));
      this.employeeOrder.push(employee.id);
    }
    for (const ticket of tickets) {
      this.tickets.set(ticket.id, cloneTicket(ticket));
      this.ticketOrder.push(ticket.id);
    }
    for (const [fqdn, ip] of Object.entries(dnsRecords)) {
      this.dnsZone.set(fqdn.toLowerCase(), ip);
    }
    this.evaluateNetworkHealth();
  }

  private createInitialNodeVfs(node: NetworkNode): NodeVfs {
    const vfs = new NodeVfs({
      dirs: ['/root', '/home', '/etc', '/etc/netplan', '/var', '/var/log'],
    });
    vfs.writeFile('/etc/hostname', `${node.hostname}\n`);
    vfs.writeFile(
      '/etc/hosts',
      [
        '127.0.0.1       localhost',
        `127.0.1.1       ${node.hostname}`,
        '192.168.10.1    router-01',
        '192.168.10.50   srv-01',
        '',
      ].join('\n'),
    );
    vfs.writeFile(
      '/etc/resolv.conf',
      node.dns
        ? `# Generado por systemd-resolved / Netplan\nnameserver ${node.dns}\nsearch vertice.local\n`
        : '# Sin servidores DNS configurados todavía\n',
    );
    vfs.writeFile(
      NETPLAN_CONFIG_PATH,
      generateNetplanYaml({
        ip: node.ip,
        subnetMask: node.subnetMask,
        gateway: node.gateway,
        dns: node.dns,
        dhcp4: false,
      }),
    );
    vfs.writeFile(
      '/var/log/syslog',
      `Dec 16 08:30:01 ${node.hostname} systemd[1]: Started systemd-networkd.service.\n`,
    );
    return vfs;
  }

  getNodeVfs(nodeId: string): NodeVfs | undefined {
    return this.vfsMap.get(nodeId);
  }

  readNodeFile(nodeId: string, filePath: string): string | null {
    return this.vfsMap.get(nodeId)?.readFile(filePath) ?? null;
  }

  writeNodeFile(nodeId: string, filePath: string, content: string): boolean {
    const vfs = this.vfsMap.get(nodeId);
    if (!vfs) return false;
    vfs.writeFile(filePath, content);
    return true;
  }

  /**
   * Parses `/etc/netplan/01-netcfg.yaml` on the given Ubuntu host, applies the
   * resulting IPv4/mask/gateway/DNS config, syncs `/etc/resolv.conf`, logs to
   * `/var/log/syslog`, and re-evaluates network health.
   */
  applyNetplan(nodeId: string): ApplyNetplanResult {
    const node = this.nodes.get(nodeId);
    const vfs = this.vfsMap.get(nodeId);
    if (!node || !vfs) {
      return {
        ok: false,
        message: `El nodo "${nodeId}" no dispone de configuración Netplan.`,
        warnings: [],
      };
    }

    const yaml = vfs.readFile(NETPLAN_CONFIG_PATH);
    if (yaml === null) {
      return {
        ok: false,
        message: `No se encontró ${NETPLAN_CONFIG_PATH} en ${node.hostname}.`,
        warnings: [],
      };
    }

    const parsed = parseNetplanYaml(yaml);
    if (!parsed.ok || !parsed.config) {
      vfs.appendFile(
        '/var/log/syslog',
        `Dec 16 09:20:00 ${node.hostname} netplan[412]: ERROR ${parsed.error ?? 'invalid YAML'}`,
      );
      return {
        ok: false,
        message: parsed.error ?? 'Error al interpretar la configuración Netplan.',
        warnings: parsed.warnings ?? [],
      };
    }

    const cfg = parsed.config;
    node.ip = cfg.ip;
    node.subnetMask = cfg.subnetMask;
    node.gateway = cfg.gateway;
    node.dns = cfg.dns;

    vfs.writeFile(
      '/etc/resolv.conf',
      cfg.dns
        ? `# Generado por systemd-resolved / Netplan\nnameserver ${cfg.dns}\nsearch vertice.local\n`
        : '# Sin servidores DNS configurados\n',
    );

    const summaryIp = cfg.ip && cfg.prefix ? `${cfg.ip}/${cfg.prefix}` : 'sin-ip';
    vfs.appendFile(
      '/var/log/syslog',
      `Dec 16 09:20:05 ${node.hostname} systemd-networkd[204]: ${cfg.interfaceName}: configured ${summaryIp} gw=${cfg.gateway ?? 'none'} dns=${cfg.dns ?? 'none'}`,
    );

    this.evaluateNetworkHealth();

    return {
      ok: true,
      message: `Netplan aplicado en ${node.hostname} (${cfg.interfaceName}: ${summaryIp}, gw ${cfg.gateway ?? 'none'}, dns ${cfg.dns ?? 'none'}).`,
      warnings: parsed.warnings ?? [],
    };
  }

  /** Resolves an IPv4 literal, /etc/hosts entry, or real UDP:53 DNS query using /etc/resolv.conf. */
  resolveHostname(sourceId: string, hostOrIp: string, now: number = Date.now()): DnsResolutionResult {
    const trimmed = hostOrIp.trim();
    const parsedDirect = parseIpv4(trimmed);
    if (parsedDirect) {
      return {
        ok: true,
        query: trimmed,
        resolvedIp: parsedDirect.normalized,
        source: 'IP',
      };
    }

    const vfs = this.vfsMap.get(sourceId);
    const needle = trimmed.toLowerCase();

    // 1. Check /etc/hosts first (standard Linux nsswitch order: files dns)
    const hostsContent = vfs?.readFile('/etc/hosts');
    if (hostsContent) {
      for (const line of hostsContent.split('\n')) {
        const clean = line.split('#')[0]?.trim();
        if (!clean) continue;
        const parts = clean.split(/\s+/);
        const ip = parts[0];
        if (!ip || !parseIpv4(ip)) continue;
        const aliases = parts.slice(1).map((a) => a.toLowerCase());
        if (aliases.includes(needle)) {
          return {
            ok: true,
            query: trimmed,
            resolvedIp: ip,
            source: 'HOSTS',
          };
        }
      }
    }

    // 2. Parse /etc/resolv.conf for nameserver & search domain
    const resolvContent = vfs?.readFile('/etc/resolv.conf') ?? '';
    let nameserverIp: string | null = null;
    let searchDomain: string | null = null;
    for (const line of resolvContent.split('\n')) {
      const clean = line.split('#')[0]?.trim();
      if (!clean) continue;
      const parts = clean.split(/\s+/);
      if (parts[0] === 'nameserver' && parts[1] && parseIpv4(parts[1]) && !nameserverIp) {
        nameserverIp = parts[1];
      }
      if (parts[0] === 'search' && parts[1] && !searchDomain) {
        searchDomain = parts[1].toLowerCase();
      }
    }

    if (!nameserverIp) {
      return {
        ok: false,
        query: trimmed,
        resolvedIp: null,
        source: 'NONE',
        errorCode: 'DNS_NO_SERVER',
        reason: `No se pudo resolver "${trimmed}": sin servidor DNS configurado en /etc/resolv.conf.`,
      };
    }

    // 3. Send a real DNS query packet (UDP:53) to the configured nameserver
    const dnsPacket = this.sendPacket({
      sourceId,
      targetIp: nameserverIp,
      port: 53,
      checkService: true,
      now,
    });

    if (!dnsPacket.ok) {
      return {
        ok: false,
        query: trimmed,
        resolvedIp: null,
        source: 'DNS',
        dnsServerIp: nameserverIp,
        dnsPacket,
        errorCode: 'DNS_UNREACHABLE',
        reason: `Consulta DNS hacia ${nameserverIp}:53 falló (${dnsPacket.errorCode ?? 'ERROR'}): ${dnsPacket.reason}`,
      };
    }

    // 4. Look up FQDN or <name>.<searchDomain> in DNS zone (and dynamic hostnames)
    const candidates = [needle];
    if (searchDomain && !needle.includes('.')) {
      candidates.push(`${needle}.${searchDomain}`);
    }

    let resolvedIp: string | null = null;
    for (const candidate of candidates) {
      const staticRecord = this.dnsZone.get(candidate);
      if (staticRecord) {
        resolvedIp = staticRecord;
        break;
      }
      // Also resolve live node hostnames under .vertice.local dynamically
      for (const id of this.nodeOrder) {
        const node = this.nodes.get(id)!;
        if (!node.ip) continue;
        const fqdn = `${node.hostname.toLowerCase()}.vertice.local`;
        if (candidate === fqdn || candidate === node.hostname.toLowerCase()) {
          resolvedIp = node.ip;
          break;
        }
      }
      if (resolvedIp) break;
    }

    if (!resolvedIp) {
      return {
        ok: false,
        query: trimmed,
        resolvedIp: null,
        source: 'DNS',
        dnsServerIp: nameserverIp,
        dnsLatencyMs: dnsPacket.latencyMs,
        dnsPacket,
        errorCode: 'DNS_NXDOMAIN',
        reason: `El servidor DNS ${nameserverIp} no encontró registro A para "${trimmed}" (NXDOMAIN).`,
      };
    }

    return {
      ok: true,
      query: trimmed,
      resolvedIp,
      source: 'DNS',
      dnsServerIp: nameserverIp,
      dnsLatencyMs: dnsPacket.latencyMs,
      dnsPacket,
    };
  }

  /** Backwards-compatible wrapper returning IP string or null. */
  resolveTargetAddress(sourceId: string, hostOrIp: string): string | null {
    const res = this.resolveHostname(sourceId, hostOrIp);
    return res.ok ? res.resolvedIp : null;
  }

  /** Adjusts link capacity / traffic load to test congestion and packet loss. */
  setLinkTraffic(linkId: string, trafficMbps: number): boolean {
    const link = this.links.get(linkId);
    if (!link) return false;
    link.trafficMbps = Math.max(0, trafficMbps);
    this.evaluateNetworkHealth();
    return true;
  }

  setLinkBandwidth(linkId: string, bandwidthMbps: number): boolean {
    const link = this.links.get(linkId);
    if (!link || bandwidthMbps <= 0) return false;
    link.bandwidthMbps = bandwidthMbps;
    this.evaluateNetworkHealth();
    return true;
  }

  /** Cycles a link through Normal -> Saturated (85% load) -> Overloaded (115% load) -> Normal. */
  cycleLinkCongestion(linkId: string): { label: string; utilization: number } | null {
    const link = this.links.get(linkId);
    if (!link) return null;
    const currentUtil = (link.trafficMbps ?? 0) / link.bandwidthMbps;
    if (currentUtil < 0.7) {
      link.trafficMbps = Math.round(link.bandwidthMbps * 0.85);
      this.evaluateNetworkHealth();
      return { label: 'Saturado (85%)', utilization: 0.85 };
    }
    if (currentUtil < 1.0) {
      link.trafficMbps = Math.round(link.bandwidthMbps * 1.15);
      this.evaluateNetworkHealth();
      return { label: 'Sobrecargado (115%)', utilization: 1.15 };
    }
    link.trafficMbps = Math.round(link.bandwidthMbps * 0.12);
    this.evaluateNetworkHealth();
    return { label: 'Normal (12%)', utilization: 0.12 };
  }

  // ---------------------------------------------------------------------------
  // Read accessors (defensive clones)
  // ---------------------------------------------------------------------------

  getNodes(): NetworkNode[] {
    return this.nodeOrder.map((id) => cloneNode(this.nodes.get(id)!));
  }

  getNode(id: string): NetworkNode | undefined {
    const node = this.nodes.get(id);
    return node ? cloneNode(node) : undefined;
  }

  getLinks(): NetworkLink[] {
    return this.linkOrder.map((id) => cloneLink(this.links.get(id)!));
  }

  getEmployees(): Employee[] {
    return this.employeeOrder.map((id) => cloneEmployee(this.employees.get(id)!));
  }

  getTickets(): Ticket[] {
    return this.ticketOrder.map((id) => cloneTicket(this.tickets.get(id)!));
  }

  getTicket(id: string): Ticket | undefined {
    const ticket = this.tickets.get(id);
    return ticket ? cloneTicket(ticket) : undefined;
  }

  // ---------------------------------------------------------------------------
  // Configuration mutations
  // ---------------------------------------------------------------------------

  setNodeIpConfig(
    nodeId: string,
    ip: string,
    subnetMask: string,
    gateway: string | null,
  ): SetIpConfigResult {
    const node = this.nodes.get(nodeId);
    if (!node) {
      return {
        ok: false,
        errorCode: 'INVALID_SOURCE',
        message: `Nodo "${nodeId}" no encontrado.`,
      };
    }

    if (node.type === 'SWITCH') {
      return {
        ok: false,
        errorCode: 'INVALID_SOURCE',
        message: `El switch de capa 2 (${node.hostname}) no admite configuración de IP de host.`,
      };
    }

    const parsedIp = parseIpv4(ip);
    if (!parsedIp) {
      return {
        ok: false,
        errorCode: 'INVALID_IP',
        message: `IP inválida "${ip}". Usa formato IPv4 válido, por ejemplo 192.168.10.20.`,
      };
    }

    const parsedMask = parseSubnetMask(subnetMask);
    if (!parsedMask) {
      return {
        ok: false,
        errorCode: 'INVALID_SUBNET_MASK',
        message: `Máscara de subred inválida "${subnetMask}". Ejemplo válido: 255.255.255.0.`,
      };
    }

    if (!isUsableHostIp(parsedIp.normalized, parsedMask.normalized)) {
      return {
        ok: false,
        errorCode: 'INVALID_IP',
        message: `La IP ${parsedIp.normalized} corresponde a dirección de red o broadcast para la máscara ${parsedMask.normalized}.`,
      };
    }

    let normalizedGateway: string | null = null;
    if (gateway !== null && gateway.trim() !== '' && gateway.trim().toLowerCase() !== 'none' && gateway.trim() !== '-') {
      const parsedGw = parseIpv4(gateway);
      if (!parsedGw) {
        return {
          ok: false,
          errorCode: 'INVALID_GATEWAY',
          message: `Gateway inválido "${gateway}". Usa formato IPv4 válido o "none".`,
        };
      }
      normalizedGateway = parsedGw.normalized;
    }

    node.ip = parsedIp.normalized;
    node.subnetMask = parsedMask.normalized;
    node.gateway = normalizedGateway;

    // Keep /etc/netplan/01-netcfg.yaml in sync if set-ip helper is invoked
    const vfs = this.vfsMap.get(nodeId);
    if (vfs) {
      vfs.writeFile(
        NETPLAN_CONFIG_PATH,
        generateNetplanYaml({
          ip: node.ip,
          subnetMask: node.subnetMask,
          gateway: node.gateway,
          dns: node.dns,
          dhcp4: false,
        }),
      );
    }

    this.evaluateNetworkHealth();

    return {
      ok: true,
      message: `IP actualizada en ${node.hostname} (${node.ip}/${parsedMask.prefix}, gw ${node.gateway ?? 'ninguno'}).`,
    };
  }

  setLinkConnected(linkId: string, connected: boolean): boolean {
    const link = this.links.get(linkId);
    if (!link) return false;
    link.connected = connected;
    this.evaluateNetworkHealth();
    return true;
  }

  setServiceEnabled(nodeId: string, port: number, enabled: boolean): boolean {
    const node = this.nodes.get(nodeId);
    if (!node) return false;
    const service = node.services.find((item) => item.port === port);
    if (!service) return false;
    service.enabled = enabled;
    this.evaluateNetworkHealth();
    return true;
  }

  setPortBlocked(nodeId: string, port: number, blocked: boolean): boolean {
    const node = this.nodes.get(nodeId);
    if (!node) return false;
    const filtered = node.blockedPorts.filter((item) => item !== port);
    node.blockedPorts = blocked ? [...filtered, port].sort((a, b) => a - b) : filtered;
    this.evaluateNetworkHealth();
    return true;
  }

  // ---------------------------------------------------------------------------
  // Packet routing & simulation (BFS + L3/L4 validation)
  // ---------------------------------------------------------------------------

  ping(
    sourceId: string,
    targetIp: string,
    now: number = Date.now(),
    options?: { seq?: number; simulateLoss?: boolean },
  ): PacketResult {
    return this.sendPacket({
      sourceId,
      targetIp,
      port: null,
      checkService: false,
      seq: options?.seq,
      simulateLoss: options?.simulateLoss,
      now,
    });
  }

  sendPacket(options: SendPacketOptions): PacketResult {
    const now = options.now ?? Date.now();
    const port = options.port ?? null;
    const checkService = options.checkService ?? false;
    const targetIpRaw = options.targetIp.trim();

    const source = this.nodes.get(options.sourceId);
    if (!source) {
      return buildErrorPacket({
        sourceId: options.sourceId,
        targetIp: targetIpRaw,
        port,
        errorCode: 'INVALID_SOURCE',
        reason: `Nodo origen "${options.sourceId}" no existe.`,
        path: [],
        timestamp: now,
      });
    }

    if (!source.ip) {
      return buildErrorPacket({
        sourceId: source.id,
        targetIp: targetIpRaw,
        port,
        errorCode: 'INVALID_IP',
        reason: `${source.hostname} no tiene dirección IP configurada.`,
        timestamp: now,
      });
    }

    const parsedSourceIp = parseIpv4(source.ip);
    if (!parsedSourceIp) {
      return buildErrorPacket({
        sourceId: source.id,
        targetIp: targetIpRaw,
        port,
        errorCode: 'INVALID_IP',
        reason: `IP local inválida "${source.ip}" en ${source.hostname}.`,
        timestamp: now,
      });
    }

    const parsedSourceMask = parseSubnetMask(source.subnetMask);
    if (!parsedSourceMask) {
      return buildErrorPacket({
        sourceId: source.id,
        targetIp: targetIpRaw,
        port,
        errorCode: 'INVALID_SUBNET_MASK',
        reason: `Máscara de subred inválida "${source.subnetMask ?? '(vacía)'}" en ${source.hostname}.`,
        timestamp: now,
      });
    }

    // Check IP conflict on source
    const duplicateSource = this.findOtherNodeWithIp(source.id, parsedSourceIp.normalized);
    if (duplicateSource) {
      return buildErrorPacket({
        sourceId: source.id,
        targetIp: targetIpRaw,
        port,
        errorCode: 'IP_CONFLICT',
        reason: `Conflicto de IP: ${parsedSourceIp.normalized} ya está en uso por ${duplicateSource.hostname}.`,
        timestamp: now,
      });
    }

    const parsedTargetIp = parseIpv4(targetIpRaw);
    if (!parsedTargetIp) {
      return buildErrorPacket({
        sourceId: source.id,
        targetIp: targetIpRaw,
        port,
        errorCode: 'INVALID_IP',
        reason: `IP destino inválida "${targetIpRaw}".`,
        timestamp: now,
      });
    }

    const normalizedTargetIp = parsedTargetIp.normalized;

    // Self-check / loopback
    if (normalizedTargetIp === parsedSourceIp.normalized) {
      if (port !== null) {
        const l4Error = this.checkL4Access(source, port, checkService);
        if (l4Error) {
          return buildErrorPacket({
            sourceId: source.id,
            targetId: source.id,
            targetIp: normalizedTargetIp,
            port,
            errorCode: l4Error.errorCode,
            reason: l4Error.reason,
            path: [source.id],
            timestamp: now,
          });
        }
      }

      return {
        ok: true,
        status: 'OK',
        reason: `Respuesta local desde ${source.hostname} (${normalizedTargetIp}).`,
        latencyMs: 1,
        path: [source.id],
        linkIds: [],
        sourceId: source.id,
        targetId: source.id,
        targetIp: normalizedTargetIp,
        port,
        timestamp: now,
      };
    }

    // Determine whether destination is on the same subnet as source
    const sameSubnet = isSameSubnet(
      parsedSourceIp.normalized,
      normalizedTargetIp,
      parsedSourceMask.normalized,
    );

    const targetNode = this.findNodeByIp(normalizedTargetIp, source.id);

    let fullNodePath: string[] = [];
    let fullLinks: NetworkLink[] = [];

    if (!sameSubnet) {
      // Off-subnet routing requires a valid, reachable gateway in the source subnet
      if (!source.gateway || source.gateway.trim() === '') {
        const sourceNet = getNetworkAddress(parsedSourceIp.normalized, parsedSourceMask.normalized);
        return buildErrorPacket({
          sourceId: source.id,
          targetId: targetNode?.id ?? null,
          targetIp: normalizedTargetIp,
          port,
          errorCode: 'NO_GATEWAY',
          reason: `Destino ${normalizedTargetIp} está fuera de la subred ${sourceNet}/${parsedSourceMask.prefix} y ${source.hostname} no tiene Gateway configurado.`,
          timestamp: now,
        });
      }

      const parsedGw = parseIpv4(source.gateway);
      if (!parsedGw) {
        return buildErrorPacket({
          sourceId: source.id,
          targetId: targetNode?.id ?? null,
          targetIp: normalizedTargetIp,
          port,
          errorCode: 'INVALID_GATEWAY',
          reason: `Gateway inválido "${source.gateway}" en ${source.hostname}.`,
          timestamp: now,
        });
      }

      if (!isSameSubnet(parsedSourceIp.normalized, parsedGw.normalized, parsedSourceMask.normalized)) {
        const sourceNet = getNetworkAddress(parsedSourceIp.normalized, parsedSourceMask.normalized);
        return buildErrorPacket({
          sourceId: source.id,
          targetId: targetNode?.id ?? null,
          targetIp: normalizedTargetIp,
          port,
          errorCode: 'INVALID_GATEWAY',
          reason: `Gateway ${parsedGw.normalized} está fuera de la subred local ${sourceNet}/${parsedSourceMask.prefix} de ${source.hostname}.`,
          timestamp: now,
        });
      }

      const routerNode = this.findGatewayNode(parsedGw.normalized);
      if (!routerNode) {
        const sourceNet = getNetworkAddress(parsedSourceIp.normalized, parsedSourceMask.normalized);
        return buildErrorPacket({
          sourceId: source.id,
          targetId: targetNode?.id ?? null,
          targetIp: normalizedTargetIp,
          port,
          errorCode: 'GATEWAY_UNREACHABLE',
          reason: `Gateway ${parsedGw.normalized} inalcanzable desde ${source.hostname} (${sourceNet}/${parsedSourceMask.prefix}): ningún router atiende esa subred.`,
          timestamp: now,
        });
      }

      // BFS from source -> gateway router
      const toGateway = this.resolvePhysicalPath(source.id, routerNode.id);
      if (!toGateway.ok) {
        return buildErrorPacket({
          sourceId: source.id,
          targetId: targetNode?.id ?? routerNode.id,
          targetIp: normalizedTargetIp,
          port,
          errorCode: toGateway.errorCode,
          reason: toGateway.reason,
          path: toGateway.partialPath,
          linkIds: toGateway.partialLinkIds,
          timestamp: now,
        });
      }

      if (!targetNode) {
        return buildErrorPacket({
          sourceId: source.id,
          targetId: null,
          targetIp: normalizedTargetIp,
          port,
          errorCode: 'HOST_UNREACHABLE',
          reason: `Host ${normalizedTargetIp} inalcanzable: ningún equipo en la red tiene esa dirección IP.`,
          path: toGateway.path.nodeIds,
          linkIds: toGateway.path.links.map((link) => link.id),
          timestamp: now,
        });
      }

      // BFS from gateway router -> target
      const fromGateway = this.resolvePhysicalPath(routerNode.id, targetNode.id);
      if (!fromGateway.ok) {
        return buildErrorPacket({
          sourceId: source.id,
          targetId: targetNode.id,
          targetIp: normalizedTargetIp,
          port,
          errorCode: fromGateway.errorCode,
          reason: fromGateway.reason,
          path: [...toGateway.path.nodeIds, ...fromGateway.partialPath.slice(1)],
          linkIds: [...toGateway.path.links.map((l) => l.id), ...fromGateway.partialLinkIds],
          timestamp: now,
        });
      }

      fullNodePath = [...toGateway.path.nodeIds, ...fromGateway.path.nodeIds.slice(1)];
      fullLinks = [...toGateway.path.links, ...fromGateway.path.links];
    } else {
      // Same subnet: direct L2 delivery via switch/links
      if (!targetNode) {
        return buildErrorPacket({
          sourceId: source.id,
          targetId: null,
          targetIp: normalizedTargetIp,
          port,
          errorCode: 'HOST_UNREACHABLE',
          reason: `Host ${normalizedTargetIp} no responde en la subred local (IP no asignada).`,
          timestamp: now,
        });
      }

      // Verify target can also reply back (either same subnet on target or valid gateway)
      if (targetNode.subnetMask && targetNode.ip) {
        const targetSeesSourceLocal = isSameSubnet(
          targetNode.ip,
          parsedSourceIp.normalized,
          targetNode.subnetMask,
        );
        if (!targetSeesSourceLocal) {
          const targetGwReachable =
            targetNode.gateway !== null && this.findGatewayNode(targetNode.gateway) !== undefined;
          if (!targetGwReachable) {
            return buildErrorPacket({
              sourceId: source.id,
              targetId: targetNode.id,
              targetIp: normalizedTargetIp,
              port,
              errorCode: 'GATEWAY_UNREACHABLE',
              reason: `Subred asimétrica: ${targetNode.hostname} no puede responder a ${parsedSourceIp.normalized} sin un gateway válido.`,
              timestamp: now,
            });
          }
        }
      }

      const direct = this.resolvePhysicalPath(source.id, targetNode.id);
      if (!direct.ok) {
        return buildErrorPacket({
          sourceId: source.id,
          targetId: targetNode.id,
          targetIp: normalizedTargetIp,
          port,
          errorCode: direct.errorCode,
          reason: direct.reason,
          path: direct.partialPath,
          linkIds: direct.partialLinkIds,
          timestamp: now,
        });
      }

      fullNodePath = direct.path.nodeIds;
      fullLinks = direct.path.links;
    }

    const linkIds = fullLinks.map((link) => link.id);
    const maxUtilization = fullLinks.reduce((worst, link) => {
      const util = (link.trafficMbps ?? 0) / Math.max(1, link.bandwidthMbps);
      return Math.max(worst, util);
    }, 0);

    // Compute realistic RTT: base link latency + congestion queuing delay + minor seq jitter
    const baseLatency = fullLinks.reduce((sum, link) => sum + link.baseLatencyMs, 0);
    const congestionPenalty =
      maxUtilization >= 0.75 ? Math.round((maxUtilization - 0.7) * 90) : 0;
    const seqJitter =
      options.seq !== undefined ? (((options.seq * 37) % 5) - 2) * 0.1 : 0;
    const rawLatency = Math.max(1, baseLatency + congestionPenalty + seqJitter);
    const latencyMs =
      options.seq !== undefined ? Number(rawLatency.toFixed(1)) : Math.max(1, Math.round(rawLatency));

    // TTL: 64 minus intermediate L3 router hops
    const hopRouters = fullNodePath.slice(1, -1).filter((id) => {
      const n = this.nodes.get(id);
      return n?.type === 'ROUTER' || n?.type === 'ISP';
    }).length;
    const ttl = Math.max(1, 64 - hopRouters);

    // Congestion-induced packet loss during ICMP ping sequences
    if (options.simulateLoss && maxUtilization >= 0.8) {
      const seq = options.seq ?? 1;
      // Deterministic realistic drop pattern: ~50% loss when overloaded (>=100%), ~25% when saturated (80–99%)
      const shouldDrop =
        maxUtilization >= 1.0 ? seq % 2 === 0 : seq % 4 === 2;
      if (shouldDrop) {
        return {
          ok: false,
          status: 'ERROR',
          errorCode: 'PACKET_LOST',
          reason: `Paquete perdido (icmp_seq=${seq}) por saturación de enlace (${Math.round(maxUtilization * 100)}% uso).`,
          latencyMs: 0,
          ttl,
          maxUtilization,
          path: fullNodePath,
          linkIds,
          sourceId: source.id,
          targetId: targetNode.id,
          targetIp: normalizedTargetIp,
          port,
          timestamp: now,
        };
      }
    }

    // Layer 4 firewall & service checks
    if (port !== null) {
      const l4Error = this.checkL4Access(targetNode, port, checkService);
      if (l4Error) {
        return buildErrorPacket({
          sourceId: source.id,
          targetId: targetNode.id,
          targetIp: normalizedTargetIp,
          port,
          errorCode: l4Error.errorCode,
          reason: l4Error.reason,
          path: fullNodePath,
          linkIds,
          timestamp: now,
        });
      }
    }

    const portLabel = port !== null ? `:${port}` : '';
    return {
      ok: true,
      status: maxUtilization >= 0.8 ? 'SATURATED' : 'OK',
      reason: `Conectividad OK: ${source.hostname} → ${targetNode.hostname} (${normalizedTargetIp}${portLabel}) en ${latencyMs}ms.`,
      latencyMs,
      ttl,
      maxUtilization,
      path: fullNodePath,
      linkIds,
      sourceId: source.id,
      targetId: targetNode.id,
      targetIp: normalizedTargetIp,
      port,
      timestamp: now,
    };
  }

  // ---------------------------------------------------------------------------
  // Tickets & live health evaluation
  // ---------------------------------------------------------------------------

  validateTicket(ticketId: string, now: number = Date.now()): TicketValidationResult {
    const ticket = this.tickets.get(ticketId);
    if (!ticket) {
      return {
        passed: false,
        message: `Ticket ${ticketId} no encontrado.`,
        checkedAt: now,
      };
    }

    const rule = ticket.validation;
    const targetNode = this.nodes.get(rule.targetNodeId);
    if (!targetNode || !targetNode.ip) {
      const result: TicketValidationResult = {
        passed: false,
        message: `El servidor destino "${rule.targetNodeId}" no tiene IP configurada.`,
        checkedAt: now,
      };
      ticket.lastValidation = result;
      return result;
    }

    const packetResult = this.sendPacket({
      sourceId: rule.sourceNodeId,
      targetIp: targetNode.ip,
      port: rule.port,
      checkService: rule.requireServiceEnabled ?? true,
      now,
    });

    if (packetResult.ok) {
      const result: TicketValidationResult = {
        passed: true,
        message: `✅ Validación exitosa: ${rule.sourceNodeId} alcanzó ${targetNode.hostname} (${targetNode.ip}:${rule.port}) en ${packetResult.latencyMs}ms.`,
        checkedAt: now,
        packetResult,
      };
      ticket.status = 'RESOLVED';
      ticket.lastValidation = result;
      return result;
    }

    const result: TicketValidationResult = {
      passed: false,
      message: `❌ Fallo [${packetResult.errorCode ?? 'ERROR'}]: ${packetResult.reason}`,
      checkedAt: now,
      packetResult,
    };
    if (ticket.status === 'RESOLVED') {
      ticket.status = 'IN_PROGRESS';
    }
    ticket.lastValidation = result;
    return result;
  }

  /**
   * Re-evaluates overall network health (node statuses & link states) so the
   * Topology map and Directory table immediately reflect IP/cable/service edits.
   */
  evaluateNetworkHealth(now: number = Date.now()): NetworkHealthSnapshot {
    const nodeStatuses: Record<string, NodeStatus> = {};
    const linkStates: Record<string, LinkHealthState> = {};

    for (const id of this.nodeOrder) {
      nodeStatuses[id] = 'ONLINE';
    }
    for (const id of this.linkOrder) {
      const link = this.links.get(id)!;
      if (!link.connected) {
        linkStates[id] = 'DISCONNECTED';
      } else {
        const util = (link.trafficMbps ?? 0) / Math.max(1, link.bandwidthMbps);
        linkStates[id] = util >= 0.8 ? 'SATURATED' : 'OK';
      }
    }

    // Primary connectivity check: pc-04 -> srv-01 on port 443
    const srv = this.nodes.get('srv-01');
    const primaryTargetIp = srv?.ip ?? '192.168.10.50';
    const primaryCheck = this.sendPacket({
      sourceId: 'pc-04',
      targetIp: primaryTargetIp,
      port: 443,
      checkService: true,
      now,
    });

    // Also evaluate each PC node's reachability to its gateway & srv-01
    let alertCount = 0;

    for (const id of this.nodeOrder) {
      const node = this.nodes.get(id)!;
      if (node.type === 'PC') {
        const pcToSrv =
          id === 'pc-04'
            ? primaryCheck
            : this.sendPacket({
                sourceId: id,
                targetIp: primaryTargetIp,
                port: 443,
                checkService: true,
                now,
              });

        const gatewayOk = this.isGatewayHealthyForNode(node);

        if (!pcToSrv.ok || !gatewayOk) {
          nodeStatuses[id] = 'ERROR';
          alertCount += 1;

          // Mark direct link attached to this errored PC in ERROR
          for (const linkId of this.linkOrder) {
            const link = this.links.get(linkId)!;
            if (link.connected && (link.from === id || link.to === id)) {
              linkStates[link.id] = 'ERROR';
            }
          }
        }
      } else if (node.type === 'SERVER') {
        const hasHttp443 = node.services.some((s) => s.port === 443 && s.enabled);
        const port443Blocked = node.blockedPorts.includes(443);
        const ipValid = parseIpv4(node.ip) !== null;
        if (!hasHttp443 || port443Blocked || !ipValid) {
          nodeStatuses[id] = 'ERROR';
          alertCount += 1;
          for (const linkId of this.linkOrder) {
            const link = this.links.get(linkId)!;
            if (link.connected && (link.from === id || link.to === id)) {
              linkStates[link.id] = 'ERROR';
            }
          }
        }
      }
    }

    // Persist computed status back onto nodes
    for (const id of this.nodeOrder) {
      const node = this.nodes.get(id)!;
      node.status = nodeStatuses[id] ?? 'ONLINE';
    }

    return {
      overallOk: primaryCheck.ok && alertCount === 0,
      alertCount,
      nodeStatuses,
      linkStates,
      primaryCheck,
    };
  }

  // ---------------------------------------------------------------------------
  // Internal graph & validation helpers
  // ---------------------------------------------------------------------------

  private isGatewayHealthyForNode(node: NetworkNode): boolean {
    if (!node.ip || !node.subnetMask || !node.gateway) return false;
    if (!isSameSubnet(node.ip, node.gateway, node.subnetMask)) return false;
    const router = this.findGatewayNode(node.gateway);
    if (!router) return false;
    return this.findPhysicalPath(node.id, router.id, true) !== null;
  }

  private findOtherNodeWithIp(excludeId: string, normalizedIp: string): NetworkNode | undefined {
    for (const id of this.nodeOrder) {
      if (id === excludeId) continue;
      const node = this.nodes.get(id)!;
      const parsed = parseIpv4(node.ip);
      if (parsed && parsed.normalized === normalizedIp) {
        return node;
      }
    }
    return undefined;
  }

  private findNodeByIp(normalizedIp: string, excludeId?: string): NetworkNode | undefined {
    for (const id of this.nodeOrder) {
      if (id === excludeId) continue;
      const node = this.nodes.get(id)!;
      const parsed = parseIpv4(node.ip);
      if (parsed && parsed.normalized === normalizedIp) {
        return node;
      }
    }
    return undefined;
  }

  private findGatewayNode(normalizedGatewayIp: string): NetworkNode | undefined {
    for (const id of this.nodeOrder) {
      const node = this.nodes.get(id)!;
      if (node.type !== 'ROUTER' && node.type !== 'ISP') continue;
      const parsed = parseIpv4(node.ip);
      if (parsed && parsed.normalized === normalizedGatewayIp) {
        return node;
      }
    }
    return undefined;
  }

  private checkL4Access(
    target: NetworkNode,
    port: number,
    checkService: boolean,
  ): { errorCode: SimulationErrorCode; reason: string } | null {
    if (target.blockedPorts.includes(port)) {
      return {
        errorCode: 'PORT_BLOCKED',
        reason: `Puerto ${port} bloqueado por el firewall en ${target.hostname} (${target.ip}).`,
      };
    }

    if (checkService) {
      const service = target.services.find((item) => item.port === port);
      if (!service || !service.enabled) {
        return {
          errorCode: 'SERVICE_DOWN',
          reason: `No hay ningún servicio activo escuchando en el puerto ${port} en ${target.hostname} (${target.ip}).`,
        };
      }
    }

    return null;
  }

  private resolvePhysicalPath(
    fromId: string,
    toId: string,
  ):
    | { ok: true; path: PathResult }
    | {
        ok: false;
        errorCode: SimulationErrorCode;
        reason: string;
        partialPath: string[];
        partialLinkIds: string[];
      } {
    const connectedPath = this.findPhysicalPath(fromId, toId, true);
    if (connectedPath) {
      return { ok: true, path: connectedPath };
    }

    const fromName = this.nodes.get(fromId)?.hostname ?? fromId;
    const toName = this.nodes.get(toId)?.hostname ?? toId;
    const candidate = this.findPhysicalPath(fromId, toId, false);
    if (candidate) {
      const cutIndex = candidate.links.findIndex((link) => !link.connected);
      if (cutIndex >= 0) {
        const cutLink = candidate.links[cutIndex]!;
        return {
          ok: false,
          errorCode: 'LINK_DISCONNECTED',
          reason: `Enlace desconectado (${cutLink.name}) impide la ruta física entre ${fromName} y ${toName}.`,
          partialPath: candidate.nodeIds.slice(0, cutIndex + 1),
          partialLinkIds: candidate.links.slice(0, cutIndex).map((link) => link.id),
        };
      }
    }

    return {
      ok: false,
      errorCode: 'NO_PHYSICAL_ROUTE',
      reason: `Sin ruta física entre ${fromName} y ${toName}.`,
      partialPath: [fromId],
      partialLinkIds: [],
    };
  }

  /** Breadth-First Search shortest path between two nodes. */
  findPhysicalPath(fromId: string, toId: string, onlyConnected: boolean = true): PathResult | null {
    if (!this.nodes.has(fromId) || !this.nodes.has(toId)) return null;
    if (fromId === toId) {
      return { nodeIds: [fromId], links: [] };
    }

    const adjacency = new Map<string, AdjacencyEdge[]>();
    for (const id of this.nodeOrder) adjacency.set(id, []);
    for (const id of this.linkOrder) {
      const link = this.links.get(id)!;
      if (onlyConnected && !link.connected) continue;
      if (!this.nodes.has(link.from) || !this.nodes.has(link.to)) continue;
      adjacency.get(link.from)!.push({ link, neighborId: link.to });
      adjacency.get(link.to)!.push({ link, neighborId: link.from });
    }

    const queue: string[] = [fromId];
    const visited = new Set<string>([fromId]);
    const cameFrom = new Map<string, { previousId: string; link: NetworkLink }>();

    for (let head = 0; head < queue.length; head += 1) {
      const current = queue[head]!;
      for (const edge of adjacency.get(current) ?? []) {
        if (visited.has(edge.neighborId)) continue;
        visited.add(edge.neighborId);
        cameFrom.set(edge.neighborId, { previousId: current, link: edge.link });

        if (edge.neighborId === toId) {
          const nodeIds: string[] = [toId];
          const links: NetworkLink[] = [];
          let cursor = toId;
          while (cursor !== fromId) {
            const step = cameFrom.get(cursor);
            if (!step) break;
            links.push(step.link);
            nodeIds.push(step.previousId);
            cursor = step.previousId;
          }
          nodeIds.reverse();
          links.reverse();
          return { nodeIds, links };
        }

        queue.push(edge.neighborId);
      }
    }

    return null;
  }
}
