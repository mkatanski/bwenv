import type { ParsedArgs } from '../args'
import { openVault } from '../bitwarden'
import type { Context } from '../context'
import { BwenvError } from '../errors'
import {
  assertWholeFileRules,
  fileFromCli,
  folderName,
  loadManifest,
  resolveFile,
  saveManifest,
  type LoadedManifest,
  type VariableSpec,
} from '../manifest'
import { obtainValue } from '../value-source'
import {
  assertFromFileMatches,
  envSuffix,
  singleName,
  targetOf,
  writeLocal,
} from '../variable'
import {
  mismatchMessage,
  obtainWholeFileValue,
  writeWholeFile,
} from '../whole-file'

function newSpec(
  args: ParsedArgs,
  name: string,
  loaded: LoadedManifest,
  ctx: Context,
): VariableSpec {
  const { file, how, env } = args.flags
  if (file === undefined) {
    throw new BwenvError(
      `${name} is not declared in bwenv.json. Pass --file <path> to declare it.`,
      2,
    )
  }
  const spec: VariableSpec = {
    file: fileFromCli(loaded, file, ctx.cwd, ctx.home).label,
  }
  if (how !== undefined) spec.how = how
  if (args.flags.wholeFile === true) {
    if (env !== undefined) {
      throw new BwenvError(
        '--whole-file and --env do not go together: a whole-file variable has one version.',
        2,
      )
    }
    spec.wholeFile = true
  } else if (env !== undefined) {
    spec.perEnvironment = true
  }
  return spec
}

function declaredSpec(
  args: ParsedArgs,
  name: string,
  declared: VariableSpec,
  loaded: LoadedManifest,
  ctx: Context,
): VariableSpec {
  const { file, how } = args.flags
  if (
    file !== undefined &&
    fileFromCli(loaded, file, ctx.cwd, ctx.home).path !==
      resolveFile(loaded, declared.file, ctx.home)
  ) {
    throw new BwenvError(
      `${name} is declared for ${declared.file} in bwenv.json, not ${file}.`,
      2,
    )
  }
  if (how !== undefined) {
    throw new BwenvError(
      `--how only applies when declaring a new variable. Edit bwenv.json to change the hint for ${name}.`,
      2,
    )
  }
  const wholeFile = args.flags.wholeFile === true
  if (wholeFile && declared.wholeFile !== true) {
    throw new BwenvError(
      `${name} is a KEY=value variable in bwenv.json; drop --whole-file.`,
      2,
    )
  }
  if (!wholeFile && declared.wholeFile === true) {
    throw new BwenvError(
      `${name} holds a whole file in bwenv.json; add --whole-file.`,
      2,
    )
  }
  return declared
}

export async function runAdd(ctx: Context, args: ParsedArgs): Promise<number> {
  const name = singleName(args)
  const loaded = loadManifest(ctx.cwd)
  const declared = loaded.manifest.variables[name]
  const spec =
    declared === undefined
      ? newSpec(args, name, loaded, ctx)
      : declaredSpec(args, name, declared, loaded, ctx)
  assertWholeFileRules(
    {
      ...loaded,
      manifest: {
        ...loaded.manifest,
        variables: { ...loaded.manifest.variables, [name]: spec },
      },
    },
    ctx.home,
  )
  const target = targetOf(loaded, name, spec, args.flags.env, ctx.home)
  assertFromFileMatches(target, args.flags.fromFile, ctx.statePath)
  const project = loaded.manifest.project
  const wholeFile = spec.wholeFile === true
  const wholeText = wholeFile
    ? await obtainWholeFileValue(ctx, target, 'add', args.flags.fromFile)
    : null

  const vault = await openVault({
    env: ctx.env,
    isTTY: ctx.isTTY,
    ownerCommand: `bwenv add ${name}${envSuffix(target)}`,
    stderr: ctx.stderr,
  })
  const existingFolder = await vault.folderId(project, false)
  const items = existingFolder === null ? [] : await vault.items(existingFolder)
  const existing = vault.findItem(items, target.item)
  if (existing !== null) {
    if (wholeFile && existing.kind !== 'note') {
      throw new BwenvError(mismatchMessage(name, existing))
    }
    throw new BwenvError(
      `${name} is already in Bitwarden. Use: bwenv update ${name}${envSuffix(target)}`,
    )
  }

  const value =
    wholeText ??
    (await obtainValue(ctx, name, args.flags.fromFile, target.path))
  const folderId = existingFolder ?? (await vault.folderId(project, true)) ?? ''
  const managed = `Managed by bwenv · project ${project} · file ${spec.file}`
  const description =
    spec.how === undefined ? managed : `${spec.how}\n\n${managed}`
  let vaultOnly: string | null = null
  if (wholeFile) {
    await vault.createNote(folderId, target.item, value, description)
    writeWholeFile(target, value, ctx.statePath)
  } else {
    await vault.createItem(folderId, target.item, name, value, description)
    vaultOnly = writeLocal(target, value, ctx.statePath)
  }
  if (declared === undefined) {
    loaded.manifest.variables[name] = spec
    saveManifest(loaded)
  }

  const where = folderName(project)
  ctx.stdout.write(
    vaultOnly === null
      ? `Added ${name} to Bitwarden (${where}) and to ${spec.file}.\n`
      : `Added ${name} to Bitwarden (${where}).\n${vaultOnly}\n`,
  )
  return 0
}
