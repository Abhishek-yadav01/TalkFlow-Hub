require('dotenv').config();
const path = require('path');
const http = require('http');
const express = require('express');
const cors = require('cors');
const { Server } = require('socket.io');
const { initDatabase, get } = require('./database');
const { verifySocketToken } = require('./middleware/auth');

const authRoutes = require('./routes/auth');
const projectRoutes = require('./routes/projects');
const taskRoutes = require('./routes/tasks');
const commentRoutes = require('./routes/comments');
const notificationRoutes = require('./routes/notifications');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST', 'PUT', 'DELETE'] }
});

const PORT = process.env.PORT || 5001;

// Attach Socket.io instance to every request
app.set('io', io);
app.use(cors());
app.use(express.json());

// WebSocket auth & room management
io.use((socket, next) => {
  const token = socket.handshake.auth?.token;
  if (!token) return next(new Error('Unauthorized'));
  const user = verifySocketToken(token);
  if (!user) return next(new Error('Unauthorized'));
  socket.user = user;
  next();
});

io.on('connection', (socket) => {
  // Personal room for direct real-time notifications
  socket.join(`user:${socket.user.id}`);

  socket.on('join_project', async (projectId) => {
    const pid = Number(projectId);
    if (!pid) return;
    try {
      const membership = await get(
        'SELECT id FROM project_members WHERE project_id = ? AND user_id = ?',
        [pid, socket.user.id]
      );
      if (membership) {
        socket.join(`project:${pid}`);
      }
    } catch {
      // Ignore invalid room joins
    }
  });

  socket.on('leave_project', (projectId) => {
    const pid = Number(projectId);
    if (pid) socket.leave(`project:${pid}`);
  });
});

// REST API routes
app.use('/api/auth', authRoutes);
app.use('/api/projects', projectRoutes);
app.use('/api', taskRoutes);
app.use('/api', commentRoutes);
app.use('/api/notifications', notificationRoutes);

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'TaskFlow Project Manager API' });
});

// Serve frontend
const frontendDir = path.join(__dirname, '..', 'frontend');
app.use(express.static(frontendDir));

app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'API endpoint not found.' });
  }
  res.sendFile(path.join(frontendDir, 'index.html'));
});

initDatabase()
  .then(() => {
    server.listen(PORT, () => {
      console.log(`TaskFlow server running at http://localhost:${PORT}`);
    });
  })
  .catch((err) => {
    console.error('Database initialization error:', err);
    process.exit(1);
  });
