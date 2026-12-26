import { loadContracts } from './contracts.mjs'
import { startFakeServer } from './fake.mjs'

const contracts = await loadContracts()
const { url } = await startFakeServer(contracts, Number(process.env.PORT ?? 4010))
console.log(`fake server at ${url}, answering from ${contracts.map(({ name }) => name).join(', ') || 'no contracts yet'}`)
