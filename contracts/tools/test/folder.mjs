import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseYaml, stringifyYaml } from '@redocly/openapi-core'

const here = import.meta.dirname

export const sample = async () => parseYaml(await readFile(join(here, 'sample.yaml'), 'utf8'))

export async function folder(t, contracts) {
  const root = await mkdtemp(join(tmpdir(), 'contracts-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await cp(join(here, '..', '..', 'common.yaml'), join(root, 'common.yaml'))
  await mkdir(join(root, 'openapi'))
  for (const [name, contract] of Object.entries(contracts)) {
    const text = typeof contract === 'string' ? contract : stringifyYaml(contract, { noRefs: true })
    await writeFile(join(root, 'openapi', name), text)
  }
  return root
}
