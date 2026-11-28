let requested = false;

/**
 * Asks the browser to keep this site's storage even under storage pressure, so the
 * workout log (which only exists in IndexedDB) isn't evicted. Call on the first save;
 * later calls do nothing. Resolves to whether storage is persistent.
 */
export async function requestPersistentStorage(): Promise<boolean> {
  if (requested) return false;
  requested = true;
  try {
    const storage = navigator.storage as StorageManager | undefined;
    if (!storage?.persist) return false;
    return (await storage.persisted()) || (await storage.persist());
  } catch {
    return false;
  }
}
