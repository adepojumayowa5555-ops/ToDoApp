# Collaborative To-Do App (Node.js)

A clean, modern, and collaborative To-Do application built with **Node.js** and vanilla web technologies with **zero external dependencies**.

---

## 🌟 Key Features

### 1. 👥 Team Workspaces & Sharing
- **Shareable Links**: Append `?workspace=<name>` (e.g., `/?workspace=dev-sprint`) to share a dedicated list with teammates.
- **Copy Link**: One-click **Share** button copies the link directly to your clipboard.
- **Member Display Names**: Set your name to tag who created each task.

### 2. ⚡ Zero-Dependency Real-Time Sync
- Powered by native Node.js **Server-Sent Events (SSE)** via HTTP.
- Instant live updates across teammates' browser windows without page reloads.
- Live connection indicator displaying active participant count.

### 3. 🔥 Priorities & 📅 Due Dates
- **Priority Levels**: **High** (Red), **Medium** (Amber), and **Low** (Blue) with color-coded badges.
- **Due Dates**: Optional date picker with smart indicators (`Due Today`, `Due Tomorrow`, `Overdue`).
- **Sorting & Filtering**:
  - Filter by status (**All**, **Active**, **Done**).
  - Filter by priority (**High Only**, **Medium Only**, **Low Only**).
  - Sort by **Newest**, **Priority**, or **Due Date**.

### 4. 🎨 Minimalist & Accessible UI
- Dark & Light mode toggle with saved preference.
- Custom animated round checkboxes with strikethrough styling.
- Batch **Clear Done** button.
- Smooth toast alerts for notifications and link copying.

### 5. 💾 Persistent JSON Storage
- Data is saved locally in `data/workspaces/<workspace-id>.json`.
- Each workspace is isolated into its own file.

---

## 🚀 Getting Started

### Prerequisites
- Node.js (version 16 or newer recommended)

### Running the Server

1. Open your terminal in the project directory:
   ```powershell
   cd c:\Users\PC\Documents\ToDoApp
   ```

2. Start the server:
   ```bash
   npm start
   ```
   *(or run directly with `node server.js`)*

3. Open your browser and navigate to:
   ```
   http://localhost:3000
   ```

4. To collaborate with a teammate or test real-time sync:
   - Open a second browser tab or window.
   - Click **Share** to copy your workspace link, or visit `http://localhost:3000/?workspace=sprint-1`.
   - Add, complete, or delete tasks in one window and watch them update live in the other!

---

## 🔌 REST & SSE API Reference

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/todos?workspace=:id` | Fetch all tasks for a workspace |
| `POST` | `/api/todos` | Add a new task (`{ workspace, title, priority, dueDate, createdBy }`) |
| `PATCH` | `/api/todos/:id` | Update task (`{ workspace, completed, title, priority, dueDate }`) |
| `DELETE` | `/api/todos/:id?workspace=:id` | Delete a single task |
| `DELETE` | `/api/todos?workspace=:id&completed=true` | Batch clear completed tasks |
| `GET` | `/api/events?workspace=:id` | **Server-Sent Events (SSE)** real-time update stream |

---

## 📁 Project Structure

```
ToDoApp/
├── data/
│   └── workspaces/
│       └── general.json    # Workspace data storage
├── public/
│   ├── index.html          # Semantic markup & UI
│   ├── style.css           # Clean modern styles & themes
│   ├── app.js              # Client state, SSE sync & REST API calls
│   └── favicon.svg         # SVG app icon
├── server.js               # Node.js server with REST API + SSE
├── package.json            # Project manifest
└── README.md               # Documentation
```
