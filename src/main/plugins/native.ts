import { NATIVE_PLUGIN } from '../../shared/builtin-plugins'
import { installBuild } from '../backend/installer'
import { launchGame } from '../backend/launcher'
import type { LauncherPlugin } from './types'
import { parseEnv, splitCommand } from './util'

/** Games made for the OS the launcher runs on: unpack, then start the executable. */
export const nativePlugin: LauncherPlugin = {
  descriptor: NATIVE_PLUGIN,
  async check() {
    return { state: 'ready' }
  },
  async install(job, ctx) {
    await installBuild({ ...job, verify: ctx.config.verifyChecksums !== false })
  },
  /** Also starts "direct" launch scenarios: the executable or script itself, with the job's environment. */
  async launch(job, ctx) {
    return launchGame({
      installDir: job.installDir,
      executable: job.executable,
      args: job.args,
      platform: ctx.host.platform,
      cwd: job.cwd,
      wrapper: typeof ctx.config.wrapper === 'string' ? splitCommand(ctx.config.wrapper) : undefined,
      env: { ...parseEnv(ctx.config.env), ...job.env }
    })
  }
}
