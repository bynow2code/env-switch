import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act, cleanup } from '@testing-library/react'
import { createElement as h } from 'react'

const mocks = vi.hoisted(() => ({
  projectsList: vi.fn(), projectsGet: vi.fn(), projectsCreate: vi.fn(), projectsRemove: vi.fn(),
  projectsReorder: vi.fn(), projectsSwitch: vi.fn(), settingsGet: vi.fn(), settingsSet: vi.fn(),
  appGetInfo: vi.fn(), appSelectFolder: vi.fn(), appOpenExternal: vi.fn(),
  updateCheck: vi.fn(), updateDownload: vi.fn(), updateStart: vi.fn(),
  onEvent: vi.fn(), onChanged: vi.fn(), onChecking: vi.fn(), onChecked: vi.fn(), projectsViewFile: vi.fn(), projectsSaveFile: vi.fn()
}))

function makeProject(id: string, name: string) {
  return {
    id, name, dir: `/repos/${name}`, appName: name.toUpperCase(), appEnv: 'dev',
    envFiles: ['.env.dev', '.env.prod'], activeEnvFile: '.env.dev'
  }
}

function installApi(projects: any[] = []) {
  mocks.projectsList.mockResolvedValue(projects)
  mocks.projectsGet.mockResolvedValue(makeProject('1', 'demo'))
  mocks.projectsCreate.mockImplementation(async () => makeProject('2', 'new'))
  mocks.projectsRemove.mockResolvedValue({ success: true })
  mocks.projectsReorder.mockResolvedValue({ success: true })
  mocks.projectsSwitch.mockImplementation(async () => makeProject('1', 'demo'))
  mocks.projectsSaveFile.mockResolvedValue({ success: true })
  mocks.projectsViewFile.mockResolvedValue({
    fileName: '.env.prod',
    content: 'APP_NAME=demo\nAPP_ENV=prod\nEXTRA=1\n',
    currentContent: 'APP_NAME=demo\nAPP_ENV=dev\n'
  })
  mocks.settingsGet.mockResolvedValue({ wslPollInterval: 10000, language: 'auto', autoCheckUpdates: false, theme: 'auto' })
  mocks.settingsSet.mockResolvedValue({ wslPollInterval: 5000 })
  mocks.appGetInfo.mockResolvedValue({
    version: '1.2.3', isDev: false, repoUrl: 'https://github.com/x',
    dataFilePath: '/data.json', logFilePath: '/log.log'
  })
  mocks.appSelectFolder.mockResolvedValue('/picked')
  mocks.appOpenExternal.mockResolvedValue(undefined)
  mocks.updateCheck.mockResolvedValue(undefined)
  mocks.updateDownload.mockResolvedValue(undefined)
  mocks.updateStart.mockResolvedValue(undefined)
  mocks.onEvent.mockImplementation(() => () => {})
  mocks.onChanged.mockImplementation(() => () => {})
  mocks.onChecking.mockImplementation(() => () => {})
  mocks.onChecked.mockImplementation(() => () => {})
  ;(window as any).api = {
    projects: {
      list: mocks.projectsList, get: mocks.projectsGet, create: mocks.projectsCreate,
      remove: mocks.projectsRemove, reorder: mocks.projectsReorder,
      switch: mocks.projectsSwitch, viewFile: mocks.projectsViewFile, saveFile: mocks.projectsSaveFile
    },
    settings: { get: mocks.settingsGet, set: mocks.settingsSet },
    app: { getInfo: mocks.appGetInfo, selectFolder: mocks.appSelectFolder, openExternal: mocks.appOpenExternal },
    update: { check: mocks.updateCheck, download: mocks.updateDownload, start: mocks.updateStart, onEvent: mocks.onEvent },
    onEnvChanged: mocks.onChanged, onEnvChecking: mocks.onChecking, onEnvChecked: mocks.onChecked
  }
}

let App: any
async function freshApp(projects: any[] = []) {
  installApi(projects)
  vi.resetModules()
  App = (await import('../../src/renderer/src/App')).default
  return App
}

