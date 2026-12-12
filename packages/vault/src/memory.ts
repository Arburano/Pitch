import type { DirEntry, VaultFs } from "./fs";

/**
 * `VaultFs` у пам'яті: mock-платформа в браузері (`pnpm dev:web`) і тести UI.
 * Шляхи — як у справжній ФС, з `/`.
 */
export class MemoryFs implements VaultFs {
  private readonly files = new Map<string, Uint8Array>();
  private readonly dirs = new Set<string>(["/"]);

  private norm(path: string): string {
    const p = path.replace(/\\/g, "/").replace(/\/+$/, "");
    return p === "" ? "/" : p;
  }

  private parent(path: string): string {
    const i = path.lastIndexOf("/");
    return i <= 0 ? "/" : path.slice(0, i);
  }

  private requireFile(path: string): Uint8Array {
    const f = this.files.get(this.norm(path));
    if (!f) throw new Error(`ENOENT: ${path}`);
    return f;
  }

  /** Записати файл разом з батьківськими теками (для підготовки даних). */
  async seed(path: string, content: string | Uint8Array): Promise<void> {
    await this.mkdir(this.parent(this.norm(path)));
    this.files.set(
      this.norm(path),
      typeof content === "string" ? new TextEncoder().encode(content) : content,
    );
  }

  async readText(path: string) {
    return new TextDecoder().decode(this.requireFile(path));
  }
  async readTextPrefix(path: string, maxBytes: number) {
    return new TextDecoder().decode(this.requireFile(path).subarray(0, maxBytes));
  }
  async readBytes(path: string) {
    return new Uint8Array(this.requireFile(path));
  }
  async writeText(path: string, content: string) {
    if (!this.dirs.has(this.parent(this.norm(path))))
      throw new Error(`ENOENT: ${this.parent(path)}`);
    this.files.set(this.norm(path), new TextEncoder().encode(content));
  }
  async writeBytes(path: string, content: Uint8Array) {
    if (!this.dirs.has(this.parent(this.norm(path))))
      throw new Error(`ENOENT: ${this.parent(path)}`);
    this.files.set(this.norm(path), new Uint8Array(content));
  }
  async rename(from: string, to: string) {
    const src = this.norm(from);
    const dst = this.norm(to);
    const file = this.files.get(src);
    if (file) {
      this.files.delete(src);
      this.files.set(dst, file);
      return;
    }
    if (!this.dirs.has(src)) throw new Error(`ENOENT: ${from}`);
    for (const key of [...this.files.keys()]) {
      if (key.startsWith(`${src}/`)) {
        const f = this.files.get(key);
        this.files.delete(key);
        if (f) this.files.set(dst + key.slice(src.length), f);
      }
    }
    for (const d of [...this.dirs]) {
      if (d === src || d.startsWith(`${src}/`)) {
        this.dirs.delete(d);
        this.dirs.add(dst + d.slice(src.length));
      }
    }
  }
  async copy(from: string, to: string) {
    this.files.set(this.norm(to), new Uint8Array(this.requireFile(from)));
  }
  async remove(path: string, options?: { recursive?: boolean }) {
    const p = this.norm(path);
    this.files.delete(p);
    if (!this.dirs.has(p)) return;
    const children = [...this.files.keys(), ...this.dirs].filter((k) => k.startsWith(`${p}/`));
    if (children.length > 0 && !options?.recursive) throw new Error(`ENOTEMPTY: ${path}`);
    for (const k of children) {
      this.files.delete(k);
      this.dirs.delete(k);
    }
    this.dirs.delete(p);
  }
  async mkdir(path: string) {
    let p = this.norm(path);
    while (p !== "/" && !this.dirs.has(p)) {
      this.dirs.add(p);
      p = this.parent(p);
    }
  }
  async exists(path: string) {
    const p = this.norm(path);
    return this.files.has(p) || this.dirs.has(p);
  }
  async list(path: string): Promise<DirEntry[]> {
    const p = this.norm(path);
    if (!this.dirs.has(p)) return [];
    const out = new Map<string, boolean>();
    const prefix = p === "/" ? "/" : `${p}/`;
    for (const d of this.dirs) {
      if (d.startsWith(prefix) && d !== p && !d.slice(prefix.length).includes("/"))
        out.set(d.slice(prefix.length), true);
    }
    for (const f of this.files.keys()) {
      if (f.startsWith(prefix) && !f.slice(prefix.length).includes("/"))
        out.set(f.slice(prefix.length), false);
    }
    return [...out].map(([name, isDir]) => ({ name, isDir }));
  }
  async size(path: string) {
    return this.requireFile(path).length;
  }
  async sha256(path: string) {
    const data = this.requireFile(path);
    const digest = await crypto.subtle.digest("SHA-256", new Uint8Array(data));
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  }
}
