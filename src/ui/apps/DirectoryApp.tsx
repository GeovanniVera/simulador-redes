import { useState } from 'react';
import { useGameStore } from '../../store';

interface DirectoryRow {
  nodeId: string;
  employeeName: string;
  role: string;
  hostname: string;
  ip: string;
  status: 'ONLINE' | 'ERROR' | 'OFFLINE';
}

export function DirectoryApp() {
  const nodes = useGameStore((s) => s.nodes);
  const employees = useGameStore((s) => s.employees);
  const openTerminalForNode = useGameStore((s) => s.openTerminalForNode);
  const [query, setQuery] = useState('');

  const employeeByNodeId = new Map(employees.map((employee) => [employee.nodeId, employee]));

  const rows: DirectoryRow[] = nodes
    .filter((node) => node.type === 'PC' || node.type === 'SERVER' || node.type === 'ROUTER')
    .map((node) => {
      const employee = employeeByNodeId.get(node.id);
      return {
        nodeId: node.id,
        employeeName: employee ? employee.name : 'Sin asignar',
        role: employee
          ? employee.role
          : node.type === 'SERVER'
            ? 'Infra'
            : 'Red / Gateway',
        hostname: node.hostname,
        ip: node.ip ?? '—',
        status: node.status,
      };
    });

  const normalizedQuery = query.trim().toLowerCase();
  const filteredRows = normalizedQuery
    ? rows.filter(
        (row) =>
          row.employeeName.toLowerCase().includes(normalizedQuery) ||
          row.role.toLowerCase().includes(normalizedQuery) ||
          row.hostname.toLowerCase().includes(normalizedQuery) ||
          row.ip.toLowerCase().includes(normalizedQuery),
      )
    : rows;

  return (
    <div className="directory-app">
      <div className="directory-toolbar">
        <label className="directory-search">
          <span className="muted-text">Buscar:</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Ana García, pc-04, 192.168.10..."
            aria-label="Buscar en el directorio"
          />
        </label>
        <span className="mono muted-text">{filteredRows.length} activo(s)</span>
      </div>

      <div className="directory-table-wrap">
        <table className="os-table">
          <thead>
            <tr>
              <th>Empleado</th>
              <th>Rol</th>
              <th>Nodo</th>
              <th>IP</th>
              <th>Estado</th>
              <th aria-label="Abrir Terminal">Acc</th>
            </tr>
          </thead>
          <tbody>
            {filteredRows.map((row) => (
              <tr key={row.nodeId}>
                <td>{row.employeeName}</td>
                <td>{row.role}</td>
                <td className="mono">{row.hostname}</td>
                <td className="mono">{row.ip}</td>
                <td>
                  <span
                    className={`badge ${
                      row.status === 'ONLINE' ? 'badge--ok' : 'badge--error'
                    }`}
                  >
                    {row.status === 'ONLINE' ? 'Online' : 'Error'}
                  </span>
                </td>
                <td>
                  <button
                    type="button"
                    className="ssh-btn mono"
                    onClick={() => openTerminalForNode(row.nodeId)}
                    title={`Abrir Terminal SSH en ${row.hostname}`}
                    aria-label={`Abrir Terminal SSH en ${row.hostname}`}
                  >
                    [&gt;]
                  </button>
                </td>
              </tr>
            ))}
            {filteredRows.length === 0 && (
              <tr>
                <td colSpan={6} className="muted-text" style={{ textAlign: 'center' }}>
                  No se encontraron activos para «{query}».
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <footer className="directory-footer muted-text">
        Al hacer clic en <span className="mono">[&gt;]</span> se abre la Terminal (SSH) conectada a
        ese nodo.
      </footer>
    </div>
  );
}