beforeEach(async () => { cleanup(); vi.clearAllMocks(); await freshApp() })
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('App component', () => {
  it('renders loading state', async () => {
    const C = await freshApp()
    mocks.projectsList.mockReturnValue(new Promise(() => {}))
    const { unmount } = render(h(C))
    expect(screen.getByText('Loading...')).toBeTruthy()
    unmount()
  })

  it('renders empty state when no projects', async () => {
    const C = await freshApp([])
    render(h(C))
    await waitFor(() => expect(screen.getByText(/No projects yet/)).toBeTruthy())
  })

  it('renders project cards with env files and active highlight', async () => {
    const C = await freshApp([makeProject('1', 'demo')])
    render(h(C))
    await waitFor(() => expect(screen.getByText('DEMO')).toBeTruthy())
    expect(screen.getByText('.env.dev')).toBeTruthy()
    expect(screen.getByText('Active')).toBeTruthy()
  })

  it('switches environment from a card', async () => {
    const C = await freshApp([makeProject('1', 'demo')])
    render(h(C))
    await waitFor(() => expect(screen.getByText('DEMO')).toBeTruthy())
    fireEvent.click(screen.getAllByTitle('Switch to this environment')[0])
    await waitFor(() => expect(mocks.projectsSwitch).toHaveBeenCalledWith('1', '.env.prod'))
  })

  it('opens PhpStorm-style side-by-side comparator with aligned rows and independent right save', async () => {
    const C = await freshApp([makeProject('1', 'demo')])
    const { container } = render(h(C))
    await waitFor(() => expect(screen.getByText('DEMO')).toBeTruthy())
    fireEvent.click(screen.getByLabelText('View config: .env.prod'))
    await waitFor(() => expect(container.querySelectorAll('.compare-pane').length).toBe(2))

    const panes = container.querySelectorAll('.compare-pane')
    const leftRows = panes[0].querySelectorAll('.cmp-row')
    const rightRows = panes[1].querySelectorAll('.cmp-row')
    expect(leftRows.length).toBe(rightRows.length)
    expect(leftRows.length).toBe(3)
    expect(panes[0].querySelectorAll('.cmp-del').length).toBe(1)
    expect(panes[0].querySelectorAll('.cmp-gap').length).toBe(1)
    expect(panes[1].querySelectorAll('.cmp-add').length).toBe(2)

    const leftSave = screen.getByRole('button', { name: 'Save .env' }) as HTMLButtonElement
    const rightSave = screen.getByRole('button', { name: 'Save .env.prod' }) as HTMLButtonElement
    expect(leftSave.disabled).toBe(true)
    expect(rightSave.disabled).toBe(true)

    const rightInput = Array.from(panes[1].querySelectorAll('input')).find(i => i.value === 'APP_ENV=prod') as HTMLInputElement
    fireEvent.change(rightInput, { target: { value: 'APP_ENV=changed' } })
    expect(rightSave.disabled).toBe(false)
    expect(leftSave.disabled).toBe(true)
    expect(mocks.projectsSaveFile).not.toHaveBeenCalled()

    fireEvent.click(rightSave)
    await waitFor(() => expect(mocks.projectsSaveFile).toHaveBeenCalledTimes(1))
    expect(mocks.projectsSaveFile).toHaveBeenCalledWith('1', '.env.prod', expect.stringContaining('APP_ENV=changed'))
    expect((mocks.projectsSaveFile.mock.calls[0][2] as string).includes('APP_ENV=dev')).toBe(false)
    await waitFor(() => expect(screen.getByText('File saved')).toBeTruthy())
  })

  it('switching right compare file preserves unsaved left edits and guards dirty right with confirm', async () => {
    const C = await freshApp([makeProject('1', 'demo')])
    const { container } = render(h(C))
    await waitFor(() => expect(screen.getByText('DEMO')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'Compare' }))
    await waitFor(() => expect(container.querySelectorAll('.compare-pane').length).toBe(2))

    const leftInput = Array.from(container.querySelectorAll('.compare-pane')[0].querySelectorAll('input')).find(i => i.value === 'APP_ENV=dev') as HTMLInputElement
    fireEvent.change(leftInput, { target: { value: 'APP_ENV=left-unsaved' } })

    // Switch right comparison target via dropdown (right is clean): left draft must survive
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '.env.dev' } })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save .env' })).toBeTruthy())
    await waitFor(() => expect((Array.from(container.querySelectorAll('.compare-pane')[0].querySelectorAll('input')).find(i => i.value === 'APP_ENV=left-unsaved') as HTMLInputElement)).toBeTruthy())

    // Dirty right side must not switch when user declines confirm
    const rightInput = Array.from(container.querySelectorAll('.compare-pane')[1].querySelectorAll('input')).find(i => i.value === 'APP_ENV=prod') as HTMLInputElement
    fireEvent.change(rightInput, { target: { value: 'APP_ENV=right-draft' } })
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false)
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '.env.prod' } })
    expect(confirmSpy).toHaveBeenCalled()
    expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('.env.dev')
    confirmSpy.mockRestore()
  })

  it('left side edits only save current .env and Enter inserts a new line', async () => {
    const C = await freshApp([makeProject('1', 'demo')])
    const { container } = render(h(C))
    await waitFor(() => expect(screen.getByText('DEMO')).toBeTruthy())
    fireEvent.click(screen.getByLabelText('View config: .env.prod'))
    await waitFor(() => expect(container.querySelectorAll('.compare-pane').length).toBe(2))
    const leftPane = container.querySelectorAll('.compare-pane')[0]
    const firstInput = leftPane.querySelector('input') as HTMLInputElement
    fireEvent.keyDown(firstInput, { key: 'Enter' })
    await waitFor(() => expect(leftPane.querySelectorAll('.cmp-input').length).toBe(3))
    const leftSave = screen.getByRole('button', { name: 'Save .env' }) as HTMLButtonElement
    expect(leftSave.disabled).toBe(false)
    fireEvent.click(leftSave)
    await waitFor(() => expect(mocks.projectsSaveFile).toHaveBeenCalledTimes(1))
    expect(mocks.projectsSaveFile.mock.calls[0][1]).toBe('.env')
  })

  it('Compare button on Current bar opens syntax-highlighted comparator and preserves draft on failed save', async () => {
    const C = await freshApp([makeProject('1', 'demo')])
    const { container } = render(h(C))
    await waitFor(() => expect(screen.getByText('DEMO')).toBeTruthy())
    // Only one action button on Current banner (no duplicate pencil)
    expect(screen.queryByLabelText(/Edit current \.env/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Compare' }))
    await waitFor(() => expect(container.querySelectorAll('.compare-pane').length).toBe(2))
    // Syntax highlight layer renders colored key/value tokens
    expect(container.querySelectorAll('.cmp-hl .tok-key').length).toBeGreaterThan(0)
    expect(container.querySelectorAll('.cmp-hl .tok-value').length).toBeGreaterThan(0)
    const leftPane = container.querySelectorAll('.compare-pane')[0]
    const input = Array.from(leftPane.querySelectorAll('input')).find(i => i.value === 'APP_ENV=dev') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'APP_ENV=custom' } })
    mocks.projectsSaveFile.mockRejectedValueOnce(new Error('EACCES denied'))
    fireEvent.click(screen.getByRole('button', { name: 'Save .env' }))
    await waitFor(() => expect(screen.getByText('EACCES denied')).toBeTruthy())
    expect(input.value).toBe('APP_ENV=custom')
  })

  it('opens add dialog, browses folder and creates a project', async () => {
    const C = await freshApp()
    render(h(C))
    await waitFor(() => expect(screen.queryByText('Loading...')).toBeNull())
    fireEvent.click(screen.getByTitle('Add project'))
    expect(screen.getByText('Add Project')).toBeTruthy()
    fireEvent.click(screen.getByText('Browse…'))
    await waitFor(() => expect((screen.getByPlaceholderText('e.g. D:\\projects\\my-app') as HTMLInputElement).value).toBe('/picked'))
    fireEvent.click(screen.getByText('Add'))
    await waitFor(() => expect(mocks.projectsCreate).toHaveBeenCalledWith('/picked'))
  })

  it('shows add error on empty input and on API failure', async () => {
    const C = await freshApp()
    render(h(C))
    await waitFor(() => expect(screen.queryByText('Loading...')).toBeNull())
    fireEvent.click(screen.getByTitle('Add project'))
    fireEvent.click(screen.getByText('Add'))
    expect(screen.getByText('Please enter a project directory path')).toBeTruthy()
    const input = screen.getByPlaceholderText('e.g. D:\\projects\\my-app')
    fireEvent.change(input, { target: { value: '/bad' } })
    mocks.projectsCreate.mockRejectedValue(new Error("Error invoking remote method 'project:create': Directory does not exist"))
    fireEvent.click(screen.getByText('Add'))
    await waitFor(() => expect(screen.getByText('Directory does not exist')).toBeTruthy())
  })

  it('deletes a project after confirmation', async () => {
    const C = await freshApp([makeProject('1', 'demo')])
    render(h(C))
    await waitFor(() => expect(screen.getByText('DEMO')).toBeTruthy())
    fireEvent.click(screen.getByTitle('Remove project'))
    await waitFor(() => expect(screen.getByText(/from the list/)).toBeTruthy())
    const confirmBtn = document.querySelector('.dialog .btn-danger') as HTMLButtonElement
    fireEvent.click(confirmBtn)
    await waitFor(() => expect(mocks.projectsRemove).toHaveBeenCalledWith('1'))
  })

  it('refreshes all and single card', async () => {
    const C = await freshApp([makeProject('1', 'demo')])
    render(h(C))
    await waitFor(() => expect(screen.getByText('DEMO')).toBeTruthy())
    mocks.projectsList.mockClear()
    fireEvent.click(screen.getByTitle('Refresh projects'))
    await waitFor(() => expect(mocks.projectsList).toHaveBeenCalled())
    // Card refresh buttons stay disabled while global refresh is running; wait until re-enabled
    await waitFor(() => expect((screen.getByTitle('Refresh project') as HTMLButtonElement).disabled).toBe(false))
    mocks.projectsGet.mockClear()
    fireEvent.click(screen.getByTitle('Refresh project'))
    await waitFor(() => expect(mocks.projectsGet).toHaveBeenCalledWith('1'))
  })

  it('single card refresh shows main-window success and failure toast notifications', async () => {
    const C = await freshApp([makeProject('1', 'demo')])
    render(h(C))
    await waitFor(() => expect(screen.getByText('DEMO')).toBeTruthy())

    fireEvent.click(screen.getByTitle('Refresh project'))
    expect(await screen.findByText('Refreshed demo')).toBeTruthy()
    expect(document.querySelector('.app-toast .toast-icon')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Close notification' }))
    expect(document.querySelector('.app-toast')).toBeNull()

    mocks.projectsGet.mockRejectedValueOnce(new Error('offline'))
    fireEvent.click(screen.getByTitle('Refresh project'))
    expect(await screen.findByText('Failed to refresh demo')).toBeTruthy()
    expect(document.querySelector('.app-toast.toast-error')).toBeTruthy()
  })

  it('has a single pure-text compare button and JetBrains-style per-block merge arrows that only apply on Save', async () => {
    const C = await freshApp([makeProject('1', 'demo')])
    mocks.projectsViewFile.mockResolvedValue({
      fileName: '.env.prod',
      content: 'A=1\nB=right1\nR=extra\nSAME=x\nC=right2\nD=end\n',
      currentContent: 'A=1\nB=left1\nSAME=x\nC=left2\nD=end\n'
    })
    const { container } = render(h(C))
    await waitFor(() => expect(screen.getByText('DEMO')).toBeTruthy())

    const bannerCompare = screen.getByRole('button', { name: 'Compare' })
    expect(bannerCompare.querySelector('svg')).toBeNull()
    fireEvent.click(bannerCompare)
    await waitFor(() => expect(container.querySelectorAll('.compare-pane').length).toBe(2))
    expect(container.querySelectorAll('.merge-btn').length).toBe(4) // 2 hunks x 2 arrows

    const rightBtn1 = Array.from(container.querySelectorAll('.merge-btn')).find(b => b.getAttribute('aria-label')?.endsWith('-to-right')) as HTMLButtonElement
    fireEvent.click(rightBtn1)
    const rightValues1 = Array.from(container.querySelectorAll('.compare-pane')[1].querySelectorAll('input')).map(i => i.value)
    expect(rightValues1).toEqual(['A=1', 'B=left1', 'SAME=x', 'C=right2', 'D=end'])
    // Merging in memory must not write disk yet, and must not dirty the other side
    expect(mocks.projectsSaveFile).not.toHaveBeenCalled()
    expect((screen.getByRole('button', { name: 'Save .env.dev' }) as HTMLButtonElement).disabled).toBe(false)
    expect((screen.getByRole('button', { name: 'Save .env' }) as HTMLButtonElement).disabled).toBe(true)

    // Remaining single hunk: copy right -> left as well, now no diff hunks remain
    const leftBtn = Array.from(container.querySelectorAll('.merge-btn')).find(b => b.getAttribute('aria-label')?.endsWith('-to-left')) as HTMLButtonElement
    fireEvent.click(leftBtn)
    expect(container.querySelectorAll('.merge-btn').length).toBe(0)
    fireEvent.click(screen.getByRole('button', { name: 'Save .env' }))
    await waitFor(() => expect(mocks.projectsSaveFile).toHaveBeenCalledTimes(1))
    expect(mocks.projectsSaveFile).toHaveBeenCalledWith('1', '.env', 'A=1\nB=left1\nSAME=x\nC=right2\nD=end')
  })

  it('opens Settings, validates and saves interval', async () => {
    const C = await freshApp()
    render(h(C))
    await waitFor(() => expect(screen.queryByText('Loading...')).toBeNull())
    fireEvent.click(screen.getByTitle('Settings'))
    await waitFor(() => expect(screen.getByRole('spinbutton')).toBeTruthy())
    const input = screen.getByRole('spinbutton') as HTMLInputElement
    expect(input.value).toBe('10000')
    fireEvent.change(input, { target: { value: '100' } })
    fireEvent.click(screen.getByText('Save'))
    expect(screen.getByText('Interval must be an integer between 500 and 60000 ms.')).toBeTruthy()
    fireEvent.change(input, { target: { value: '5000' } })
    fireEvent.click(screen.getByText('Save'))
    await waitFor(() => expect(mocks.settingsSet).toHaveBeenCalledWith(expect.objectContaining({ wslPollInterval: 5000 })))
    await waitFor(() => expect(screen.queryByRole('spinbutton')).toBeNull())
  })

  it('supports auto, Chinese and English switching in Settings with live preview and cancel', async () => {
    const C = await freshApp()
    mocks.settingsGet.mockResolvedValue({ wslPollInterval: 10000, language: 'auto' })
    mocks.settingsSet.mockResolvedValue({ wslPollInterval: 10000, language: 'zh' })
    render(h(C))
    await waitFor(() => expect(screen.queryByText('Loading...')).toBeNull())
    fireEvent.click(screen.getByTitle('Settings'))
    const select = screen.getByRole('combobox') as HTMLSelectElement
    expect(select.value).toBe('auto')

    fireEvent.change(select, { target: { value: 'zh' } })
    expect(screen.getByText('界面语言')).toBeTruthy()
    expect(screen.getByText('保存')).toBeTruthy()

    // Cancel reverts live preview back to saved language
    fireEvent.click(screen.getByText('取消'))
    expect(screen.queryByText('界面语言')).toBeNull()
    expect(screen.getByTitle('Settings')).toBeTruthy()

    // Re-open, pick Chinese, save -> persisted via settings:set and UI stays Chinese
    fireEvent.click(screen.getByTitle('Settings'))
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'zh' } })
    fireEvent.click(screen.getByText('保存'))
    await waitFor(() => expect(mocks.settingsSet).toHaveBeenCalledWith(expect.objectContaining({ wslPollInterval: 10000, language: 'zh' })))
    await waitFor(() => expect(screen.queryByText('界面语言')).toBeNull())
    expect(screen.getByTitle('添加项目')).toBeTruthy()
  })

  it('defaults to auto and follows system locale for Chinese users', async () => {
    const C = await freshApp([])
    mocks.appGetInfo.mockResolvedValue({
      version: '1.2.3', isDev: false, locale: 'zh-CN', repoUrl: 'https://github.com/x'
    })
    mocks.settingsGet.mockResolvedValue({ wslPollInterval: 10000, language: 'auto' })
    render(h(C))
    await waitFor(() => expect(screen.getByText(/暂无项目/)).toBeTruthy())
    expect(screen.getByTitle('设置')).toBeTruthy()
  })

  it('shows settings save failure from IPC', async () => {
    const C = await freshApp()
    mocks.settingsSet.mockRejectedValue(new Error("Error invoking remote method 'settings:set': bad interval"))
    render(h(C))
    await waitFor(() => expect(screen.queryByText('Loading...')).toBeNull())
    fireEvent.click(screen.getByTitle('Settings'))
    const input = await screen.findByRole('spinbutton')
    fireEvent.change(input, { target: { value: '5000' } })
    fireEvent.click(screen.getByText('Save'))
    await waitFor(() => expect(screen.getByText('bad interval')).toBeTruthy())
  })

  it('shows App Info and opens external link + copy', async () => {
    const C = await freshApp()
    render(h(C))
    await waitFor(() => expect(screen.queryByText('Loading...')).toBeNull())
    fireEvent.click(screen.getByTitle('App info'))
    await waitFor(() => expect(screen.getByText('App Info')).toBeTruthy())
    expect(screen.getByText('v1.2.3')).toBeTruthy()
    fireEvent.click(screen.getByText('GitHub'))
    expect(mocks.appOpenExternal).toHaveBeenCalledWith('https://github.com/x')
    const copies = screen.getAllByText('Copy')
    fireEvent.click(copies[0])
  })

  it('drives software updates inside Settings via events', async () => {
    const C = await freshApp()
    let eventCb: (e: any) => void = () => {}
    mocks.onEvent.mockImplementation((cb) => { eventCb = cb; return () => {} })
    render(h(C))
    await waitFor(() => expect(screen.queryByText('Loading...')).toBeNull())
    fireEvent.click(screen.getByTitle('Settings'))
    fireEvent.click(screen.getByRole('button', { name: 'Check for updates' }))
    await waitFor(() => expect(mocks.updateCheck).toHaveBeenCalledTimes(1))
    expect(screen.getByText('Checking for updates…')).toBeTruthy()

    act(() => { eventCb({ type: 'available', version: '2.0.0', releaseNotes: '<p>new</p>' }) })
    expect(screen.getByText(/New version/)).toBeTruthy()
    expect(screen.getByText('!')).toBeTruthy() // gear badge
    fireEvent.click(screen.getByText('Download & Update'))
    expect(mocks.updateDownload).toHaveBeenCalled()
    act(() => { eventCb({ type: 'downloading', progress: 40 }) })
    expect(screen.getByText(/Downloading update: 40%/)).toBeTruthy()
    act(() => { eventCb({ type: 'downloaded', version: '2.0.0' }) })
    fireEvent.click(screen.getByText('Restart & Update'))
    expect(mocks.updateStart).toHaveBeenCalled()
    act(() => { eventCb({ type: 'error', message: 'oops' }) })
    expect(screen.getByText('oops')).toBeTruthy()
  })

  it('shows update badge on gear after auto-available event and opens Settings from it', async () => {
    const C = await freshApp()
    let eventCb: (e: any) => void = () => {}
    mocks.onEvent.mockImplementation((cb) => { eventCb = cb; return () => {} })
    render(h(C))
    await waitFor(() => expect(screen.queryByText('Loading...')).toBeNull())
    act(() => { eventCb({ type: 'available', version: '2.1.0' }) })
    fireEvent.click(screen.getByTitle('Update available, click to view'))
    expect(screen.getByText('Download & Update')).toBeTruthy()
    expect(screen.queryByText('Download and install this update?')).toBeNull()
  })

  it('handles manual update check error from rejected IPC inside Settings', async () => {
    const C = await freshApp()
    render(h(C))
    await waitFor(() => expect(screen.queryByText('Loading...')).toBeNull())
    mocks.updateCheck.mockRejectedValue(new Error('dev'))
    fireEvent.click(screen.getByTitle('Settings'))
    fireEvent.click(screen.getByRole('button', { name: 'Check for updates' }))
    await waitFor(() => expect(screen.getByText('dev')).toBeTruthy())
  })

  it('startup silently checks for updates only when enabled and packaged', async () => {
    const C = await freshApp()
    mocks.settingsGet.mockResolvedValue({ wslPollInterval: 10000, language: 'auto', autoCheckUpdates: true, theme: 'auto' })
    mocks.appGetInfo.mockResolvedValue({ version: '1.0.0', isDev: false, locale: 'en-US' })
    const { unmount } = render(h(C))
    await waitFor(() => expect(mocks.updateCheck).toHaveBeenCalledTimes(1))
    expect(screen.queryByText('Software Update')).toBeNull() // never auto-opens Settings
    unmount()

    mocks.updateCheck.mockClear()
    mocks.settingsGet.mockResolvedValue({ wslPollInterval: 10000, language: 'auto', autoCheckUpdates: false, theme: 'auto' })
    render(h(C))
    await waitFor(() => expect(screen.queryByText('Loading...')).toBeNull())
    expect(mocks.updateCheck).not.toHaveBeenCalled()
  })

  it('manual refresh shows confirmation toast and error toast on failure', async () => {
    const C = await freshApp([makeProject('1', 'demo')])
    render(h(C))
    await waitFor(() => expect(screen.getByText('DEMO')).toBeTruthy())
    fireEvent.click(screen.getByTitle('Refresh projects'))
    expect(await screen.findByText('Refreshed — all projects are up to date.')).toBeTruthy()

    mocks.projectsList.mockRejectedValueOnce(new Error('offline'))
    fireEvent.click(screen.getByTitle('Refresh projects'))
    expect(await screen.findByText('Refresh failed. Please try again.')).toBeTruthy()
  })

  it('theme defaults to auto (light/dark), previews in Settings and persists on Save', async () => {
    const C = await freshApp()
    render(h(C))
    await waitFor(() => expect(screen.queryByText('Loading...')).toBeNull())
    expect(document.documentElement.dataset.theme).toBe('light')

    fireEvent.click(screen.getByTitle('Settings'))
    fireEvent.click(screen.getByText('Dark'))
    expect(document.documentElement.dataset.theme).toBe('dark')
    fireEvent.click(screen.getByText('Cancel'))
    expect(document.documentElement.dataset.theme).toBe('light')

    fireEvent.click(screen.getByTitle('Settings'))
    fireEvent.click(screen.getByText('Dark'))
    fireEvent.click(screen.getByText('Save'))
    await waitFor(() => expect(mocks.settingsSet).toHaveBeenCalledWith(expect.objectContaining({ theme: 'dark' })))
    expect(document.documentElement.dataset.theme).toBe('dark')
  })

  it('autoCheckUpdates toggle in Settings is persisted on Save', async () => {
    const C = await freshApp()
    mocks.settingsGet.mockResolvedValue({ wslPollInterval: 10000, language: 'auto', autoCheckUpdates: true, theme: 'auto' })
    render(h(C))
    await waitFor(() => expect(screen.queryByText('Loading...')).toBeNull())
    fireEvent.click(screen.getByTitle('Settings'))
    const cb = screen.getByRole('checkbox') as HTMLInputElement
    expect(cb.checked).toBe(true)
    fireEvent.click(cb)
    expect(cb.checked).toBe(false)
    fireEvent.click(screen.getByText('Save'))
    await waitFor(() => expect(mocks.settingsSet).toHaveBeenCalledWith(expect.objectContaining({ autoCheckUpdates: false })))
  })

  it('handles env-changed / checking / checked events', async () => {
    const C = await freshApp([makeProject('1', 'demo')])
    let changedCb: (p: any) => void = () => {}
    let checkingCb: (p: any) => void = () => {}
    let checkedCb: (p: any) => void = () => {}
    mocks.onChanged.mockImplementation((cb) => { changedCb = cb; return () => {} })
    mocks.onChecking.mockImplementation((cb) => { checkingCb = cb; return () => {} })
    mocks.onChecked.mockImplementation((cb) => { checkedCb = cb; return () => {} })
    render(h(C))
    await waitFor(() => expect(screen.getByText('DEMO')).toBeTruthy())
    await act(async () => {
      changedCb({ projectId: '1' })
      checkingCb({ projectId: '1' })
      checkedCb({ projectId: '1' })
      await Promise.resolve()
    })
    await waitFor(() => expect(mocks.projectsGet).toHaveBeenCalled())
  })

  it('unsubscribes all events on unmount', async () => {
    const C = await freshApp()
    const offs = [vi.fn(), vi.fn(), vi.fn(), vi.fn()]
    mocks.onEvent.mockReturnValue(offs[0])
    mocks.onChanged.mockReturnValue(offs[1])
    mocks.onChecking.mockReturnValue(offs[2])
    mocks.onChecked.mockReturnValue(offs[3])
    const { unmount } = render(h(C))
    await waitFor(() => expect(screen.queryByText('Loading...')).toBeNull())
    unmount()
    expect(offs.every(o => o.mock.calls.length > 0)).toBe(true)
  })
})
