import { describe, expect, it } from 'vitest';
import {
  NETPLAN_CONFIG_PATH,
  createSeedSimulation,
  executeTerminalCommand,
  parseNetplanYaml,
} from './index';

describe('SysAdmin OS — Ubuntu Netplan & Network Simulation Engine', () => {
  it('loads the initial scenario with pc-04 (online), pc-05 (unconfigured), srv-01, #TK-101 and #TK-102', () => {
    const sim = createSeedSimulation();

    const nodeIds = sim.getNodes().map((node) => node.id);
    expect(nodeIds).toEqual(['isp-telinfra', 'router-01', 'sw-core', 'pc-04', 'pc-05', 'srv-01']);

    expect(sim.getNode('pc-04')?.status).toBe('ONLINE');
    expect(sim.getNode('pc-05')?.ip).toBeNull();
    expect(sim.getNode('pc-05')?.status).toBe('ERROR');

    const health = sim.evaluateNetworkHealth();
    expect(health.linkStates['link-sw-pc04']).toBe('OK');
    expect(health.linkStates['link-sw-pc05']).toBe('ERROR');

    expect(sim.getTicket('#TK-101')?.status).toBe('IN_PROGRESS');
    expect(sim.getTicket('#TK-102')?.status).toBe('OPEN');
  });

  it('integrates pc-05 into the LAN using real Ubuntu VFS + /etc/netplan/01-netcfg.yaml + sudo netplan apply', () => {
    const sim = createSeedSimulation();

    // 1. Navigate to /etc/netplan and inspect files
    const cdRes = executeTerminalCommand('cd /etc/netplan', 'pc-05', sim, '/root');
    expect(cdRes.ok).toBe(true);
    expect(cdRes.nextCwd).toBe('/etc/netplan');

    const lsRes = executeTerminalCommand('ls', 'pc-05', sim, '/etc/netplan');
    expect(lsRes.ok).toBe(true);
    expect(lsRes.output.join(' ')).toContain('01-netcfg.yaml');

    // 2. Ticket #TK-102 fails before configuring pc-05
    expect(sim.validateTicket('#TK-102').passed).toBe(false);

    // 3. Open nano and simply remove "#" from the commented config lines (keeping exact spacing)
    const nanoRes = executeTerminalCommand('nano 01-netcfg.yaml', 'pc-05', sim, '/etc/netplan');
    expect(nanoRes.openEditor?.path).toBe(NETPLAN_CONFIG_PATH);

    const uncommentedYaml = nanoRes.openEditor!.content
      .split('\n')
      .map((line) => (line.startsWith('      #') && !line.includes('Sin IP') ? line.replace('      #', '      ') : line))
      .join('\n');

    sim.writeNodeFile('pc-05', NETPLAN_CONFIG_PATH, uncommentedYaml);

    const applyRes = executeTerminalCommand('netplan apply', 'pc-05', sim, '/etc/netplan');
    expect(applyRes.ok).toBe(true);
    expect(applyRes.mutatedNetwork).toBe(true);

    // 4. Verify ip a, ip route, /etc/resolv.conf, ping by hostname (srv-01) and ticket #TK-102
    const ipRes = executeTerminalCommand('ip a', 'pc-05', sim);
    expect(ipRes.output.join('\n')).toContain('192.168.10.21/24');

    const routeRes = executeTerminalCommand('ip route', 'pc-05', sim);
    expect(routeRes.output.join('\n')).toContain('default via 192.168.10.1 dev eth0');

    expect(sim.readNodeFile('pc-05', '/etc/resolv.conf')).toContain('nameserver 192.168.10.50');

    const pingHostRes = executeTerminalCommand('ping srv-01', 'pc-05', sim);
    expect(pingHostRes.ok).toBe(true);
    expect(pingHostRes.packetResult?.targetIp).toBe('192.168.10.50');
    expect(pingHostRes.packetResult?.latencyMs).toBe(3);

    const tk102 = sim.validateTicket('#TK-102');
    expect(tk102.passed).toBe(true);
    expect(sim.getTicket('#TK-102')?.status).toBe('RESOLVED');

    const health = sim.evaluateNetworkHealth();
    expect(health.overallOk).toBe(true);
    expect(health.linkStates['link-sw-pc05']).toBe('OK');
  });

  it('rejects invalid Netplan YAML (tabs, bad CIDR, broadcast IP) cleanly', () => {
    expect(parseNetplanYaml('network:\n\tversion: 2\n').ok).toBe(false);
    expect(
      parseNetplanYaml(
        'network:\n  version: 2\n  ethernets:\n    eth0:\n      addresses:\n        - 192.168.10.255/24\n',
      ).ok,
    ).toBe(false);
    expect(
      parseNetplanYaml(
        'network:\n  version: 2\n  ethernets:\n    eth0:\n      addresses:\n        - 192.168.10.21\n',
      ).ok,
    ).toBe(false);
  });

  it('reports exact errors for gateway, disconnected cables, firewall blocks, and stopped services', () => {
    const sim = createSeedSimulation();

    // Off-subnet without gateway -> NO_GATEWAY
    sim.setNodeIpConfig('pc-04', '192.168.99.20', '255.255.255.0', null);
    expect(sim.ping('pc-04', '192.168.10.50').errorCode).toBe('NO_GATEWAY');

    // Off-subnet with non-existent gateway -> GATEWAY_UNREACHABLE
    sim.setNodeIpConfig('pc-04', '192.168.99.20', '255.255.255.0', '192.168.99.1');
    expect(sim.ping('pc-04', '192.168.10.50').errorCode).toBe('GATEWAY_UNREACHABLE');

    // Restore valid IP, disconnect cable
    sim.setNodeIpConfig('pc-04', '192.168.10.20', '255.255.255.0', '192.168.10.1');
    sim.setLinkConnected('link-sw-srv01', false);
    expect(sim.ping('pc-04', '192.168.10.50').errorCode).toBe('LINK_DISCONNECTED');

    // Reconnect cable, block port 443
    sim.setLinkConnected('link-sw-srv01', true);
    sim.setPortBlocked('srv-01', 443, true);
    expect(sim.validateTicket('#TK-101').packetResult?.errorCode).toBe('PORT_BLOCKED');

    // Unblock port 443, disable HTTP service
    sim.setPortBlocked('srv-01', 443, false);
    sim.setServiceEnabled('srv-01', 443, false);
    expect(sim.validateTicket('#TK-101').packetResult?.errorCode).toBe('SERVICE_DOWN');
  });

  it('supports ping -c N, real DNS:53 resolution, and congestion packet loss', () => {
    const sim = createSeedSimulation();

    // 1. Real DNS query for tickets.vertice.local (not in /etc/hosts -> hits srv-01:53!)
    const dnsPing = executeTerminalCommand('ping -c 6 tickets.vertice.local', 'pc-04', sim);
    expect(dnsPing.ok).toBe(true);
    expect(dnsPing.pingPlan?.count).toBe(6);
    expect(dnsPing.pingPlan?.resolution.source).toBe('DNS');
    expect(dnsPing.pingPlan?.resolvedIp).toBe('192.168.10.50');
    expect(dnsPing.dnsPacket?.port).toBe(53);

    // 2. dig command queries DNS:53 and fails with NXDOMAIN on unknown host
    const digOk = executeTerminalCommand('dig tickets.vertice.local', 'pc-04', sim);
    expect(digOk.ok).toBe(true);
    expect(digOk.output.join('\n')).toContain('192.168.10.50');

    const digMissing = executeTerminalCommand('dig noexiste.vertice.local', 'pc-04', sim);
    expect(digMissing.ok).toBe(false);
    expect(digMissing.output.join('\n')).toContain('DNS_NXDOMAIN');

    // 3. Disabling DNS:53 causes DNS_UNREACHABLE
    sim.setServiceEnabled('srv-01', 53, false);
    const dnsDown = executeTerminalCommand('ping tickets.vertice.local', 'pc-04', sim);
    expect(dnsDown.ok).toBe(false);
    expect(dnsDown.output.join('\n')).toContain('DNS_UNREACHABLE');
    sim.setServiceEnabled('srv-01', 53, true);

    // 4. Overloading a link induces congestion latency spike + deterministic PACKET_LOST
    sim.setLinkTraffic('link-sw-srv01', 1150); // 115% of 1000 Mbps
    const seq1 = sim.ping('pc-04', '192.168.10.50', Date.now(), { seq: 1, simulateLoss: true });
    const seq2 = sim.ping('pc-04', '192.168.10.50', Date.now(), { seq: 2, simulateLoss: true });
    expect(seq1.ok).toBe(true);
    expect(seq1.status).toBe('SATURATED');
    expect(seq1.latencyMs).toBeGreaterThan(20);
    expect(seq1.ttl).toBe(64);
    expect(seq2.ok).toBe(false);
    expect(seq2.errorCode).toBe('PACKET_LOST');
  });
});
