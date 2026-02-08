import { useState, useCallback } from 'react';

export interface FileEntry {
  name: string;
  path: string;
  type: 'file' | 'directory';
  size?: number;
}

export interface DirListing {
  path: string;
  entries: FileEntry[];
}

export function useFiles() {
  const [loading, setLoading] = useState(false);

  const listDirectory = useCallback(async (dirPath?: string): Promise<DirListing> => {
    const params = dirPath ? `?path=${encodeURIComponent(dirPath)}` : '';
    const res = await fetch(`/api/files${params}`);
    if (!res.ok) throw new Error(`Failed to list directory: ${res.statusText}`);
    return res.json();
  }, []);

  const readFile = useCallback(async (filePath: string): Promise<string> => {
    const res = await fetch(`/api/files/read?path=${encodeURIComponent(filePath)}`);
    if (!res.ok) throw new Error(`Failed to read file: ${res.statusText}`);
    const data = await res.json();
    return data.content;
  }, []);

  const writeFile = useCallback(async (filePath: string, content: string): Promise<void> => {
    setLoading(true);
    try {
      const res = await fetch('/api/files/write', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: filePath, content }),
      });
      if (!res.ok) throw new Error(`Failed to write file: ${res.statusText}`);
    } finally {
      setLoading(false);
    }
  }, []);

  const deleteFile = useCallback(async (filePath: string): Promise<void> => {
    const res = await fetch(`/api/files?path=${encodeURIComponent(filePath)}`, { method: 'DELETE' });
    if (!res.ok) throw new Error(`Failed to delete: ${res.statusText}`);
  }, []);

  const mkdir = useCallback(async (dirPath: string): Promise<void> => {
    const res = await fetch('/api/files/mkdir', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: dirPath }),
    });
    if (!res.ok) throw new Error(`Failed to create directory: ${res.statusText}`);
  }, []);

  const renameFile = useCallback(async (oldPath: string, newPath: string): Promise<void> => {
    const res = await fetch('/api/files/rename', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ oldPath, newPath }),
    });
    if (!res.ok) throw new Error(`Failed to rename: ${res.statusText}`);
  }, []);

  return { listDirectory, readFile, writeFile, deleteFile, mkdir, renameFile, loading };
}
