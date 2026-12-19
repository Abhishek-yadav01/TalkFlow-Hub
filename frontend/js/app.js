const COLUMNS = [
  { key: 'todo', label: 'To Do' },
  { key: 'in_progress', label: 'In Progress' },
  { key: 'review', label: 'Review' },
  { key: 'done', label: 'Done' }
];

let socket = null;
let currentUser = null;
let projects = [];
let activeProject = null;
let activeMembers = [];
let tasks = [];
let activeTaskId = null;
let draggedTaskId = null;

async function initApp() {
  if (!TF.getToken()) {
    window.location.href = 'auth.html';
    return;
  }

  try {
    const me = await apiRequest('/auth/me');
    currentUser = me.user;
    TF.setUser(currentUser);
  } catch {
    TF.logout();
    return;
  }

  document.getElementById('userName').textContent = currentUser.name;
  document.getElementById('userEmail').textContent = currentUser.email;
  const avatar = document.getElementById('userAvatar');
  avatar.textContent = initials(currentUser.name);
  avatar.style.background = currentUser.avatar_color || '#2563eb';

  connectSocket();
  await Promise.all([loadProjects(), loadNotifications()]);

  document.getElementById('projectForm').addEventListener('submit', handleCreateProject);
  document.getElementById('memberForm').addEventListener('submit', handleAddMember);
  document.getElementById('taskForm').addEventListener('submit', handleCreateTask);
  document.getElementById('taskEditForm').addEventListener('submit', handleUpdateTask);
  document.getElementById('commentForm').addEventListener('submit', handleAddComment);

  document.addEventListener('click', (e) => {
    const wrap = document.querySelector('.notif-wrap');
    if (wrap && !wrap.contains(e.target)) {
      document.getElementById('notifDropdown').classList.remove('open');
    }
  });
}

function connectSocket() {
  if (typeof io === 'undefined') return;
  socket = io({ auth: { token: TF.getToken() } });
  const pill = document.getElementById('liveStatus');

  socket.on('connect', () => {
    pill.textContent = 'Live';
    pill.classList.remove('offline');
    if (activeProject) socket.emit('join_project', activeProject.id);
  });

  socket.on('disconnect', () => {
    pill.textContent = 'Offline';
    pill.classList.add('offline');
  });

  socket.on('notification', (notif) => {
    showToast(notif.message);
    loadNotifications();
  });

  socket.on('project_invited', () => {
    loadProjects();
  });

  socket.on('member_added', ({ projectId, member }) => {
    if (activeProject && activeProject.id === projectId) {
      if (!activeMembers.some((m) => m.id === member.id)) {
        activeMembers.push(member);
        renderMembers();
      }
    }
  });

  socket.on('task_created', ({ task }) => {
    if (!activeProject || task.project_id !== activeProject.id) return;
    if (!tasks.some((t) => t.id === task.id)) {
      tasks.unshift(task);
      renderBoard();
    }
  });

  socket.on('task_updated', ({ task }) => {
    if (!activeProject || task.project_id !== activeProject.id) return;
    const idx = tasks.findIndex((t) => t.id === task.id);
    if (idx !== -1) tasks[idx] = task;
    else tasks.push(task);
    renderBoard();
  });

  socket.on('task_deleted', ({ taskId, projectId }) => {
    if (!activeProject || projectId !== activeProject.id) return;
    tasks = tasks.filter((t) => t.id !== taskId);
    renderBoard();
    if (activeTaskId === taskId) closeModal('taskDetailModal');
  });

  socket.on('comment_added', ({ taskId, comment }) => {
    const task = tasks.find((t) => t.id === taskId);
    if (task) {
      task.comment_count = (task.comment_count || 0) + 1;
      renderBoard();
    }
    if (activeTaskId === taskId) {
      appendComment(comment);
    }
  });

  socket.on('project_deleted', ({ projectId }) => {
    if (activeProject && activeProject.id === projectId) {
      activeProject = null;
      showToast('This project was deleted by the owner.');
    }
    loadProjects();
  });
}

async function loadProjects() {
  const data = await apiRequest('/projects');
  projects = data.projects || [];
  renderProjectList();

  if (activeProject && !projects.some((p) => p.id === activeProject.id)) {
    activeProject = null;
  }

  if (!activeProject && projects.length > 0) {
    selectProject(projects[0].id);
  } else if (!projects.length) {
    document.getElementById('activeProjectTitle').textContent = 'Select or Create a Project';
    document.getElementById('inviteBtn').style.display = 'none';
    document.getElementById('newTaskBtn').style.display = 'none';
    document.getElementById('deleteProjectBtn').style.display = 'none';
    document.getElementById('memberStack').innerHTML = '';
    document.getElementById('boardWrap').innerHTML = `
      <div class="welcome-empty">
        <h2>Welcome to TaskFlow!</h2>
        <p>Create your first group project, invite teammates by email, assign tasks, and collaborate in real time.</p>
        <button class="btn btn-primary" onclick="openProjectModal()">+ Create First Project</button>
      </div>
    `;
  }
}

