// Compile the production directory callbacks into a tiny, silent test program.
// No install or uninstall sections, registry writes, shortcuts or user files.
import { execFileSync, spawnSync } from 'node:child_process'
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  readFileSync,
} from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { strict as assert } from 'node:assert'
import { load } from 'js-yaml'
import { getMakeNsisPath } from 'app-builder-lib/out/toolsets/windows.js'

const config = load(readFileSync('electron-builder.yml', 'utf8'))
const { nsis } = config
assert.equal(nsis.oneClick, false)
assert.equal(nsis.allowToChangeInstallationDirectory, true)
assert.equal(nsis.perMachine, false)
assert.equal(nsis.deleteAppDataOnUninstall, false)
const folder =
  process.env.ELECTRON_BUILDER_NSIS_DIR ||
  join(dirname((await getMakeNsisPath(config.toolsets.nsis)).path), 'windows')
const compiler = join(folder, 'Bin', 'makensis.exe')
const templates = resolve('node_modules/app-builder-lib/templates/nsis')
const temp = mkdtempSync(join(tmpdir(), 'tickroom-dir-'))
try {
  const path = join(temp, 'program')
  const old = join(temp, 'tickroom-studio')
  const other = join(temp, '资料文件夹')
  const nested = join(temp, 'custom folder', '刻间')
  for (const dir of [path, old, other]) mkdirSync(dir)
  writeFileSync(join(old, 'installed.txt'), 'old')
  writeFileSync(join(other, 'keep.txt'), 'keep')
  const exe = join(temp, 'check.exe')
  const script = join(temp, 'check.nsi')
  const quote = (s) => s.replaceAll('$', () => '$$')
  const check = (value, expected, code) => `
    StrCpy $INSTDIR "${value}"
    Call TickroomCheckDirectory
    StrCmp $1 "${expected}" +3
    SetErrorLevel ${code}
    Quit
  `
  const source = String.raw`
    Unicode true
    Name "Tickroom directory tests"
    SilentInstall silent
    RequestExecutionLevel user
    OutFile "${quote(exe)}"
    !addincludedir "${quote(join(templates, 'include'))}"
    !include LogicLib.nsh
    !include StdUtils.nsh
    !include "${quote(join(templates, 'multiUser.nsh'))}"
    !include "${quote(resolve(nsis.include))}"
    LangString TickroomInvalid 1033 "Invalid"
    !define MUI_PAGE_CUSTOMFUNCTION_PRE instFilesPre
    Function instFilesPre
      StrCpy $INSTDIR "$INSTDIR\Tickroom Studio"
    FunctionEnd
    !insertmacro customPageAfterChangeDir
    Section
      !insertmacro GetDParameter $R0
      StrCmp $R0 "${quote(path)}" +3
      SetErrorLevel 10
      Quit
      StrCpy $INSTDIR $R0
      Call TickroomInstallPre
      StrCmp $INSTDIR "${quote(path)}" +3
      SetErrorLevel 11
      Quit
      StrCpy $perUserInstallationFolder "${quote(old)}"
      ${check(quote(old), 1, 12)}
      Call TickroomInstallPre
      StrCmp $INSTDIR "${quote(old)}" +3
      SetErrorLevel 13
      Quit
      ${check(quote(other), 0, 14)}
      ${check(quote(nested), 1, 15)}
      ${check('$APPDATA\\Tickroom Studio\\nested', 0, 16)}
      ${check('$APPDATA\\Tickroom Studio Dev\\nested', 0, 17)}
      SetErrorLevel 0
    SectionEnd
  `
  writeFileSync(script, '\uFEFF' + source)
  const options = { windowsHide: true, timeout: 20000 }
  execFileSync(compiler, ['/V2', script], options)
  const result = spawnSync(exe, ['/D=' + path], options)
  if (result.error) throw result.error
  assert.equal(
    result.status,
    0,
    'NSIS directory check failed with exit code ' + result.status,
  )
  assert.equal(readFileSync(join(other, 'keep.txt'), 'utf8'), 'keep')
  console.log(
    'NSIS directory checks passed for custom paths, legacy upgrades and protected data folders.',
  )
} finally {
  rmSync(temp, { recursive: true, force: true, maxRetries: 4 })
}
