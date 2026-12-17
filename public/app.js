import {
  getAllTasks,
  putTask,
  deleteTaskLocal,
  getOutbox,
  enqueueOp
} from './db.js';
import { syncOutbox, syncAndFetchTasks, setSyncLogger } from './sync.js';

const networkBadge = document.getElementById('network-badge');
const queueBadge = document.getElementById('queue-badge');
const syncBtn = document.getElementById('sync-btn');
const taskForm = document.getElementById('task-form');
const taskTitleInput = document.getElementById('task-title');
const taskPrioritySelect = document.getElementById('task-priority');
const taskList = document.getElementById('task-list');
const logBox = document.getElementById('log-box');

function updateNetworkStatus() {
  if (navigator.onLine) {
    networkBadge.textContent = 'Онлайн';
    networkBadge.className = 'badge online';
  } else {
    networkBadge.textContent = 'Офлайн';
    networkBadge.className = 'badge offline';
    log('Сеть недоступна: операция добавлена в очередь');
  }
}

async function updateQueueBadge() {
  const outbox = await getOutbox();
  queueBadge.textContent = `В очереди: ${outbox.length}`;
}

function log(message) {
  const time = new Date().toLocaleTimeString('ru-RU');
  const entry = document.createElement('div');
  entry.className = 'log-entry';
  entry.textContent = `${time} - ${message}`;
  logBox.prepend(entry);
}

setSyncLogger(log);

function renderTasks(tasks) {
  if (tasks.length === 0) {
    taskList.innerHTML = '<li class="empty">Нет задач</li>';
    return;
  }
  taskList.innerHTML = '';
  tasks.forEach((task) => {
    const li = document.createElement('li');
    li.className = 'task-item' + (task.done ? ' done' : '');
    li.dataset.id = task.id;

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'task-checkbox';
    checkbox.checked = task.done;
    checkbox.addEventListener('change', () => toggleTask(task.id));

    const title = document.createElement('span');
    title.className = 'task-title';
    title.textContent = task.title;

    const priority = document.createElement('span');
    priority.className = `task-priority priority-${task.priority}`;
    priority.textContent = task.priority === 'high' ? 'Высокий' : task.priority === 'low' ? 'Низкий' : 'Нормальный';

    const syncStatus = document.createElement('span');
    syncStatus.className = `task-sync-status sync-status-${task.syncStatus || 'synced'}`;
    syncStatus.textContent = task.syncStatus === 'pending' ? 'Ожидает отправки' : 'Синхронизировано';

    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'task-delete';
    deleteBtn.textContent = 'Удалить';
    deleteBtn.addEventListener('click', () => deleteTask(task.id));

    li.appendChild(checkbox);
    li.appendChild(title);
    li.appendChild(priority);
    li.appendChild(syncStatus);
    li.appendChild(deleteBtn);
    taskList.appendChild(li);
  });
}

async function loadTasks() {
  const tasks = await getAllTasks();
  renderTasks(tasks);
  await updateQueueBadge();
}

async function addTask(title, priority) {
  const task = {
    id: crypto.randomUUID(),
    title,
    priority,
    done: false,
    updatedAt: new Date().toISOString(),
    syncStatus: 'pending'
  };
  await putTask(task);
  await enqueueOp({
    type: 'CREATE',
    taskId: task.id,
    payload: task,
    createdAt: Date.now(),
    retries: 0
  });
  log(`Создана задача: "${title}"`);
  await loadTasks();
  if (navigator.onLine) {
    await syncOutbox(() => loadTasks());
  }
}

async function toggleTask(id) {
  const tasks = await getAllTasks();
  const task = tasks.find((t) => t.id === id);
  if (!task) return;
  task.done = !task.done;
  task.updatedAt = new Date().toISOString();
  task.syncStatus = 'pending';
  await putTask(task);
  await enqueueOp({
    type: 'UPDATE',
    taskId: task.id,
    payload: task,
    createdAt: Date.now(),
    retries: 0
  });
  log(`Задача "${task.title}" отмечена как ${task.done ? 'выполненная' : 'невыполненная'}`);
  await loadTasks();
  if (navigator.onLine) {
    await syncOutbox(() => loadTasks());
  }
}

async function deleteTask(id) {
  const tasks = await getAllTasks();
  const task = tasks.find((t) => t.id === id);
  await deleteTaskLocal(id);
  await enqueueOp({
    type: 'DELETE',
    taskId: id,
    payload: null,
    createdAt: Date.now(),
    retries: 0
  });
  log(`Задача удалена: "${task ? task.title : id}"`);
  await loadTasks();
  if (navigator.onLine) {
    await syncOutbox(() => loadTasks());
  }
}

taskForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const title = taskTitleInput.value.trim();
  const priority = taskPrioritySelect.value;
  if (!title) return;
  addTask(title, priority);
  taskTitleInput.value = '';
});

syncBtn.addEventListener('click', async () => {
  if (!navigator.onLine) {
    log('Нет сети — синхронизация невозможна');
    return;
  }
  syncBtn.disabled = true;
  await syncAndFetchTasks();
  await loadTasks();
  syncBtn.disabled = false;
});

window.addEventListener('online', () => {
  updateNetworkStatus();
  log('Сеть восстановлена: запуск синхронизации');
  syncAndFetchTasks().then(() => loadTasks());
});

window.addEventListener('offline', () => {
  updateNetworkStatus();
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch((err) => {
    console.error('SW registration failed:', err);
  });
}

updateNetworkStatus();
await loadTasks();
if (navigator.onLine) {
  await syncAndFetchTasks();
  await loadTasks();
}