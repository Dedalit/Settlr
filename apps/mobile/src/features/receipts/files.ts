import { File } from 'expo-file-system';

/**
 * Deletes temporary photos. Never throws: a file that is already gone (or that the system has
 * cleaned up) is fine, and one failure doesn't keep the others.
 */
export function deleteFiles(uris: readonly string[]): void {
  for (const uri of new Set(uris)) {
    try {
      const file = new File(uri);
      if (file.exists) file.delete();
    } catch {
      // Nothing more can be done; it's in the cache folder, which the system empties.
    }
  }
}
