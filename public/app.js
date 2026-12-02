// --- Application State ---
let todos = [];
let currentFilter = 'all';
let currentPriorityFilter = 'all';
let currentSort = 'created';
let currentWorkspace = 'general';
let authorName = 'You';
let sseSource = null;
let isServerConnected = false;

// --- DOM Elements ---
const todoForm = document.getElementById('todo-form');
const todoInput = document.getElementById('todo-input');
const prioritySelect = document.getElementById('priority-select');
const dueDateInput = document.getElementById('due-date-input');
const todoList = document.getElementById('todo-list');
const emptyState = document.getElementById('empty-state');
const itemsLeft = document.getElementById('items-left');
const clearCompletedBtn = document.getElementById('clear-completed-btn');
const filterBtns = document.querySelectorAll('.filter-btn');
const priorityFilter = document.getElementById('priority-filter');
const sortSelect = document.getElementById('sort-select');
const themeToggle = document.getElementById('theme-toggle');
const currentDateEl = document.getElementById('current-date');
const shareBtn = document.getElementById('share-btn');
const authorBtn = document.getElementById('author-btn');
const authorDisplay = document.getElementById('author-display');
const workspaceNameEl = document.getElementById('workspace-name');
const switchWorkspaceBtn = document.getElementById('switch-workspace-btn');
const liveIndicator = document.getElementById('live-indicator');
const liveText = document.getElementById('live-text');
const toastEl = document.getElementById('toast');

// --- Initialization ---
document.addEventListener('DOMContentLoaded', async () => {
  initWorkspace();
  initAuthor();
  initTheme();
  initDateDisplay();
  setupEventListeners();

  // Try fetching from server; fall back to local storage automatically
  await fetchTodos();

  if (isServerConnected && window.location.protocol.startsWith('http')) {
    connectSSE();
  } else {
    updateLiveBadge(false, 0, 'Local Mode');
  }
});

// Setup workspace from URL (?workspace=team-xyz)
function initWorkspace() {
  const urlParams = new URLSearchParams(window.location.search);
  const ws = urlParams.get('workspace');
  if (ws) {
    currentWorkspace = ws.toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 50) || 'general';
  } else {
    currentWorkspace = 'general';
  }
  if (workspaceNameEl) {
    workspaceNameEl.textContent = currentWorkspace;
  }
}

// User Display Name
function initAuthor() {
  const saved = localStorage.getItem('todo_author_name');
  if (saved) {
    authorName = saved;
  } else {
    authorName = 'User-' + Math.floor(100 + Math.random() * 900);
    localStorage.setItem('todo_author_name', authorName);
  }
  if (authorDisplay) {
    authorDisplay.textContent = authorName;
  }
}

function promptChangeAuthor() {
  const next = prompt('Enter your display name:', authorName);
  if (next && next.trim()) {
    authorName = next.trim().slice(0, 30);
    localStorage.setItem('todo_author_name', authorName);
    if (authorDisplay) {
      authorDisplay.textContent = authorName;
    }
    showToast(`Display name set to "${authorName}"`);
  }
}

// Format Header Date
function initDateDisplay() {
  const options = { weekday: 'long', month: 'short', day: 'numeric' };
  if (currentDateEl) {
    currentDateEl.textContent = new Date().toLocaleDateString(undefined, options);
  }
}

