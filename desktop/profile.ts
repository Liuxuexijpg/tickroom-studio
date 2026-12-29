import { join, resolve } from 'node:path'

// Choose the entire Electron profile before taking the single-instance lock.
// A packaged process must never honor a source-only flag or a test path.
export function desktopProfile(options: {
  appData: string
  packaged: boolean
  argv: string[]
  testProfile?: string
  selfTestDirectory?: string
}) {
  const development =
    !options.packaged && options.argv.includes('--tickroom-dev')
  const temporary =
    options.selfTestDirectory ||
    (!options.packaged && options.testProfile
      ? development
        ? join(resolve(options.testProfile), 'dev')
        : resolve(options.testProfile)
      : undefined)
  const directory =
    temporary ||
    join(
      options.appData,
      development ? 'Tickroom Studio Dev' : 'Tickroom Studio',
    )
  return { directory, development, isolated: !!temporary }
}
