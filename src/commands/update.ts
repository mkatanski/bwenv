import type { ParsedArgs } from '../args'
import { openVault } from '../bitwarden'
import type { Context } from '../context'
import { BwenvError } from '../errors'
import { folderName } from '../manifest'
import { obtainValue } from '../value-source'
import {
  assertFromFileMatches,
  declaredTarget,
  envSuffix,
  writeLocal,
} from '../variable'
import {
  assertNoteUnchanged,
  noteText,
  obtainWholeFileValue,
  writeWholeFile,
} from '../whole-file'

export async function runUpdate(
  ctx: Context,
  args: ParsedArgs,
): Promise<number> {
  const target = declaredTarget(ctx.cwd, ctx.home, args)
  const { name, spec } = target
  const wholeFile = spec.wholeFile === true
  if (args.flags.force && !wholeFile) {
    throw new BwenvError('--force applies only to whole-file variables.', 2)
  }
  assertFromFileMatches(target, args.flags.fromFile, ctx.statePath)
  const wholeText = wholeFile
    ? await obtainWholeFileValue(ctx, target, 'update', args.flags.fromFile)
    : null
  const project = target.loaded.manifest.project

  const vault = await openVault({
    env: ctx.env,
    isTTY: ctx.isTTY,
    ownerCommand: `bwenv update ${name}${envSuffix(target)}`,
    stderr: ctx.stderr,
  })
  const folderId = await vault.folderId(project, false)
  const items = folderId === null ? [] : await vault.items(folderId)
  const item = vault.findItem(items, target.item)
  if (item === null) {
    const addFlags = wholeFile ? ' --whole-file' : envSuffix(target)
    throw new BwenvError(
      `${name} is not in Bitwarden yet. Use: bwenv add ${name}${addFlags}`,
    )
  }

  const where = folderName(project)
  if (wholeText !== null) {
    assertNoteUnchanged(target, noteText(name, item), ctx.statePath, {
      force: args.flags.force,
      fromFile: args.flags.fromFile,
    })
    await vault.updateNote(item, wholeText)
    writeWholeFile(target, wholeText, ctx.statePath)
    ctx.stdout.write(
      `Updated ${name} in Bitwarden (${where}) and in ${spec.file}. Bitwarden keeps no earlier version of a note.\n`,
    )
    return 0
  }

  const value = await obtainValue(ctx, name, args.flags.fromFile, target.path)
  await vault.updateValue(item, value)

  const vaultOnly = writeLocal(target, value, ctx.statePath)
  ctx.stdout.write(
    vaultOnly === null
      ? `Updated ${name} in Bitwarden (${where}) and in ${spec.file}.\n`
      : `Updated ${name} in Bitwarden (${where}).\n${vaultOnly}\n`,
  )
  return 0
}
