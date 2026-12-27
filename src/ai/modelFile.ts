import type { Directory, File } from 'expo-file-system';

/** The summary model, copied into the app's private storage. */
export type ModelInfo = { name: string; sizeBytes: number; uri: string };

/** Every GGUF model file starts with these four bytes ("GGUF"). */
const GGUF_MAGIC = [0x47, 0x47, 0x55, 0x46];

/** Leave this much space free after the copy, so the phone isn't left full. */
const SPARE_BYTES = 200 * 1024 * 1024;

// Loaded on first use: importing expo-file-system throws in builds without its
// native module (see ./native).
type FileSystem = typeof import('expo-file-system');
const loadFs = (): Promise<FileSystem> => import('expo-file-system');

function modelsDir(fs: FileSystem): Directory {
  return new fs.Directory(fs.Paths.document, 'models');
}

function ggufFiles(fs: FileSystem, dir: Directory): File[] {
  if (!dir.exists) return [];
  return dir
    .list()
    .filter((entry): entry is File => entry instanceof fs.File && entry.name.toLowerCase().endsWith('.gguf'));
}

/** The installed model, if any. */
export async function findModel(): Promise<ModelInfo | null> {
  const fs = await loadFs();
  const file = ggufFiles(fs, modelsDir(fs))[0];
  return file ? { name: file.name, sizeBytes: file.size, uri: file.uri } : null;
}

async function looksLikeGguf(fs: FileSystem, file: File): Promise<boolean> {
  try {
    const handle = file.open(fs.FileMode.ReadOnly);
    try {
      const head = await handle.readBytes(4);
      return GGUF_MAGIC.every((byte, i) => head[i] === byte);
    } finally {
      handle.close();
    }
  } catch {
    // Some pickers' files can't be opened for reading; let loading the model decide.
    return true;
  }
}

/**
 * Let the user pick the model file they copied to the phone (e.g. in Downloads)
 * and copy it into the app. Nothing is downloaded. Returns null if they cancel.
 */
export async function importModel(): Promise<ModelInfo | null> {
  const fs = await loadFs();
  const picked = await fs.File.pickFileAsync();
  if (picked.canceled) return null;
  const source = picked.result;

  if (!source.name.toLowerCase().endsWith('.gguf') || !(await looksLikeGguf(fs, source))) {
    throw new Error(`"${source.name}" isn't a GGUF model file. Pick gemma-3-1b-it-Q4_K_M.gguf.`);
  }
  if (fs.Paths.availableDiskSpace < source.size + SPARE_BYTES) {
    const neededMb = Math.ceil((source.size + SPARE_BYTES) / (1024 * 1024));
    throw new Error(`Not enough free space: the model needs about ${neededMb} MB.`);
  }

  const dir = modelsDir(fs);
  if (!dir.exists) dir.create();
  const destination = new fs.File(dir, source.name);
  if (destination.exists) destination.delete();
  await source.copy(destination);

  // Keep only the newly imported model.
  for (const old of ggufFiles(fs, dir)) {
    if (old.name !== destination.name) old.delete();
  }
  return { name: destination.name, sizeBytes: destination.size, uri: destination.uri };
}

export async function removeModel(): Promise<void> {
  const fs = await loadFs();
  for (const file of ggufFiles(fs, modelsDir(fs))) file.delete();
}