function renderProjectList() {
  const list = document.getElementById('projectList');
  if (!projects.length) {
    list.innerHTML = `<div style="padding:8px;font-size:0.82rem;color:#94a3b8;">No projects yet.</div>`;
    return;
  }
  list.innerHTML = projects
    .map(
      (p) => `
      <div class="project-item ${activeProject && activeProject.id === p.id ? 'active' : ''}" onclick="selectProject(${p.id})">
        <span class="project-dot" style="background:${escapeHTML(p.color || '#2563eb')};"></span>
        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHTML(p.name)}</span>
        <span class="project-item-meta">${p.task_count || 0}</span>
      </div>
    `
    )
    .join('');
}

async function selectProject(projectId) {
  if (socket && activeProject) socket.emit('leave_project', activeProject.id);

  const [detail, taskData] = await Promise.all([
    apiRequest(`/projects/${projectId}`),
    apiRequest(`/projects/${projectId}/tasks`)
  ]);

  activeProject = detail.project;
  activeMembers = detail.members || [];
  tasks = taskData.tasks || [];

  if (socket) socket.emit('join_project', activeProject.id);

  document.getElementById('activeProjectTitle').textContent = activeProject.name;
  document.getElementById('inviteBtn').style.display = 'inline-flex';
  document.getElementById('newTaskBtn').style.display = 'inline-flex';
  document.getElementById('deleteProjectBtn').style.display =
    activeProject.owner_id === currentUser.id ? 'inline-flex' : 'none';

  renderProjectList();
  renderMembers();
  renderBoard();
}

function renderMembers() {
  const stack = document.getElementById('memberStack');
  stack.innerHTML = activeMembers
    .slice(0, 5)
    .map(
      (m) =>
        `<div class="avatar avatar-sm" title="${escapeHTML(m.name)} (${escapeHTML(m.email)})" style="background:${escapeHTML(m.avatar_color || '#2563eb')};">${initials(m.name)}</div>`
    )
    .join('');

  const modalList = document.getElementById('memberModalList');
  modalList.innerHTML = activeMembers
    .map(
      (m) => `
      <div style="display:flex;align-items:center;gap:10px;padding:6px 0;">
        <div class="avatar avatar-sm" style="background:${escapeHTML(m.avatar_color || '#2563eb')};">${initials(m.name)}</div>
        <div style="flex:1;">
          <strong style="font-size:0.86rem;">${escapeHTML(m.name)}</strong>
          <div style="font-size:0.75rem;color:var(--text-muted);">${escapeHTML(m.email)}</div>
        </div>
        <span style="font-size:0.72rem;text-transform:uppercase;color:var(--text-muted);font-weight:700;">${escapeHTML(m.role)}</span>
      </div>
    `
    )
    .join('');

  const assigneeOpts =
    '<option value="">Unassigned</option>' +
    activeMembers.map((m) => `<option value="${m.id}">${escapeHTML(m.name)}</option>`).join('');
  document.getElementById('taskAssignee').innerHTML = assigneeOpts;
  document.getElementById('editAssignee').innerHTML = assigneeOpts;
}

