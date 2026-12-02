import { readFileSync } from 'node:fs'
import type { Readable } from 'node:stream'

import type { VaultItem } from './bitwarden'
import type { Context } from './context'
import { BwenvError } from './errors'
import { writeSecretFile } from './files'
import { defaultEnvironment } from './manifest'
import { hashValue, loadState, recordValues, saveState } from './state'
import type { Target } from './variable'

export const WHOLE_FILE_MAX_BYTES = 7000

export function wholeFileText(
  bytes: Uint8Array,
  name: string,
  source: string,
): string {
  if (bytes.length === 0) {
    throw new BwenvError(`${name}: ${source} is empty. Nothing was written.`, 2)
  }
  if (bytes.length > WHOLE_FILE_MAX_BYTES) {
    throw new BwenvError(
      `${name}: ${source} is ${String(bytes.length)} bytes; a whole file can be at most ${String(WHOLE_FILE_MAX_BYTES)}. Nothing was written.`,
      2,
    )
  }
  const notText = new BwenvError(
    `${name}: ${source} is not UTF-8 text. bwenv keeps only text files whole. Nothing was written.`,
    2,
  )
  if (bytes.includes(0)) throw notText
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
      bytes,
    )
  } catch {
    throw notText
  }
}

async function readAll(stream: Readable): Promise<Uint8Array> {
  const chunks: Buffer[] = []
  for await (const chunk of stream as AsyncIterable<unknown>) {
    if (typeof chunk === 'string') chunks.push(Buffer.from(chunk))
    else if (chunk instanceof Uint8Array) chunks.push(Buffer.from(chunk))
  }
  return Buffer.concat(chunks)
}

function readFileBytes(path: string, file: string): Uint8Array {
  try {
    return readFileSync(path)
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      throw new BwenvError(
        `${file} does not exist, so --from-file has nothing to send.`,
      )
    }
    throw error
  }
}

export async function obtainWholeFileValue(
  ctx: Context,
  target: Target,
  command: 'add' | 'update',
  fromFile: boolean,
): Promise<string> {
  const { name, spec, path } = target
  if (fromFile) {
    return wholeFileText(readFileBytes(path, spec.file), name, spec.file)
  }
  if (ctx.isTTY) {
    const piped =
      command === 'add'
        ? `bwenv add ${name} --whole-file`
        : `bwenv update ${name}`
    throw new BwenvError(
      `${name} holds a whole file, which cannot be typed at a prompt. Use --from-file, or pipe it in: ${piped} < ${spec.file}`,
      2,
    )
  }
  return wholeFileText(await readAll(ctx.stdin), name, 'stdin')
}

export function writeWholeFile(
  target: Target,
  text: string,
  statePath: string,
): void {
  const { loaded, name, path } = target
  writeSecretFile(path, text)
  const state = loadState(statePath)
  recordValues(
    state,
    path,
    loaded.manifest.project,
    defaultEnvironment(loaded.manifest),
    { [name]: text },
  )
  saveState(statePath, state)
}

export function mismatchMessage(name: string, item: VaultItem): string {
  const found = item.kind === 'login' ? 'Login item' : 'different kind of item'
  return `${item.name} in Bitwarden is a ${found}, but bwenv.json says ${name} holds a whole file, which is kept in a Secure Note. Delete the item in Bitwarden, or fix bwenv.json.`
}

export function noteText(name: string, item: VaultItem): string {
  if (item.kind !== 'note') throw new BwenvError(mismatchMessage(name, item))
  return item.note ?? ''
}

export function assertNoteUnchanged(
  target: Target,
  current: string,
  statePath: string,
  flags: { force: boolean; fromFile: boolean },
): void {
  if (flags.force) return
  const recorded = loadState(statePath)[target.path]?.values[target.name]
  if (recorded === hashValue(current)) return
  const fromFile = flags.fromFile ? ' --from-file' : ''
  throw new BwenvError(
    `${target.name} changed in Bitwarden since bwenv last wrote ${target.spec.file} here, or was never synced here, and Bitwarden keeps no earlier version of a note. Take Bitwarden's first: bwenv sync · Overwrite it: bwenv update ${target.name}${fromFile} --force`,
  )
}
