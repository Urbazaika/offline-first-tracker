const express = require('express');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = 3000;
const DATA_FILE = path.join(__dirname, 'data', 'tasks.json');

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

function readTasks() {
  try {
    const data = fs.readFileSync(DATA_FILE, 'utf-8');
    return JSON.parse(data);
  } catch {
    return [];
  }
}

function writeTasks(tasks) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(tasks, null, 2));
}

app.get('/api/tasks', (req, res) => {
  const tasks = readTasks();
  res.json(tasks);
});

app.post('/api/tasks', (req, res) => {
  const { id, title, priority, done, updatedAt } = req.body;
  if (!id || !title) {
    return res.status(400).json({ error: 'id и title обязательны' });
  }
  const tasks = readTasks();
  const existing = tasks.find((t) => t.id === id);
  if (existing) {
    return res.status(200).json(existing);
  }
  const newTask = {
    id,
    title,
    priority: priority || 'normal',
    done: done || false,
    updatedAt: updatedAt || new Date().toISOString()
  };
  tasks.push(newTask);
  writeTasks(tasks);
  res.status(201).json(newTask);
});

app.patch('/api/tasks/:id', (req, res) => {
  const tasks = readTasks();
  const index = tasks.findIndex((t) => t.id === req.params.id);
  if (index === -1) {
    return res.status(404).json({ error: 'Задача не найдена' });
  }
  const { title, priority, done, updatedAt } = req.body;
  if (title !== undefined) tasks[index].title = title;
  if (priority !== undefined) tasks[index].priority = priority;
  if (done !== undefined) tasks[index].done = done;
  tasks[index].updatedAt = updatedAt || new Date().toISOString();
  writeTasks(tasks);
  res.json(tasks[index]);
});

app.delete('/api/tasks/:id', (req, res) => {
  const tasks = readTasks();
  const filtered = tasks.filter((t) => t.id !== req.params.id);
  writeTasks(filtered);
  res.status(204).end();
});

app.listen(PORT, () => {
  console.log(`🚀 Сервер запущен: http://localhost:${PORT}`);
});