# TaskFlow — Collaborative Project Management Tool

A full-stack Trello/Asana-inspired project management web application built with **HTML, CSS, Vanilla JavaScript**, **Node.js, Express.js, Socket.io (WebSockets)**, and **SQLite**.

## Features
- **Authentication System**: Secure user registration & login using `bcryptjs` password hashing and JWT tokens.
- **Group Projects**: Create projects, invite/add teammates by email, view project members with color-coded avatars.
- **Interactive Kanban Board**: 4 workflow columns (**To Do**, **In Progress**, **Review**, **Done**) with smooth **drag-and-drop** task movement and instant status updates.
- **Task Cards**: Create, edit, delete, assign to team members, set priority (`Low`, `Medium`, `High`), and track due dates.
- **Task Comments & Team Chat**: Real-time threaded comments inside every task card modal.
- **Bonus — Real-Time Updates & Notifications (`Socket.io`)**:
  - Instant board synchronization across open tabs/browsers when a task is created, moved, edited, deleted, or commented on.
  - Live notification bell with unread counter when you're added to a project, assigned a task, or someone comments on your task.

## Project Structure
```text
taskflow-project-manager/
├── backend/
│   ├── server.js               # Express + HTTP + Socket.io server
│   ├── database.js             # SQLite schema & query helpers
│   ├── middleware/
│   │   └── auth.js             # JWT authentication middleware
│   └── routes/
│       ├── auth.js             # Register, login, profile & user lookup
│       ├── projects.js         # Projects CRUD & member invites
│       ├── tasks.js            # Task CRUD, move status & real-time events
│       ├── comments.js         # Task comments & notifications
│       └── notifications.js    # Get & mark notifications as read
├── frontend/
│   ├── index.html              # Workspace dashboard & Kanban board
│   ├── auth.html               # Login & signup page
│   ├── css/
│   │   └── style.css           # Modern Trello/Asana-inspired styling
│   └── js/
│       ├── api.js              # Fetch helper, auth state & utilities
│       ├── auth.js             # Login/register handlers
│       └── app.js              # Kanban board, drag-drop, modals, Socket.io & notifications
├── .env.example
├── .gitignore
├── package.json
└── README.md
```

## Quick Start

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **(Optional) Configure environment variables**
   Copy `.env.example` to `.env` and update `JWT_SECRET`.

3. **Run the server**
   ```bash
   npm start
   ```
   The SQLite database (`backend/taskflow.db`) initializes automatically on startup.

4. **Open in browser**
   Visit [http://localhost:5001](http://localhost:5001)

## Testing Real-Time Collaboration
1. Register two accounts (e.g., in a normal tab and an incognito window).
2. Create a group project with Account A and invite Account B using their email.
3. Account B receives a real-time notification and sees the project immediately.
4. Create, drag, assign, or comment on a task—both boards update live via WebSockets!

## API Endpoints

| Method | Endpoint | Description | Auth |
| --- | --- | --- | --- |
| POST | `/api/auth/register` | Register a new user | Public |
| POST | `/api/auth/login` | Login & get JWT token | Public |
| GET | `/api/auth/me` | Get current user profile | Bearer JWT |
| GET | `/api/projects` | List user's projects | Bearer JWT |
| POST | `/api/projects` | Create a new group project | Bearer JWT |
| GET | `/api/projects/:id` | Get project details & members | Bearer JWT |
| POST | `/api/projects/:id/members` | Add member by email | Bearer JWT |
| DELETE | `/api/projects/:id` | Delete project (owner only) | Bearer JWT |
| GET | `/api/projects/:id/tasks` | List tasks in a project | Bearer JWT |
| POST | `/api/projects/:id/tasks` | Create a task card | Bearer JWT |
| PUT | `/api/tasks/:taskId` | Update/move/assign task | Bearer JWT |
| DELETE | `/api/tasks/:taskId` | Delete a task | Bearer JWT |
| GET | `/api/tasks/:taskId/comments` | Get task comments | Bearer JWT |
| POST | `/api/tasks/:taskId/comments` | Add a comment | Bearer JWT |
| GET | `/api/notifications` | Get user notifications | Bearer JWT |
| PUT | `/api/notifications/read-all` | Mark all notifications read | Bearer JWT |
