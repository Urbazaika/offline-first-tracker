const DB_NAME = 'offline-tracker-db';
const DB_VERSION = 1;

export function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('tasks')) {
        db.createObjectStore('tasks', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('outbox')) {
        const outboxStore = db.createObjectStore('outbox', { keyPath: 'opId', autoIncrement: true });
        outboxStore.createIndex('taskId', 'taskId', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function runStore(storeName, mode, action) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    const req = action(store);
    let result;
    req.onsuccess = () => { result = req.result; };
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error || req.error);
  });
}

export async function getAllTasks() {
  return await runStore('tasks', 'readonly', (store) => store.getAll());
}

export async function putTask(task) {
  return await runStore('tasks', 'readwrite', (store) => store.put(task));
}

export async function deleteTaskLocal(id) {
  return await runStore('tasks', 'readwrite', (store) => store.delete(id));
}

export async function replaceAllSyncedTasks(serverTasks) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('tasks', 'readwrite');
    const store = tx.objectStore('tasks');
    store.clear();
    serverTasks.forEach((task) => {
      store.put(task);
    });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getTaskById(id) {
  return await runStore('tasks', 'readonly', (store) => store.get(id));
}

export async function enqueueOp(op) {
  return await runStore('outbox', 'readwrite', (store) => store.add(op));
}

export async function getOutbox() {
  return await runStore('outbox', 'readonly', (store) => store.getAll());
}

export async function removeOp(opId) {
  return await runStore('outbox', 'readwrite', (store) => store.delete(opId));
}

export async function updateOp(op) {
  return await runStore('outbox', 'readwrite', (store) => store.put(op));
}

export async function getOpsByTaskId(taskId) {
  return await runStore('outbox', 'readonly', (store) => {
    const index = store.index('taskId');
    return index.getAll(taskId);
  });
}