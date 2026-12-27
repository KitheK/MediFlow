import { resolve } from 'node:path'
import { defaultRoot, lintContracts, loadContracts } from './contracts.mjs'

const root = process.argv[2] ? resolve(process.argv[2]) : defaultRoot
const problems = await lintContracts(root)
if (problems.length) {
  console.log(`${problems.length} problems in the contracts:\n  ${problems.join('\n  ')}`)
  process.exitCode = 1
} else {
  const { length } = await loadContracts(root)
  console.log(`${length} ${length === 1 ? 'contract follows' : 'contracts follow'} the rules`)
}
