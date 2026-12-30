import { useState, useEffect, useCallback, useRef } from 'react'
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
import { t, resolveLanguage, isLanguageSetting } from '../../shared/i18n'
import { checkProjectName, MAX_PROJECT_NAME_LENGTH } from '../../shared/projectName'
import { parseExcludeInput, DEFAULT_EXCLUDE_ENV_FILES } from '../../shared/envFilter'
import SideBySideDiff from './SideBySideDiff'
import ConfirmDialog from './ConfirmDialog'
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

function SettingsIcon({ size = 18 }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width={size} height={size}>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  )
}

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
 *   onRequestRename: (id: string, name: string) => void,
 *   onRequestExcludes: (project: import('../../shared/types').ProjectView) => void,
 *   onSwitch: (id: string, file: string) => void,
 *   onViewFile: (projectId: string, fileName: string) => void,
 *   onEditEnv?: (projectId: string) => void,
 *   onNotify: (text: string, ok: boolean) => void,
 *   switching: Record<string, string | null>,
 *   refreshing?: boolean,
 *   onRefresh?: (id: string, name?: string) => void,
 *   dragHandleProps?: Record<string, unknown>,
 *   innerRef?: any,
 *   style?: any,
 *   isOverlay?: boolean,
 *   lang: import('../../shared/i18n').AppLanguage
 * }} props
 */
