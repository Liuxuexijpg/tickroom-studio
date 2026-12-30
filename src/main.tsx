import React from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist/wght.css'
import '@fontsource-variable/geist-mono/wght.css'
import './styles/base.css'
import './styles/workspace.css'
import './styles/studio.css'
import './styles/workflow.css'
import './styles/projects.css'
import './styles/tasks.css'
import './styles/search.css'
import './styles/study.css'
import './styles/agenda.css'
import './styles/storage.css'
import './styles/planner.css'
import './styles/desktop.css'
import { StorageGate } from './features/notes/StoragePanel'
import './styles/cloud.css'
import './styles/timeline.css'
import './styles/handoffs.css'
import './styles/continuity.css'
import './styles/learning.css'
import './styles/feedback.css'
import './styles/family.css'
import './styles/obsidian.css'
import './styles/day.css'
import './styles/operations.css'
import './styles/project-flow.css'
import './styles/knowledge.css'
import './styles/moment.css'
import { CloudGate } from './features/cloud/CloudGate'
import App from './app/App'
createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <CloudGate>
      <StorageGate>
        <App />
      </StorageGate>
    </CloudGate>
  </React.StrictMode>,
)
