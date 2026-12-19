const express = require('express');
const { all, get, run } = require('../database');
const { authMiddleware } = require('../middleware/auth');

const router = express.Router();
router.use(authMiddleware);

async function isMember(projectId, userId) {
  return get('SELECT role FROM project_members WHERE project_id = ? AND user_id = ?', [
    projectId,
    userId
  ]);
}

// GET /api/projects
router.get('/', async (req, res) => {
  try {
    const projects = await all(
      `SELECT p.*, pm.role,
         (SELECT COUNT(*) FROM project_members m WHERE m.project_id = p.id) AS member_count,
         (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id) AS task_count
       FROM projects p
       JOIN project_members pm ON pm.project_id = p.id
       WHERE pm.user_id = ?
       ORDER BY p.created_at DESC`,
      [req.user.id]
    );
    res.json({ projects });
  } catch (err) {
    console.error('List projects error:', err);
    res.status(500).json({ error: 'Failed to load projects.' });
  }
});

// POST /api/projects
router.post('/', async (req, res) => {
  try {
    const { name, description = '', color = '#2563eb' } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ error: 'Project name is required.' });
    }

    const result = await run(
      'INSERT INTO projects (name, description, color, owner_id) VALUES (?, ?, ?, ?)',
      [name.trim(), description.trim(), color, req.user.id]
    );

    await run(
      'INSERT INTO project_members (project_id, user_id, role) VALUES (?, ?, ?)',
      [result.id, req.user.id, 'owner']
    );

    const project = await get('SELECT * FROM projects WHERE id = ?', [result.id]);
    res.status(201).json({
      project: { ...project, role: 'owner', member_count: 1, task_count: 0 }
    });
  } catch (err) {
    console.error('Create project error:', err);
    res.status(500).json({ error: 'Failed to create project.' });
  }
});

// GET /api/projects/:id
router.get('/:id', async (req, res) => {
  try {
    const projectId = Number(req.params.id);
    const membership = await isMember(projectId, req.user.id);
    if (!membership) {
      return res.status(403).json({ error: 'You do not have access to this project.' });
    }

    const project = await get('SELECT * FROM projects WHERE id = ?', [projectId]);
    if (!project) return res.status(404).json({ error: 'Project not found.' });

    const members = await all(
      `SELECT u.id, u.name, u.email, u.avatar_color, pm.role
       FROM project_members pm
       JOIN users u ON u.id = pm.user_id
       WHERE pm.project_id = ?
       ORDER BY pm.role DESC, u.name ASC`,
      [projectId]
    );

    res.json({ project: { ...project, role: membership.role }, members });
  } catch (err) {
    console.error('Project detail error:', err);
    res.status(500).json({ error: 'Failed to load project.' });
  }
});

// POST /api/projects/:id/members  { email }
router.post('/:id/members', async (req, res) => {
  try {
    const projectId = Number(req.params.id);
    const email = (req.body.email || '').trim().toLowerCase();

    const membership = await isMember(projectId, req.user.id);
    if (!membership) {
      return res.status(403).json({ error: 'Not authorized for this project.' });
    }
    if (!email) {
      return res.status(400).json({ error: 'Member email is required.' });
    }

    const user = await get('SELECT id, name, email, avatar_color FROM users WHERE email = ?', [email]);
    if (!user) {
      return res.status(404).json({ error: 'No registered user found with that email.' });
    }

    const existing = await isMember(projectId, user.id);
    if (existing) {
      return res.status(409).json({ error: `${user.name} is already a member of this project.` });
    }

    await run(
      'INSERT INTO project_members (project_id, user_id, role) VALUES (?, ?, ?)',
      [projectId, user.id, 'member']
    );

    const project = await get('SELECT name FROM projects WHERE id = ?', [projectId]);
    const notifMsg = `${req.user.name} added you to project "${project.name}"`;
    const notifRes = await run(
      'INSERT INTO notifications (user_id, message, project_id) VALUES (?, ?, ?)',
      [user.id, notifMsg, projectId]
    );

    const io = req.app.get('io');
    if (io) {
      io.to(`user:${user.id}`).emit('notification', {
        id: notifRes.id,
        message: notifMsg,
        project_id: projectId,
        is_read: 0,
        created_at: new Date().toISOString()
      });
      io.to(`user:${user.id}`).emit('project_invited', { projectId });
      io.to(`project:${projectId}`).emit('member_added', { projectId, member: { ...user, role: 'member' } });
    }

    res.status(201).json({ message: `${user.name} added to project.`, member: { ...user, role: 'member' } });
  } catch (err) {
    console.error('Add member error:', err);
    res.status(500).json({ error: 'Failed to add member.' });
  }
});

// DELETE /api/projects/:id
router.delete('/:id', async (req, res) => {
  try {
    const projectId = Number(req.params.id);
    const project = await get('SELECT owner_id FROM projects WHERE id = ?', [projectId]);
    if (!project) return res.status(404).json({ error: 'Project not found.' });
    if (project.owner_id !== req.user.id) {
      return res.status(403).json({ error: 'Only the project owner can delete this project.' });
    }

    await run('DELETE FROM projects WHERE id = ?', [projectId]);
    const io = req.app.get('io');
    if (io) io.to(`project:${projectId}`).emit('project_deleted', { projectId });

    res.json({ message: 'Project deleted.' });
  } catch (err) {
    console.error('Delete project error:', err);
    res.status(500).json({ error: 'Failed to delete project.' });
  }
});

module.exports = router;
