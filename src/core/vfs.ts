/** Lightweight pure-TypeScript Linux virtual filesystem (VFS) per host node. */

export interface VfsEntry {
  name: string;
  path: string;
  kind: 'file' | 'dir';
  size: number;
}

export interface NodeVfsSnapshot {
  dirs: string[];
  files: Record<string, string>;
}

/** Resolves a relative or absolute POSIX path against cwd (supporting ~, ., ..). */
export function resolveVfsPath(cwd: string, target: string, homeDir: string = '/root'): string {
  const raw = target.trim();
  if (!raw || raw === '~') return homeDir;

  let expanded = raw;
  if (expanded.startsWith('~/')) {
    expanded = `${homeDir}/${expanded.slice(2)}`;
  }

  const combined = expanded.startsWith('/') ? expanded : `${cwd}/${expanded}`;
  const segments = combined.split('/');
  const resolved: string[] = [];

  for (const segment of segments) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      resolved.pop();
    } else {
      resolved.push(segment);
    }
  }

  return resolved.length === 0 ? '/' : `/${resolved.join('/')}`;
}

export function getParentPath(path: string): string {
  const normalized = resolveVfsPath('/', path);
  if (normalized === '/') return '/';
  const idx = normalized.lastIndexOf('/');
  return idx <= 0 ? '/' : normalized.slice(0, idx);
}

export class NodeVfs {
  private readonly dirs = new Set<string>(['/']);
  private readonly files = new Map<string, string>();

  constructor(initial?: Partial<NodeVfsSnapshot>) {
    if (initial?.dirs) {
      for (const dir of initial.dirs) {
        this.mkdirp(dir);
      }
    }
    if (initial?.files) {
      for (const [path, content] of Object.entries(initial.files)) {
        this.writeFile(path, content);
      }
    }
  }

  clone(): NodeVfs {
    return new NodeVfs(this.toSnapshot());
  }

  toSnapshot(): NodeVfsSnapshot {
    const files: Record<string, string> = {};
    for (const [path, content] of this.files.entries()) {
      files[path] = content;
    }
    return {
      dirs: Array.from(this.dirs).sort(),
      files,
    };
  }

  mkdirp(rawPath: string): void {
    const normalized = resolveVfsPath('/', rawPath);
    if (normalized === '/') return;
    const parts = normalized.split('/').filter(Boolean);
    let cursor = '';
    for (const part of parts) {
      cursor += `/${part}`;
      this.dirs.add(cursor);
    }
  }

  isDir(rawPath: string): boolean {
    const normalized = resolveVfsPath('/', rawPath);
    return this.dirs.has(normalized);
  }

  isFile(rawPath: string): boolean {
    const normalized = resolveVfsPath('/', rawPath);
    return this.files.has(normalized);
  }

  exists(rawPath: string): boolean {
    return this.isDir(rawPath) || this.isFile(rawPath);
  }

  readFile(rawPath: string): string | null {
    const normalized = resolveVfsPath('/', rawPath);
    return this.files.get(normalized) ?? null;
  }

  writeFile(rawPath: string, content: string): void {
    const normalized = resolveVfsPath('/', rawPath);
    const parent = getParentPath(normalized);
    this.mkdirp(parent);
    this.files.set(normalized, content);
  }

  appendFile(rawPath: string, line: string): void {
    const existing = this.readFile(rawPath);
    const next = existing && existing.length > 0 ? `${existing.replace(/\n$/, '')}\n${line}\n` : `${line}\n`;
    this.writeFile(rawPath, next);
  }

  listDir(rawPath: string): VfsEntry[] | null {
    const normalized = resolveVfsPath('/', rawPath);
    if (!this.dirs.has(normalized)) return null;

    const prefix = normalized === '/' ? '/' : `${normalized}/`;
    const entries = new Map<string, VfsEntry>();

    for (const dir of this.dirs) {
      if (dir === normalized || !dir.startsWith(prefix)) continue;
      const remainder = dir.slice(prefix.length);
      if (remainder.includes('/')) continue;
      entries.set(remainder, {
        name: remainder,
        path: dir,
        kind: 'dir',
        size: 4096,
      });
    }

    for (const [filePath, content] of this.files.entries()) {
      if (!filePath.startsWith(prefix)) continue;
      const remainder = filePath.slice(prefix.length);
      if (remainder.includes('/')) continue;
      entries.set(remainder, {
        name: remainder,
        path: filePath,
        kind: 'file',
        size: content.length,
      });
    }

    return Array.from(entries.values()).sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'dir' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }
}