function renderBoard() {
  const wrap = document.getElementById('boardWrap');
  wrap.innerHTML = COLUMNS.map((col) => {
    const colTasks = tasks.filter((t) => t.status === col.key);
    const cardsHTML = colTasks
      .map(
        (t) => `
        <div class="task-card" draggable="true" data-task-id="${t.id}" onclick="openTaskDetail(${t.id})">
          <span class="task-priority prio-${escapeHTML(t.priority)}">${escapeHTML(t.priority)}</span>
          <div class="task-title">${escapeHTML(t.title)}</div>
          ${t.description ? `<div class="task-desc-preview">${escapeHTML(t.description)}</div>` : ''}
          <div class="task-footer">
            <div class="task-meta">
              ${t.due_date ? `<span>&#128197; ${escapeHTML(t.due_date)}</span>` : ''}
              <span>&#128172; ${t.comment_count || 0}</span>
            </div>
            ${
              t.assignee_name
                ? `<div class="avatar avatar-sm" title="${escapeHTML(t.assignee_name)}" style="background:${escapeHTML(t.assignee_color || '#2563eb')};">${initials(t.assignee_name)}</div>`
                : `<span style="font-size:0.7rem;">Unassigned</span>`
            }
          </div>
        </div>
      `
      )
      .join('');

    return `
      <div class="board-column" data-status="${col.key}">
        <div class="col-header">
          <div class="col-title-wrap">
            <span>${col.label}</span>
            <span class="col-count">${colTasks.length}</span>
          </div>
        </div>
        <div class="col-cards">${cardsHTML}</div>
        <button class="add-card-btn" onclick="openTaskModal('${col.key}')">+ Add Task</button>
      </div>
    `;
  }).join('');

  attachDragAndDrop();
}

function attachDragAndDrop() {
  document.querySelectorAll('.task-card').forEach((card) => {
    card.addEventListener('dragstart', () => {
      draggedTaskId = Number(card.dataset.taskId);
      card.classList.add('dragging');
    });
    card.addEventListener('dragend', () => {
      card.classList.remove('dragging');
    });
  });

  document.querySelectorAll('.board-column').forEach((col) => {
    col.addEventListener('dragover', (e) => {
      e.preventDefault();
      col.classList.add('drag-over');
    });
    col.addEventListener('dragleave', () => {
      col.classList.remove('drag-over');
    });
    col.addEventListener('drop', async (e) => {
      e.preventDefault();
      col.classList.remove('drag-over');
      const newStatus = col.dataset.status;
      if (!draggedTaskId) return;
      const task = tasks.find((t) => t.id === draggedTaskId);
      if (!task || task.status === newStatus) return;

      task.status = newStatus;
      renderBoard();
      try {
        await apiRequest(`/tasks/${task.id}`, {
          method: 'PUT',
          body: JSON.stringify({ status: newStatus })
        });
      } catch (err) {
        showToast(err.message);
        selectProject(activeProject.id);
      }
      draggedTaskId = null;
    });
  });
}

// ==================== MODALS & ACTIONS ====================
function openModal(id) {
  document.getElementById(id).classList.add('open');
}
function closeModal(id) {
  document.getElementById(id).classList.remove('open');
  if (id === 'taskDetailModal') activeTaskId = null;
}
function openProjectModal() {
  document.getElementById('projectForm').reset();
  openModal('projectModal');
}
function openMemberModal() {
  document.getElementById('memberForm').reset();
  openModal('memberModal');
}
function openTaskModal(defaultStatus = 'todo') {
  document.getElementById('taskForm').reset();
  document.getElementById('taskStatus').value = defaultStatus;
  openModal('taskModal');
}

async function handleCreateProject(e) {
  e.preventDefault();
  try {
    const data = await apiRequest('/projects', {
      method: 'POST',
      body: JSON.stringify({
        name: document.getElementById('projName').value.trim(),
        description: document.getElementById('projDesc').value.trim(),
        color: document.getElementById('projColor').value
      })
    });
    closeModal('projectModal');
    showToast('Project created!');
    projects.unshift(data.project);
    await selectProject(data.project.id);
  } catch (err) {
    showToast(err.message);
  }
}

async function handleAddMember(e) {
  e.preventDefault();
  if (!activeProject) return;
  try {
    const email = document.getElementById('memberEmail').value.trim();
    const data = await apiRequest(`/projects/${activeProject.id}/members`, {
      method: 'POST',
      body: JSON.stringify({ email })
    });
    if (!activeMembers.some((m) => m.id === data.member.id)) {
      activeMembers.push(data.member);
    }
    renderMembers();
    document.getElementById('memberEmail').value = '';
    showToast(data.message);
  } catch (err) {
    showToast(err.message);
  }
}

async function deleteActiveProject() {
  if (!activeProject) return;
  if (!confirm(`Delete project "${activeProject.name}" and all its tasks?`)) return;
  try {
    await apiRequest(`/projects/${activeProject.id}`, { method: 'DELETE' });
    activeProject = null;
    showToast('Project deleted.');
    await loadProjects();
  } catch (err) {
    showToast(err.message);
  }
}

async function handleCreateTask(e) {
  e.preventDefault();
  if (!activeProject) return;
  try {
    const data = await apiRequest(`/projects/${activeProject.id}/tasks`, {
      method: 'POST',
      body: JSON.stringify({
        title: document.getElementById('taskTitle').value.trim(),
        description: document.getElementById('taskDesc').value.trim(),
        status: document.getElementById('taskStatus').value,
        priority: document.getElementById('taskPriority').value,
        assignee_id: document.getElementById('taskAssignee').value || null,
        due_date: document.getElementById('taskDueDate').value
      })
    });
    if (!tasks.some((t) => t.id === data.task.id)) {
      tasks.unshift(data.task);
      renderBoard();
    }
    closeModal('taskModal');
    showToast('Task added!');
  } catch (err) {
    showToast(err.message);
  }
}

async function openTaskDetail(taskId) {
  const task = tasks.find((t) => t.id === taskId);
  if (!task) return;
  activeTaskId = task.id;

  document.getElementById('editTaskId').value = task.id;
  document.getElementById('editTitle').value = task.title;
  document.getElementById('editDesc').value = task.description || '';
  document.getElementById('editStatus').value = task.status;
  document.getElementById('editPriority').value = task.priority;
  document.getElementById('editAssignee').value = task.assignee_id || '';
  document.getElementById('editDueDate').value = task.due_date || '';

  const list = document.getElementById('commentsList');
  list.innerHTML = `<div style="font-size:0.84rem;color:var(--text-muted);">Loading comments...</div>`;
  openModal('taskDetailModal');

  try {
    const data = await apiRequest(`/tasks/${taskId}/comments`);
    list.innerHTML = '';
    if (!data.comments.length) {
      list.innerHTML = `<div id="noCommentsMsg" style="font-size:0.84rem;color:var(--text-muted);">No comments yet. Start the discussion!</div>`;
    } else {
      data.comments.forEach(appendComment);
    }
  } catch (err) {
    list.innerHTML = `<div class="alert">${escapeHTML(err.message)}</div>`;
  }
}

function appendComment(comment) {
  const list = document.getElementById('commentsList');
  const empty = document.getElementById('noCommentsMsg');
  if (empty) empty.remove();

  const div = document.createElement('div');
  div.className = 'comment-item';
  div.innerHTML = `
    <div class="avatar avatar-sm" style="background:${escapeHTML(comment.avatar_color || '#2563eb')};">${initials(comment.user_name)}</div>
    <div class="comment-body">
      <strong>${escapeHTML(comment.user_name)}</strong>
      <time>${formatTime(comment.created_at)}</time>
      <p>${escapeHTML(comment.content)}</p>
    </div>
  `;
  list.appendChild(div);
  list.scrollTop = list.scrollHeight;
}

async function handleUpdateTask(e) {
  e.preventDefault();
  const taskId = Number(document.getElementById('editTaskId').value);
  try {
    const data = await apiRequest(`/tasks/${taskId}`, {
      method: 'PUT',
      body: JSON.stringify({
        title: document.getElementById('editTitle').value.trim(),
        description: document.getElementById('editDesc').value.trim(),
        status: document.getElementById('editStatus').value,
        priority: document.getElementById('editPriority').value,
        assignee_id: document.getElementById('editAssignee').value || null,
        due_date: document.getElementById('editDueDate').value
      })
    });
    const idx = tasks.findIndex((t) => t.id === taskId);
    if (idx !== -1) tasks[idx] = data.task;
    renderBoard();
    closeModal('taskDetailModal');
    showToast('Task updated!');
  } catch (err) {
    showToast(err.message);
  }
}

async function handleDeleteTask() {
  if (!activeTaskId) return;
  if (!confirm('Delete this task card?')) return;
  try {
    await apiRequest(`/tasks/${activeTaskId}`, { method: 'DELETE' });
    tasks = tasks.filter((t) => t.id !== activeTaskId);
    renderBoard();
    closeModal('taskDetailModal');
    showToast('Task deleted.');
  } catch (err) {
    showToast(err.message);
  }
}

async function handleAddComment(e) {
  e.preventDefault();
  if (!activeTaskId) return;
  const input = document.getElementById('commentInput');
  const content = input.value.trim();
  if (!content) return;

  try {
    await apiRequest(`/tasks/${activeTaskId}/comments`, {
      method: 'POST',
      body: JSON.stringify({ content })
    });
    input.value = '';
  } catch (err) {
    showToast(err.message);
  }
}

// ==================== NOTIFICATIONS ====================
async function loadNotifications() {
  try {
    const data = await apiRequest('/notifications');
    const badge = document.getElementById('notifBadge');
    badge.textContent = data.unreadCount;
    badge.classList.toggle('show', data.unreadCount > 0);

    const list = document.getElementById('notifList');
    if (!data.notifications.length) {
      list.innerHTML = `<div class="notif-item" style="color:var(--text-muted);">No notifications yet.</div>`;
      return;
    }

    list.innerHTML = data.notifications
      .map(
        (n) => `
        <div class="notif-item ${n.is_read ? '' : 'unread'}">
          ${escapeHTML(n.message)}
          <time>${formatTime(n.created_at)}</time>
        </div>
      `
      )
      .join('');
  } catch {
    // Ignore transient notification load failures
  }
}

function toggleNotifications() {
  document.getElementById('notifDropdown').classList.toggle('open');
}

async function markAllNotificationsRead() {
  try {
    await apiRequest('/notifications/read-all', { method: 'PUT' });
    loadNotifications();
  } catch (err) {
    showToast(err.message);
  }
}

document.addEventListener('DOMContentLoaded', initApp);
