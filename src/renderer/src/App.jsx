import { useState, useEffect, useCallback } from 'react'
import {
  DndContext,
  DragOverlay,
  closestCenter,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import {
  SortableContext,
  useSortable,
  arrayMove,
  rectSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { projectsApi, settingsApi, appApi, updateApi, envEvents } from './api'
import { toUserMessage } from './utils/toUserMessage'
import './App.css'

/**
 * @param {import('../../shared/types').ProjectView[]} prev
 * @param {string} projectId
 * @param {Partial<import('../../shared/types').ProjectView>} fields
 */
function mergeProjectFields(prev, projectId, fields) {
  return prev.map(p => (p.id === projectId ? { ...p, ...fields } : p))
}

/** @param {import('../../shared/types').ProjectView} d */
function pickEnvFields(d) {
  return {
    appName: d.appName,
    appEnv: d.appEnv,
    envFiles: d.envFiles,
    activeEnvFile: d.activeEnvFile,
  }
}

function RefreshCwIcon({ size = 16 }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width={size} height={size}>
      <polyline points="23 4 23 10 17 10" />
      <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
    </svg>
  )
}

function PlusIcon({ size = 18 }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width={size} height={size}>
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </svg>
  )
}

function UpdateIcon({ size = 18 }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width={size} height={size}>
      <circle cx="12" cy="12" r="10" />
      <path d="M16 12l-4-4-4 4" />
      <path d="M12 16V8" />
    </svg>
  )
}

function SettingsIcon({ size = 18 }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width={size} height={size}>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  )
}

function InfoIcon({ size = 18 }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width={size} height={size}>
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="16" x2="12" y2="12" />
      <line x1="12" y1="8" x2="12.01" y2="8" />
    </svg>
  )
}

// Clipboard helper shared by the card path button and App Info Copy buttons.
/** @param {string} text */
async function copyText(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch (e) {
    // Fall through to the fallback below
  }
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.position = 'fixed'
    ta.style.top = '-9999px'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.focus()
    ta.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(ta)
    return ok
  } catch (e) {
    return false
  }
}

/**
 * @param {{
 *   project: import('../../shared/types').ProjectView,
 *   onRequestDelete: (id: string, name: string) => void,
 *   onSwitch: (id: string, file: string) => void,
 *   switching: Record<string, string | null>,
 *   refreshing?: boolean,
 *   onRefresh?: (id: string) => void,
 *   dragHandleProps?: Record<string, unknown>,
 *   innerRef?: any,
 *   style?: any,
 *   isOverlay?: boolean
 * }} props
 */
