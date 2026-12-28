import { mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import openapiTS, { astToString } from 'openapi-typescript'

const { bundle, createConfig } = createRequire(import.meta.resolve('openapi-typescript'))('@redocly/openapi-core')

const contracts = join(import.meta.dirname, '..', '..', '..', 'contracts', 'openapi')
const out = join(import.meta.dirname, '..', 'src', 'generated')
const METHODS = ['get', 'put', 'post', 'delete', 'patch']

const names = (await readdir(contracts)).filter((name) => name.endsWith('.yaml')).sort()
await rm(out, { recursive: true, force: true })
await mkdir(out, { recursive: true })

const answers = []
for (const name of names) {
  const area = name.replace(/\.yaml$/, '')
  const ast = await openapiTS(pathToFileURL(join(contracts, name)))
  await writeFile(join(out, `${area}.ts`), astToString(ast))

  const { bundle: { parsed } } = await bundle({ ref: join(contracts, name), config: await createConfig({}), dereference: true })
  for (const [path, item] of Object.entries(parsed.paths ?? {})) {
    for (const method of METHODS.filter((key) => item[key])) {
      for (const [status, response] of Object.entries(item[method].responses ?? {})) {
        const media = response.content?.['application/json']
        const [example] = Object.values(media?.examples ?? {})
        answers.push({ method: method.toUpperCase(), path, status: Number(status), body: example?.value ?? null })
      }
    }
  }
}

const imports = names.map((name) => name.replace(/\.yaml$/, ''))
await writeFile(join(out, 'paths.ts'), [
  ...imports.map((area) => `import type { paths as ${area} } from './${area}'`),
  `export type paths = ${imports.join(' & ') || '{}'}`,
  '',
].join('\n'))
await writeFile(join(out, 'answers.ts'), `export const answers = ${JSON.stringify(answers, null, 2)} as const\n`)
