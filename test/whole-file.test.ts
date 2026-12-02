import { beforeAll, describe, expect, test } from 'bun:test'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { Readable } from 'node:stream'

import type { Context } from '../src/context'
import { BwenvError } from '../src/errors'
import { loadManifest } from '../src/manifest'
import { statePath } from '../src/state'
import { targetOf, type Target } from '../src/variable'
import {
  assertNoteUnchanged,
  obtainWholeFileValue,
  wholeFileText,
  writeWholeFile,
} from '../src/whole-file'
import {
  FAKE_BW,
  makeSandbox,
  readVault,
  rejectionOf,
  runCli,
  seedItems,
  seedNotes,
  writeVault,
  type Sandbox,
} from './helpers'

beforeAll(() => {
  chmodSync(FAKE_BW, 0o755)
})

test("is-secret still protects a whole-file variable's file when bwenv.json breaks the rules", async () => {
  const sandbox = makeSandbox({
    project: 'p',
    variables: {
      T: { file: '~/.terms', wholeFile: true, perEnvironment: true },
    },
  })
  const result = await runCli(sandbox, [
    'is-secret',
    join(sandbox.home, '.terms'),
  ])
  expect(result.code).toBe(0)
})

const WHOLE = {
  project: 'p',
  variables: { T: { file: '~/.config/x/terms', wholeFile: true } },
}

function bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text)
}

function refusal(fn: () => unknown): BwenvError {
  try {
    fn()
  } catch (error) {
    if (error instanceof BwenvError) return error
    throw error
  }
  throw new Error('expected a BwenvError, nothing was thrown')
}

function wholeTarget(sandbox: Sandbox): Target {
  const loaded = loadManifest(sandbox.project)
  const spec = loaded.manifest.variables.T
  if (spec === undefined) throw new Error('no T in the manifest')
  return targetOf(loaded, 'T', spec, undefined, sandbox.home)
}

function contextFor(
  sandbox: Sandbox,
  options: { isTTY: boolean; stdin: string },
): Context {
  return {
    cwd: sandbox.project,
    home: sandbox.home,
    env: {},
    isTTY: options.isTTY,
    stdin: Readable.from([Buffer.from(options.stdin)]),
    stdout: { write: () => true },
    stderr: { write: () => true },
    statePath: stateFile(sandbox),
  }
}

function stateFile(sandbox: Sandbox): string {
  return statePath({ XDG_STATE_HOME: sandbox.stateHome }, sandbox.home)
}

test('wholeFileText keeps the text exactly', () => {
  for (const text of ['# a\r\n/\\bx\\b/i\r\nlast', 'a\n']) {
    expect(wholeFileText(bytes(text), 'T', 'stdin')).toBe(text)
  }
})

test('wholeFileText refuses an empty file, a NUL byte and invalid UTF-8', () => {
  const empty = refusal(() => wholeFileText(new Uint8Array(), 'T', 'stdin'))
  expect(empty.exitCode).toBe(2)
  expect(empty.message).toContain('is empty')
  for (const input of [[0x61, 0x00], [0xff]]) {
    const error = refusal(() =>
      wholeFileText(new Uint8Array(input), 'T', 'stdin'),
    )
    expect(error.exitCode).toBe(2)
    expect(error.message).toContain('is not UTF-8 text')
  }
})

test('wholeFileText counts the limit in bytes', () => {
  const fits = 'ż'.repeat(3500)
  expect(wholeFileText(bytes(fits), 'T', 'stdin')).toBe(fits)
  const error = refusal(() =>
    wholeFileText(bytes('ż'.repeat(3501)), 'T', 'stdin'),
  )
  expect(error.exitCode).toBe(2)
  expect(error.message).toContain('is 7002 bytes')
  expect(error.message).not.toContain('ż')
})

test('obtainWholeFileValue refuses a TTY without --from-file', async () => {
  const sandbox = makeSandbox(WHOLE)
  const error = await rejectionOf(
    obtainWholeFileValue(
      contextFor(sandbox, { isTTY: true, stdin: '' }),
      wholeTarget(sandbox),
      'add',
      false,
    ),
  )
  expect(error).toBeInstanceOf(BwenvError)
  expect(error instanceof BwenvError ? error.exitCode : 0).toBe(2)
  expect(error.message).toContain('cannot be typed at a prompt')
})

test("obtainWholeFileValue keeps stdin's trailing newline", async () => {
  const sandbox = makeSandbox(WHOLE)
  const value = await obtainWholeFileValue(
    contextFor(sandbox, { isTTY: false, stdin: 'a\n' }),
    wholeTarget(sandbox),
    'add',
    false,
  )
  expect(value).toBe('a\n')
})

