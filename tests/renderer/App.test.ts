import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act, cleanup } from '@testing-library/react'
import { createElement as h } from 'react'

const mocks = vi.hoisted(() => ({
  projectsList: vi.fn(), projectsGet: vi.fn(), projectsCreate: vi.fn(), projectsRemove: vi.fn(),
  projectsReorder: vi.fn(), projectsSwitch: vi.fn(), settingsGet: vi.fn(), settingsSet: vi.fn(),
  appGetInfo: vi.fn(), appSelectFolder: vi.fn(), appOpenExternal: vi.fn(),
  updateCheck: vi.fn(), updateDownload: vi.fn(), updateStart: vi.fn(),
  onEvent: vi.fn(), onChanged: vi.fn(), onChecking: vi.fn(), onChecked: vi.fn()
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
  mocks.settingsGet.mockResolvedValue({ wslPollInterval: 10000 })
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
      switch: mocks.projectsSwitch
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
    mocks.projectsGet.mockClear()
    fireEvent.click(screen.getByTitle('Refresh project'))
    await waitFor(() => expect(mocks.projectsGet).toHaveBeenCalledWith('1'))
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
    await waitFor(() => expect(mocks.settingsSet).toHaveBeenCalledWith(5000))
    await waitFor(() => expect(screen.queryByRole('spinbutton')).toBeNull())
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

  it('drives the update modal state machine via events', async () => {
    const C = await freshApp()
    let eventCb: (e: any) => void = () => {}
    mocks.onEvent.mockImplementation((cb) => { eventCb = cb; return () => {} })
    render(h(C))
    await waitFor(() => expect(screen.queryByText('Loading...')).toBeNull())
    fireEvent.click(screen.getByTitle('Check for updates'))
    await waitFor(() => expect(mocks.updateCheck).toHaveBeenCalled())
    act(() => { eventCb({ type: 'available', version: '2.0.0', releaseNotes: '<p>new</p>' }) })
    expect(screen.getByText(/New version/)).toBeTruthy()
    fireEvent.click(screen.getByText('Download & Update'))
    expect(mocks.updateDownload).toHaveBeenCalled()
    act(() => { eventCb({ type: 'downloading', progress: 40 }) })
    expect(screen.getByText(/Downloading update: 40%/)).toBeTruthy()
    act(() => { eventCb({ type: 'downloaded', version: '2.0.0' }) })
    fireEvent.click(screen.getByText('Restart & Update'))
    expect(mocks.updateStart).toHaveBeenCalled()
    act(() => { eventCb({ type: 'error', message: 'oops' }) })
    expect(screen.getByText('oops')).toBeTruthy()
    act(() => { eventCb({ type: 'not-available' }) })
    act(() => { eventCb({ type: 'checking' }) })
    fireEvent.click(screen.getByText('Close'))
  })

  it('shows standard download prompt for available updates (no dead manual/appimage branches)', async () => {
    const C = await freshApp()
    let eventCb: (e: any) => void = () => {}
    mocks.onEvent.mockImplementation((cb) => { eventCb = cb; return () => {} })
    render(h(C))
    await waitFor(() => expect(screen.queryByText('Loading...')).toBeNull())
    fireEvent.click(screen.getByTitle('Check for updates'))
    act(() => { eventCb({ type: 'available', version: '2.0.0' }) })
    expect(screen.getByText('Download and install this update?')).toBeTruthy()
    expect(screen.getByText('Download & Update')).toBeTruthy()
    fireEvent.click(screen.getByText('Later'))
    expect(screen.queryByText('Download and install this update?')).toBeNull()
  })

  it('handles check error from rejected IPC', async () => {
    const C = await freshApp()
    mocks.updateCheck.mockRejectedValue(new Error('dev'))
    render(h(C))
    await waitFor(() => expect(screen.queryByText('Loading...')).toBeNull())
    fireEvent.click(screen.getByTitle('Check for updates'))
    await waitFor(() => expect(screen.getByText('dev')).toBeTruthy())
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
