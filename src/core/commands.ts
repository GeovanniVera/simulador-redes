import { getNetworkAddress, maskToPrefix } from './ip';
import { NETPLAN_CONFIG_PATH, type NetworkSimulation } from './simulation';
import type { CommandExecutionResult } from './types';
import { resolveVfsPath } from './vfs';

function formatPromptPath(cwd: string): string {
  if (cwd === '/root') return '~';
  if (cwd.startsWith('/root/')) return `~/${cwd.slice('/root/'.length)}`;
  return cwd;
}

export { formatPromptPath };

/**
 * Pure TypeScript Ubuntu Linux CLI interpreter for SysAdmin OS.
 *
 * Supports real Ubuntu administration workflows:
 * - Filesystem: pwd, ls, cd, cat, nano
 * - Network / Netplan: ip a, ip route, ip link, netplan apply|try|get
 * - Diagnostics & Services: ping <ip|host>, ss -tulnp, systemctl status <unit>
 * - Utilities: sudo, whoami, hostname, clear, help
 */
export function executeTerminalCommand(
  commandString: string,
  nodeId: string,
  simulation: NetworkSimulation,
  cwd: string = '/root',
): CommandExecutionResult {
  const trimmed = commandString.trim();
  if (!trimmed) {
    return { output: [], ok: true, mutatedNetwork: false };
  }

  let tokens = trimmed.split(/\s+/);
  // Transparently support "sudo <command>"
  if (tokens[0]!.toLowerCase() === 'sudo') {
    tokens = tokens.slice(1);
    if (tokens.length === 0) {
      return {
        ok: false,
        mutatedNetwork: false,
        output: ['Uso: sudo <comando>   (ej. sudo netplan apply, sudo nano /etc/netplan/01-netcfg.yaml)'],
      };
    }
  }

  const cmd = tokens[0]!.toLowerCase();
  const args = tokens.slice(1);
  const node = simulation.getNode(nodeId);
  const vfs = simulation.getNodeVfs(nodeId);

  if (!node) {
    return {
      ok: false,
      mutatedNetwork: false,
      output: [`[ERR] Sesión inválida: el nodo "${nodeId}" no existe.`],
    };
  }

  switch (cmd) {
    case 'help': {
      return {
        ok: true,
        mutatedNetwork: false,
        output: [
          'Comandos Ubuntu disponibles:',
          '  Archivos y /etc:',
          '    ls [-la] [ruta]             Lista archivos y directorios',
          '    cd [ruta]                   Cambia de directorio (ej. cd /etc/netplan)',
          '    pwd                         Muestra el directorio actual',
          '    cat <archivo>               Muestra el contenido de un archivo',
          '    nano <archivo>              Abre el editor en terminal (Ctrl+O guardar, Ctrl+X salir)',
          '  Red Ubuntu (Netplan & iproute2):',
          '    ip a | ip addr              Muestra interfaces e IPv4 configurada',
          '    ip r | ip route             Muestra la tabla de enrutamiento',
          '    netplan apply               Valida y aplica /etc/netplan/01-netcfg.yaml',
          '    netplan get                 Muestra la configuración Netplan actual',
          '  Diagnóstico y servicios:',
          '    ping [-c N] <ip|host>       Envía N paquetes ICMP (por defecto 4) y resuelve DNS',
          '    dig <dominio>               Consulta registro A directo al servidor DNS (:53)',
          '    ss -tulnp                   Muestra puertos TCP/UDP escuchando en este equipo',
          '    systemctl status <unidad>   Consulta estado de systemd-networkd, http o dns',
          '    hostname | whoami | clear   Utilidades básicas',
        ],
      };
    }

    case 'clear': {
      return { ok: true, mutatedNetwork: false, clearScreen: true, output: [] };
    }

    case 'whoami': {
      return { ok: true, mutatedNetwork: false, output: ['root'] };
    }

    case 'hostname': {
      return { ok: true, mutatedNetwork: false, output: [node.hostname] };
    }

    case 'pwd': {
      return { ok: true, mutatedNetwork: false, output: [cwd] };
    }

    case 'ls': {
      if (!vfs) {
        return { ok: false, mutatedNetwork: false, output: ['ls: sistema de archivos no disponible.'] };
      }
      const flags = args.filter((a) => a.startsWith('-'));
      const pathArgs = args.filter((a) => !a.startsWith('-'));
      const longMode = flags.some((f) => f.includes('l'));
      const targetPath = resolveVfsPath(cwd, pathArgs[0] ?? '.');

      if (vfs.isFile(targetPath)) {
        const content = vfs.readFile(targetPath) ?? '';
        const name = targetPath.split('/').pop() ?? targetPath;
        return {
          ok: true,
          mutatedNetwork: false,
          output: [
            longMode
              ? `-rw-r--r-- 1 root root ${String(content.length).padStart(5, ' ')} Dec 16 09:00 ${name}`
              : name,
          ],
        };
      }

      const entries = vfs.listDir(targetPath);
      if (!entries) {
        return {
          ok: false,
          mutatedNetwork: false,
          output: [`ls: no se puede acceder a '${pathArgs[0] ?? targetPath}': No existe el archivo o el directorio`],
        };
      }

      if (entries.length === 0) {
        return { ok: true, mutatedNetwork: false, output: [] };
      }

      if (longMode) {
        return {
          ok: true,
          mutatedNetwork: false,
          output: entries.map((entry) => {
            const perms = entry.kind === 'dir' ? 'drwxr-xr-x' : '-rw-r--r--';
            const suffix = entry.kind === 'dir' ? '/' : '';
            return `${perms} 1 root root ${String(entry.size).padStart(5, ' ')} Dec 16 09:00 ${entry.name}${suffix}`;
          }),
        };
      }

      return {
        ok: true,
        mutatedNetwork: false,
        output: [entries.map((entry) => (entry.kind === 'dir' ? `${entry.name}/` : entry.name)).join('  ')],
      };
    }

    case 'cd': {
      if (!vfs) {
        return { ok: false, mutatedNetwork: false, output: ['cd: sistema de archivos no disponible.'] };
      }
      const destRaw = args[0] ?? '~';
      const targetPath = resolveVfsPath(cwd, destRaw);
      if (!vfs.exists(targetPath)) {
        return {
          ok: false,
          mutatedNetwork: false,
          output: [`bash: cd: ${destRaw}: No existe el archivo o el directorio`],
        };
      }
      if (!vfs.isDir(targetPath)) {
        return {
          ok: false,
          mutatedNetwork: false,
          output: [`bash: cd: ${destRaw}: No es un directorio`],
        };
      }
      return {
        ok: true,
        mutatedNetwork: false,
        nextCwd: targetPath,
        output: [],
      };
    }

    case 'cat': {
      if (!vfs) {
        return { ok: false, mutatedNetwork: false, output: ['cat: sistema de archivos no disponible.'] };
      }
      const fileArg = args[0];
      if (!fileArg) {
        return { ok: false, mutatedNetwork: false, output: ['Uso: cat <archivo>'] };
      }
      const targetPath = resolveVfsPath(cwd, fileArg);
      if (vfs.isDir(targetPath)) {
        return { ok: false, mutatedNetwork: false, output: [`cat: ${fileArg}: Es un directorio`] };
      }
      const content = vfs.readFile(targetPath);
      if (content === null) {
        return {
          ok: false,
          mutatedNetwork: false,
          output: [`cat: ${fileArg}: No existe el archivo o el directorio`],
        };
      }
      const lines = content.replace(/\n$/, '').split('\n');
      return { ok: true, mutatedNetwork: false, output: lines };
    }

    case 'nano': {
      if (!vfs) {
        return { ok: false, mutatedNetwork: false, output: ['nano: sistema de archivos no disponible.'] };
      }
      const fileArg = args[0];
      if (!fileArg) {
        return {
          ok: false,
          mutatedNetwork: false,
          output: ['Uso: nano <archivo>   (ej. nano /etc/netplan/01-netcfg.yaml)'],
        };
      }
      const targetPath = resolveVfsPath(cwd, fileArg);
      if (vfs.isDir(targetPath)) {
        return {
          ok: false,
          mutatedNetwork: false,
          output: [`[ERR] "${fileArg}" es un directorio.`],
        };
      }
      const existing = vfs.readFile(targetPath);
      return {
        ok: true,
        mutatedNetwork: false,
        openEditor: {
          path: targetPath,
          content: existing ?? '',
          isNewFile: existing === null,
        },
        output: [`Abriendo ${targetPath} en nano...`],
      };
    }

    case 'netplan': {
      const sub = (args[0] ?? '').toLowerCase();
      if (sub === 'get') {
        const content = simulation.readNodeFile(nodeId, NETPLAN_CONFIG_PATH);
        if (content === null) {
          return {
            ok: false,
            mutatedNetwork: false,
            output: [`[ERR] No se encontró ${NETPLAN_CONFIG_PATH}.`],
          };
        }
        return {
          ok: true,
          mutatedNetwork: false,
          output: content.replace(/\n$/, '').split('\n'),
        };
      }

      if (sub === 'apply' || sub === 'try') {
        const applied = simulation.applyNetplan(nodeId);
        if (!applied.ok) {
          return {
            ok: false,
            mutatedNetwork: false,
            output: [`[ERR] netplan ${sub}: ${applied.message}`],
            logEntry: {
              timestamp: Date.now(),
              level: 'ERR',
              sourceId: node.id,
              message: `netplan ${sub} falló en ${node.hostname}: ${applied.message}`,
            },
          };
        }

        const updatedNode = simulation.getNode(nodeId)!;
        const lines: string[] = [];
        for (const warn of applied.warnings) {
          lines.push(`[WARN] ${warn}`);
        }
        lines.push(`[OK] ${applied.message}`);

        if (updatedNode.status === 'ERROR') {
          lines.push(
            `[WARN] Estado de red en ${updatedNode.hostname}: ERROR (verifica IP, subred o gateway hacia 192.168.10.1).`,
          );
        } else {
          lines.push(`[OK] Conectividad LAN operativa en ${updatedNode.hostname}.`);
        }

        return {
          ok: true,
          mutatedNetwork: true,
          output: lines,
          logEntry: {
            timestamp: Date.now(),
            level: updatedNode.status === 'ERROR' ? 'ERR' : 'OK',
            sourceId: updatedNode.id,
            message:
              updatedNode.status === 'ERROR'
                ? `netplan apply en ${updatedNode.hostname} (${updatedNode.ip ?? 'sin-ip'}) -> sin conectividad LAN`
                : `netplan apply en ${updatedNode.hostname} (${updatedNode.ip}) -> ONLINE`,
          },
        };
      }

      return {
        ok: false,
        mutatedNetwork: false,
        output: ['Uso: netplan apply | netplan try | netplan get'],
      };
    }

    case 'ip': {
      const sub = (args[0] ?? '').toLowerCase();

      if (sub === 'addr' || sub === 'a' || sub === 'address') {
        if (!node.ip) {
          return {
            ok: true,
            mutatedNetwork: false,
            output: [
              '1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536 state UNKNOWN',
              '    inet 127.0.0.1/8 scope host lo',
              '2: eth0: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500 state UP',
              '    (sin dirección IPv4 asignada — configura /etc/netplan/01-netcfg.yaml)',
            ],
          };
        }

        const prefix = maskToPrefix(node.subnetMask);
        const cidr = prefix !== null ? `${node.ip}/${prefix}` : node.ip;
        const lines = [
          '1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536 state UNKNOWN',
          '    inet 127.0.0.1/8 scope host lo',
          '2: eth0: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500 state UP',
          `    inet ${cidr} mask ${node.subnetMask ?? 'N/A'} scope global eth0`,
          `    gw ${node.gateway ?? 'none'}  dns ${node.dns ?? 'none'}  estado ${node.status}`,
        ];

        if (node.services.length > 0) {
          const svcSummary = node.services
            .map((s) => `${s.name}:${s.port} [${s.enabled ? 'ON' : 'OFF'}]`)
            .join(', ');
          lines.push(`    servicios: ${svcSummary}`);
        }

        return { ok: true, mutatedNetwork: false, output: lines };
      }

      if (sub === 'route' || sub === 'r') {
        const lines: string[] = [];
        if (node.gateway) {
          lines.push(`default via ${node.gateway} dev eth0 proto static`);
        }
        if (node.ip && node.subnetMask) {
          const net = getNetworkAddress(node.ip, node.subnetMask);
          const prefix = maskToPrefix(node.subnetMask);
          if (net && prefix !== null) {
            lines.push(`${net}/${prefix} dev eth0 proto kernel scope link src ${node.ip}`);
          }
        }
        if (lines.length === 0) {
          lines.push('(tabla de rutas vacía — eth0 sin configuración IP)');
        }
        return { ok: true, mutatedNetwork: false, output: lines };
      }

      if (sub === 'link' || sub === 'l') {
        return {
          ok: true,
          mutatedNetwork: false,
          output: [
            '1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536 mode DEFAULT state UNKNOWN',
            '2: eth0: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500 mode DEFAULT state UP',
          ],
        };
      }

      return {
        ok: false,
        mutatedNetwork: false,
        output: ['Uso: ip a | ip addr | ip route | ip link'],
      };
    }

    case 'ss': {
      const lines = ['Netid  State   Local Address:Port   Process'];
      lines.push('tcp    LISTEN  0.0.0.0:22           users:(("sshd"))');
      for (const svc of node.services) {
        if (!svc.enabled) continue;
        lines.push(
          `${svc.protocol.toLowerCase()}    LISTEN  0.0.0.0:${String(svc.port).padEnd(13, ' ')}users:(("${svc.name.toLowerCase()}"))`,
        );
      }
      return { ok: true, mutatedNetwork: false, output: lines };
    }

    case 'systemctl': {
      const action = (args[0] ?? '').toLowerCase();
      const unit = (args[1] ?? '').toLowerCase().replace(/\.service$/, '');

      if (action === 'status' && unit) {
        if (unit === 'systemd-networkd' || unit === 'networking') {
          return {
            ok: true,
            mutatedNetwork: false,
            output: [
              `● systemd-networkd.service - Network Configuration`,
              `     Loaded: loaded (/lib/systemd/system/systemd-networkd.service; enabled)`,
              `     Active: active (running) — host ${node.hostname} (${node.ip ?? 'sin-ip'})`,
            ],
          };
        }
        const matchedService = node.services.find(
          (s) => s.name.toLowerCase() === unit || (unit === 'nginx' && s.port === 443),
        );
        if (matchedService) {
          return {
            ok: true,
            mutatedNetwork: false,
            output: [
              `● ${matchedService.name.toLowerCase()}.service - Servicio ${matchedService.name}:${matchedService.port}`,
              `     Active: ${matchedService.enabled ? 'active (running)' : 'inactive (dead)'}`,
            ],
          };
        }
        return {
          ok: false,
          mutatedNetwork: false,
          output: [`Unit ${unit}.service could not be found.`],
        };
      }

      if (action === 'restart' && (unit === 'systemd-networkd' || unit === 'networking')) {
        const applied = simulation.applyNetplan(nodeId);
        return {
          ok: applied.ok,
          mutatedNetwork: applied.ok,
          output: applied.ok
            ? [`[OK] systemd-networkd reiniciado. ${applied.message}`]
            : [`[ERR] ${applied.message}`],
        };
      }

      return {
        ok: false,
        mutatedNetwork: false,
        output: ['Uso: systemctl status <systemd-networkd|http> | systemctl restart systemd-networkd'],
      };
    }

    case 'dig':
    case 'nslookup': {
      const domain = args[0];
      if (!domain) {
        return {
          ok: false,
          mutatedNetwork: false,
          output: [`Uso: ${cmd} <dominio>   (ej. ${cmd} tickets.vertice.local)`],
        };
      }

      const res = simulation.resolveHostname(nodeId, domain);
      if (!res.ok) {
        return {
          ok: false,
          mutatedNetwork: false,
          dnsPacket: res.dnsPacket,
          output: [
            `;; Consulta DNS para ${domain}`,
            `[ERR] ${res.errorCode ?? 'DNS_ERROR'}: ${res.reason ?? 'No se pudo resolver'}`,
          ],
          logEntry: {
            timestamp: Date.now(),
            level: 'ERR',
            sourceId: node.id,
            message: `DNS ${domain} desde ${node.hostname}: ${res.errorCode ?? 'ERROR'}`,
          },
        };
      }

      const sourceNote =
        res.source === 'DNS'
          ? `SERVER: ${res.dnsServerIp}#53 (${res.dnsLatencyMs ?? 1}ms)`
          : res.source === 'HOSTS'
            ? 'FUENTE: /etc/hosts (resolución local)'
            : 'FUENTE: dirección IPv4 directa';

      return {
        ok: true,
        mutatedNetwork: false,
        dnsPacket: res.dnsPacket,
        output: [
          `;; ANSWER SECTION:`,
          `${domain}.    300    IN    A    ${res.resolvedIp}`,
          `;; ${sourceNote}`,
        ],
        logEntry: {
          timestamp: Date.now(),
          level: 'OK',
          sourceId: node.id,
          targetId: res.dnsPacket?.targetId ?? undefined,
          message: `DNS ${domain} -> ${res.resolvedIp} (${res.source})`,
        },
      };
    }

    case 'ping': {
      let count = 4;
      let targetRaw: string | null = null;

      for (let i = 0; i < args.length; i += 1) {
        const arg = args[i]!;
        if (arg === '-c') {
          const next = args[i + 1];
          if (!next || !/^\d+$/.test(next)) {
            return {
              ok: false,
              mutatedNetwork: false,
              output: ['ping: opción inválida para -c (usa un número entre 1 y 20, ej. ping -c 4 srv-01)'],
            };
          }
          const parsedCount = Number(next);
          if (parsedCount < 1 || parsedCount > 20) {
            return {
              ok: false,
              mutatedNetwork: false,
              output: ['ping: el número de paquetes (-c) debe estar entre 1 y 20.'],
            };
          }
          count = parsedCount;
          i += 1;
        } else if (arg.startsWith('-')) {
          return {
            ok: false,
            mutatedNetwork: false,
            output: [`ping: opción no soportada "${arg}". Uso: ping [-c N] <ip|host>`],
          };
        } else if (!targetRaw) {
          targetRaw = arg;
        }
      }

      if (!targetRaw) {
        return {
          ok: false,
          mutatedNetwork: false,
          output: ['Uso: ping [-c N] <ip|host>   (ej. ping -c 4 tickets.vertice.local)'],
        };
      }

      const resolution = simulation.resolveHostname(nodeId, targetRaw);
      if (!resolution.ok || !resolution.resolvedIp) {
        const code = resolution.errorCode ?? 'DNS_ERROR';
        return {
          ok: false,
          mutatedNetwork: false,
          dnsPacket: resolution.dnsPacket,
          output: [
            `ping: ${targetRaw}: ${resolution.reason ?? 'Nombre o servicio desconocido'}`,
            `[ERR] ${code}`,
          ],
          logEntry: {
            timestamp: Date.now(),
            level: 'ERR',
            sourceId: node.id,
            message: `${node.hostname} -> ${targetRaw}: ${code}`,
          },
        };
      }

      const resolvedIp = resolution.resolvedIp;
      const probe = simulation.ping(nodeId, resolvedIp, Date.now(), {
        seq: 1,
        simulateLoss: false,
      });

      const headerLines: string[] = [];
      if (resolution.source === 'DNS') {
        headerLines.push(
          `[DNS] ${targetRaw} -> ${resolvedIp} (vía ${resolution.dnsServerIp}:53 en ${resolution.dnsLatencyMs ?? 1}ms)`,
        );
      } else if (resolution.source === 'HOSTS') {
        headerLines.push(`[hosts] ${targetRaw} -> ${resolvedIp} (/etc/hosts)`);
      }
      headerLines.push(`PING ${targetRaw} (${resolvedIp}) 56(84) bytes of data.`);

      return {
        ok: probe.ok,
        mutatedNetwork: false,
        packetResult: probe,
        dnsPacket: resolution.dnsPacket,
        pingPlan: {
          targetRaw,
          resolvedIp,
          resolution,
          count,
        },
        output: headerLines,
      };
    }

    // Legacy quick helper (also syncs /etc/netplan/01-netcfg.yaml)
    case 'set-ip': {
      if (args.length < 3) {
        return {
          ok: false,
          mutatedNetwork: false,
          output: [
            'Uso rápido: set-ip <ip> <mask> <gw>',
            'En Ubuntu también puedes editar: nano /etc/netplan/01-netcfg.yaml y luego netplan apply',
          ],
        };
      }

      const [ip, mask, gw] = args as [string, string, string];
      const updateResult = simulation.setNodeIpConfig(nodeId, ip, mask, gw);
      if (!updateResult.ok) {
        return {
          ok: false,
          mutatedNetwork: false,
          output: [`[ERR] ${updateResult.errorCode ?? 'ERROR'}: ${updateResult.message}`],
        };
      }

      const health = simulation.evaluateNetworkHealth();
      const updatedNode = simulation.getNode(nodeId)!;
      const lines = [
        `[OK] IP actualizada en ${updatedNode.hostname} (sincronizado en /etc/netplan/01-netcfg.yaml)`,
      ];

      if (updatedNode.status === 'ERROR') {
        lines.push(
          `[WARN] Re-validación de red: ${health.primaryCheck.errorCode ?? 'ERROR'} — ${health.primaryCheck.reason}`,
        );
      } else {
        lines.push('[OK] Re-validación de red: conectividad LAN operativa.');
      }

      return {
        ok: true,
        mutatedNetwork: true,
        packetResult: health.primaryCheck,
        output: lines,
        logEntry: {
          timestamp: Date.now(),
          level: updatedNode.status === 'ERROR' ? 'ERR' : 'OK',
          sourceId: updatedNode.id,
          message:
            updatedNode.status === 'ERROR'
              ? `set-ip en ${updatedNode.hostname} (${updatedNode.ip}) -> ERROR`
              : `set-ip en ${updatedNode.hostname} (${updatedNode.ip}) -> conectividad restaurada`,
        },
      };
    }

    default: {
      return {
        ok: false,
        mutatedNetwork: false,
        output: [
          `bash: ${cmd}: orden no encontrada. Escribe "help" para ver los comandos disponibles.`,
        ],
      };
    }
  }
}