// Theme handling
function initTheme() {
  const saved = localStorage.getItem('todo_theme') || 
    (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  document.documentElement.setAttribute('data-theme', saved);
}

function toggleTheme() {
  const current = document.documentElement.getAttribute('data-theme');
  const next = current === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem('todo_theme', next);
}

// --- Local Storage Fallback Engine ---
function getLocalKey() {
  return `todos_ws_${currentWorkspace}`;
}

function loadLocalTodos() {
  const key = getLocalKey();
  const raw = localStorage.getItem(key);
  if (raw) {
    try {
      return JSON.parse(raw);
    } catch (e) {
      console.error('Error parsing localStorage:', e);
    }
  }

  // Default seed tasks if empty
  const defaultSeeds = [
    {
      id: generateId(),
      title: 'Welcome to your To-Do App! 👋',
      completed: false,
      priority: 'high',
      dueDate: new Date(Date.now() + 86400000).toISOString().split('T')[0],
      createdBy: authorName,
      createdAt: new Date().toISOString()
    },
    {
      id: generateId(),
      title: 'Click the checkbox to mark this task complete',
      completed: true,
      priority: 'medium',
      dueDate: null,
      createdBy: authorName,
      createdAt: new Date().toISOString()
    },
    {
      id: generateId(),
      title: 'Add a new task using the input bar above',
      completed: false,
      priority: 'low',
      dueDate: null,
      createdBy: authorName,
      createdAt: new Date().toISOString()
    }
  ];
  saveLocalTodos(defaultSeeds);
  return defaultSeeds;
}

function saveLocalTodos(data) {
  try {
    localStorage.setItem(getLocalKey(), JSON.stringify(data));
  } catch (e) {
    console.error('Error saving to localStorage:', e);
  }
}

function generateId() {
  return 'id_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
}

// --- Real-time Sync (Server-Sent Events) ---
function connectSSE() {
  if (sseSource) {
    sseSource.close();
  }

  const sseUrl = `/api/events?workspace=${encodeURIComponent(currentWorkspace)}`;
  try {
    sseSource = new EventSource(sseUrl);

    sseSource.addEventListener('connected', (e) => {
      isServerConnected = true;
      const data = JSON.parse(e.data);
      updateLiveBadge(true, data.connectedClients);
    });

    sseSource.addEventListener('presence', (e) => {
      isServerConnected = true;
      const data = JSON.parse(e.data);
      updateLiveBadge(true, data.connectedClients);
    });

    sseSource.addEventListener('todo_created', (e) => {
      const newTodo = JSON.parse(e.data);
      if (!todos.some(t => t.id === newTodo.id)) {
        todos.unshift(newTodo);
        render();
        if (newTodo.createdBy && newTodo.createdBy !== authorName) {
          showToast(`${newTodo.createdBy} added: "${newTodo.title}"`);
        }
      }
    });

    sseSource.addEventListener('todo_updated', (e) => {
      const updated = JSON.parse(e.data);
      const index = todos.findIndex(t => t.id === updated.id);
      if (index !== -1) {
        todos[index] = updated;
        render();
      }
    });

    sseSource.addEventListener('todo_deleted', (e) => {
      const { id } = JSON.parse(e.data);
      todos = todos.filter(t => t.id !== id);
      render();
    });

    sseSource.addEventListener('todos_cleared', () => {
      todos = todos.filter(t => !t.completed);
      render();
    });

    sseSource.onerror = () => {
      if (isServerConnected) {
        updateLiveBadge(false, 0, 'Reconnecting...');
      } else {
        updateLiveBadge(false, 0, 'Local Mode');
      }
    };
  } catch (err) {
    updateLiveBadge(false, 0, 'Local Mode');
  }
}

function updateLiveBadge(isLive, count, customText) {
  if (!liveIndicator || !liveText) return;
  if (isLive) {
    liveIndicator.classList.remove('disconnected');
    liveText.textContent = count > 1 ? `Live (${count})` : 'Live';
    liveIndicator.title = `Connected to Node.js server (${count} active)`;
  } else {
    liveIndicator.classList.add('disconnected');
    liveText.textContent = customText || 'Offline';
    liveIndicator.title = 'Running in browser storage mode';
  }
}

// --- Tasks CRUD Operations (Dual-Mode: Server + Local Storage) ---
async function fetchTodos() {
  if (window.location.protocol.startsWith('http')) {
    try {
      const res = await fetch(`/api/todos?workspace=${encodeURIComponent(currentWorkspace)}`);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          todos = data;
          isServerConnected = true;
          render();
          return;
        }
      }
    } catch (err) {
      console.warn('Server not responding, falling back to localStorage.');
    }
  }

  // Fallback to localStorage
  isServerConnected = false;
  todos = loadLocalTodos();
  render();
}

async function addTodo(title, priority, dueDate) {
  const newTodo = {
    id: generateId(),
    workspace: currentWorkspace,
    title,
    priority: priority || 'medium',
    dueDate: dueDate || null,
    createdBy: authorName,
    completed: false,
    createdAt: new Date().toISOString()
  };

  if (isServerConnected && window.location.protocol.startsWith('http')) {
    try {
      const res = await fetch('/api/todos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newTodo)
      });
      if (res.ok) {
        const created = await res.json();
        if (!todos.some(t => t.id === created.id)) {
          todos.unshift(created);
          render();
        }
        return;
      }
    } catch (err) {
      console.warn('Network error, saving locally:', err);
    }
  }

  // Local fallback
  todos.unshift(newTodo);
  saveLocalTodos(todos);
  render();
}

