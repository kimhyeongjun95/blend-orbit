import { test } from 'node:test'
import assert from 'node:assert/strict'
import { gzipSync } from 'node:zlib'
import { parseModel, unpack } from '../src/formats.js'

function triangle(uri) {
  const json = JSON.stringify({
    asset: {version: '2.0'},
    scenes: [{nodes: [0]}],
    nodes: [{mesh: 0}],
    meshes: [{primitives: [{attributes: {POSITION: 0}}]}],
    accessors: [{bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0,0,0], max: [1,1,0]}],
    bufferViews: [{buffer: 0, byteLength: 36}],
    buffers: [{byteLength: 36, uri}]
  })
  const size = (json.length + 3) & ~3
  const bytes = Buffer.alloc(28 + size + 36, 32)
  bytes.write('glTF')
  bytes.writeUInt32LE(2, 4)
  bytes.writeUInt32LE(bytes.length, 8)
  bytes.writeUInt32LE(size, 12)
  bytes.write('JSON', 16)
  bytes.write(json, 20)
  bytes.writeUInt32LE(36, size + 20)
  bytes.write('BIN\0', size + 24)
  const vertices = [0,0,0, 1,0,0, 0,1,0]
  vertices.forEach((v,i) => bytes.writeFloatLE(v, size + 28 + i * 4))
  return new Uint8Array(bytes)
}

test('reads a single embedded triangle', async () => {
  const {root} = await parseModel(triangle())
  assert.equal(root.children[0].geometry.attributes.position.count, 3)
})
test('rejects external references before invoking the loader', async () => {
  await assert.rejects(parseModel(triangle('file.bin')), /embedded/)
})
test('rejects invalid headers and truncated files', async () => {
  await assert.rejects(parseModel(new Uint8Array()))
  await assert.rejects(parseModel(triangle().slice(0, 22)))
  await assert.rejects(parseModel(new TextEncoder().encode('BLENDER17-01v0503')))
})
test('decodes gzip and a Zstandard frame with one raw block', async () => {
  const data = Uint8Array.of(1,2,3)
  assert.deepEqual(await unpack(gzipSync(data)), data)
  assert.deepEqual(await unpack(Uint8Array.of(40,181,47,253,32,3,25,0,0,1,2,3)), data)
})
