import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act, cleanup, within } from '@testing-library/react'
import { createElement as h } from 'react'

const mocks = vi.hoisted(() => ({
  projectsList: vi.fn(), projectsGet: vi.fn(), projectsCreate: vi.fn(), projectsRemove: vi.fn(),
  projectsReorder: vi.fn(), projectsSwitch: vi.fn(), settingsGet: vi.fn(), settingsSet: vi.fn(),
  appGetInfo: vi.fn(), appSelectFolder: vi.fn(), appOpenExternal: vi.fn(), appWindowControl: vi.fn(), appOnMaximizeChange: vi.fn(() => () => {}),
  updateCheck: vi.fn(), updateDownload: vi.fn(), updateStart: vi.fn(),
  onEvent: vi.fn(), onChanged: vi.fn(), onChecking: vi.fn(), onChecked: vi.fn(), projectsViewFile: vi.fn(), projectsSaveFile: vi.fn(), projectsRename: vi.fn(), projectsSetExcludes: vi.fn()
}))

function sideSave(side: 'left' | 'right'): HTMLButtonElement {
  const pane = document.querySelectorAll('.compare-pane')[side === 'left' ? 0 : 1] as HTMLElement
  return within(pane).getByRole('button', { name: 'Save' }) as HTMLButtonElement
}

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
  mocks.projectsRename.mockImplementation(async (id, name) => ({ ...makeProject(id, name), name }))
  mocks.projectsSetExcludes.mockImplementation(async (id, list) => ({ ...makeProject(id, 'demo'), excludeEnvFiles: list, envFiles: ['.env.prod'] }))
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
      switch: mocks.projectsSwitch, viewFile: mocks.projectsViewFile, saveFile: mocks.projectsSaveFile, rename: mocks.projectsRename, setExcludes: mocks.projectsSetExcludes
    },
    settings: { get: mocks.settingsGet, set: mocks.settingsSet },
    app: { getInfo: mocks.appGetInfo, selectFolder: mocks.appSelectFolder, openExternal: mocks.appOpenExternal, windowControl: mocks.appWindowControl, onMaximizeChange: mocks.appOnMaximizeChange },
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
    expect(screen.getByText('In use')).toBeTruthy()
    expect(screen.queryByText('Same as .env')).toBeNull()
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

    const leftSave = sideSave('left')
    const rightSave = sideSave('right')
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
    fireEvent.click(screen.getByLabelText('View config: .env.dev'))
    await waitFor(() => expect(container.querySelectorAll('.compare-pane').length).toBe(2))

    const leftInput = Array.from(container.querySelectorAll('.compare-pane')[0].querySelectorAll('input')).find(i => i.value === 'APP_ENV=dev') as HTMLInputElement
    fireEvent.change(leftInput, { target: { value: 'APP_ENV=left-unsaved' } })

    // Switch right comparison target via dropdown (right is clean): left draft must survive
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '.env.dev' } })
    await waitFor(() => expect(sideSave('left')).toBeTruthy())
    await waitFor(() => expect((Array.from(container.querySelectorAll('.compare-pane')[0].querySelectorAll('input')).find(i => i.value === 'APP_ENV=left-unsaved') as HTMLInputElement)).toBeTruthy())

    // Dirty right side must not switch when user declines confirm
    const rightInput = Array.from(container.querySelectorAll('.compare-pane')[1].querySelectorAll('input')).find(i => i.value === 'APP_ENV=prod') as HTMLInputElement
    fireEvent.change(rightInput, { target: { value: 'APP_ENV=right-draft' } })
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '.env.prod' } })
    expect(document.querySelector('.confirm-dialog')).toBeTruthy()
    fireEvent.click(document.querySelector('.confirm-dialog .confirm-btn-cancel') as HTMLButtonElement)
    expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('.env.dev')
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '.env.prod' } })
    fireEvent.click(document.querySelector('.confirm-dialog .confirm-btn-danger') as HTMLButtonElement)
    await waitFor(() => expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('.env.prod'))
  })

  it('edits .env alone via pencil icon even when no .env.xxx files exist, saving only on Save and confirming dirty Esc', async () => {
    const C = await freshApp([{ ...makeProject('1', 'demo'), envFiles: [], activeEnvFile: '', appName: '', appEnv: '' }])
    mocks.projectsViewFile.mockResolvedValue({ fileName: '.env', content: 'FOO=bar\n', currentContent: 'FOO=bar\n' })
    const { container } = render(h(C))
    await waitFor(() => expect(screen.getByText('demo')).toBeTruthy())
    const editBtn = container.querySelector('.edit-env-btn') as HTMLButtonElement
    expect(editBtn).toBeTruthy()
    fireEvent.click(editBtn)

    await waitFor(() => expect(screen.getByText('Edit .env')).toBeTruthy())
    expect(mocks.projectsViewFile).toHaveBeenCalledWith('1', '.env')
    expect(container.querySelectorAll('.compare-pane').length).toBe(1)
    expect(container.querySelector('.merge-gutter')).toBeNull()
    expect(screen.queryByText('Copy all to right')).toBeNull()

    const input = document.querySelector('.compare-pane input') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'FOO=changed' } })
    expect(container.querySelectorAll('.cmp-hl .tok-key').length).toBeGreaterThan(0)
    fireEvent.click(sideSave('left'))
    await waitFor(() => expect(mocks.projectsSaveFile).toHaveBeenCalledWith('1', '.env', 'FOO=changed\n'))

    // Dirty again then Esc -> confirm dialog, Discard closes modal
    fireEvent.change(document.querySelector('.compare-pane input') as HTMLInputElement, { target: { value: 'FOO=draft2' } })
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(document.querySelector('.confirm-dialog')).toBeTruthy()
    fireEvent.click(document.querySelector('.confirm-dialog .confirm-btn-danger') as HTMLButtonElement)
    expect(screen.queryByText('Edit .env')).toBeNull()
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
    const leftSave = sideSave('left')
    expect(leftSave.disabled).toBe(false)
    fireEvent.click(leftSave)
    await waitFor(() => expect(mocks.projectsSaveFile).toHaveBeenCalledTimes(1))
    expect(mocks.projectsSaveFile.mock.calls[0][1]).toBe('.env')
  })

  it('Row eye icon opens syntax-highlighted comparator and preserves draft on failed save', async () => {
    const C = await freshApp([makeProject('1', 'demo')])
    const { container } = render(h(C))
    await waitFor(() => expect(screen.getByText('DEMO')).toBeTruthy())
    // Current banner has no Compare text button; comparison opens via row eye icon (pencil icon edits .env alone)
    expect(screen.queryByRole('button', { name: 'Compare' })).toBeNull()
    expect(screen.queryByLabelText(/Edit current \.env/)).toBeNull()
    fireEvent.click(screen.getByLabelText('View config: .env.dev'))
    await waitFor(() => expect(container.querySelectorAll('.compare-pane').length).toBe(2))
    // Syntax highlight layer renders colored key/value tokens
    expect(container.querySelectorAll('.cmp-hl .tok-key').length).toBeGreaterThan(0)
    expect(container.querySelectorAll('.cmp-hl .tok-value').length).toBeGreaterThan(0)
    const leftPane = container.querySelectorAll('.compare-pane')[0]
    const input = Array.from(leftPane.querySelectorAll('input')).find(i => i.value === 'APP_ENV=dev') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'APP_ENV=custom' } })
    mocks.projectsSaveFile.mockRejectedValueOnce(new Error('EACCES denied'))
    fireEvent.click(sideSave('left'))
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

  it('renders uniform icon-only action buttons on project cards', async () => {
    const C = await freshApp([makeProject('1', 'demo')])
    const { container } = render(h(C))
    await waitFor(() => expect(screen.getByText('DEMO')).toBeTruthy())
    const actions = container.querySelector('.project-actions') as HTMLElement
    const btns = Array.from(actions.querySelectorAll('button'))
    expect(btns.length).toBe(5)
    for (const b of btns) {
      expect(b.textContent).toBe('') // no text mixed with icons
      expect(b.querySelector('svg')).toBeTruthy()
    }
    // Path icon button copies directory path and shows check feedback
    Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } })
    const folderBtn = actions.querySelector('.project-dir-btn') as HTMLButtonElement
    fireEvent.click(folderBtn)
    await waitFor(() => expect(folderBtn.classList.contains('copied')).toBe(true))
    expect(await screen.findByText('Project path copied to clipboard')).toBeTruthy()
  })

  it('shows failure toast when path copy fails and when project removal fails without native alert', async () => {
    const C = await freshApp([makeProject('1', 'demo')])
    Object.assign(navigator, { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } })
    render(h(C))
    await waitFor(() => expect(screen.getByText('DEMO')).toBeTruthy())
    fireEvent.click(document.querySelector('.project-dir-btn') as HTMLButtonElement)
    expect(await screen.findByText('Failed to copy path. Please copy it manually.')).toBeTruthy()
    expect(document.querySelector('.app-toast.toast-error')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Close notification' }))
    fireEvent.click(screen.getByTitle('Remove project'))
    mocks.projectsRemove.mockRejectedValueOnce(new Error('EACCES'))
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {})
    fireEvent.click(document.querySelector('.confirm-dialog .confirm-btn-danger') as HTMLButtonElement)
    expect(await screen.findByText(/EACCES/)).toBeTruthy()
    expect(document.querySelector('.app-toast.toast-error')).toBeTruthy()
    expect(document.querySelector('.confirm-dialog')).toBeTruthy() // confirm dialog stays open to retry
    expect(alertSpy).not.toHaveBeenCalled()
    alertSpy.mockRestore()
  })

  it('deletes a project after confirmation', async () => {
    const C = await freshApp([makeProject('1', 'demo')])
    render(h(C))
    await waitFor(() => expect(screen.getByText('DEMO')).toBeTruthy())
    fireEvent.click(screen.getByTitle('Remove project'))
    await waitFor(() => expect(screen.getByText(/Files on disk are not deleted/)).toBeTruthy())
    const confirmBtn = document.querySelector('.confirm-dialog .confirm-btn-danger') as HTMLButtonElement
    fireEvent.click(confirmBtn)
    await waitFor(() => expect(mocks.projectsRemove).toHaveBeenCalledWith('1'))
    expect(await screen.findByText('Removed demo from list')).toBeTruthy()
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

  it('opens comparator via row eye icon without banner Compare button and per-block merge arrows only apply on Save', async () => {
    const C = await freshApp([makeProject('1', 'demo')])
    mocks.projectsViewFile.mockResolvedValue({
      fileName: '.env.prod',
      content: 'A=1\nB=right1\nR=extra\nSAME=x\nC=right2\nD=end\n',
      currentContent: 'A=1\nB=left1\nSAME=x\nC=left2\nD=end\n'
    })
    const { container } = render(h(C))
    await waitFor(() => expect(screen.getByText('DEMO')).toBeTruthy())

    expect(screen.queryByRole('button', { name: 'Compare' })).toBeNull()
    fireEvent.click(screen.getByLabelText('View config: .env.dev'))
    await waitFor(() => expect(container.querySelectorAll('.compare-pane').length).toBe(2))
    expect(container.querySelectorAll('.merge-btn').length).toBe(4) // 2 hunks x 2 arrows

    const rightBtn1 = Array.from(container.querySelectorAll('.merge-btn')).find(b => b.getAttribute('aria-label')?.endsWith('-to-right')) as HTMLButtonElement
    fireEvent.click(rightBtn1)
    const rightValues1 = Array.from(container.querySelectorAll('.compare-pane')[1].querySelectorAll('input')).map(i => i.value)
    expect(rightValues1).toEqual(['A=1', 'B=left1', 'SAME=x', 'C=right2', 'D=end'])
    // Merging in memory must not write disk yet, and must not dirty the other side
    expect(mocks.projectsSaveFile).not.toHaveBeenCalled()
    expect(sideSave('right').disabled).toBe(false)
    expect(sideSave('left').disabled).toBe(true)

    // Remaining single hunk: copy right -> left as well, now no diff hunks remain
    const leftBtn = Array.from(container.querySelectorAll('.merge-btn')).find(b => b.getAttribute('aria-label')?.endsWith('-to-left')) as HTMLButtonElement
    fireEvent.click(leftBtn)
    expect(container.querySelectorAll('.merge-btn').length).toBe(0)
    fireEvent.click(sideSave('left'))
    await waitFor(() => expect(mocks.projectsSaveFile).toHaveBeenCalledTimes(1))
    expect(mocks.projectsSaveFile).toHaveBeenCalledWith('1', '.env', 'A=1\nB=left1\nSAME=x\nC=right2\nD=end\n')
  })

  it('renames a project from clicking its name, validates locally before calling IPC, and saves on valid submit', async () => {
    const C = await freshApp([makeProject('1', 'demo'), { ...makeProject('2', 'other'), name: 'Prod' }])
    render(h(C))
    await waitFor(() => expect(screen.getByText('DEMO')).toBeTruthy())

    fireEvent.click(screen.getByText('demo'))
    expect(screen.getByText('Rename Project')).toBeTruthy()
    const input = screen.getByDisplayValue('demo') as HTMLInputElement

    fireEvent.change(input, { target: { value: 'a'.repeat(21) } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(screen.getByText('Project name must be 20 characters or fewer')).toBeTruthy()
    expect(mocks.projectsRename).not.toHaveBeenCalled()

    fireEvent.change(input, { target: { value: 'pRoD' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(screen.getByText('A project with this name already exists (case-insensitive)')).toBeTruthy()
    expect(mocks.projectsRename).not.toHaveBeenCalled()

    fireEvent.change(input, { target: { value: '   ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(screen.getByText('Project name is required')).toBeTruthy()
    expect(mocks.projectsRename).not.toHaveBeenCalled()

    fireEvent.change(input, { target: { value: '  重命名成功  ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(mocks.projectsRename).toHaveBeenCalledWith('1', '重命名成功'))
    await waitFor(() => expect(screen.getByText('重命名成功')).toBeTruthy())
    expect(await screen.findByText('Renamed to 重命名成功')).toBeTruthy()
    expect(screen.queryByText('Rename Project')).toBeNull()
  })

  it('bulk copy all left/right overwrites only in-memory draft until Save is clicked', async () => {
    const C = await freshApp([makeProject('1', 'demo')])
    mocks.projectsViewFile.mockResolvedValue({
      fileName: '.env.local',
      content: 'ONLY_RIGHT=1\n',
      currentContent: 'LEFT_A=1\nLEFT_B=2\n'
    })
    render(h(C))
    await waitFor(() => expect(screen.getByText('DEMO')).toBeTruthy())
    fireEvent.click(screen.getByLabelText('View config: .env.dev'))
    await waitFor(() => expect(screen.getByText('Copy all to right')).toBeTruthy())

    const toRight = screen.getByText('Copy all to right') as HTMLButtonElement
    const toLeft = screen.getByText('Copy all to left') as HTMLButtonElement
    expect(toRight.disabled).toBe(false)
    expect(toLeft.disabled).toBe(false)

    fireEvent.click(toRight)
    await waitFor(() => {
      const rInputs = Array.from(document.querySelectorAll('.compare-pane')[1].querySelectorAll('input')).map(i => (i as HTMLInputElement).value)
      expect(rInputs).toEqual(['LEFT_A=1', 'LEFT_B=2'])
    })
    expect((screen.getByText('Copy all to right') as HTMLButtonElement).disabled).toBe(true)
    expect(sideSave('left').disabled).toBe(true)
    expect(sideSave('right').disabled).toBe(false)
    expect(mocks.projectsSaveFile).not.toHaveBeenCalled()

    const rightInput = document.querySelectorAll('.compare-pane')[1].querySelector('input') as HTMLInputElement
    fireEvent.change(rightInput, { target: { value: 'WIN=1' } })
    fireEvent.click(screen.getByText('Copy all to left'))
    await waitFor(() => expect(sideSave('left').disabled).toBe(false))
    fireEvent.click(sideSave('left'))
    await waitFor(() => expect(mocks.projectsSaveFile).toHaveBeenCalledWith('1', '.env', 'WIN=1\nLEFT_B=2\n'))
  })

  it('saves global exclude list in Settings and refreshes card envFiles', async () => {
    const C = await freshApp([makeProject('1', 'demo')])
    render(h(C))
    await waitFor(() => expect(screen.getByText('DEMO')).toBeTruthy())
    mocks.projectsList.mockClear()
    mocks.projectsList.mockResolvedValue([{ ...makeProject('1', 'demo'), envFiles: ['.env.dev', '.env.example'] }])
    fireEvent.click(screen.getByTitle('Settings'))
    const input = await screen.findByDisplayValue('.env.example')
    fireEvent.change(input, { target: { value: '' } }) // clear global exclusions -> auto-applies on blur
    fireEvent.blur(input)
    await waitFor(() => expect(mocks.settingsSet).toHaveBeenCalledWith({ excludeEnvFiles: [] }))
    await waitFor(() => expect(mocks.projectsList).toHaveBeenCalled())
    expect(await screen.findByText('.env.example')).toBeTruthy()
  })

  it('edits per-card custom exclusions via filter icon and updates that card env list', async () => {
    const C = await freshApp([makeProject('1', 'demo')])
    const { container } = render(h(C))
    await waitFor(() => expect(screen.getByText('DEMO')).toBeTruthy())
    fireEvent.click(screen.getByTitle('Exclude rules for this card'))
    expect(screen.getByText('Custom Excluded Files')).toBeTruthy()
    fireEvent.change(document.querySelector('.dialog textarea') as HTMLTextAreaElement, { target: { value: '.env.local' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(mocks.projectsSetExcludes).toHaveBeenCalledWith('1', ['.env.local']))
    await waitFor(() => expect(container.querySelector('.project-exclude-btn')?.classList.contains('has-custom')).toBe(true))
    expect(container.querySelector('.project-exclude-btn')?.closest('.project-card')?.textContent).not.toContain('.env.dev')
    expect(await screen.findByText('Exclude settings saved')).toBeTruthy()
  })

  it('Settings modal has top-right × close, no Save/Cancel buttons, and applies changes immediately', async () => {
    const C = await freshApp()
    const { container } = render(h(C))
    await waitFor(() => expect(screen.queryByText('Loading...')).toBeNull())
    fireEvent.click(screen.getByTitle('Settings'))
    await waitFor(() => expect(screen.getByTitle('Close')).toBeTruthy())
    const footer = container.querySelector('.settings-dialog-footer') as HTMLElement
    expect(within(footer).queryByRole('button')).toBeNull()
    expect(within(container.querySelector('.settings-dialog') as HTMLElement).queryByText('Save')).toBeNull()
    expect(within(container.querySelector('.settings-dialog') as HTMLElement).queryByText('Cancel')).toBeNull()

    // Dark theme applies and persists immediately; closing via × keeps it applied
    fireEvent.click(within(container.querySelector('.settings-dialog') as HTMLElement).getByText('Dark'))
    expect(document.documentElement.dataset.theme).toBe('dark')
    await waitFor(() => expect(mocks.settingsSet).toHaveBeenCalledWith({ theme: 'dark' }))
    fireEvent.click(screen.getByTitle('Close'))
    expect(screen.queryByTitle('Close')).toBeNull()
    expect(document.documentElement.dataset.theme).toBe('dark')
  })

  it('supports Escape to close all modal types with same semantics as Cancel/close buttons', async () => {
    const C = await freshApp([makeProject('1', 'demo')])
    render(h(C))
    await waitFor(() => expect(screen.getByText('DEMO')).toBeTruthy())

    // 1. Add dialog
    fireEvent.click(screen.getByTitle('Add project'))
    expect(screen.getByText('Add Project')).toBeTruthy()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByText('Add Project')).toBeNull()

    // 2. Rename dialog
    fireEvent.click(screen.getByText('demo'))
    expect(screen.getByText('Rename Project')).toBeTruthy()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByText('Rename Project')).toBeNull()

    // 3. Delete confirm dialog
    fireEvent.click(screen.getByTitle('Remove project'))
    expect(document.querySelector('.confirm-dialog .confirm-btn-danger')).toBeTruthy()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(document.querySelector('.confirm-dialog .confirm-btn-danger')).toBeNull()

    // 4. Card exclude dialog
    fireEvent.click(screen.getByTitle('Exclude rules for this card'))
    expect(screen.getByText('Custom Excluded Files')).toBeTruthy()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByText('Custom Excluded Files')).toBeNull()

    // 5. Settings modal via Esc closes without reverting already-applied theme
    fireEvent.click(screen.getByTitle('Settings'))
    await waitFor(() => expect(screen.getByTitle('Close')).toBeTruthy())
    fireEvent.click(screen.getByText('Dark'))
    expect(document.documentElement.dataset.theme).toBe('dark')
    await waitFor(() => expect(mocks.settingsSet).toHaveBeenCalledWith({ theme: 'dark' }))
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByTitle('Close')).toBeNull()
    expect(document.documentElement.dataset.theme).toBe('dark')
  })

  it('Escape on compare modal closes cleanly when unmodified and asks confirm when dirty', async () => {
    const C = await freshApp([makeProject('1', 'demo')])
    render(h(C))
    await waitFor(() => expect(screen.getByText('DEMO')).toBeTruthy())
    fireEvent.click(screen.getByLabelText('View config: .env.dev'))
    await waitFor(() => expect(screen.getByText('Compare & Edit')).toBeTruthy())

    // Dirty the left side -> Escape triggers confirm; declining keeps modal open
    const leftInput = document.querySelector('.compare-pane input') as HTMLInputElement
    fireEvent.change(leftInput, { target: { value: leftInput.value + '_draft' } })
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(document.querySelector('.confirm-dialog')).toBeTruthy()
    expect(screen.getByText('Compare & Edit')).toBeTruthy()

    // Esc while confirm open closes ONLY confirm dialog
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(document.querySelector('.confirm-dialog')).toBeNull()
    expect(screen.getByText('Compare & Edit')).toBeTruthy()

    // Esc again to reopen, click Discard -> closes compare modal
    fireEvent.keyDown(window, { key: 'Escape' })
    fireEvent.click(document.querySelector('.confirm-dialog .confirm-btn-danger') as HTMLButtonElement)
    expect(screen.queryByText('Compare & Edit')).toBeNull()
  })

  it('unifies Deepin/Linux and Windows under custom titlebar with min/max/close buttons, hidden on macOS', async () => {
    const C = await freshApp()
    mocks.appGetInfo.mockResolvedValue({ version: '1.2.3', isDev: false, platform: 'linux', repoUrl: 'https://github.com/x' })
    const { container, unmount } = render(h(C))
    await waitFor(() => expect(container.querySelector('.app.custom-titlebar')).toBeTruthy())
    const ctrlBtns = container.querySelectorAll('.window-controls .win-ctrl-btn')
    expect(ctrlBtns.length).toBe(3)
    fireEvent.click(container.querySelector('[aria-label="Minimize"]') as HTMLButtonElement)
    expect(mocks.appWindowControl).toHaveBeenCalledWith('minimize')
    fireEvent.click(container.querySelector('[aria-label="Maximize"]') as HTMLButtonElement)
    expect(mocks.appWindowControl).toHaveBeenCalledWith('toggle-maximize')
    fireEvent.click(container.querySelector('[aria-label="Close window"]') as HTMLButtonElement)
    expect(mocks.appWindowControl).toHaveBeenCalledWith('close')
    unmount()

    mocks.appGetInfo.mockResolvedValue({ version: '1.2.3', isDev: false, platform: 'darwin', repoUrl: 'https://github.com/x' })
    const r2 = render(h(C))
    await waitFor(() => expect(r2.container.querySelector('.app.custom-titlebar.is-mac')).toBeTruthy())
    expect(r2.container.querySelector('.window-controls')).toBeNull()
  })

  it('skips background launch update check on Flatpak builds', async () => {
    mocks.settingsGet.mockResolvedValue({ wslPollInterval: 10000, language: 'auto', autoCheckUpdates: true, theme: 'auto' })
    mocks.appGetInfo.mockResolvedValue({ version: '1.2.3', isDev: false, platform: 'linux', isFlatpak: true, repoUrl: 'https://github.com/x' })
    mocks.updateCheck.mockClear()
    const C = await freshApp()
    render(h(C))
    await waitFor(() => expect(mocks.appGetInfo).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 30))
    expect(mocks.updateCheck).not.toHaveBeenCalled()
  })

  it('keeps Restart button after package install error so retry uses cached package without re-download', async () => {
    const C = await freshApp()
    let eventCb: (e: any) => void = () => {}
    mocks.onEvent.mockImplementation((cb) => { eventCb = cb; return () => {} })
    render(h(C))
    await waitFor(() => expect(screen.queryByText('Loading...')).toBeNull())
    fireEvent.click(screen.getByTitle('Settings'))
    fireEvent.click(screen.getByText('Check for updates'))
    act(() => { eventCb({ type: 'downloaded', version: '2.0.0' }) })
    expect(screen.getByText('Restart & Update')).toBeTruthy()
    act(() => { eventCb({ type: 'error', message: 'Package installation failed (exit code 127)' }) })
    expect(screen.getByText('Package installation failed (exit code 127)')).toBeTruthy()
    fireEvent.click(screen.getByText('Restart & Update'))
    expect(mocks.updateStart).toHaveBeenCalledTimes(1)
  })

  it('shows non-blocking installing progress UI without Restart button when installing event arrives', async () => {
    const C = await freshApp()
    let eventCb: (e: any) => void = () => {}
    mocks.onEvent.mockImplementation((cb) => { eventCb = cb; return () => {} })
    render(h(C))
    await waitFor(() => expect(screen.queryByText('Loading...')).toBeNull())
    fireEvent.click(screen.getByTitle('Settings'))
    act(() => { eventCb({ type: 'installing' }) })
    expect(screen.getByText(/Installing update package/)).toBeTruthy()
    expect(document.querySelector('.update-progress-fill.indeterminate')).toBeTruthy()
    expect(screen.queryByText('Restart & Update')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Check for updates' })).toBeNull()
  })

  it('empty left .env renders an editable input line so user can type first content', async () => {
    const C = await freshApp([makeProject('1', 'demo')])
    mocks.projectsViewFile.mockResolvedValue({ fileName: '.env.prod', content: '', currentContent: '' })
    const { container } = render(h(C))
    await waitFor(() => expect(screen.getByText('DEMO')).toBeTruthy())
    fireEvent.click(screen.getByLabelText('View config: .env.dev'))
    await waitFor(() => expect(document.querySelectorAll('.compare-pane')[0].querySelectorAll('input').length).toBeGreaterThanOrEqual(1))
    const firstInput = document.querySelectorAll('.compare-pane')[0].querySelector('input') as HTMLInputElement
    fireEvent.change(firstInput, { target: { value: 'FIRST=1' } })
    fireEvent.click(sideSave('left'))
    await waitFor(() => expect(mocks.projectsSaveFile).toHaveBeenCalledWith('1', '.env', 'FIRST=1'))
  })

  it('disables right file dropdown while loading to prevent switching races, then allows switching after load', async () => {
    const C = await freshApp([makeProject('1', 'demo')])
    let resolveA!: (v: any) => void
    mocks.projectsViewFile.mockImplementation((_id: string, f: string) => {
      if (f === '.env.prod') return Promise.resolve({ fileName: f, content: 'FROM_PROD=1\n', currentContent: 'CUR=1\n' })
      return new Promise((res) => { resolveA = res })
    })
    render(h(C))
    await waitFor(() => expect(screen.getByText('DEMO')).toBeTruthy())
    fireEvent.click(screen.getByLabelText('View config: .env.dev'))
    expect(resolveA).toBeTruthy()
    resolveA({ fileName: '.env.dev', content: 'FIRST=1\n', currentContent: 'CUR=1\n' })
    await waitFor(() => {
      const vals = Array.from(document.querySelectorAll('.compare-pane')[1].querySelectorAll('input')).map(i => (i as HTMLInputElement).value)
      expect(vals).toEqual(['FIRST=1'])
    })
    const sel = screen.getByRole('combobox') as HTMLSelectElement
    expect(sel.disabled).toBe(false)
    fireEvent.change(sel, { target: { value: '.env.prod' } })
    await waitFor(() => {
      const vals = Array.from(document.querySelectorAll('.compare-pane')[1].querySelectorAll('input')).map(i => (i as HTMLInputElement).value)
      expect(vals).toEqual(['FROM_PROD=1'])
    })
  })

  it('regression: bulk overwrite right .env.test into left .env preserves exact bytes; in-use follows stored selection', async () => {
    let diskEnv = 'APP_ENV=local\n'
    const diskTest = 'APP_ENV=test\n'
    const files = ['.env.dev', '.env.test']
    const C = await freshApp()
    mocks.projectsList.mockResolvedValue([{ ...makeProject('1', 'demo'), envFiles: files, activeEnvFile: '.env.dev' }])
    mocks.projectsViewFile.mockImplementation(async (_id: string, f: string) => ({ fileName: f, content: diskTest, currentContent: diskEnv }))
    mocks.projectsSaveFile.mockImplementation(async (_id: string, f: string, content: string) => {
      if (f === '.env') diskEnv = content
      return { success: true }
    })
    mocks.projectsGet.mockImplementation(async () => ({ ...makeProject('1', 'demo'), envFiles: files, appEnv: diskEnv.trim(), activeEnvFile: '.env.dev' }))
    const { container } = render(h(C))
    await waitFor(() => expect(screen.getByText('DEMO')).toBeTruthy())
    fireEvent.click(screen.getByLabelText('View config: .env.test'))
    await waitFor(() => expect(screen.getByText('Copy all to left')).toBeTruthy())
    fireEvent.click(screen.getByText('Copy all to left'))
    fireEvent.click(sideSave('left'))
    await waitFor(() => expect(mocks.projectsSaveFile).toHaveBeenCalledTimes(1))
    expect(diskEnv).toBe(diskTest)
    await waitFor(() => {
      const inUseTags = container.querySelectorAll('.in-use-tag')
      expect(inUseTags.length).toBe(1)
      expect(inUseTags[0].closest('.env-file-item')?.querySelector('.env-file-name')?.textContent).toBe('.env.dev')
      expect(container.querySelectorAll('.match-tag').length).toBe(0)
    })
  })

  it('shows only one In use badge on the selected profile and no content-match badges', async () => {
    const C = await freshApp()
    mocks.projectsList.mockResolvedValue([{ ...makeProject('1', 'demo'), envFiles: ['.env.local', '.env.test'], activeEnvFile: '.env.test' }])
    const { container } = render(h(C))
    await waitFor(() => expect(container.querySelectorAll('.in-use-tag').length).toBe(1))
    expect(container.querySelectorAll('.match-tag').length).toBe(0)
    const inUseRow = container.querySelector('.in-use-tag')?.closest('.env-file-item')
    expect(inUseRow?.querySelector('.env-file-name')?.textContent).toBe('.env.test')
  })

  it('opens Settings, validates and auto-saves interval on blur without Save button', async () => {
    const C = await freshApp()
    render(h(C))
    await waitFor(() => expect(screen.queryByText('Loading...')).toBeNull())
    fireEvent.click(screen.getByTitle('Settings'))
    await waitFor(() => expect(screen.getByRole('spinbutton')).toBeTruthy())
    const input = screen.getByRole('spinbutton') as HTMLInputElement
    expect(input.value).toBe('10000')
    fireEvent.change(input, { target: { value: '100' } })
    fireEvent.blur(input)
    expect(screen.getByText('Interval must be an integer between 500 and 60000 ms.')).toBeTruthy()
    expect(mocks.settingsSet).not.toHaveBeenCalled()
    fireEvent.change(input, { target: { value: '5000' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(mocks.settingsSet).toHaveBeenCalledWith({ wslPollInterval: 5000 }))
    expect(screen.getByRole('spinbutton')).toBeTruthy()
    // Dirty interval committed even on Escape close (no blur beforehand)
    fireEvent.change(input, { target: { value: '7000' } })
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('spinbutton')).toBeNull()
    await waitFor(() => expect(mocks.settingsSet).toHaveBeenCalledWith({ wslPollInterval: 7000 }))
  })

  it('applies Chinese and English switching in Settings immediately without Save and persists', async () => {
    const C = await freshApp()
    mocks.settingsGet.mockResolvedValue({ wslPollInterval: 10000, language: 'auto' })
    mocks.settingsSet.mockImplementation(async (s) => ({ wslPollInterval: 10000, language: s.language || 'auto' }))
    render(h(C))
    await waitFor(() => expect(screen.queryByText('Loading...')).toBeNull())
    fireEvent.click(screen.getByTitle('Settings'))
    const select = screen.getByRole('combobox') as HTMLSelectElement
    expect(select.value).toBe('auto')

    fireEvent.change(select, { target: { value: 'zh' } })
    expect(screen.getByText('界面语言')).toBeTruthy()
    expect(screen.queryByText('保存')).toBeNull()
    await waitFor(() => expect(mocks.settingsSet).toHaveBeenCalledWith({ language: 'zh' }))

    // Close via Esc keeps Chinese applied
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByText('界面语言')).toBeNull()
    expect(screen.getByTitle('添加项目')).toBeTruthy()

    // Switch back to English immediately
    fireEvent.click(screen.getByTitle('设置'))
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'en' } })
    await waitFor(() => expect(mocks.settingsSet).toHaveBeenCalledWith({ language: 'en' }))
    expect(screen.getByTitle('Settings')).toBeTruthy()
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
    fireEvent.blur(input)
    await waitFor(() => expect(screen.getByText('bad interval')).toBeTruthy())
  })

  it('shows App Info at the top of Settings (no header icon), with external link and path copy toast', async () => {
    const C = await freshApp()
    Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } })
    const { container } = render(h(C))
    await waitFor(() => expect(screen.queryByText('Loading...')).toBeNull())
    // Header info icon removed
    expect(screen.queryByTitle('App info')).toBeNull()

    fireEvent.click(screen.getByTitle('Settings'))
    await waitFor(() => expect(screen.getByText('App info')).toBeTruthy())
    const dlgHtml = (container.querySelector('.settings-dialog') as HTMLElement).innerHTML
    expect(dlgHtml.indexOf('>App info<')).toBeGreaterThan(-1)
    expect(dlgHtml.indexOf('>Language<')).toBeGreaterThan(dlgHtml.indexOf('>App info<'))

    expect((container.querySelector('.settings-info-section .info-value') as HTMLElement)?.textContent).toBe('v1.2.3')
    fireEvent.click(screen.getByText('GitHub'))
    expect(mocks.appOpenExternal).toHaveBeenCalledWith('https://github.com/x')

    fireEvent.click(screen.getAllByText('Copy')[0])
    expect(await screen.findByText('Project path copied to clipboard')).toBeTruthy()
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

  it('theme defaults to auto (light/dark) and applies + persists immediately in Settings', async () => {
    const C = await freshApp()
    render(h(C))
    await waitFor(() => expect(screen.queryByText('Loading...')).toBeNull())
    expect(document.documentElement.dataset.theme).toBe('light')

    fireEvent.click(screen.getByTitle('Settings'))
    fireEvent.click(screen.getByText('Dark'))
    expect(document.documentElement.dataset.theme).toBe('dark')
    await waitFor(() => expect(mocks.settingsSet).toHaveBeenCalledWith({ theme: 'dark' }))

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(document.documentElement.dataset.theme).toBe('dark')
  })

  it('autoCheckUpdates toggle in Settings is applied and persisted immediately', async () => {
    const C = await freshApp()
    mocks.settingsGet.mockResolvedValue({ wslPollInterval: 10000, language: 'auto', autoCheckUpdates: true, theme: 'auto' })
    render(h(C))
    await waitFor(() => expect(screen.queryByText('Loading...')).toBeNull())
    fireEvent.click(screen.getByTitle('Settings'))
    const cb = screen.getByRole('checkbox') as HTMLInputElement
    expect(cb.checked).toBe(true)
    fireEvent.click(cb)
    expect(cb.checked).toBe(false)
    await waitFor(() => expect(mocks.settingsSet).toHaveBeenCalledWith({ autoCheckUpdates: false }))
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