async function toggleTodo(id) {
  const todo = todos.find(t => t.id === id);
  if (!todo) return;

  const previous = todo.completed;
  todo.completed = !todo.completed;
  render();

  if (isServerConnected && window.location.protocol.startsWith('http')) {
    try {
      const res = await fetch(`/api/todos/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspace: currentWorkspace,
          completed: todo.completed
        })
      });
      if (res.ok) return;
    } catch (err) {
      console.warn('Network error, keeping local toggle:', err);
    }
  }

  // Local fallback
  saveLocalTodos(todos);
}

async function deleteTodo(id) {
  todos = todos.filter(t => t.id !== id);
  render();

  if (isServerConnected && window.location.protocol.startsWith('http')) {
    try {
      const res = await fetch(`/api/todos/${id}?workspace=${encodeURIComponent(currentWorkspace)}`, {
        method: 'DELETE'
      });
      if (res.ok) return;
    } catch (err) {
      console.warn('Network error, deleting locally:', err);
    }
  }

  // Local fallback
  saveLocalTodos(todos);
}

async function clearCompleted() {
  const completed = todos.filter(t => t.completed);
  if (completed.length === 0) return;

  todos = todos.filter(t => !t.completed);
  render();

  if (isServerConnected && window.location.protocol.startsWith('http')) {
    try {
      const res = await fetch(`/api/todos?workspace=${encodeURIComponent(currentWorkspace)}&completed=true`, {
        method: 'DELETE'
      });
      if (res.ok) {
        showToast(`Cleared ${completed.length} completed task(s)`);
        return;
      }
    } catch (err) {
      console.warn('Network error, clearing locally:', err);
    }
  }

  // Local fallback
  saveLocalTodos(todos);
  showToast(`Cleared ${completed.length} completed task(s)`);
}

// --- Due Date Helper ---
function formatDueDateBadge(dateStr, isCompleted) {
  if (!dateStr) return null;

  const todayStr = new Date().toISOString().split('T')[0];
  const tomorrow = new Date(Date.now() + 86400000).toISOString().split('T')[0];

  let label = '';
  let className = 'due-badge';

  if (dateStr === todayStr) {
    label = 'Due Today';
    if (!isCompleted) className += ' today';
  } else if (dateStr === tomorrow) {
    label = 'Due Tomorrow';
  } else if (dateStr < todayStr && !isCompleted) {
    label = 'Overdue (' + dateStr.slice(5) + ')';
    className += ' overdue';
  } else {
    const parts = dateStr.split('-');
    if (parts.length === 3) {
      const d = new Date(parts[0], parts[1] - 1, parts[2]);
      label = 'Due ' + d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    } else {
      label = 'Due ' + dateStr;
    }
  }

  return { label, className };
}

// --- Render ---
function render() {
  // 1. Filter by Status
  let filtered = todos;
  if (currentFilter === 'active') {
    filtered = filtered.filter(t => !t.completed);
  } else if (currentFilter === 'completed') {
    filtered = filtered.filter(t => t.completed);
  }

  // 2. Filter by Priority
  if (currentPriorityFilter !== 'all') {
    filtered = filtered.filter(t => t.priority === currentPriorityFilter);
  }

  // 3. Sorting
  filtered = [...filtered].sort((a, b) => {
    if (currentSort === 'priority') {
      const weights = { high: 3, medium: 2, low: 1 };
      const diff = (weights[b.priority] || 2) - (weights[a.priority] || 2);
      if (diff !== 0) return diff;
      return new Date(b.createdAt) - new Date(a.createdAt);
    } else if (currentSort === 'due') {
      if (!a.dueDate && !b.dueDate) return 0;
      if (!a.dueDate) return 1;
      if (!b.dueDate) return -1;
      return a.dueDate.localeCompare(b.dueDate);
    } else {
      return new Date(b.createdAt) - new Date(a.createdAt);
    }
  });

  // Render List
  todoList.innerHTML = '';

  if (filtered.length === 0) {
    emptyState.classList.remove('hidden');
    if (todos.length === 0) {
      emptyState.querySelector('.empty-title').textContent = 'Workspace is empty';
      emptyState.querySelector('.empty-desc').textContent = 'Add your first task above!';
    } else {
      emptyState.querySelector('.empty-title').textContent = 'No matching tasks';
      emptyState.querySelector('.empty-desc').textContent = 'Try adjusting your filters.';
    }
  } else {
    emptyState.classList.add('hidden');

    filtered.forEach(todo => {
      const li = document.createElement('li');
      li.className = `todo-item ${todo.completed ? 'completed' : ''}`;
      li.dataset.id = todo.id;

      const priorityClass = `priority-${todo.priority || 'medium'}`;
      const priorityLabel = (todo.priority || 'medium').toUpperCase();

      const dueMeta = formatDueDateBadge(todo.dueDate, todo.completed);
      const dueBadgeHtml = dueMeta 
        ? `<span class="${dueMeta.className}">📅 ${dueMeta.label}</span>`
        : '';

      const authorHtml = todo.createdBy ? `<span class="author-tag">by ${escapeHtml(todo.createdBy)}</span>` : '';

      li.innerHTML = `
        <div class="todo-main-col">
          <div class="custom-checkbox" role="button" tabindex="0" aria-label="Toggle task">
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="20 6 9 17 4 12"></polyline>
            </svg>
          </div>
          <div class="todo-text-group">
            <span class="todo-title">${escapeHtml(todo.title)}</span>
            <div class="todo-meta-row">
              <span class="priority-badge ${priorityClass}">${priorityLabel}</span>
              ${dueBadgeHtml}
              ${authorHtml}
            </div>
          </div>
        </div>
        <button class="btn-delete" title="Delete task" aria-label="Delete task">
          <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="3 6 5 6 21 6"></polyline>
            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
            <line x1="10" y1="11" x2="10" y2="17"></line>
            <line x1="14" y1="11" x2="14" y2="17"></line>
          </svg>
        </button>
      `;

      // Handlers
      const mainCol = li.querySelector('.todo-main-col');
      mainCol.addEventListener('click', () => toggleTodo(todo.id));

      const delBtn = li.querySelector('.btn-delete');
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        deleteTodo(todo.id);
      });

      todoList.appendChild(li);
    });
  }

  // Counters
  const activeCount = todos.filter(t => !t.completed).length;
  itemsLeft.textContent = `${activeCount} ${activeCount === 1 ? 'task' : 'tasks'} left`;

  const completedCount = todos.length - activeCount;
  if (completedCount > 0) {
    clearCompletedBtn.classList.add('visible');
    clearCompletedBtn.textContent = `Clear Done (${completedCount})`;
  } else {
    clearCompletedBtn.classList.remove('visible');
  }
}

// --- Event Listeners ---
function setupEventListeners() {
  todoForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const title = todoInput.value.trim();
    if (title) {
      const priority = prioritySelect.value;
      const dueDate = dueDateInput.value;
      addTodo(title, priority, dueDate);
      todoInput.value = '';
      dueDateInput.value = '';
      prioritySelect.value = 'medium';
    }
  });

  filterBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      filterBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentFilter = btn.dataset.filter;
      render();
    });
  });

  priorityFilter.addEventListener('change', (e) => {
    currentPriorityFilter = e.target.value;
    render();
  });

  sortSelect.addEventListener('change', (e) => {
    currentSort = e.target.value;
    render();
  });

  clearCompletedBtn.addEventListener('click', clearCompleted);
  themeToggle.addEventListener('click', toggleTheme);
  authorBtn.addEventListener('click', promptChangeAuthor);

  shareBtn.addEventListener('click', () => {
    if (window.location.protocol.startsWith('http')) {
      const url = new URL(window.location.href);
      url.searchParams.set('workspace', currentWorkspace);
      navigator.clipboard.writeText(url.toString())
        .then(() => showToast('📋 Workspace link copied!'))
        .catch(() => prompt('Copy this link:', url.toString()));
    } else {
      showToast('💡 Start the server to share live links with teammates.');
    }
  });

  switchWorkspaceBtn.addEventListener('click', () => {
    const nextWs = prompt('Enter a workspace name (e.g. "team-frontend", "sprint-4"):', currentWorkspace);
    if (nextWs && nextWs.trim()) {
      const clean = nextWs.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 50);
      if (clean && clean !== currentWorkspace) {
        if (window.location.protocol.startsWith('http')) {
          const url = new URL(window.location.href);
          url.searchParams.set('workspace', clean);
          window.location.href = url.toString();
        } else {
          currentWorkspace = clean;
          workspaceNameEl.textContent = clean;
          fetchTodos();
          showToast(`Switched to workspace "${clean}"`);
        }
      }
    }
  });
}

let toastTimer = null;
function showToast(msg) {
  if (toastTimer) clearTimeout(toastTimer);
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  toastTimer = setTimeout(() => {
    toastEl.classList.remove('show');
  }, 3200);
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}
