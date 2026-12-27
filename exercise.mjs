import { createClient, createAccount } from 'genlayer-js'
import { studionet } from 'genlayer-js/chains'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import assert from 'node:assert/strict'

const file = 'session.json'
if (fs.existsSync(file))
  throw Error(
    'Use a fresh directory. Keep previous session.json for your records.',
  )
const code = fs.readFileSync('contract.py', 'utf8')
const plan = JSON.parse(fs.readFileSync('examples.json', 'utf8'))
const hashText = (s) => createHash('sha256').update(s).digest('hex')
const rpc = createClient({ chain: studionet })
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const wallets = Array.from({ length: 2 }, () => createAccount())

const journal = {
  network: 'Stable Studionet',
  chain: 61999,
  sourceSha256: hashText(code),
  transactions: [],
  records: [],
}
const save = () =>
  fs.writeFileSync(file, JSON.stringify(journal, null, 2) + '\n')
async function retry(fn) {
  for (let n = 0; ; n++) {
    try {
      return await fn()
    } catch (e) {
      if (n === 5) throw e
      await wait(4000 * (n + 1))
    }
  }
}
assert.equal(await retry(() => rpc.getChainId()), 61999)
await retry(() => rpc.getContractSchemaForCode(code))
const funded = new Set()
async function submit(actor, method, args) {
  const account = wallets[actor]
  const c = createClient({ chain: studionet, account })
  if (!funded.has(actor)) {
    await c.request({
      method: 'sim_fundAccount',
      params: [account.address, 1e18],
    })
    for (
      let k = 0;
      k < 40 &&
      (await retry(() => c.getBalance({ address: account.address }))) === 0n;
      k++
    )
      await wait(1400)
    funded.add(actor)
  }
  const fees = await retry(() =>
    c.estimateTransactionFees({
      leaderTimeunitsAllocation: 600,
      validatorTimeunitsAllocation: 600,
      rotations: [1],
      appealRounds: 0,
    }),
  )
  const options = { args, fees, leaderOnly: false }
  const hash =
    method === 'deploy'
      ? await c.deployContract({ ...options, code })
      : await c.writeContract({
          ...options,
          address: journal.address,
          functionName: method,
          value: 0n,
        })
  const row = { method, args, actor: account.address, hash }
  journal.transactions.push(row)
  save()
  console.log(method, hash)
  return row
}
async function receipt(row, final) {
  for (let k = 0; k < 120; k++) {
    const tx = await retry(() =>
      rpc.request({ method: 'eth_getTransactionByHash', params: [row.hash] }),
    )
    if (
      tx &&
      (['FINALIZED', 'UNDETERMINED', 'CANCELED'].includes(tx.status) ||
        (!final && tx.status === 'ACCEPTED'))
    ) {
      Object.assign(row, {
        status: tx.status,
        execution: tx.txExecutionResultName,
        result: tx.result,
        votes: tx.consensus_data?.votes,
      })
      if (row.method === 'deploy') journal.address = tx.to_address
      save()
      if (row.execution !== 'FINISHED_WITH_RETURN' || row.result !== 1) {
        console.error(
          'Failed',
          row.status,
          JSON.stringify(tx.consensus_data?.leader_receipt?.result)?.slice(
            0,
            400,
          ),
        )
        throw Error(row.hash)
      }
      if (final) {
        assert.equal(tx.status, 'FINALIZED')
        assert.ok(
          Object.values(row.votes).filter((v) => v === 'agree').length >= 3,
        )
      }
      return
    }
    await wait(final ? 4800 : 2500)
  }
  throw Error('Check pending transaction ' + row.hash)
}
const read = async (functionName, args, final = false) =>
  retry(() =>
    rpc.readContract({
      address: journal.address,
      functionName,
      args,
      transactionHashVariant: final ? 'latest-final' : 'latest-nonfinal',
    }),
  )

await receipt(await submit(0, 'deploy', []), true)
assert.equal(await retry(() => rpc.getContractCode(journal.address)), code)
for (const [actor, method, params, id] of plan) {
  const args = params
  await receipt(await submit(actor, method, args), false)
  const state = JSON.parse(await read('inspect', [id]))
  journal.records.push({ id, state })
  save()
  console.log(id, state.state)
}
// Intermediate reads are provisional. Recheck every receipt and last state after finality.
for (const row of journal.transactions.slice(1)) await receipt(row, true)
for (const [id, state] of new Map(
  journal.records.map((r) => [r.id, r.state]),
)) {
  assert.deepEqual(JSON.parse(await read('inspect', [id], true)), state)
}
console.log('Verified', journal.address, journal.transactions.length)