test('assertNoteUnchanged passes only for the text bwenv last wrote here, or with force', () => {
  const sandbox = makeSandbox(WHOLE)
  const target = wholeTarget(sandbox)
  const state = stateFile(sandbox)
  const flags = { force: false, fromFile: true }
  const never = refusal(() => {
    assertNoteUnchanged(target, 'a\n', state, flags)
  })
  expect(never.message).toContain('was never synced here')
  expect(() => {
    assertNoteUnchanged(target, 'a\n', state, { ...flags, force: true })
  }).not.toThrow()

  writeWholeFile(target, 'a\n', state)
  expect(() => {
    assertNoteUnchanged(target, 'a\n', state, flags)
  }).not.toThrow()
  expect(() => {
    assertNoteUnchanged(target, 'edited in Bitwarden\n', state, flags)
  }).toThrow('changed in Bitwarden')
})

const TERMS = '# terms\n/\\bacme\\b/i\nacme-widgets\n'
const EMPTY = { project: 'p', variables: {} }

function writeHomeFile(sandbox: Sandbox, text: string): string {
  const dir = join(sandbox.home, '.config', 'x')
  mkdirSync(dir, { recursive: true })
  const path = join(dir, 'terms')
  writeFileSync(path, text)
  return path
}

function vaultItem(sandbox: Sandbox, name: string): Record<string, unknown> {
  const item = readVault(sandbox).items.find((each) => each.name === name)
  if (item === undefined) throw new Error(`no ${name} in the vault`)
  return item
}

function manifestOf(sandbox: Sandbox): unknown {
  return JSON.parse(readFileSync(join(sandbox.project, 'bwenv.json'), 'utf8'))
}

const ADD_T = ['add', 'T', '--whole-file', '--file', '~/.config/x/terms']

describe('add', () => {
  test('add --whole-file --from-file stores the file in a Secure Note and declares it', async () => {
    const sandbox = makeSandbox(EMPTY)
    writeHomeFile(sandbox, TERMS)
    const result = await runCli(sandbox, [...ADD_T, '--from-file'])
    expect(result.code).toBe(0)
    expect(vaultItem(sandbox, 'p/T')).toMatchObject({ type: 2, notes: TERMS })
    expect(manifestOf(sandbox)).toEqual({
      project: 'p',
      variables: { T: { file: '~/.config/x/terms', wholeFile: true } },
    })
    expect(`${result.stdout}${result.stderr}`).not.toContain('acme')
  })

  test('add --whole-file takes stdin exactly', async () => {
    const sandbox = makeSandbox(EMPTY)
    const result = await runCli(sandbox, ADD_T, { stdin: 'a\nb\n' })
    expect(result.code).toBe(0)
    expect(vaultItem(sandbox, 'p/T')).toMatchObject({ notes: 'a\nb\n' })
    expect(
      readFileSync(join(sandbox.home, '.config', 'x', 'terms'), 'utf8'),
    ).toBe('a\nb\n')
  })

  test('add refuses --whole-file with --env', async () => {
    const sandbox = makeSandbox(EMPTY)
    const result = await runCli(sandbox, [...ADD_T, '--env', 'local'], {
      stdin: 'a\n',
    })
    expect(result.code).toBe(2)
    expect(result.stderr).toContain('do not go together')
  })

  test('add refuses --whole-file on a declared KEY=value variable', async () => {
    const sandbox = makeSandbox({
      project: 'p',
      variables: { A: { file: '.dev.vars' } },
    })
    const result = await runCli(sandbox, ['add', 'A', '--whole-file'], {
      stdin: 'a\n',
    })
    expect(result.code).toBe(2)
    expect(result.stderr).toContain('drop --whole-file')
  })

  test('add refuses a declared whole-file variable without --whole-file', async () => {
    const sandbox = makeSandbox(WHOLE)
    const result = await runCli(sandbox, ['add', 'T'], { stdin: 'a\n' })
    expect(result.code).toBe(2)
    expect(result.stderr).toContain('add --whole-file')
  })

  test('add refuses a whole-file variable in a file another variable uses', async () => {
    const sandbox = makeSandbox({
      project: 'p',
      variables: { A: { file: '.dev.vars' } },
    })
    writeFileSync(join(sandbox.project, '.dev.vars'), 'A=1\n')
    const result = await runCli(sandbox, [
      'add',
      'T',
      '--whole-file',
      '--file',
      '.dev.vars',
      '--from-file',
    ])
    expect(result.code).toBe(2)
    expect(result.stderr).toContain('A uses it too')
    expect(readVault(sandbox).items).toEqual([])
  })

  test('add refuses a whole-file path inside the project that git does not ignore', async () => {
    const sandbox = makeSandbox(EMPTY)
    writeFileSync(join(sandbox.project, 'terms.txt'), TERMS)
    const result = await runCli(sandbox, [
      'add',
      'T',
      '--whole-file',
      '--file',
      'terms.txt',
      '--from-file',
    ])
    expect(result.code).not.toBe(0)
    expect(result.stderr).toContain('is not ignored by git')
    expect(readVault(sandbox).items).toEqual([])
  })

  test('add refuses a file that is not text before anything reaches Bitwarden', async () => {
    const sandbox = makeSandbox(EMPTY)
    writeHomeFile(sandbox, 'a\u0000b')
    const result = await runCli(sandbox, [...ADD_T, '--from-file'])
    expect(result.code).toBe(2)
    expect(result.stderr).toContain('is not UTF-8 text')
    expect(readVault(sandbox).items).toEqual([])
  })
})

