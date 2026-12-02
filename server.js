const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, 'data');
const WORKSPACES_DIR = path.join(DATA_DIR, 'workspaces');
const PUBLIC_DIR = path.join(__dirname, 'public');

// Ensure directories exist
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (!fs.existsSync(WORKSPACES_DIR)) {
  fs.mkdirSync(WORKSPACES_DIR, { recursive: true });
}

// In-memory registry of SSE clients partitioned by workspaceId
// Map<workspaceId, Set<http.ServerResponse>>
const sseClients = new Map();

function sanitizeWorkspaceId(id) {
  if (!id || typeof id !== 'string') return 'general';
  // Allow letters, numbers, dashes, underscores
  const clean = id.toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 50);
  return clean || 'general';
}

function getWorkspaceFilePath(workspaceId) {
  const safeId = sanitizeWorkspaceId(workspaceId);
  return path.join(WORKSPACES_DIR, `${safeId}.json`);
}

function readWorkspace(workspaceId) {
  const filePath = getWorkspaceFilePath(workspaceId);
  if (!fs.existsSync(filePath)) {
    // Initialize default seed tasks for a newly created workspace
    const initialData = {
      workspaceId: sanitizeWorkspaceId(workspaceId),
      createdAt: new Date().toISOString(),
      todos: [
        {
          id: crypto.randomUUID(),
          title: 'Welcome to this shared workspace! 👋',
          completed: false,
          priority: 'high',
          dueDate: new Date(Date.now() + 86400000).toISOString().split('T')[0],
          createdBy: 'System',
          createdAt: new Date().toISOString()
        },
        {
          id: crypto.randomUUID(),
          title: 'Share your workspace link with teammates to collaborate in real-time',
          completed: false,
          priority: 'medium',
          dueDate: null,
          createdBy: 'System',
          createdAt: new Date().toISOString()
        },
        {
          id: crypto.randomUUID(),
          title: 'Mark complete or change priority tags',
          completed: true,
          priority: 'low',
          dueDate: null,
          createdBy: 'System',
          createdAt: new Date().toISOString()
        }
      ]
    };
    writeWorkspace(workspaceId, initialData);
    return initialData;
  }

  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(raw);
  } catch (err) {
    console.error(`Error reading workspace ${workspaceId}:`, err.message);
    return { workspaceId: sanitizeWorkspaceId(workspaceId), todos: [] };
  }
}

function writeWorkspace(workspaceId, data) {
  try {
    const filePath = getWorkspaceFilePath(workspaceId);
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
    return true;
  } catch (err) {
    console.error(`Error writing workspace ${workspaceId}:`, err.message);
    return false;
  }
}

