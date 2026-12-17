import { NetworkSimulation } from './simulation';
import type { Employee, NetworkLink, NetworkNode, Ticket } from './types';

export interface SeedScenario {
  nodes: NetworkNode[];
  links: NetworkLink[];
  employees: Employee[];
  tickets: Ticket[];
  dnsRecords: Record<string, string>;
}

export function createSeedScenario(): SeedScenario {
  const nodes: NetworkNode[] = [
    {
      id: 'isp-telinfra',
      hostname: 'isp-telinfra',
      name: 'TelInfra',
      type: 'ISP',
      x: 220,
      y: 52,
      ip: '200.45.10.1',
      subnetMask: '255.255.255.0',
      gateway: null,
      dns: '8.8.8.8',
      services: [],
      blockedPorts: [],
      employeeId: null,
      status: 'ONLINE',
      description: 'Enlace WAN corporativo (100 Mbps)',
    },
    {
      id: 'router-01',
      hostname: 'router-01',
      name: 'Router Principal',
      type: 'ROUTER',
      x: 220,
      y: 162,
      ip: '192.168.10.1',
      subnetMask: '255.255.255.0',
      gateway: '200.45.10.1',
      dns: '192.168.10.50',
      services: [],
      blockedPorts: [],
      employeeId: null,
      status: 'ONLINE',
      description: 'Gateway LAN 192.168.10.0/24',
    },
    {
      id: 'sw-core',
      hostname: 'sw-core',
      name: 'Switch Core',
      type: 'SWITCH',
      x: 220,
      y: 274,
      ip: null,
      subnetMask: null,
      gateway: null,
      dns: null,
      services: [],
      blockedPorts: [],
      employeeId: null,
      status: 'ONLINE',
      description: 'Switch L2 24 puertos Gigabit',
    },
    {
      id: 'pc-04',
      hostname: 'pc-04',
      name: 'PC-04 · Ana G.',
      type: 'PC',
      x: 492,
      y: 256,
      ip: '192.168.10.20',
      subnetMask: '255.255.255.0',
      gateway: '192.168.10.1',
      dns: '192.168.10.50',
      services: [],
      blockedPorts: [],
      employeeId: 'emp-ana',
      status: 'ONLINE',
      description: 'Estación Ubuntu de desarrollo de Ana García',
    },
    {
      id: 'pc-05',
      hostname: 'pc-05',
      name: 'PC-05 · Luis P.',
      type: 'PC',
      x: 492,
      y: 376,
      ip: null,
      subnetMask: null,
      gateway: null,
      dns: null,
      services: [],
      blockedPorts: [],
      employeeId: 'emp-luis',
      status: 'ERROR',
      description: 'Estación Ubuntu nueva de Luis Pérez (pendiente de configurar Netplan)',
    },
    {
      id: 'srv-01',
      hostname: 'srv-01',
      name: 'SRV-01 (Tickets)',
      type: 'SERVER',
      x: 220,
      y: 398,
      ip: '192.168.10.50',
      subnetMask: '255.255.255.0',
      gateway: '192.168.10.1',
      dns: '192.168.10.50',
      services: [
        {
          id: 'svc-http-443',
          name: 'HTTP',
          port: 443,
          protocol: 'TCP',
          enabled: true,
        },
        {
          id: 'svc-dns-53',
          name: 'DNS',
          port: 53,
          protocol: 'UDP',
          enabled: true,
        },
      ],
      blockedPorts: [5432],
      employeeId: null,
      status: 'ONLINE',
      description: 'Servidor interno de tickets y portal HTTP:443',
    },
  ];

  const links: NetworkLink[] = [
    {
      id: 'link-isp-router',
      name: 'Enlace WAN TelInfra',
      from: 'isp-telinfra',
      to: 'router-01',
      bandwidthMbps: 100,
      trafficMbps: 18,
      baseLatencyMs: 12,
      connected: true,
    },
    {
      id: 'link-router-sw',
      name: 'Troncal Router ↔ Switch',
      from: 'router-01',
      to: 'sw-core',
      bandwidthMbps: 1000,
      trafficMbps: 120,
      baseLatencyMs: 1,
      connected: true,
    },
    {
      id: 'link-sw-pc04',
      name: 'Cable Cat6 Switch ↔ pc-04',
      from: 'sw-core',
      to: 'pc-04',
      bandwidthMbps: 1000,
      trafficMbps: 45,
      baseLatencyMs: 1,
      connected: true,
    },
    {
      id: 'link-sw-pc05',
      name: 'Cable Cat6 Switch ↔ pc-05',
      from: 'sw-core',
      to: 'pc-05',
      bandwidthMbps: 1000,
      trafficMbps: 0,
      baseLatencyMs: 1,
      connected: true,
    },
    {
      id: 'link-sw-srv01',
      name: 'Cable Cat6 Switch ↔ srv-01',
      from: 'sw-core',
      to: 'srv-01',
      bandwidthMbps: 1000,
      trafficMbps: 140,
      baseLatencyMs: 2,
      connected: true,
    },
  ];

  const employees: Employee[] = [
    {
      id: 'emp-ana',
      name: 'Ana García',
      role: 'Desarrollador',
      department: 'Ingeniería',
      nodeId: 'pc-04',
    },
    {
      id: 'emp-luis',
      name: 'Luis Pérez',
      role: 'Soporte',
      department: 'Operaciones',
      nodeId: 'pc-05',
    },
  ];

  const tickets: Ticket[] = [
    {
      id: '#TK-101',
      origin: 'Oficina / Gerencia',
      title: 'Validar acceso de pc-04 a srv-01 (HTTP:443)',
      summary:
        'Verificar que el equipo de Ana García (pc-04) pueda alcanzar el servidor interno srv-01 (192.168.10.50) por el puerto 443 con el servicio HTTP encendido.',
      requirements: [
        'Origen: pc-04 (Ana García) correctamente direccionado en la red LAN 192.168.10.0/24',
        'Gateway activo apuntando a router-01 (192.168.10.1)',
        'Destino: srv-01 (192.168.10.50) con servicio HTTP:443 encendido y accesible',
      ],
      status: 'IN_PROGRESS',
      reward: 350,
      manualRef: 'PROC-002',
      manualRefs: [
        {
          code: 'NET-05',
          label: 'DNS, Puertos y Servicios',
          moduleId: 'mod-networking',
          topicId: 'topic-ports-firewall',
        },
        {
          code: 'UBU-03',
          label: 'Diagnóstico CLI',
          moduleId: 'mod-ubuntu',
          topicId: 'topic-ubuntu-cli',
        },
        {
          code: 'PROC-002',
          label: 'Validación de Tickets',
          moduleId: 'mod-procedures',
          topicId: 'topic-proc-002',
        },
      ],
      validation: {
        type: 'REACHABILITY',
        sourceNodeId: 'pc-04',
        targetNodeId: 'srv-01',
        port: 443,
        requireServiceEnabled: true,
      },
    },
    {
      id: '#TK-102',
      origin: 'Operaciones · Luis Pérez',
      title: 'Integrar estación pc-05 (Ubuntu) a la red LAN',
      summary:
        'La estación nueva de Luis Pérez (pc-05) ya está conectada al Switch Core, pero aún no tiene configuración IP. Edita /etc/netplan/01-netcfg.yaml, aplica con netplan apply y valida acceso a srv-01:443.',
      requirements: [
        'Editar /etc/netplan/01-netcfg.yaml en pc-05 con una IP libre en 192.168.10.0/24 (ej. 192.168.10.21/24)',
        'Configurar ruta por defecto hacia router-01 (192.168.10.1) y DNS 192.168.10.50',
        'Aplicar con "netplan apply" y confirmar conectividad hacia srv-01 (192.168.10.50:443)',
      ],
      status: 'OPEN',
      reward: 500,
      manualRef: 'PROC-001',
      manualRefs: [
        {
          code: 'NET-03',
          label: 'Cálculo IPv4 y Subredes',
          moduleId: 'mod-networking',
          topicId: 'topic-subnetting-calc',
        },
        {
          code: 'UBU-02',
          label: 'Netplan en Ubuntu',
          moduleId: 'mod-ubuntu',
          topicId: 'topic-ubuntu-netplan',
        },
        {
          code: 'PROC-001',
          label: 'Alta de estación cliente',
          moduleId: 'mod-procedures',
          topicId: 'topic-proc-001',
        },
      ],
      validation: {
        type: 'REACHABILITY',
        sourceNodeId: 'pc-05',
        targetNodeId: 'srv-01',
        port: 443,
        requireServiceEnabled: true,
      },
    },
  ];

  const dnsRecords: Record<string, string> = {
    'tickets.vertice.local': '192.168.10.50',
    'srv-01.vertice.local': '192.168.10.50',
    'dns.vertice.local': '192.168.10.50',
    'router-01.vertice.local': '192.168.10.1',
    'gateway.vertice.local': '192.168.10.1',
    'pc-04.vertice.local': '192.168.10.20',
  };

  return { nodes, links, employees, tickets, dnsRecords };
}

export function createSeedSimulation(): NetworkSimulation {
  const scenario = createSeedScenario();
  return new NetworkSimulation(
    scenario.nodes,
    scenario.links,
    scenario.employees,
    scenario.tickets,
    scenario.dnsRecords,
  );
}