async function addedFrom(text: string): Promise<Sandbox> {
  const sandbox = makeSandbox(EMPTY)
  writeHomeFile(sandbox, text)
  const added = await runCli(sandbox, [...ADD_T, '--from-file'])
  if (added.code !== 0) throw new Error(added.stderr)
  return sandbox
}

function editNote(sandbox: Sandbox, name: string, text: string): void {
  const vault = readVault(sandbox)
  const item = vault.items.find((each) => each.name === name)
  if (item === undefined) throw new Error(`no ${name} in the vault`)
  item.notes = text
  writeVault(sandbox, vault)
}

describe('update', () => {
  test('update --from-file replaces the note after bwenv wrote the file here', async () => {
    const sandbox = await addedFrom('old\n')
    writeHomeFile(sandbox, 'new\n')
    const result = await runCli(sandbox, ['update', 'T', '--from-file'])
    expect(result.code).toBe(0)
    expect(vaultItem(sandbox, 'p/T')).toMatchObject({ notes: 'new\n' })
    expect(result.stdout).toContain('keeps no earlier version of a note')
    expect(`${result.stdout}${result.stderr}`).not.toContain('new\n')
  })

  test('update stops when the note changed in Bitwarden since bwenv wrote the file', async () => {
    const sandbox = await addedFrom('old\n')
    editNote(sandbox, 'p/T', 'edited in the app\n')
    writeHomeFile(sandbox, 'local edit\n')
    const stopped = await runCli(sandbox, ['update', 'T', '--from-file'])
    expect(stopped.code).toBe(1)
    expect(`${stopped.stdout}${stopped.stderr}`).toContain(
      'changed in Bitwarden',
    )
    expect(vaultItem(sandbox, 'p/T')).toMatchObject({
      notes: 'edited in the app\n',
    })
    const forced = await runCli(sandbox, [
      'update',
      'T',
      '--from-file',
      '--force',
    ])
    expect(forced.code).toBe(0)
    expect(vaultItem(sandbox, 'p/T')).toMatchObject({ notes: 'local edit\n' })
  })

  test('update stops on a machine that never synced the file', async () => {
    const sandbox = makeSandbox(WHOLE)
    seedNotes(sandbox, 'p', { 'p/T': 'from another machine\n' })
    writeHomeFile(sandbox, 'stale\n')
    const result = await runCli(sandbox, ['update', 'T', '--from-file'])
    expect(result.code).toBe(1)
    expect(result.stderr).toContain('was never synced here')
    expect(vaultItem(sandbox, 'p/T')).toMatchObject({
      notes: 'from another machine\n',
    })
  })

  test('update --force on a KEY=value variable is wrong usage', async () => {
    const sandbox = makeSandbox({
      project: 'p',
      variables: { A: { file: '.dev.vars' } },
    })
    seedItems(sandbox, 'p', { 'p/A': 'vax1' })
    const result = await runCli(sandbox, ['update', 'A', '--force'], {
      stdin: 'newx1\n',
    })
    expect(result.code).toBe(2)
    expect(result.stderr).toContain('applies only to whole-file variables')
    expect(vaultItem(sandbox, 'p/A')).toMatchObject({
      login: { password: 'vax1' },
    })
  })

  test('update stops when the item is a Login', async () => {
    const sandbox = makeSandbox(WHOLE)
    seedItems(sandbox, 'p', { 'p/T': 'a login' })
    writeHomeFile(sandbox, 'text\n')
    const result = await runCli(sandbox, ['update', 'T', '--from-file'])
    expect(result.code).toBe(1)
    expect(result.stderr).toContain('p/T')
    expect(result.stderr).toContain('Secure Note')
  })
})