// SSE Broadcaster
function broadcastToWorkspace(workspaceId, eventType, payload) {
  const safeId = sanitizeWorkspaceId(workspaceId);
  const clients = sseClients.get(safeId);
  if (!clients || clients.size === 0) return;

  const dataString = `event: ${eventType}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of clients) {
    try {
      client.write(dataString);
    } catch (e) {
      clients.delete(client);
    }
  }
}

// Helper to parse JSON request body
function parseRequestBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (body.length > 1e6) {
        req.socket.destroy();
        reject(new Error('Payload too large'));
      }
    });
    req.on('end', () => {
      if (!body) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch (err) {
        reject(new Error('Invalid JSON format'));
      }
    });
    req.on('error', reject);
  });
}

function sendJSON(res, statusCode, data) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
  });
  res.end(JSON.stringify(data));
}

// MIME types for static files
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

function serveStaticFile(req, res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';

  fs.readFile(filePath, (err, content) => {
    if (err) {
      if (err.code === 'ENOENT') {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('404 Not Found');
      } else {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end('500 Internal Server Error');
      }
    } else {
      res.writeHead(200, { 'Content-Type': contentType });
      res.end(content);
    }
  });
}

// Main HTTP Server
const server = http.createServer(async (req, res) => {
  // CORS Preflight
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type'
    });
    res.end();
    return;
  }

  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;
  const workspaceParam = url.searchParams.get('workspace') || 'general';
  const workspaceId = sanitizeWorkspaceId(workspaceParam);

  // --- Real-time SSE Stream Endpoint ---
  if (pathname === '/api/events' && req.method === 'GET') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'Access-Control-Allow-Origin': '*'
    });

    if (!sseClients.has(workspaceId)) {
      sseClients.set(workspaceId, new Set());
    }
    const clients = sseClients.get(workspaceId);
    clients.add(res);

    // Send connection established event with current client count
    res.write(`event: connected\ndata: ${JSON.stringify({ workspaceId, connectedClients: clients.size })}\n\n`);
    broadcastToWorkspace(workspaceId, 'presence', { connectedClients: clients.size });

    // Periodic heartbeat comment to keep connection alive through proxies
    const heartbeatTimer = setInterval(() => {
      res.write(': heartbeat\n\n');
    }, 20000);

    req.on('close', () => {
      clearInterval(heartbeatTimer);
      clients.delete(res);
      if (clients.size === 0) {
        sseClients.delete(workspaceId);
      } else {
        broadcastToWorkspace(workspaceId, 'presence', { connectedClients: clients.size });
      }
    });
    return;
  }

  // --- REST API Endpoints ---
  if (pathname.startsWith('/api/todos')) {
    const parts = pathname.split('/').filter(Boolean); // ['api', 'todos', id?]
    const todoId = parts[2];

    // GET /api/todos?workspace=...
    if (req.method === 'GET' && !todoId) {
      const workspace = readWorkspace(workspaceId);
      sendJSON(res, 200, workspace.todos || []);
      return;
    }

    // POST /api/todos
    if (req.method === 'POST' && !todoId) {
      try {
        const body = await parseRequestBody(req);
        const title = (body.title || '').trim();
        const targetWorkspace = sanitizeWorkspaceId(body.workspace || workspaceId);

        if (!title) {
          sendJSON(res, 400, { error: 'Task title is required' });
          return;
        }

        const validPriorities = ['high', 'medium', 'low'];
        const priority = validPriorities.includes(body.priority) ? body.priority : 'medium';
        const dueDate = body.dueDate && typeof body.dueDate === 'string' ? body.dueDate.slice(0, 10) : null;
        const createdBy = (body.createdBy || 'Anonymous').trim().slice(0, 40);

        const workspace = readWorkspace(targetWorkspace);
        const newTodo = {
          id: crypto.randomUUID(),
          title,
          completed: false,
          priority,
          dueDate,
          createdBy,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };

        workspace.todos.unshift(newTodo);
        writeWorkspace(targetWorkspace, workspace);

        // Broadcast to all team members connected to this workspace
        broadcastToWorkspace(targetWorkspace, 'todo_created', newTodo);

        sendJSON(res, 201, newTodo);
      } catch (err) {
        sendJSON(res, 400, { error: err.message });
      }
      return;
    }

    // PATCH /api/todos/:id?workspace=...
    if (req.method === 'PATCH' && todoId) {
      try {
        const body = await parseRequestBody(req);
        const targetWorkspace = sanitizeWorkspaceId(body.workspace || workspaceId);
        const workspace = readWorkspace(targetWorkspace);
        const index = workspace.todos.findIndex(t => t.id === todoId);

        if (index === -1) {
          sendJSON(res, 404, { error: 'Task not found' });
          return;
        }

        if (typeof body.completed === 'boolean') {
          workspace.todos[index].completed = body.completed;
        }
        if (typeof body.title === 'string' && body.title.trim().length > 0) {
          workspace.todos[index].title = body.title.trim();
        }
        if (['high', 'medium', 'low'].includes(body.priority)) {
          workspace.todos[index].priority = body.priority;
        }
        if (body.dueDate !== undefined) {
          workspace.todos[index].dueDate = body.dueDate ? body.dueDate.slice(0, 10) : null;
        }
        workspace.todos[index].updatedAt = new Date().toISOString();

        writeWorkspace(targetWorkspace, workspace);

        // Broadcast update
        broadcastToWorkspace(targetWorkspace, 'todo_updated', workspace.todos[index]);

        sendJSON(res, 200, workspace.todos[index]);
      } catch (err) {
        sendJSON(res, 400, { error: err.message });
      }
      return;
    }

    // DELETE /api/todos/:id?workspace=...
    if (req.method === 'DELETE' && todoId) {
      const workspace = readWorkspace(workspaceId);
      const prevLength = workspace.todos.length;
      workspace.todos = workspace.todos.filter(t => t.id !== todoId);

      if (workspace.todos.length === prevLength) {
        sendJSON(res, 404, { error: 'Task not found' });
        return;
      }

      writeWorkspace(workspaceId, workspace);

      // Broadcast deletion
      broadcastToWorkspace(workspaceId, 'todo_deleted', { id: todoId });

      sendJSON(res, 200, { success: true, id: todoId });
      return;
    }

    // DELETE /api/todos?workspace=...&completed=true (Clear completed)
    if (req.method === 'DELETE' && !todoId) {
      const workspace = readWorkspace(workspaceId);
      const remaining = workspace.todos.filter(t => !t.completed);
      const deletedCount = workspace.todos.length - remaining.length;

      workspace.todos = remaining;
      writeWorkspace(workspaceId, workspace);

      // Broadcast batch clear
      broadcastToWorkspace(workspaceId, 'todos_cleared', { remainingCount: remaining.length });

      sendJSON(res, 200, { success: true, deletedCount });
      return;
    }

    sendJSON(res, 405, { error: 'Method not allowed' });
    return;
  }

  // --- Static Files Serving ---
  let safePath = path.normalize(pathname).replace(/^(\.\.[\/\\])+/, '');
  if (safePath === '/' || safePath === '\\') {
    safePath = '/index.html';
  }

  const filePath = path.join(PUBLIC_DIR, safePath);

  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    res.end('403 Forbidden');
    return;
  }

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      const indexFallback = path.join(PUBLIC_DIR, 'index.html');
      if (fs.existsSync(indexFallback)) {
        serveStaticFile(req, res, indexFallback);
      } else {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('404 Not Found');
      }
    } else {
      serveStaticFile(req, res, filePath);
    }
  });
});

server.listen(PORT, () => {
  console.log(`\n======================================================`);
  console.log(`  Collaborative To-Do Server Running!`);
  console.log(`  URL: http://localhost:${PORT}`);
  console.log(`  Real-time SSE Sync Enabled on /api/events`);
  console.log(`======================================================\n`);
});
