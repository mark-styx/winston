import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import type { WinstonConfig } from '../config.js';
import type { ProjectState } from '../state.js';
import { projectKey } from '../state.js';

interface ArchivedChat {
  version: string;
  archivedAt: number;
  projectDir: string;
  messages: unknown[];
  items: unknown[];
}

/**
 * Archive chat history to a timestamped gzip file.
 * Returns the path to the created archive.
 */
export async function archiveChat(projectDir: string, state: ProjectState, config: WinstonConfig): Promise<string> {
  const archiveDir = expandPath(config.chat.archiveDirectory);
  const key = projectKey(projectDir);
  const timestamp = Date.now();

  const archive: ArchivedChat = {
    version: '1.0',
    archivedAt: timestamp,
    projectDir,
    messages: state.chatMessages,
    items: state.chatItems,
  };

  const projectArchiveDir = path.join(archiveDir, key);
  await fs.promises.mkdir(projectArchiveDir, { recursive: true });

  const filename = `${timestamp}.json${config.chat.compressionEnabled ? '.gz' : ''}`;
  const archivePath = path.join(projectArchiveDir, filename);

  const jsonData = JSON.stringify(archive);
  const fileData = config.chat.compressionEnabled ? gzipSync(jsonData) : jsonData;

  await fs.promises.writeFile(archivePath, fileData);

  // Rotate archives: keep max 10 per project
  await rotateArchives(projectArchiveDir, 10, config.chat.compressionEnabled);

  return archivePath;
}

/**
 * Keep only the N most recent archives in a directory.
 * Deletes older archives beyond the limit.
 */
async function rotateArchives(archiveDir: string, maxCount: number, gzipped: boolean): Promise<void> {
  try {
    const files = await fs.promises.readdir(archiveDir);
    const ext = gzipped ? '.json.gz' : '.json';
    const archives = files.filter((f) => f.endsWith(ext));

    if (archives.length <= maxCount) return;

    // Sort by timestamp (filename is timestamp.json[.gz])
    archives.sort((a, b) => {
      const aTime = parseInt(a.split('.')[0] || '0', 10);
      const bTime = parseInt(b.split('.')[0] || '0', 10);
      return bTime - aTime; // Newest first
    });

    // Delete older archives beyond maxCount
    const toDelete = archives.slice(maxCount);
    for (const file of toDelete) {
      await fs.promises.unlink(path.join(archiveDir, file));
    }
  } catch (err) {
    // Ignore errors during rotation (non-critical)
    console.error('Error rotating archives:', err);
  }
}

/**
 * Expand ~ in paths to home directory.
 */
function expandPath(p: string): string {
  if (p.startsWith('~/')) {
    return path.join(process.env.HOME || process.env.USERPROFILE || '', p.slice(2));
  }
  return p;
}

/**
 * Clean up archives older than the specified number of days.
 * This can be called periodically (e.g., via a launchd task).
 */
export async function cleanupOldArchives(archiveDir: string, maxAgeDays: number): Promise<void> {
  try {
    const expanded = expandPath(archiveDir);
    if (!fs.existsSync(expanded)) return;

    const projectDirs = await fs.promises.readdir(expanded, { withFileTypes: true });
    const cutoffTime = Date.now() - maxAgeDays * 24 * 60 * 60 * 1000;

    for (const dir of projectDirs) {
      if (!dir.isDirectory()) continue;

      const projectPath = path.join(expanded, dir.name);
      const files = await fs.promises.readdir(projectPath);

      for (const file of files) {
        if (!file.endsWith('.json') && !file.endsWith('.json.gz')) continue;

        const timestamp = parseInt(file.split('.')[0] || '0', 10);
        if (timestamp < cutoffTime) {
          await fs.promises.unlink(path.join(projectPath, file));
        }
      }
    }
  } catch (err) {
    console.error('Error cleaning up old archives:', err);
  }
}