function homeFile(sandbox: Sandbox): string {
  return join(sandbox.home, '.config', 'x', 'terms')
}

describe('sync', () => {
  const NOTE = '# a\r\nb'

  function noted(manifest: unknown = WHOLE): Sandbox {
    const sandbox = makeSandbox(manifest)
    seedNotes(sandbox, 'p', { 'p/T': NOTE })
    return sandbox
  }

  test('sync restores a whole file byte for byte on a fresh machine', async () => {
    const sandbox = noted()
    expect(existsSync(join(sandbox.home, '.config', 'x'))).toBe(false)
    const result = await runCli(sandbox, ['sync'])
    expect(result.code).toBe(0)
    expect(readFileSync(homeFile(sandbox))).toEqual(Buffer.from(NOTE))
    expect(statSync(homeFile(sandbox)).mode & 0o777).toBe(0o600)
    expect(result.stdout).toContain('T  written')
    expect(result.stdout).not.toContain('# a')
  })

  test('a second sync is unchanged', async () => {
    const sandbox = noted()
    await runCli(sandbox, ['sync'])
    const again = await runCli(sandbox, ['sync'])
    expect(again.code).toBe(0)
    expect(again.stdout).toContain('T  unchanged')
  })

  test("sync leaves a hand-edited whole file alone, and --force takes Bitwarden's", async () => {
    const sandbox = noted()
    await runCli(sandbox, ['sync'])
    writeHomeFile(sandbox, 'hand edit\n')
    const conflict = await runCli(sandbox, ['sync'])
    expect(conflict.code).toBe(1)
    expect(conflict.stdout).toContain('conflict')
    expect(readFileSync(homeFile(sandbox), 'utf8')).toBe('hand edit\n')
    const forced = await runCli(sandbox, ['sync', '--force'])
    expect(forced.code).toBe(0)
    expect(readFileSync(homeFile(sandbox), 'utf8')).toBe(NOTE)
  })

  test('sync reports a missing note', async () => {
    const sandbox = makeSandbox(WHOLE)
    const result = await runCli(sandbox, ['sync'])
    expect(result.code).toBe(1)
    expect(result.stdout).toContain('bwenv add T --whole-file --from-file')
  })

  test('sync reports a Login item where a note belongs on that row only', async () => {
    const sandbox = makeSandbox({
      project: 'p',
      variables: {
        A: { file: '.dev.vars' },
        T: { file: '~/.config/x/terms', wholeFile: true },
      },
    })
    seedItems(sandbox, 'p', { 'p/A': 'vax1', 'p/T': 'a login' })
    const result = await runCli(sandbox, ['sync'])
    expect(result.code).toBe(1)
    expect(readFileSync(join(sandbox.project, '.dev.vars'), 'utf8')).toBe(
      'A=vax1\n',
    )
    const row = result.stdout.split('\n').find((line) => line.includes('  T  '))
    expect(row).toContain('Secure Note')
    expect(existsSync(homeFile(sandbox))).toBe(false)
  })

  test('sync --env staging leaves whole-file variables out and says so', async () => {
    const sandbox = noted({
      project: 'p',
      defaultEnvironment: 'local',
      variables: { T: { file: '~/.config/x/terms', wholeFile: true } },
    })
    const result = await runCli(sandbox, ['sync', '--env', 'staging'])
    expect(result.code).toBe(0)
    expect(result.stdout).toContain('one version')
    expect(existsSync(homeFile(sandbox))).toBe(false)
  })

  test('a KEY=value variable whose item is a Secure Note reads as missing, as before', async () => {
    const sandbox = makeSandbox({
      project: 'p',
      variables: { A: { file: '.dev.vars' } },
    })
    seedNotes(sandbox, 'p', { 'p/A': 'a note' })
    const result = await runCli(sandbox, ['sync'])
    expect(result.stdout).toContain('A  not in Bitwarden')
  })
})

