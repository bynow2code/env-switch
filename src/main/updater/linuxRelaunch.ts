/** Linux 更新后的重新拉起新版本（对齐 easy-ops）。
 * Deepin 等桌面用 systemd transient unit 的 cgroup 管理 GUI 应用；electron-updater 在退出前
 * spawn 新 AppImage，新进程继承同一 cgroup，应用一退 unit 变 inactive，systemd 按
 * KillMode=control-group 清场，新实例被一起 SIGKILL。spawn(detached) 只换 session 换不了 cgroup。
 * 因此能连上 user manager 时用 systemd-run --user --collect 起独立 unit，否则退回 detached spawn。
 */
const PASSTHROUGH_ENV = ['DISPLAY', 'XAUTHORITY', 'WAYLAND_DISPLAY'] as const

export interface RelaunchPlan {
  command: string
  args: string[]
}

export function resolveSystemdRunPath(input: {
  exists: (filePath: string) => boolean
  env: Record<string, string | undefined>
}): string | null {
  if (!input.env['DBUS_SESSION_BUS_ADDRESS']) return null
  if (input.exists('/usr/bin/systemd-run')) return '/usr/bin/systemd-run'
  if (input.exists('/bin/systemd-run')) return '/bin/systemd-run'
  return null
}

export function canUseSystemdRun(input: { exists: (filePath: string) => boolean; env: Record<string, string | undefined> }): boolean {
  return resolveSystemdRunPath(input) !== null
}

export function planRelaunch(input: {
  target: string
  unitName: string
  hasSystemdRun: boolean
  env: Record<string, string | undefined>
  systemdRunPath?: string | null
}): RelaunchPlan {
  if (!input.hasSystemdRun) return { command: input.target, args: [] }
  // 用验证过的绝对路径，避免 PATH 前段被同名程序劫持
  const command = input.systemdRunPath || 'systemd-run'
  // --no-block：任务入队即返回，调用方是马上要退出的进程，不能久等
  const args = ['--user', '--collect', '--no-block', `--unit=${input.unitName}`]
  for (const name of PASSTHROUGH_ENV) {
    const value = input.env[name]
    if (value) args.push(`--setenv=${name}=${value}`)
  }
  args.push(input.target)
  return { command, args }
}
