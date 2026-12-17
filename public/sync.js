import {
  getOutbox,
  removeOp,
  updateOp,
  getTaskById,
  putTask,
  deleteTaskLocal,
  getOpsByTaskId
} from './db.js';

let isSyncing = false;

export function setSyncLogger(loggerFn) {
  window.__syncLogger = loggerFn;
}

function log(message) {
  if (window.__syncLogger) {
    window.__syncLogger(message);
  }
}

async function sendOperationToServer(op) {
  try {
    let response;
    if (op.type === 'CREATE') {
      response = await fetch('/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(op.payload)
      });
    } else if (op.type === 'UPDATE') {
      response = await fetch(`/api/tasks/${op.taskId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(op.payload)
      });
    } else if (op.type === 'DELETE') {
      response = await fetch(`/api/tasks/${op.taskId}`, {
        method: 'DELETE'
      });
    }

    if (!response || response.status >= 500) {
      op.retries = (op.retries || 0) + 1;
      op.lastAttempt = new Date().toISOString();
      await updateOp(op);
      return false;
    }

    if (response.ok || response.status === 204) {
      return true;
    }

    if (response.status >= 400 && response.status < 500) {
      return true;
    }

    return false;
  } catch (err) {
    op.retries = (op.retries || 0) + 1;
    op.lastAttempt = new Date().toISOString();
    await updateOp(op);
    return false;
  }
}

export async function syncOutbox(onProgress) {
  if (isSyncing || !navigator.onLine) {
    return { skipped: true };
  }
  isSyncing = true;
  log('Начало синхронизации...');

  try {
    const queue = await getOutbox();
    let sent = 0;
    let errors = 0;

    for (const op of queue) {
      const ok = await sendOperationToServer(op);
      if (!ok) {
        log(`Ошибка при отправке операции ${op.type} для задачи ${op.taskId}`);
        errors++;
        break;
      }

      await removeOp(op.opId);

      if (op.type === 'DELETE') {
        await deleteTaskLocal(op.taskId);
      } else {
        const task = await getTaskById(op.taskId);
        if (task) {
          const otherOps = await getOpsByTaskId(op.taskId);
          if (otherOps.length === 0) {
            task.syncStatus = 'synced';
            await putTask(task);
          }
        }
      }

      sent++;
      if (onProgress) onProgress();
    }

    log(`Синхронизация завершена: отправлено ${sent}, ошибок ${errors}`);
    return { sent, errors };
  } finally {
    isSyncing = false;
  }
}

export async function syncAndFetchTasks() {
  await syncOutbox();
  if (!navigator.onLine) return;

  try {
    const res = await fetch('/api/tasks');
    if (!res.ok) return;
    const serverTasks = await res.json();
    const localTasks = await import('./db.js').then((m) => m.getAllTasks());
    const pending = localTasks.filter((t) => t.syncStatus === 'pending');
    const merged = [...serverTasks];
    pending.forEach((p) => {
      if (!merged.find((s) => s.id === p.id)) {
        merged.push(p);
      }
    });
    await import('./db.js').then((m) => m.replaceAllSyncedTasks(merged));
    log(`Загружено ${merged.length} задач с сервера`);
  } catch (err) {
    log('Ошибка загрузки с сервера');
  }
}