describe('list', () => {
  const HINTED = {
    project: 'p',
    variables: {
      T: { file: '~/.config/x/terms', wholeFile: true, how: 'the terms' },
    },
  }

  test('list shows a whole file as set or missing, never its text', async () => {
    const sandbox = makeSandbox(HINTED)
    const before = await runCli(sandbox, ['list'])
    expect(before.code).toBe(0)
    expect(before.stdout).toContain('~/.config/x/terms  (whole file)')
    expect(before.stdout).toContain('T  missing — the terms')

    writeHomeFile(sandbox, 'A=1\n')
    const after = await runCli(sandbox, ['list'])
    expect(after.stdout).toContain('T  set')
    expect(after.stdout).not.toContain('not declared')
    expect(after.stdout).not.toContain('A=1')
  })

  test('list --vault compares whole texts', async () => {
    const sandbox = makeSandbox(WHOLE)
    seedNotes(sandbox, 'p', { 'p/T': 'x\n' })
    await runCli(sandbox, ['sync'])
    expect((await runCli(sandbox, ['list', '--vault'])).stdout).toContain(
      'T  set · same',
    )
    writeHomeFile(sandbox, 'y\n')
    expect((await runCli(sandbox, ['list', '--vault'])).stdout).toContain(
      'T  set · differs',
    )

    const empty = makeSandbox(WHOLE)
    writeHomeFile(empty, 'y\n')
    expect((await runCli(empty, ['list', '--vault'])).stdout).toContain(
      'T  set · not in vault',
    )

    const login = makeSandbox(WHOLE)
    seedItems(login, 'p', { 'p/T': 'a login' })
    writeHomeFile(login, 'y\n')
    expect((await runCli(login, ['list', '--vault'])).stdout).toContain(
      'T  set · not a Secure Note in vault',
    )
  })
})

describe('rm', () => {
  test('rm deletes the note to the trash, the file and the manifest entry', async () => {
    const sandbox = makeSandbox(WHOLE)
    seedNotes(sandbox, 'p', { 'p/T': 'x\n' })
    await runCli(sandbox, ['sync'])
    const result = await runCli(sandbox, ['rm', 'T', '--yes'])
    expect(result.code).toBe(0)
    expect(result.stdout).toContain('trash for 30 days')
    expect(vaultItem(sandbox, 'p/T').deletedDate).toBeDefined()
    expect(existsSync(homeFile(sandbox))).toBe(false)
    expect(manifestOf(sandbox)).toEqual({ project: 'p', variables: {} })
  })

  test('rm stops when the item is a Login', async () => {
    const sandbox = makeSandbox(WHOLE)
    seedItems(sandbox, 'p', { 'p/T': 'a login' })
    writeHomeFile(sandbox, 'x\n')
    const result = await runCli(sandbox, ['rm', 'T', '--yes'])
    expect(result.code).toBe(1)
    expect(result.stderr).toContain('Secure Note')
    expect(vaultItem(sandbox, 'p/T').deletedDate).toBeUndefined()
    expect(existsSync(homeFile(sandbox))).toBe(true)
  })
})

describe('fixes after the review', () => {
  test('sync never empties a whole file from an empty note', async () => {
    for (const emptied of ['', null]) {
      const sandbox = makeSandbox(WHOLE)
      seedNotes(sandbox, 'p', { 'p/T': 'precious\n' })
      await runCli(sandbox, ['sync'])
      const vault = readVault(sandbox)
      const item = vault.items.find((each) => each.name === 'p/T')
      if (item === undefined) throw new Error('no p/T')
      item.notes = emptied
      writeVault(sandbox, vault)
      const result = await runCli(sandbox, ['sync'])
      expect(result.code).toBe(1)
      expect(result.stdout).toContain('the note in Bitwarden is empty')
      expect(readFileSync(homeFile(sandbox), 'utf8')).toBe('precious\n')
    }
  })

  test('add refuses an oversize file before bw runs', async () => {
    const sandbox = makeSandbox(EMPTY)
    writeHomeFile(sandbox, 'a'.repeat(7001))
    const result = await runCli(sandbox, [...ADD_T, '--from-file'])
    expect(result.code).toBe(2)
    expect(readVault(sandbox).calls).toEqual([])
  })

  test('update refuses an oversize file before bw runs', async () => {
    const sandbox = makeSandbox(WHOLE)
    seedNotes(sandbox, 'p', { 'p/T': 'x\n' })
    writeHomeFile(sandbox, 'a'.repeat(7001))
    const result = await runCli(sandbox, ['update', 'T', '--from-file'])
    expect(result.code).toBe(2)
    expect(readVault(sandbox).calls).toEqual([])
  })

  test('update --from-file after a sync passes the guard', async () => {
    const sandbox = makeSandbox(WHOLE)
    seedNotes(sandbox, 'p', { 'p/T': 'synced\n' })
    await runCli(sandbox, ['sync'])
    writeHomeFile(sandbox, 'edited here\n')
    const result = await runCli(sandbox, ['update', 'T', '--from-file'])
    expect(result.code).toBe(0)
    expect(vaultItem(sandbox, 'p/T')).toMatchObject({ notes: 'edited here\n' })
  })
})
