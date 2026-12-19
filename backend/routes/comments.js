const express = require('express');
const { all, get, run } = require('../database');
const { authMiddleware } = require('../middleware/auth');

const router = express.Router();
router.use(authMiddleware);

// GET /api/tasks/:taskId/comments
router.get('/tasks/:taskId/comments', async (req, res) => {
  try {
    const taskId = Number(req.params.taskId);
    const task = await get('SELECT project_id FROM tasks WHERE id = ?', [taskId]);
    if (!task) return res.status(404).json({ error: 'Task not found.' });

    const member = await get(
      'SELECT id FROM project_members WHERE project_id = ? AND user_id = ?',
      [task.project_id, req.user.id]
    );
    if (!member) return res.status(403).json({ error: 'Access denied.' });

    const comments = await all(
      `SELECT c.*, u.name AS user_name, u.avatar_color
       FROM comments c
       JOIN users u ON u.id = c.user_id
       WHERE c.task_id = ?
       ORDER BY c.created_at ASC`,
      [taskId]
    );
    res.json({ comments });
  } catch (err) {
    console.error('Get comments error:', err);
    res.status(500).json({ error: 'Failed to load comments.' });
  }
});

// POST /api/tasks/:taskId/comments
router.post('/tasks/:taskId/comments', async (req, res) => {
  try {
    const taskId = Number(req.params.taskId);
    const content = (req.body.content || '').trim();
    if (!content) {
      return res.status(400).json({ error: 'Comment cannot be empty.' });
    }

    const task = await get('SELECT * FROM tasks WHERE id = ?', [taskId]);
    if (!task) return res.status(404).json({ error: 'Task not found.' });

    const member = await get(
      'SELECT id FROM project_members WHERE project_id = ? AND user_id = ?',
      [task.project_id, req.user.id]
    );
    if (!member) return res.status(403).json({ error: 'Access denied.' });

    const result = await run(
      'INSERT INTO comments (task_id, user_id, content) VALUES (?, ?, ?)',
      [taskId, req.user.id, content]
    );

    const comment = await get(
      `SELECT c.*, u.name AS user_name, u.avatar_color
       FROM comments c
       JOIN users u ON u.id = c.user_id
       WHERE c.id = ?`,
      [result.id]
    );

    const io = req.app.get('io');
    if (io) {
      io.to(`project:${task.project_id}`).emit('comment_added', { taskId, comment });
    }

    // Notify task assignee and creator (if different from commenter)
    const recipients = new Set();
    if (task.assignee_id && task.assignee_id !== req.user.id) recipients.add(task.assignee_id);
    if (task.created_by && task.created_by !== req.user.id) recipients.add(task.created_by);

    for (const uid of recipients) {
      const msg = `${req.user.name} commented on "${task.title}"`;
      const notifRes = await run(
        'INSERT INTO notifications (user_id, message, project_id, task_id) VALUES (?, ?, ?, ?)',
        [uid, msg, task.project_id, task.id]
      );
      if (io) {
        io.to(`user:${uid}`).emit('notification', {
          id: notifRes.id,
          message: msg,
          project_id: task.project_id,
          task_id: task.id,
          is_read: 0,
          created_at: new Date().toISOString()
        });
      }
    }

    res.status(201).json({ comment });
  } catch (err) {
    console.error('Add comment error:', err);
    res.status(500).json({ error: 'Failed to post comment.' });
  }
});

module.exports = router;
