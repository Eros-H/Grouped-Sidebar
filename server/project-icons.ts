/**
 * Reads Paseo's cached custom project icons (`~/.paseo/projects/icons/<sha256(projectId)>.bin`)
 * and returns data URIs keyed by projectId, cached in memory by file mtime.
 */
import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

interface CachedIcon {
  mtimeMs: number;
  dataUri: string;
}

export function detectImageMime(buffer: Uint8Array): string | null {
  if (buffer.length >= 8) {
    // PNG magic bytes
    if (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    ) {
      return "image/png";
    }
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    buffer.length >= 12 &&
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return "image/webp";
  }
  if (buffer.length >= 4 && buffer[0] === 0x00 && buffer[1] === 0x00 && buffer[2] === 0x01 && buffer[3] === 0x00) {
    return "image/x-icon";
  }
  const head = new TextDecoder().decode(buffer.subarray(0, 128)).trimStart();
  if (head.startsWith("<svg") || head.startsWith("<?xml")) {
    return "image/svg+xml";
  }
  return null;
}

export class ProjectIconLoader {
  private readonly iconsDir: string;
  private readonly cache = new Map<string, CachedIcon>();

  constructor(paseoHome = process.env.PASEO_HOME || join(homedir(), ".paseo")) {
    this.iconsDir = join(paseoHome, "projects", "icons");
  }

  private filePathFor(projectId: string): string {
    const hash = createHash("sha256").update(projectId).digest("hex");
    return join(this.iconsDir, `${hash}.bin`);
  }

  async readOne(projectId: string): Promise<string | null> {
    if (!projectId || projectId.length > 128) return null;
    const filePath = this.filePathFor(projectId);
    try {
      const info = await stat(filePath);
      if (!info.isFile() || info.size === 0 || info.size > 512 * 1024) return null;
      const cached = this.cache.get(projectId);
      if (cached && cached.mtimeMs === info.mtimeMs) {
        return cached.dataUri;
      }
      const bytes = await readFile(filePath);
      const mime = detectImageMime(bytes);
      if (!mime) return null;
      const dataUri = `data:${mime};base64,${bytes.toString("base64")}`;
      this.cache.set(projectId, { mtimeMs: info.mtimeMs, dataUri });
      return dataUri;
    } catch {
      this.cache.delete(projectId);
      return null;
    }
  }

  async readBatch(projectIds: readonly string[]): Promise<Record<string, string>> {
    const icons: Record<string, string> = {};
    const unique = [...new Set(projectIds)];
    await Promise.all(
      unique.map(async (id) => {
        const uri = await this.readOne(id);
        if (uri) icons[id] = uri;
      }),
    );
    return icons;
  }

  clear(): void {
    this.cache.clear();
  }
}
