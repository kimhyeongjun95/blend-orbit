import { assert, mockEditorHost, test } from 'orca/testing'
import { start } from './sync'

test('follows external replacements without writing to the file', async () => {
  const host = mockEditorHost({ bytes: Uint8Array.of(1, 2) })
  const doc = await start()
  assert.equal(doc.value[0], 1)
  let seen = 0
  doc.onReplace(bytes => { seen = bytes[0] })
  host.replace(Uint8Array.of(3, 4))
  await host.flush()
  assert.equal(seen, 3)
  assert.equal(host.edits.length, 0)
  doc.dispose()
  host.dispose()
})
