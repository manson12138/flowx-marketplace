import { settingsPage } from './client.modules/page.js'

export const inject = ['slots', 'shell']

export function apply(ctx) {
  ctx.shell.registerPage({
    id: 'ios-simulator-helper',
    label: 'iOS 模拟器',
    order: 44,
    sidebar: true,
    iconPath: 'M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zm0 3v13h8V5H8zm3 15h2',
  }, () => settingsPage())
}
