const express = require('express');
const { all, get, run } = require('../database');
const { authMiddleware } = require('../middleware/auth');

const router = express.Router();
router.use(authMiddleware);

const VALID_STATUSES = ['todo', 'in_progress', 'review', 'done'];
const VALID_PRIORITIES = ['low', 'medium', 'high'];

async function getTaskFull(taskId) {
  return get(
    `SELECT t.*,
       a.name AS assignee_name, a.email AS assignee_email, a.avatar_color AS assignee_color,
       c.name AS creator_name,
       (SELECT COUNT(*) FROM comments cm WHERE cm.task_id = t.id) AS comment_count
     FROM tasks t
     LEFT JOIN users a ON a.id = t.assignee_id
     LEFT JOIN users c ON c.id = t.created_by
     WHERE t.id = ?`,
    [taskId]
  );
}

async function hasProjectAccess(projectId, userId) {
  return get('SELECT id FROM project_members WHERE project_id = ? AND user_id = ?', [
    projectId,
    userId
  ]);
}

async function notifyUser(io, userId, message, projectId, taskId) {
  const res = await run(
    'INSERT INTO notifications (user_id, message, project_id, task_id) VALUES (?, ?, ?, ?)',
    [userId, message, projectId, taskId]
  );
  if (io) {
    io.to(`user:${userId}`).emit('notification', {
      id: res.id,
      message,
      project_id: projectId,
      task_id: taskId,
      is_read: 0,
      created_at: new Date().toISOString()
    });
  }
}

// GET /api/projects/:projectId/tasks
router.get('/projects/:projectId/tasks', async (req, res) => {
  try {
    const projectId = Number(req.params.projectId);
    if (!(await hasProjectAccess(projectId, req.user.id))) {
      return res.status(403).json({ error: 'Access denied.' });
    }

    const tasks = await all(
      `SELECT t.*,
         a.name AS assignee_name, a.email AS assignee_email, a.avatar_color AS assignee_color,
         c.name AS creator_name,
         (SELECT COUNT(*) FROM comments cm WHERE cm.task_id = t.id) AS comment_count
       FROM tasks t
       LEFT JOIN users a ON a.id = t.assignee_id
       LEFT JOIN users c ON c.id = t.created_by
       WHERE t.project_id = ?
       ORDER BY t.position ASC, t.created_at DESC`,
      [projectId]
    );
    res.json({ tasks });
  } catch (err) {
    console.error('List tasks error:', err);
    res.status(500).json({ error: 'Failed to load tasks.' });
  }
});

// POST /api/projects/:projectId/tasks
router.post('/projects/:projectId/tasks', async (req, res) => {
  try {
    const projectId = Number(req.params.projectId);
    if (!(await hasProjectAccess(projectId, req.user.id))) {
      return res.status(403).json({ error: 'Access denied.' });
    }

    const { title, description = '', status = 'todo', priority = 'medium', assignee_id = null, due_date = '' } = req.body;
    if (!title || !title.trim()) {
      return res.status(400).json({ error: 'Task title is required.' });
    }

    const safeStatus = VALID_STATUSES.includes(status) ? status : 'todo';
    const safePriority = VALID_PRIORITIES.includes(priority) ? priority : 'medium';
    const safeAssignee = assignee_id ? Number(assignee_id) : null;

    const result = await run(
      `INSERT INTO tasks (project_id, title, description, status, priority, assignee_id, created_by, due_date)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [projectId, title.trim(), description.trim(), safeStatus, safePriority, safeAssignee, req.user.id, due_date || '']
    );

    const task = await getTaskFull(result.id);
    const io = req.app.get('io');
    if (io) io.to(`project:${projectId}`).emit('task_created', { task });

    if (safeAssignee && safeAssignee !== req.user.id) {
      await notifyUser(io, safeAssignee, `${req.user.name} assigned you task "${task.title}"`, projectId, task.id);
    }

    res.status(201).json({ task });
  } catch (err) {
    console.error('Create task error:', err);
    res.status(500).json({ error: 'Failed to create task.' });
  }
});

// PUT /api/tasks/:taskId
router.put('/tasks/:taskId', async (req, res) => {
  try {
    const taskId = Number(req.params.taskId);
    const existing = await get('SELECT * FROM tasks WHERE id = ?', [taskId]);
    if (!existing) return res.status(404).json({ error: 'Task not found.' });

    if (!(await hasProjectAccess(existing.project_id, req.user.id))) {
      return res.status(403).json({ error: 'Access denied.' });
    }

    const title = req.body.title !== undefined ? req.body.title.trim() : existing.title;
    const description = req.body.description !== undefined ? req.body.description.trim() : existing.description;
    const status = VALID_STATUSES.includes(req.body.status) ? req.body.status : existing.status;
    const priority = VALID_PRIORITIES.includes(req.body.priority) ? req.body.priority : existing.priority;
    const assigneeId = req.body.assignee_id !== undefined
      ? (req.body.assignee_id ? Number(req.body.assignee_id) : null)
      : existing.assignee_id;
    const dueDate = req.body.due_date !== undefined ? req.body.due_date : existing.due_date;

    await run(
      `UPDATE tasks
       SET title = ?, description = ?, status = ?, priority = ?, assignee_id = ?, due_date = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [title || existing.title, description, status, priority, assigneeId, dueDate, taskId]
    );

    const task = await getTaskFull(taskId);
    const io = req.app.get('io');
    if (io) io.to(`project:${existing.project_id}`).emit('task_updated', { task });

    if (assigneeId && assigneeId !== existing.assignee_id && assigneeId !== req.user.id) {
      await notifyUser(io, assigneeId, `${req.user.name} assigned you task "${task.title}"`, existing.project_id, task.id);
    }

    res.json({ task });
  } catch (err) {
    console.error('Update task error:', err);
    res.status(500).json({ error: 'Failed to update task.' });
  }
});

// DELETE /api/tasks/:taskId
router.delete('/tasks/:taskId', async (req, res) => {
  try {
    const taskId = Number(req.params.taskId);
    const existing = await get('SELECT * FROM tasks WHERE id = ?', [taskId]);
    if (!existing) return res.status(404).json({ error: 'Task not found.' });

    if (!(await hasProjectAccess(existing.project_id, req.user.id))) {
      return res.status(403).json({ error: 'Access denied.' });
    }

    await run('DELETE FROM tasks WHERE id = ?', [taskId]);
    const io = req.app.get('io');
    if (io) {
      io.to(`project:${existing.project_id}`).emit('task_deleted', {
        taskId,
        projectId: existing.project_id
      });
    }

    res.json({ message: 'Task deleted.' });
  } catch (err) {
    console.error('Delete task error:', err);
    res.status(500).json({ error: 'Failed to delete task.' });
  }
});

module.exports = router;