function ProjectCardView({
  project,
  onRequestDelete,
  onSwitch,
  switching,
  refreshing = false,
  onRefresh = () => {},
  dragHandleProps = {},
  innerRef,
  style,
  isOverlay = false,
}) {
  const [copied, setCopied] = useState(false)

  return (
    <div
      ref={innerRef}
      style={style}
      className={`project-card${isOverlay ? ' dragging' : ''}`}
    >
      <div className="project-header">
        <div className="project-info">
          <h3 className="project-name">{project.name}</h3>
        </div>
        <div className="project-actions">
          <button
            className="btn-drag"
            {...dragHandleProps}
            title="Drag to reorder"
          >
            ⠿
          </button>
          <button
            type="button"
            className={`card-refresh${refreshing ? ' spinning' : ''}`}
            onClick={() => onRefresh(project.id)}
            disabled={refreshing}
            title="Refresh project"
          >
            <RefreshCwIcon size={14} />
          </button>
          <button
            type="button"
            className="project-dir-btn"
            title={`${project.dir} (click to copy)`}
            onClick={async () => {
              const ok = await copyText(project.dir)
              if (ok) {
                setCopied(true)
                setTimeout(() => setCopied(false), 1200)
              }
            }}
          >
            {copied ? 'Copied' : 'Path'}
          </button>
          <button
            className="btn-delete"
            onClick={() => onRequestDelete(project.id, project.name)}
            title="Remove project"
          >
            Remove
          </button>
        </div>
      </div>

      <div className="env-current">
        <span className="env-label">Current</span>
        <span className="env-pair">
          <span className="env-k">APP_NAME</span>
          <span className="env-value env-badge">{project.appName || <em>Not set</em>}</span>
        </span>
        <span className="env-pair">
          <span className="env-k">APP_ENV</span>
          <span className="env-value env-badge">
            {project.appEnv || <em>Not set</em>}
          </span>
        </span>
      </div>

      {project.envFiles.length > 0 && (
        <div className="env-files">
          <div className="env-file-list">
            {project.envFiles.map(file => {
              const isSwitching = switching[project.id] === file
              // activeEnvFile is computed on the server by comparing .env md5 with each .env.xxx
              const isActive = project.activeEnvFile === file
              return (
                <div key={file} className={`env-file-item${isActive ? ' active' : ''}`}>
                  <span className="env-file-name">{file}</span>
                  <div className="env-file-actions">
                    {isActive && (
                      <span className="env-file-active-tag" title="Current .env matches this file (identical md5)">Active</span>
                    )}
                    <button
                      className={`btn-switch ${isSwitching ? 'switching' : ''}`}
                      onClick={() => onSwitch(project.id, file)}
                      disabled={!!switching[project.id]}
                      title={isActive ? 'Re-apply this config (overwrite current .env)' : 'Switch to this environment'}
                    >
                      {isSwitching ? (
                        <span className="switch-dots">…</span>
                      ) : (
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" width="16" height="16">
                          <line x1="5" y1="12" x2="19" y2="12" />
                          <polyline points="12 5 19 12 12 19" />
                        </svg>
                      )}
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {project.envFiles.length === 0 && (
        <div className="env-files-empty">
          No .env.xxx config files
        </div>
      )}
    </div>
  )
}

/**
 * @param {{
 *   project: import('../../shared/types').ProjectView,
 *   onRequestDelete: (id: string, name: string) => void,
 *   onSwitch: (id: string, file: string) => void,
 *   switching: Record<string, string | null>,
 *   refreshing?: boolean,
 *   onRefresh?: (id: string) => void
 * }} props
 */
function SortableProjectCard({ project, onRequestDelete, onSwitch, switching, refreshing, onRefresh }) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: project.id })

  // Keep the dragged item in place (dimmed) and render the preview in DragOverlay to avoid horizontal overflow.
  const style = {
    transform: isDragging ? undefined : CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
    zIndex: isDragging ? 10 : 1,
  }

  return (
    <ProjectCardView
      project={project}
      onRequestDelete={onRequestDelete}
      onSwitch={onSwitch}
      switching={switching}
      refreshing={refreshing}
      onRefresh={onRefresh}
      dragHandleProps={{ ...attributes, ...listeners }}
      innerRef={setNodeRef}
      style={style}
    />
  )
}

function App() {
  const [projects, setProjects] = useState(/** @type {import('../../shared/types').ProjectView[]} */ ([]))
  const [loading, setLoading] = useState(true)
  const [showAddDialog, setShowAddDialog] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState(/** @type {{ id: string, name: string } | null} */ (null))
  const [newDir, setNewDir] = useState('')
  const [error, setError] = useState('')
  const [switching, setSwitching] = useState(/** @type {Record<string, string | null>} */ ({}))

  const [globalRefreshing, setGlobalRefreshing] = useState(false)
  const [cardRefreshing, setCardRefreshing] = useState(/** @type {Record<string, boolean>} */ ({}))
  const [wslChecking, setWslChecking] = useState(/** @type {Record<string, boolean>} */ ({}))

  const [settingsInput, setSettingsInput] = useState('10000')
  const [showSettingsModal, setShowSettingsModal] = useState(false)
  const [settingsSaving, setSettingsSaving] = useState(false)
  const [settingsError, setSettingsError] = useState('')

  const [appVersion, setAppVersion] = useState('')
  const [appInfo, setAppInfo] = useState(/** @type {import('../../shared/types').AppInfo | null} */ (null))
  const [showInfoModal, setShowInfoModal] = useState(false)
  const [showUpdateModal, setShowUpdateModal] = useState(false)
  // updateState: idle | checking | available | not-available | downloading | downloaded | error
  const [updateState, setUpdateState] = useState('idle')
  const [updateInfo, setUpdateInfo] = useState({ version: '', releaseNotes: '' })
  const [updateProgress, setUpdateProgress] = useState(0)
  const [updateError, setUpdateError] = useState('')

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 5 },
    })
  )

  const [activeId, setActiveId] = useState(/** @type {string | null} */ (null))
  const activeProject = activeId ? projects.find(p => p.id === activeId) : null

  const loadProjects = useCallback(async () => {
    try {
      const data = await projectsApi.list()
      setProjects(data)
    } catch (e) {
      console.error('Failed to load projects:', e)
    } finally {
      setLoading(false)
    }
  }, [])

  const applyProjectUpdate = useCallback(
    /** @type {(projectId: string, fields: Partial<import('../../shared/types').ProjectView>) => void} */ (
      (projectId, fields) => {
        setProjects(prev => mergeProjectFields(prev, projectId, fields))
      }
    ),
    []
  )

  const refreshAll = useCallback(async () => {
    setGlobalRefreshing(true)
    try {
      await loadProjects()
    } finally {
      setGlobalRefreshing(false)
    }
  }, [loadProjects])

  const refreshCard = useCallback(
    /** @type {(projectId: string) => Promise<void>} */ (
      async (projectId) => {
        setCardRefreshing(prev => ({ ...prev, [projectId]: true }))
        try {
          const data = await projectsApi.get(projectId)
          applyProjectUpdate(projectId, pickEnvFields(data))
        } catch (e) {
          console.error('Failed to refresh project:', projectId, e)
        } finally {
          setCardRefreshing(prev => ({ ...prev, [projectId]: false }))
        }
      }
    ),
    [applyProjectUpdate]
  )

  useEffect(() => {
    settingsApi.get()
      .then(d => {
        if (d && typeof d.wslPollInterval === 'number') {
          setSettingsInput(String(d.wslPollInterval))
        }
      })
      .catch(() => {})
  }, [])

  const saveSettings = async () => {
    setSettingsError('')
    const val = Number(settingsInput)
    if (!Number.isInteger(val) || val < 500 || val > 60000) {
      setSettingsError('Interval must be an integer between 500 and 60000 ms.')
      return
    }
    setSettingsSaving(true)
    try {
      await settingsApi.set(val)
      setShowSettingsModal(false)
      // Saving interval rebuilds WSL pollers; clear checking state so no card gets stuck spinning.
      setWslChecking({})
    } catch (e) {
      setSettingsError(toUserMessage(e))
    } finally {
      setSettingsSaving(false)
    }
  }

  useEffect(() => {
    loadProjects()
  }, [loadProjects])

  useEffect(() => {
    const offs = [
      envEvents.onChanged(({ projectId }) => {
        // Main process sends projectId only; fetch this card's latest fields.
        projectsApi.get(projectId)
          .then(data => applyProjectUpdate(projectId, pickEnvFields(data)))
          .catch(() => {})
      }),
      envEvents.onChecking(({ projectId }) => {
        setWslChecking(prev => ({ ...prev, [projectId]: true }))
      }),
      envEvents.onChecked(({ projectId }) => {
        setWslChecking(prev => ({ ...prev, [projectId]: false }))
      })
    ]
    return () => offs.forEach(off => off())
  }, [applyProjectUpdate])

  useEffect(() => {
    appApi.getInfo()
      .then(info => {
        if (info && info.version) setAppVersion(info.version)
        if (info) setAppInfo(info)
      })
      .catch(() => {})

    const unsub = updateApi.onEvent((data) => {
      switch (data.type) {
        case 'checking':
          setUpdateState('checking')
          setUpdateError('')
          break
        case 'available':
          setUpdateState('available')
          setUpdateInfo(prev => ({
            ...prev,
            version: data.version,
            releaseNotes: data.releaseNotes || ''
          }))
          break
        case 'not-available':
          setUpdateState('not-available')
          break
        case 'downloading':
          setUpdateState('downloading')
          setUpdateProgress(Math.min(data.progress || 0, 99))
          break
        case 'downloaded':
          setUpdateState('downloaded')
          setUpdateProgress(100)
          if (data.version) setUpdateInfo(prev => ({ ...prev, version: data.version || prev.version }))
          break
        case 'error':
          setUpdateState('error')
          setUpdateError(data.message || 'Unknown error')
          break
        default:
          break
      }
    })

    return () => { if (unsub) unsub() }
  }, [])

  const handleCheckUpdates = () => {
    setShowUpdateModal(true)
    setUpdateError('')
    if (updateState !== 'downloaded') setUpdateState('checking')
    updateApi.check().catch((e) => {
      setUpdateState('error')
      setUpdateError(toUserMessage(e))
    })
  }

  const handleDownloadUpdate = () => {
    if (updateState === 'downloading') return
    setUpdateProgress(0)
    setUpdateState('downloading')
    updateApi.download()
  }

  const handleStartUpdate = () => {
    updateApi.start().catch(() => {
      setUpdateError('Restart failed. Please close and reopen the app manually.')
      setUpdateState('error')
    })
  }

  const addProject = async () => {
    setError('')
    if (!newDir.trim()) {
      setError('Please enter a project directory path')
      return
    }
    try {
      const data = await projectsApi.create(newDir.trim())
      setProjects(prev => [...prev, data])
      setShowAddDialog(false)
      setNewDir('')
    } catch (e) {
      setError(toUserMessage(e))
    }
  }

  const handleBrowse = async () => {
    try {
      const dir = await appApi.selectFolder()
      if (dir) setNewDir(dir)
    } catch (e) {
      console.error('Folder selection failed:', e)
    }
  }

  /** @param {string} id */
  const deleteProject = async (id) => {
    try {
      await projectsApi.remove(id)
      setProjects(prev => prev.filter(p => p.id !== id))
    } catch (e) {
      alert('Remove failed: ' + toUserMessage(e))
    }
  }

  const confirmDelete = async () => {
    if (!deleteTarget) return
    await deleteProject(deleteTarget.id)
    setDeleteTarget(null)
  }

  /**
   * @param {string} projectId
   * @param {string} envFileName
   */
  const switchEnv = async (projectId, envFileName) => {
    setSwitching(prev => ({ ...prev, [projectId]: envFileName }))
    try {
      const data = await projectsApi.switch(projectId, envFileName)
      applyProjectUpdate(projectId, pickEnvFields(data))
    } catch (e) {
      alert('Switch failed: ' + toUserMessage(e))
    } finally {
      setSwitching(prev => ({ ...prev, [projectId]: null }))
    }
  }

  /** @param {import('@dnd-kit/core').DragStartEvent} event */
  const handleDragStart = (event) => {
    setActiveId(String(event.active.id))
  }

  /** @param {import('@dnd-kit/core').DragEndEvent} event */
  const handleDragEnd = (event) => {
    const { active, over } = event
    setActiveId(null)
    if (!over || active.id === over.id) return

    setProjects(prev => {
      const oldIndex = prev.findIndex(p => p.id === active.id)
      const newIndex = prev.findIndex(p => p.id === over.id)
      if (oldIndex < 0 || newIndex < 0) return prev
      const newOrder = arrayMove(prev, oldIndex, newIndex)

      const ids = newOrder.map(p => p.id)
      projectsApi.reorder(ids).catch(e => console.error('Failed to save order:', e))

      return newOrder
    })
  }

  if (loading) {
    return <div className="loading">Loading...</div>
  }

  return (
    <div className="app">
      <header className="app-header">
        <div className="app-header-right">
          <button className="btn-icon" onClick={() => setShowAddDialog(true)} title="Add project">
            <PlusIcon />
          </button>
          <button className="btn-icon" onClick={() => refreshAll()} title="Refresh projects">
            <RefreshCwIcon size={18} />
          </button>
          <button className="btn-icon" onClick={handleCheckUpdates} title={updateState === 'downloaded' ? 'Update available, click to view' : 'Check for updates'} disabled={updateState === 'checking'}>
            <UpdateIcon />
            {updateState === 'downloaded' && <span className="update-badge">!</span>}
          </button>
          <button className="btn-icon" onClick={() => setShowSettingsModal(true)} title="Settings">
            <SettingsIcon />
          </button>
          <button className="btn-icon" onClick={() => setShowInfoModal(true)} title="App info">
            <InfoIcon />
          </button>
        </div>
      </header>

      {showAddDialog && (
        <div className="dialog-overlay">
          <div className="dialog" onClick={e => e.stopPropagation()}>
            <h2>Add Project</h2>
            <div className="form-group">
              <label>Project root directory</label>
              <div className="path-input-row">
                <input
                  type="text"
                  value={newDir}
                  onChange={e => setNewDir(e.target.value)}
                  placeholder="e.g. D:\projects\my-app"
                  onKeyDown={e => e.key === 'Enter' && addProject()}
                  autoFocus
                />
                <button type="button" className="btn-browse" onClick={handleBrowse}>Browse…</button>
              </div>
            </div>
            {error && <div className="error-msg">{error}</div>}
            <div className="dialog-actions">
              <button className="btn-cancel" onClick={() => setShowAddDialog(false)}>Cancel</button>
              <button className="btn-confirm" onClick={addProject}>Add</button>
            </div>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div className="dialog-overlay">
          <div className="dialog" onClick={e => e.stopPropagation()}>
            <h2>Remove Project</h2>
            <p className="confirm-text">
              Remove project <strong>{deleteTarget.name}</strong> from the list?<br />
              This only removes its saved mapping. <strong>Files on disk will not be deleted.</strong>
            </p>
            <div className="dialog-actions">
              <button className="btn-cancel" onClick={() => setDeleteTarget(null)}>Cancel</button>
              <button className="btn-danger" onClick={confirmDelete}>Remove</button>
            </div>
          </div>
        </div>
      )}

      <div className="project-list">
        {projects.length === 0 ? (
          <div className="empty-state">
            <p>No projects yet. Click the &quot;+&quot; button above to add one.</p>
          </div>
        ) : (
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
          >
            <SortableContext
              items={projects.map(p => p.id)}
              strategy={rectSortingStrategy}
            >
              {projects.map(project => {
                const refreshing = globalRefreshing || !!cardRefreshing[project.id] || !!wslChecking[project.id]
                return (
                  <SortableProjectCard
                    key={project.id}
                    project={project}
                    onRequestDelete={(id, name) => setDeleteTarget({ id, name })}
                    onSwitch={switchEnv}
                    switching={switching}
                    refreshing={refreshing}
                    onRefresh={refreshCard}
                  />
                )
              })}
            </SortableContext>

            <DragOverlay>
              {activeProject ? (
                <ProjectCardView
                  project={activeProject}
                  onRequestDelete={() => {}}
                  onSwitch={switchEnv}
                  switching={switching}
                  refreshing={false}
                  onRefresh={() => {}}
                  isOverlay
                />
              ) : null}
            </DragOverlay>
          </DndContext>
        )}
      </div>

      {showUpdateModal && (
        <div className="dialog-overlay">
          <div className="dialog update-dialog" onClick={e => e.stopPropagation()}>
            <h2>Check for Updates</h2>
            <div className="update-body">
              {updateState === 'idle' && <p>Click the button below to check for the latest version.</p>}
              {updateState === 'checking' && <p>Checking for updates…</p>}
              {updateState === 'not-available' && <p>Already up to date (v{appVersion}).</p>}
              {updateState === 'available' && (
                <div>
                  <p>New version <strong>v{updateInfo.version}</strong> found.</p>
                  {updateInfo.releaseNotes && (
                    <div
                      className="update-notes"
                      dangerouslySetInnerHTML={{ __html: updateInfo.releaseNotes }}
                    />
                  )}
                  <p className="update-hint">Download and install this update?</p>
                </div>
              )}
              {updateState === 'downloading' && (
                <div>
                  <p>Downloading update: {updateProgress}%</p>
                  <div className="update-progress-bar">
                    <div className="update-progress-fill" style={{ width: `${updateProgress}%` }} />
                  </div>
                </div>
              )}
              {updateState === 'downloaded' && (
                <div>
                  <p>Update downloaded (v{updateInfo.version}).</p>
                  <p className="update-hint">Restart the app to apply the update.</p>
                </div>
              )}
              {updateState === 'error' && (
                <div>
                  <p className="update-error-text">Update error:</p>
                  <div className="update-notes">{updateError}</div>
                </div>
              )}
            </div>
            <div className="dialog-actions">
              {updateState === 'downloaded' ? (
                <>
                  <button className="btn-cancel" onClick={() => setShowUpdateModal(false)}>Later</button>
                  <button className="btn-confirm" onClick={handleStartUpdate}>Restart &amp; Update</button>
                </>
              ) : updateState === 'available' ? (
                <>
                  <button className="btn-cancel" onClick={() => setShowUpdateModal(false)}>Later</button>
                  <button className="btn-confirm" onClick={handleDownloadUpdate}>Download &amp; Update</button>
                </>
              ) : (
                <button className="btn-cancel" onClick={() => setShowUpdateModal(false)}>Close</button>
              )}
            </div>
          </div>
        </div>
      )}

      {showInfoModal && (
        <div className="dialog-overlay">
          <div className="dialog info-dialog" onClick={e => e.stopPropagation()}>
            <h2>App Info</h2>
            <div className="info-body">
              <div className="info-row">
                <label>Version</label>
                <div className="info-value">v{appInfo?.version || appVersion}</div>
              </div>
              {appInfo?.repoUrl && (
                <div className="info-row">
                  <label>Source</label>
                  <div className="info-value">
                    <a className="info-link" href="#" onClick={(e) => { e.preventDefault(); if (appInfo.repoUrl) appApi.openExternal(appInfo.repoUrl) }}>GitHub</a>
                  </div>
                </div>
              )}
              <div className="info-row">
                <label>Mode</label>
                <div className="info-value">{appInfo?.isDev ? 'Development' : 'Production'}</div>
              </div>
              {appInfo?.dataFilePath && (
                <div className="info-row">
                  <label>Data File</label>
                  <div className="info-path">
                    <span className="info-path-text">{appInfo.dataFilePath}</span>
                    <button className="btn-copy" onClick={() => copyText(appInfo.dataFilePath)}>Copy</button>
                  </div>
                </div>
              )}
              {appInfo?.logFilePath && (
                <div className="info-row">
                  <label>Log File</label>
                  <div className="info-path">
                    <span className="info-path-text">{appInfo.logFilePath}</span>
                    <button className="btn-copy" onClick={() => copyText(appInfo.logFilePath)}>Copy</button>
                  </div>
                </div>
              )}
            </div>
            <div className="dialog-actions">
              <button className="btn-cancel" onClick={() => setShowInfoModal(false)}>Close</button>
            </div>
          </div>
        </div>
      )}

      {showSettingsModal && (
        <div className="dialog-overlay">
          <div className="dialog settings-dialog" onClick={e => e.stopPropagation()}>
            <h2>Settings</h2>
            <div className="form-group">
              <label>WSL auto-check interval (ms)</label>
              <input
                type="number"
                min="500"
                max="60000"
                step="100"
                value={settingsInput}
                onChange={e => setSettingsInput(e.target.value)}
                disabled={settingsSaving}
              />
              <p className="settings-hint">How often WSL projects are polled for .env changes. Range 500–60000 ms.</p>
            </div>
            {settingsError && <div className="error-msg">{settingsError}</div>}
            <div className="dialog-actions">
              <button className="btn-cancel" onClick={() => { setShowSettingsModal(false); setSettingsError(''); }} disabled={settingsSaving}>Cancel</button>
              <button className="btn-confirm" onClick={saveSettings} disabled={settingsSaving}>{settingsSaving ? 'Saving…' : 'Save'}</button>
            </div>
          </div>
        </div>
      )}

    </div>
  )
}

export default App
