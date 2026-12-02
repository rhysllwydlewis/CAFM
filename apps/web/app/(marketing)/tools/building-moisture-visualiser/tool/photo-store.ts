/**
 * Photographs of walls. They stay in this browser: they are kept in IndexedDB (local storage is too small for images),
 * resized before they are kept, and never sent anywhere. Storage can be unavailable (a private window), so every call is
 * guarded and the page works the same without it for the current visit.
 */
const DB = 'fmstead-moisture-photos';
const STORE = 'photos';

function open(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function loadPhotos(): Promise<Record<string, string>> {
  const db = await open();
  if (!db) return {};
  return new Promise((resolve) => {
    try {
      const out: Record<string, string> = {};
      const request = db.transaction(STORE).objectStore(STORE).openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (cursor) {
          if (typeof cursor.value === 'string') out[String(cursor.key)] = cursor.value;
          cursor.continue();
        } else resolve(out);
      };
      request.onerror = () => resolve(out);
    } catch {
      resolve({});
    }
  });
}

export async function savePhoto(id: string, dataUrl: string): Promise<boolean> {
  const db = await open();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(dataUrl, id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function removePhoto(id: string): Promise<void> {
  const db = await open();
  if (!db) return;
  try {
    db.transaction(STORE, 'readwrite').objectStore(STORE).delete(id);
  } catch {
    /* nothing to remove */
  }
}

export async function clearPhotos(): Promise<void> {
  const db = await open();
  if (!db) return;
  try {
    db.transaction(STORE, 'readwrite').objectStore(STORE).clear();
  } catch {
    /* nothing to clear */
  }
}

/** Reads an image file and returns it as a JPEG data URL no wider than `maxEdge`, so it is small enough to keep and export. */
export async function resizeImage(file: File, maxEdge = 1600): Promise<string> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('Choose a JPEG, PNG or WebP photograph.');
  if (file.size > 25_000_000) throw new Error('That photograph is too large. Choose one under 25 MB.');
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot resize photographs.');
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  return canvas.toDataURL('image/jpeg', 0.82);
}

let counter = 0;
/** A new id that is unique within a record. */
export function newId(prefix: string): string {
  counter += 1;
  return `${prefix}-${Date.now().toString(36)}${counter.toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}
