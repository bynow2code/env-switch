import { describe, it, expect } from 'vitest'
import { resolveSystemdRunPath, planRelaunch } from '../../src/main/updater/linuxRelaunch'

describe('resolveSystemdRunPath', () => {
  it('returns the verified absolute path only with DBUS session and binary', () => {
    expect(resolveSystemdRunPath({ exists: (p) => p === '/usr/bin/systemd-run', env: { DBUS_SESSION_BUS_ADDRESS: 'x' } }))
      .toBe('/usr/bin/systemd-run')
    expect(resolveSystemdRunPath({ exists: (p) => p === '/bin/systemd-run', env: { DBUS_SESSION_BUS_ADDRESS: 'x' } }))
      .toBe('/bin/systemd-run')
    expect(resolveSystemdRunPath({ exists: () => true, env: {} })).toBeNull()
  })
})

describe('planRelaunch', () => {
  it('falls back to direct target when systemd-run unavailable', () => {
    expect(planRelaunch({ target: '/opt/App.AppImage', unitName: 'u', hasSystemdRun: false, env: {} }))
      .toEqual({ command: '/opt/App.AppImage', args: [] })
  })

  it('builds systemd-run --user --collect --no-block with passthrough env', () => {
    const plan = planRelaunch({
      target: '/opt/App.AppImage',
      unitName: 'envswitch-relaunch-123',
      hasSystemdRun: true,
      env: { DISPLAY: ':0', XAUTHORITY: '/home/u/.Xauthority', WAYLAND_DISPLAY: '', OTHER: 'x' }
    })
    expect(plan.command).toBe('systemd-run')
    expect(plan.args).toEqual([
      '--user', '--collect', '--no-block', '--unit=envswitch-relaunch-123',
      '--setenv=DISPLAY=:0', '--setenv=XAUTHORITY=/home/u/.Xauthority',
      '/opt/App.AppImage'
    ])
  })

  it('uses the verified systemd-run absolute path when provided', () => {
    const plan = planRelaunch({
      target: '/opt/App.AppImage',
      unitName: 'u',
      hasSystemdRun: true,
      systemdRunPath: '/usr/bin/systemd-run',
      env: {}
    })
    expect(plan.command).toBe('/usr/bin/systemd-run')
  })
})