function ProjectCardView({
  project,
  onRequestDelete,
  onRequestRename,
  onRequestExcludes,
  onSwitch,
  onViewFile,
  onEditEnv = () => {},
  onNotify,
  switching,
  refreshing = false,
  onRefresh = () => {},
  dragHandleProps = {},
  innerRef,
  style,
  isOverlay = false,
  lang,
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
          <h3 className="project-name renameable" onClick={() => onRequestRename(project.id, project.name)} title={t(lang, 'renameTooltip')}>{project.name}</h3>
        </div>
        <div className="project-actions">
          <button
            type="button"
            className="btn-drag"
            {...dragHandleProps}
            title={t(lang, 'dragReorder')}
            aria-label={t(lang, 'dragReorder')}
          >
            <svg viewBox="0 0 24 24" fill="currentColor" width="14" height="14">
              <circle cx="9" cy="6" r="1.7" /><circle cx="15" cy="6" r="1.7" />
              <circle cx="9" cy="12" r="1.7" /><circle cx="15" cy="12" r="1.7" />
              <circle cx="9" cy="18" r="1.7" /><circle cx="15" cy="18" r="1.7" />
            </svg>
          </button>
          <button
            type="button"
            className={`card-refresh${refreshing ? ' spinning' : ''}`}
            onClick={() => onRefresh(project.id, project.name)}
            disabled={refreshing}
            title={t(lang, 'refreshCard')}
            aria-label={t(lang, 'refreshCard')}
          >
            <RefreshCwIcon size={14} />
          </button>
          <button
            type="button"
            className={`project-dir-btn${copied ? ' copied' : ''}`}
            title={t(lang, 'dirCopyTitle', { dir: project.dir })}
            aria-label={t(lang, 'dirCopyTitle', { dir: project.dir })}
            onClick={async () => {
              const ok = await copyText(project.dir)
              if (ok) {
                setCopied(true)
                setTimeout(() => setCopied(false), 1200)
                onNotify(t(lang, 'pathCopiedMsg'), true)
              } else {
                onNotify(t(lang, 'copyFailedMsg'), false)
              }
            }}
          >
            {copied ? (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="14" height="14"><polyline points="20 6 9 17 4 12" /></svg>
            ) : (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" width="14" height="14"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" /></svg>
            )}
          </button>
          <button
            type="button"
            className={`project-exclude-btn${project.excludeEnvFiles && project.excludeEnvFiles.length > 0 ? ' has-custom' : ''}`}
            onClick={() => onRequestExcludes(project)}
            title={t(lang, 'cardExcludeBtnTitle')}
            aria-label={t(lang, 'cardExcludeBtnTitle')}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" width="14" height="14"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" /></svg>
          </button>
          <button
            type="button"
            className="btn-delete"
            onClick={() => onRequestDelete(project.id, project.name)}
            title={t(lang, 'removeProjectTitle')}
            aria-label={t(lang, 'removeProjectTitle')}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" width="14" height="14"><path d="M3 6h18" /><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" /><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /></svg>
          </button>
        </div>
      </div>

      <div className="env-current">
        <div className="env-current-head">
          <span className="env-current-badge" title=".env">
            <span className="env-live-dot" />
            <span className="env-current-filename">.env</span>
          </span>
          <button
            type="button"
            className="btn-view-env edit-env-btn"
            title={t(lang, 'editEnvTitle')}
            aria-label={t(lang, 'editEnvTitle')}
            onClick={() => onEditEnv(project.id)}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="14" height="14"><path d="M12 20h9" /><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>
          </button>
        </div>
        <div className="env-current-values">
          <div className="env-stat env-stat-name">
            <span className="env-stat-cap">APP_NAME</span>
            <span className="env-stat-text">{project.appName || <em>{t(lang, 'notSet')}</em>}</span>
          </div>
          <div className="env-stat">
            <span className="env-stat-cap">APP_ENV</span>
            <span className="env-stat-pill">{project.appEnv || <em>{t(lang, 'notSet')}</em>}</span>
          </div>
        </div>
      </div>

      {project.envFiles.length > 0 && (
        <div className="env-files">
          <div className="env-file-list">
            {project.envFiles.map(file => {
              const isSwitching = switching[project.id] === file
              // activeEnvFile = 当前选用/切换的环境配置（使用中）
              const isInUse = !!project.activeEnvFile && project.activeEnvFile === file
              const rowCls = `env-file-item${isInUse ? ' in-use' : ''}`
              return (
                <div key={file} className={rowCls}>
                  <span className="env-file-name">{file}</span>
                  <div className="env-file-actions">
                    {isInUse && <span className="env-tag in-use-tag" title={t(lang, 'inUseTagTitle')}>{t(lang, 'inUseBadge')}</span>}
                    <button
                      type="button"
                      className="btn-view-env"
                      onClick={() => onViewFile(project.id, file)}
                      title={t(lang, 'viewConfigTitle')}
                      aria-label={`${t(lang, 'viewConfigTitle')}: ${file}`}
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="14" height="14">
                        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                        <circle cx="12" cy="12" r="3" />
                      </svg>
                    </button>
                    <button
                      className={`btn-switch ${isSwitching ? 'switching' : ''}`}
                      onClick={() => onSwitch(project.id, file)}
                      disabled={!!switching[project.id]}
                      title={isInUse ? t(lang, 'reapplyTitle') : t(lang, 'switchTitle')}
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
          {t(lang, 'noEnvFiles')}
        </div>
      )}
    </div>
  )
}

/**
 * @param {{
 *   project: import('../../shared/types').ProjectView,
 *   onRequestDelete: (id: string, name: string) => void,
 *   onRequestRename: (id: string, name: string) => void,
 *   onRequestExcludes: (project: import('../../shared/types').ProjectView) => void,
 *   onSwitch: (id: string, file: string) => void,
 *   onViewFile: (projectId: string, fileName: string) => void,
 *   onEditEnv?: (id: string) => void,
 *   onNotify: (text: string, ok: boolean) => void,
 *   switching: Record<string, string | null>,
 *   refreshing?: boolean,
 *   onRefresh?: (id: string, name?: string) => void,
 *   lang: import('../../shared/i18n').AppLanguage
 * }} props
 */
function SortableProjectCard({ project, onRequestDelete, onRequestRename, onRequestExcludes, onSwitch, onViewFile, onEditEnv, onNotify, switching, refreshing, onRefresh, lang }) {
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
      onRequestRename={onRequestRename}
      onRequestExcludes={onRequestExcludes}
      onSwitch={onSwitch}
      onViewFile={onViewFile}
      onEditEnv={onEditEnv}
      onNotify={onNotify}
      switching={switching}
      refreshing={refreshing}
      onRefresh={onRefresh}
      lang={lang}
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
  const [renameTarget, setRenameTarget] = useState(/** @type {{ id: string, name: string } | null} */ (null))
  const [renameDraft, setRenameDraft] = useState('')
  const [renameError, setRenameError] = useState('')
  const [renameSaving, setRenameSaving] = useState(false)
  const [globalExcludes, setGlobalExcludes] = useState(/** @type {string[]} */ ([...DEFAULT_EXCLUDE_ENV_FILES]))
  const [draftExcludes, setDraftExcludes] = useState(DEFAULT_EXCLUDE_ENV_FILES.join('\n'))
  const [excludeTarget, setExcludeTarget] = useState(/** @type {import('../../shared/types').ProjectView | null} */ (null))
  const [excludeDraft, setExcludeDraft] = useState('')
  const [excludeSaving, setExcludeSaving] = useState(false)
  const [excludeError, setExcludeError] = useState('')
  const [newDir, setNewDir] = useState('')
  const [error, setError] = useState('')
  const [switching, setSwitching] = useState(/** @type {Record<string, string | null>} */ ({}))
  const [compareTarget, setCompareTarget] = useState(/** @type {null | { projectId: string, rightFile: string, envFiles: string[] }} */ (null))
  const [editEnvTarget, setEditEnvTarget] = useState(/** @type {string | null} */ (null))

  const [globalRefreshing, setGlobalRefreshing] = useState(false)
  const [cardRefreshing, setCardRefreshing] = useState(/** @type {Record<string, boolean>} */ ({}))
  const [wslChecking, setWslChecking] = useState(/** @type {Record<string, boolean>} */ ({}))

  const [settingsInput, setSettingsInput] = useState('10000')
  const savedIntervalRef = useRef(10000)
  const [showSettingsModal, setShowSettingsModal] = useState(false)
  const [settingsError, setSettingsError] = useState('')
  const [language, setLanguage] = useState(/** @type {import('../../shared/i18n').LanguageSetting} */ ('auto'))
  const [autoCheckUpdates, setAutoCheckUpdates] = useState(true)
  const [theme, setTheme] = useState(/** @type {import('../../shared/types').ThemeSetting} */ ('auto'))
  const [systemDark, setSystemDark] = useState(() => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false)
  const effectiveTheme = theme === 'auto' ? (systemDark ? 'dark' : 'light') : theme
  useEffect(() => {
    document.documentElement.dataset.theme = effectiveTheme
  }, [effectiveTheme])
  useEffect(() => {
    const mql = window.matchMedia?.('(prefers-color-scheme: dark)')
    if (!mql?.addEventListener) return
    const onChange = (/** @type {MediaQueryListEvent} */ e) => setSystemDark(e.matches)
    mql.addEventListener('change', onChange)
    return () => mql.removeEventListener?.('change', onChange)
  }, [])
  const [appLocale, setAppLocale] = useState(typeof navigator !== 'undefined' ? navigator.language || 'en' : 'en')
  const lang = resolveLanguage(language, appLocale)
  /**
   * @param {import('../../shared/i18n').MessageKey} key
   * @param {Record<string, string | number>} [vars]
   */
  const tr = (key, vars) => t(lang, key, vars)

  const [appVersion, setAppVersion] = useState('')
  const [appInfo, setAppInfo] = useState(/** @type {import('../../shared/types').AppInfo | null} */ (null))
  const [winMaximized, setWinMaximized] = useState(false)
  useEffect(() => {
    return appApi.onMaximizeChange?.((m) => setWinMaximized(m))
  }, [])
  const [manualUpdate, setManualUpdate] = useState(false)
  const [downloadedReady, setDownloadedReady] = useState(false)
  // updateState: idle | checking | available | not-available | downloading | downloaded | error
  const [updateState, setUpdateState] = useState('idle')
  const [updateInfo, setUpdateInfo] = useState({ version: '', releaseNotes: '' })
  const [updateProgress, setUpdateProgress] = useState(0)
  const [updateError, setUpdateError] = useState('')
  const [refreshToast, setRefreshToast] = useState(/** @type {null | { id: number, text: string, ok: boolean }} */ (null))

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
      return true
    } catch (e) {
      console.error('Failed to load projects:', e)
      return false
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
      const [ok] = await Promise.all([loadProjects(), new Promise(r => setTimeout(r, 450))])
      setRefreshToast({ id: Date.now(), text: t(lang, ok ? 'refreshDoneToast' : 'refreshFailToast'), ok })
    } finally {
      setGlobalRefreshing(false)
    }
  }, [loadProjects, lang])

  useEffect(() => {
    if (!refreshToast) return
    const timer = setTimeout(() => setRefreshToast(null), 2200)
    return () => clearTimeout(timer)
  }, [refreshToast])

  const refreshCard = useCallback(
    /** @type {(projectId: string, projectName?: string) => Promise<void>} */ (
      async (projectId, projectName) => {
        setCardRefreshing(prev => ({ ...prev, [projectId]: true }))
        try {
          const [data] = await Promise.all([projectsApi.get(projectId), new Promise(r => setTimeout(r, 450))])
          applyProjectUpdate(projectId, pickEnvFields(data))
          setRefreshToast({ id: Date.now(), ok: true, text: t(lang, 'cardRefreshDone', { name: data?.name || projectName || '' }) })
        } catch (e) {
          setRefreshToast({ id: Date.now(), ok: false, text: t(lang, 'cardRefreshFail', { name: projectName || projectId }) })
        } finally {
          setCardRefreshing(prev => ({ ...prev, [projectId]: false }))
        }
      }
    ),
    [applyProjectUpdate, lang]
  )

  useEffect(() => {
    Promise.all([settingsApi.get().catch(() => null), appApi.getInfo().catch(() => null)])
      .then(([d, info]) => {
        if (d) {
          if (typeof d.wslPollInterval === 'number') { savedIntervalRef.current = d.wslPollInterval; setSettingsInput(String(d.wslPollInterval)) }
          if (isLanguageSetting(d.language)) setLanguage(d.language)
          if (typeof d.autoCheckUpdates === 'boolean') setAutoCheckUpdates(d.autoCheckUpdates)
          if (d.theme === 'auto' || d.theme === 'light' || d.theme === 'dark') setTheme(d.theme)
          if (Array.isArray(d.excludeEnvFiles)) setGlobalExcludes(d.excludeEnvFiles)
        }
        if (info) {
          if (info.version) setAppVersion(info.version)
          setAppInfo(info)
          if (info.locale) setAppLocale(info.locale)
        }
        // 启动时静默后台检查更新：不自动弹窗，有新版本时在设置按钮上显示提醒角标
        if (d && d.autoCheckUpdates !== false && (!info || (!info.isDev && !info.isFlatpak))) {
          setManualUpdate(false)
          updateApi.check().catch(() => {})
        }
      })
  }, [])

  const persistSettings = async (/** @type {Parameters<typeof settingsApi.set>[0]} */ patch, /** @type {(() => void) | undefined} */ onSaved = undefined) => {
    setSettingsError('')
    try {
      await settingsApi.set(patch)
      onSaved?.()
    } catch (e) {
      setSettingsError(toUserMessage(e))
    }
  }

  const commitExcludes = () => {
    const next = parseExcludeInput(draftExcludes)
    if (next.join('\n') === globalExcludes.join('\n')) return
    void persistSettings({ excludeEnvFiles: next }, () => {
      setGlobalExcludes(next)
      void loadProjects()
    })
  }

  const commitInterval = () => {
    const val = Number(settingsInput)
    if (!Number.isInteger(val) || val < 500 || val > 60000) {
      setSettingsError(tr('intervalInvalid'))
      return
    }
    if (val === savedIntervalRef.current) return
    void persistSettings({ wslPollInterval: val }, () => {
      savedIntervalRef.current = val
      setSettingsInput(String(val))
      setWslChecking({})
    })
  }

  const closeSettingsModal = () => {
    commitExcludes()
    commitInterval()
    setSettingsInput(String(savedIntervalRef.current))
    setShowSettingsModal(false)
    setSettingsError('')
  }

  // 弹窗支持 Esc 快捷键关闭（对比弹窗在 SideBySideDiff 内处理未保存确认）
  useEffect(() => {
    const onKeyDown = (/** @type {KeyboardEvent} */ e) => {
      if (e.key !== 'Escape') return
      if (excludeTarget) { if (!excludeSaving) setExcludeTarget(null); return }
      if (renameTarget) { if (!renameSaving) setRenameTarget(null); return }
      if (deleteTarget) { setDeleteTarget(null); return }
      if (showAddDialog) { setShowAddDialog(false); return }
      if (showSettingsModal) closeSettingsModal()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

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
        case 'installing':
          setUpdateState('installing')
          break
        case 'downloading':
          setUpdateState('downloading')
          setUpdateProgress(Math.min(data.progress || 0, 99))
          break
        case 'downloaded':
          setDownloadedReady(true)
          setUpdateState('downloaded')
          setUpdateProgress(100)
          if (data.version) setUpdateInfo(prev => ({ ...prev, version: data.version || prev.version }))
          break
        case 'error':
          setUpdateState('error')
          setUpdateError(data.message)
          break
        default:
          break
      }
    })

    return () => { if (unsub) unsub() }
  }, [])

  const openSettings = () => {
    setDraftExcludes(globalExcludes.join('\n'))
    setSettingsInput(String(savedIntervalRef.current))
    setSettingsError('')
    setShowSettingsModal(true)
  }

  const handleCheckUpdates = () => {
    setManualUpdate(true)
    setUpdateError('')
    if (updateState !== 'downloaded') setUpdateState('checking')
    updateApi.check().catch((e) => {
      setUpdateState('error')
      setUpdateError(toUserMessage(e))
    })
  }

  const handleDownloadUpdate = () => {
    if (updateState === 'downloading') return
    setDownloadedReady(false)
    setUpdateProgress(0)
    setUpdateState('downloading')
    updateApi.download()
  }

  const handleStartUpdate = () => {
    updateApi.start().catch(() => {
      setUpdateError(tr('restartFailedMsg'))
      setUpdateState('error')
    })
  }

  const addProject = async () => {
    setError('')
    if (!newDir.trim()) {
      setError(tr('dirRequiredMsg'))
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

  /**
   * @param {string} id
   * @param {string} [name]
   */
  const deleteProject = async (id, name) => {
    try {
      await projectsApi.remove(id)
      setProjects(prev => prev.filter(p => p.id !== id))
      setRefreshToast({ id: Date.now(), ok: true, text: t(lang, 'removeDoneMsg', { name: name || '' }) })
      return true
    } catch (e) {
      setRefreshToast({ id: Date.now(), ok: false, text: tr('removeFailedPrefix') + ': ' + toUserMessage(e) })
      return false
    }
  }

  const confirmDelete = async () => {
    if (!deleteTarget) return
    if (await deleteProject(deleteTarget.id, deleteTarget.name)) setDeleteTarget(null)
  }

  /**
   * @param {string} text
   * @param {boolean} ok
   */
  const showToast = (text, ok) => {
    setRefreshToast({ id: Date.now(), text, ok })
  }

  /**
   * @param {string} id
   * @param {string} name
   */
  const openRenameDialog = (id, name) => {
    setRenameTarget({ id, name })
    setRenameDraft(name)
    setRenameError('')
  }

  const submitRename = async () => {
    if (!renameTarget || renameSaving) return
    const check = checkProjectName(renameDraft, projects, renameTarget.id)
    if (!check.ok) {
      setRenameError(t(lang, check.key))
      return
    }
    if (check.value === renameTarget.name) {
      setRenameTarget(null)
      return
    }
    setRenameSaving(true)
    setRenameError('')
    try {
      const updated = await projectsApi.rename(renameTarget.id, check.value)
      applyProjectUpdate(renameTarget.id, { name: updated.name })
      setRenameTarget(null)
      showToast(t(lang, 'renameDoneMsg', { name: updated.name }), true)
    } catch (e) {
      setRenameError(toUserMessage(e))
    } finally {
      setRenameSaving(false)
    }
  }

  /** @param {import('../../shared/types').ProjectView} project */
  const openExcludeDialog = (project) => {
    setExcludeTarget(project)
    setExcludeDraft(Array.isArray(project.excludeEnvFiles) ? project.excludeEnvFiles.join(', ') : '')
    setExcludeError('')
  }

  const submitExcludeDialog = async () => {
    if (!excludeTarget || excludeSaving) return
    const list = parseExcludeInput(excludeDraft)
    setExcludeSaving(true)
    setExcludeError('')
    try {
      const updated = await projectsApi.setExcludes(excludeTarget.id, list)
      setProjects(prev => prev.map(p => p.id === updated.id ? updated : p))
      setExcludeTarget(null)
      showToast(t(lang, 'excludeSavedMsg'), true)
    } catch (e) {
      setExcludeError(toUserMessage(e))
    } finally {
      setExcludeSaving(false)
    }
  }

  /** @param {string} path */
  const copyInfoPath = async (path) => {
    if (await copyText(path)) showToast(t(lang, 'pathCopiedMsg'), true)
    else showToast(t(lang, 'copyFailedMsg'), false)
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
      showToast(t(lang, 'switchFailed') + ': ' + toUserMessage(e), false)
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

  const openCompare = (/** @type {string} */ projectId, /** @type {string} */ rightFile, /** @type {string[]} */ envFiles) => {
    setCompareTarget({ projectId, rightFile, envFiles })
  }

  const isMac = appInfo?.platform ? appInfo.platform === 'darwin' : (typeof navigator !== 'undefined' && /Macintosh/.test(navigator.userAgent))

  if (loading) {
    return <div className="loading">{tr('loading')}</div>
  }

  return (
    <div className={`app custom-titlebar${isMac ? ' is-mac' : ''}`}>
      <header className="app-header">
        <div className="app-header-brand">
          <img src="./logo.svg" className="brand-icon" alt="" />
          <span className="brand-name">EnvSwitch</span>
        </div>
        <div className="app-header-right">
          <button className="btn-icon" onClick={() => setShowAddDialog(true)} title={tr('addProjectTitle')}>
            <PlusIcon />
          </button>
          <button className="btn-icon" onClick={() => refreshAll()} title={tr('refreshAllTitle')}>
            <RefreshCwIcon size={18} />
          </button>
          <button className="btn-icon" onClick={openSettings} title={updateState === 'available' || updateState === 'downloaded' ? tr('updateAvailableTitle') : tr('settingsTitle')}>
            <SettingsIcon />
            {(updateState === 'available' || updateState === 'downloaded') && <span className="update-badge">!</span>}
          </button>
        </div>
        {!isMac && (
          <div className="window-controls">
            <button type="button" className="win-ctrl-btn" title={tr('winMinimize')} aria-label={tr('winMinimize')} onClick={() => void appApi.windowControl('minimize')}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" width="14" height="14"><line x1="5" y1="12" x2="19" y2="12" /></svg>
            </button>
            <button type="button" className="win-ctrl-btn" title={winMaximized ? tr('winRestore') : tr('winMaximize')} aria-label={winMaximized ? tr('winRestore') : tr('winMaximize')} onClick={() => void appApi.windowControl('toggle-maximize')}>
              {winMaximized ? (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" width="13" height="13"><rect x="8" y="3" width="12" height="12" rx="1.5" /><path d="M16 18H5a1 1 0 0 1-1-1V7" /></svg>
              ) : (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" width="13" height="13"><rect x="5" y="5" width="14" height="14" rx="1.5" /></svg>
              )}
            </button>
            <button type="button" className="win-ctrl-btn win-ctrl-close" title={tr('winClose')} aria-label={tr('winClose')} onClick={() => void appApi.windowControl('close')}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" width="14" height="14"><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
          </div>
        )}
      </header>

      {showAddDialog && (
        <div className="dialog-overlay">
          <div className="dialog" onClick={e => e.stopPropagation()}>
            <h2>{tr('addDialogTitle')}</h2>
            <div className="form-group">
              <label>{tr('projectDirLabel')}</label>
              <div className="path-input-row">
                <input
                  type="text"
                  value={newDir}
                  onChange={e => setNewDir(e.target.value)}
                  placeholder={tr('dirPlaceholder')}
                  onKeyDown={e => e.key === 'Enter' && addProject()}
                  autoFocus
                />
                <button type="button" className="btn-browse" onClick={handleBrowse}>{tr('browseBtn')}</button>
              </div>
            </div>
            {error && <div className="error-msg">{error}</div>}
            <div className="dialog-actions">
              <button className="btn-cancel" onClick={() => setShowAddDialog(false)}>{tr('cancelBtn')}</button>
              <button className="btn-confirm" onClick={addProject}>{tr('addBtn')}</button>
            </div>
          </div>
        </div>
      )}

      {excludeTarget && (
        <div className="dialog-overlay">
          <div className="dialog" onClick={e => e.stopPropagation()}>
            <h2>{tr('cardExcludeTitle')}</h2>
            <p className="settings-hint" style={{ marginBottom: 10 }}>{excludeTarget.name}</p>
            <div className="form-group">
              <label>{tr('cardExcludeLabel')}</label>
              <textarea
                className="exclude-textarea"
                rows={4}
                value={excludeDraft}
                onChange={e => setExcludeDraft(e.target.value)}
                placeholder={'.env.example\n.env.*.local'}
                autoFocus
              />
              <p className="settings-hint">{tr('cardExcludeHint')}</p>
              <p className="settings-hint">{tr('globalExcludeCurrent', { list: globalExcludes.join(', ') || '-' })}</p>
            </div>
            {excludeError && <div className="error-msg">{excludeError}</div>}
            <div className="dialog-actions">
              <button type="button" className="btn-cancel" onClick={() => setExcludeTarget(null)} disabled={excludeSaving}>{tr('cancelBtn')}</button>
              <button type="button" className="btn-confirm" onClick={() => void submitExcludeDialog()} disabled={excludeSaving}>{excludeSaving ? tr('saving') : tr('saveBtn')}</button>
            </div>
          </div>
        </div>
      )}

      {renameTarget && (
        <div className="dialog-overlay">
          <div className="dialog" onClick={e => e.stopPropagation()}>
            <h2>{tr('renameDialogTitle')}</h2>
            <div className="form-group">
              <label>{tr('projectNameLabel')}</label>
              <input
                type="text"
                value={renameDraft}
                maxLength={MAX_PROJECT_NAME_LENGTH}
                onChange={e => { setRenameDraft(e.target.value); setRenameError('') }}
                onKeyDown={e => { if (e.key === 'Enter') void submitRename() }}
                autoFocus
              />
              <p className="settings-hint">{tr('renameHint')} ({Array.from(renameDraft).length} / {MAX_PROJECT_NAME_LENGTH})</p>
            </div>
            {renameError && <div className="error-msg">{renameError}</div>}
            <div className="dialog-actions">
              <button type="button" className="btn-cancel" onClick={() => setRenameTarget(null)} disabled={renameSaving}>{tr('cancelBtn')}</button>
              <button type="button" className="btn-confirm" onClick={() => void submitRename()} disabled={renameSaving}>{renameSaving ? tr('saving') : tr('saveBtn')}</button>
            </div>
          </div>
        </div>
      )}

      {deleteTarget && (
        <ConfirmDialog
          title={tr('removeDialogTitle')}
          message={tr('removeConfirmSimple')}
          detail={`${deleteTarget.name}${projects.find(p => p.id === deleteTarget.id)?.dir ? '\n' + (projects.find(p => p.id === deleteTarget.id)?.dir || '') : ''}`}
          confirmText={tr('removeBtn')}
          cancelText={tr('cancelBtn')}
          danger
          onConfirm={() => void confirmDelete()}
          onCancel={() => setDeleteTarget(null)}
        />
      )}

      <div className="project-list">
        {projects.length === 0 ? (
          <div className="empty-state">
            <p>{tr('emptyProjects')}</p>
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
                    onRequestRename={openRenameDialog}
                    onRequestExcludes={openExcludeDialog}
                    onSwitch={switchEnv}
                    onViewFile={(id, file) => openCompare(id, file, projects.find(p => p.id === id)?.envFiles || [file])}
                    onEditEnv={(id) => setEditEnvTarget(id)}
                    onNotify={showToast}
                    switching={switching}
                    refreshing={refreshing}
                    onRefresh={refreshCard}
                    lang={lang}
                  />
                )
              })}
            </SortableContext>

            <DragOverlay>
              {activeProject ? (
                <ProjectCardView
                  project={activeProject}
                  onRequestDelete={() => {}}
                  onRequestRename={() => {}}
                  onRequestExcludes={() => {}}
                  onSwitch={switchEnv}
                  onViewFile={() => {}}
                  onNotify={() => {}}
                  switching={switching}
                  refreshing={false}
                  onRefresh={() => {}}
                  lang={lang}
                  isOverlay
                />
              ) : null}
            </DragOverlay>
          </DndContext>
        )}
      </div>

      {showSettingsModal && (
        <div className="dialog-overlay">
          <div className="dialog settings-dialog" onClick={e => e.stopPropagation()}>
            <div className="settings-dialog-head">
              <h2>{tr('settingsTitle')}</h2>
              <button type="button" className="dialog-close-btn" onClick={closeSettingsModal} title={tr('closeBtn')} aria-label={tr('closeBtn')}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" width="15" height="15"><path d="M18 6L6 18M6 6l12 12" /></svg>
              </button>
            </div>
            <div className="settings-dialog-body">
            <div className="settings-info-section">
              <div className="settings-section-cap">{tr('appInfoTitle')}</div>
            <div className="info-body">
              <div className="info-row">
                <label>{tr('versionLabel')}</label>
                <div className="info-value">v{appInfo?.version || appVersion}</div>
              </div>
              {appInfo?.repoUrl && (
                <div className="info-row">
                  <label>{tr('sourceLabel')}</label>
                  <div className="info-value">
                    <a className="info-link" href="#" onClick={(e) => { e.preventDefault(); if (appInfo.repoUrl) appApi.openExternal(appInfo.repoUrl) }}>GitHub</a>
                  </div>
                </div>
              )}
              <div className="info-row">
                <label>{tr('modeLabel')}</label>
                <div className="info-value">{appInfo?.isDev ? tr('modeDev') : tr('modeProd')}</div>
              </div>
              {appInfo?.dataFilePath && (
                <div className="info-row">
                  <label>{tr('dataFileLabel')}</label>
                  <div className="info-path">
                    <span className="info-path-text">{appInfo.dataFilePath}</span>
                    <button className="btn-copy" onClick={() => void copyInfoPath(appInfo.dataFilePath)}>{tr('copyBtn')}</button>
                  </div>
                </div>
              )}
              {appInfo?.logFilePath && (
                <div className="info-row">
                  <label>{tr('logFileLabel')}</label>
                  <div className="info-path">
                    <span className="info-path-text">{appInfo.logFilePath}</span>
                    <button className="btn-copy" onClick={() => void copyInfoPath(appInfo.logFilePath)}>{tr('copyBtn')}</button>
                  </div>
                </div>
              )}
            </div>
            </div>
            <div className="form-group">
              <label>{tr('languageLabel')}</label>
              <select
                value={language}
                onChange={e => { if (isLanguageSetting(e.target.value)) { const v = e.target.value; setLanguage(v); void persistSettings({ language: v }) } }}
              >
                <option value="auto">{tr('languageAuto')}</option>
                <option value="zh">中文</option>
                <option value="en">English</option>
              </select>
            </div>
            <div className="form-group">
              <label>{tr('themeLabel')}</label>
              <div className="seg-control seg-full">
                {(/** @type {import('../../shared/types').ThemeSetting[]} */ (['auto', 'light', 'dark'])).map(v => (
                  <button
                    key={v}
                    type="button"
                    className={`seg-btn${theme === v ? ' active' : ''}`}
                    onClick={() => { setTheme(v); void persistSettings({ theme: v }) }}
                  >
                    {v === 'auto' ? tr('themeAuto') : v === 'light' ? tr('themeLight') : tr('themeDark')}
                  </button>
                ))}
              </div>
            </div>
            <div className="form-group">
              <label>{tr('wslIntervalLabel')}</label>
              <input
                type="number"
                min="500"
                max="60000"
                step="100"
                value={settingsInput}
                onChange={e => setSettingsInput(e.target.value)}
                onBlur={commitInterval}
                onKeyDown={e => { if (e.key === 'Enter') commitInterval() }}
              />
              <p className="settings-hint">{tr('wslIntervalHint')}</p>
            </div>
            <div className="form-group">
              <label>{tr('globalExcludeLabel')}</label>
              <textarea
                className="exclude-textarea"
                rows={3}
                value={draftExcludes}
                onChange={e => setDraftExcludes(e.target.value)}
                onBlur={commitExcludes}
                placeholder={'.env.example\n.env.*.local'}
              />
              <p className="settings-hint">{tr('globalExcludeHint')}</p>
            </div>
            <div className="settings-update">
              <div className="settings-update-head">
                <span className="settings-update-title">{tr('softwareUpdateLabel')}</span>
                <span className="settings-update-version">v{appVersion}</span>
              </div>
              {updateState === 'checking' && <p className="update-status-line">{tr('updateChecking')}</p>}
              {updateState === 'not-available' && <p className="update-status-line">{tr('updateUpToDate', { version: appVersion })}</p>}
              {updateState === 'available' && (
                <div className="update-status-line">
                  <p>{tr('updateAvailableMsg', { version: updateInfo.version })}</p>
                  {updateInfo.releaseNotes && (
                    <div className="update-notes" dangerouslySetInnerHTML={{ __html: updateInfo.releaseNotes }} />
                  )}
                </div>
              )}
              {updateState === 'downloading' && (
                <div>
                  <p className="update-status-line">{tr('updateDownloading', { progress: updateProgress })}</p>
                  <div className="update-progress-bar"><div className="update-progress-fill" style={{ width: `${updateProgress}%` }} /></div>
                </div>
              )}
              {updateState === 'downloaded' && <p className="update-status-line">{tr('updateDownloadedMsg', { version: updateInfo.version })}</p>}
              {updateState === 'installing' && (
                <div>
                  <p className="update-status-line">{tr('updateInstallingMsg')}</p>
                  <div className="update-progress-bar"><div className="update-progress-fill indeterminate" /></div>
                </div>
              )}
              {updateState === 'error' && manualUpdate && <div className="error-msg">{updateError}</div>}
              <div className="settings-update-actions">
                {updateState === 'downloaded' || (updateState === 'error' && downloadedReady) ? (
                  <button type="button" className="btn-confirm" onClick={handleStartUpdate}>{tr('restartUpdateBtn')}</button>
                ) : updateState === 'available' ? (
                  <button type="button" className="btn-confirm" onClick={handleDownloadUpdate}>{tr('downloadUpdateBtn')}</button>
                ) : updateState !== 'downloading' && updateState !== 'installing' ? (
                  <button type="button" className="btn-confirm settings-check-btn" onClick={handleCheckUpdates} disabled={updateState === 'checking'}>{tr('checkUpdatesTitle')}</button>
                ) : null}
              </div>
              <div className="settings-update-toggle">
                <label className="toggle-row">
                  <span>{tr('autoCheckUpdatesLabel')}</span>
                  <input
                    type="checkbox"
                    className="switch-toggle"
                    checked={autoCheckUpdates}
                    onChange={e => { setAutoCheckUpdates(e.target.checked); void persistSettings({ autoCheckUpdates: e.target.checked }) }}
                  />
                </label>
              </div>
            </div>
            </div>
            <div className="settings-dialog-footer">
              {settingsError
                ? <div className="error-msg">{settingsError}</div>
                : <p className="settings-hint settings-autosave-hint">{tr('settingsAutoSaveHint')}</p>}
            </div>
          </div>
        </div>
      )}

      {compareTarget && (
        <div className="dialog-overlay">
          <SideBySideDiff
            key={`${compareTarget.projectId}:${compareTarget.rightFile}`}
            projectId={compareTarget.projectId}
            initialRightFile={compareTarget.rightFile}
            envFiles={compareTarget.envFiles}
            lang={lang}
            onClose={() => setCompareTarget(null)}
            onSaved={(pid) => {
              projectsApi.get(pid).then(d => applyProjectUpdate(pid, pickEnvFields(d))).catch(() => {})
            }}
            onToast={(text, ok) => setRefreshToast({ id: Date.now(), text, ok })}
          />
        </div>
      )}

      {editEnvTarget && (
        <div className="dialog-overlay">
          <SideBySideDiff
            key={`edit:${editEnvTarget}`}
            projectId={editEnvTarget}
            initialRightFile=".env"
            envFiles={[]}
            editOnly
            lang={lang}
            onClose={() => setEditEnvTarget(null)}
            onSaved={(pid) => {
              projectsApi.get(pid).then(d => applyProjectUpdate(pid, pickEnvFields(d))).catch(() => {})
            }}
            onToast={(text, ok) => setRefreshToast({ id: Date.now(), text, ok })}
          />
        </div>
      )}

      {refreshToast && (
        <div key={refreshToast.id} className={`app-toast${refreshToast.ok ? ' toast-ok' : ' toast-error'}`} role="status">
          <span className="toast-icon">
            {refreshToast.ok ? (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" width="13" height="13"><polyline points="20 6 9 17 4 12" /></svg>
            ) : (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" width="13" height="13"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
            )}
          </span>
          <span className="toast-text">{refreshToast.text}</span>
          <button type="button" className="toast-close" onClick={() => setRefreshToast(null)} aria-label="Close notification">×</button>
        </div>
      )}
    </div>
  )
}

export default App
