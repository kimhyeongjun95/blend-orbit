import { Decompress } from 'fzstd'
import { LoadingManager } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { readBlend } from './blend.js'

const limit = 128 * 1024 * 1024
const signature = bytes => String.fromCharCode(...bytes.subarray(0, 4))

export async function unpack(bytes) {
  if (!bytes.length || bytes.length > limit) throw new Error('Empty file or file over 128 MiB')
  const chunks = []
  let size = 0
  function add(chunk) {
    size += chunk.length
    if (size > limit) throw new Error('Expanded file exceeds 128 MiB')
    chunks.push(chunk.slice())
  }
  if (signature(bytes) === '\x28\xb5\x2f\xfd') {
    new Decompress(add).push(bytes, true)
  } else if (bytes[0] === 31 && bytes[1] === 139) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
    for await (const chunk of stream) add(chunk)
  } else return bytes
  const result = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    result.set(chunk, offset)
    offset += chunk.length
  }
  return result
}

export async function parseModel(input) {
  const bytes = await unpack(input)
  if (signature(bytes) === 'BLEN') return { root: readBlend(bytes), format: 'BLEND' }
  if (signature(bytes) !== 'glTF' || bytes.length < 20) throw new Error('Expected a Blender file or GLB')
  const header = new DataView(bytes.buffer, bytes.byteOffset, 20)
  const end = 20 + header.getUint32(12, true)
  if (header.getUint32(4, true) !== 2 || header.getUint32(8, true) !== bytes.length ||
      header.getUint32(16, true) !== 0x4e4f534a || end > bytes.length) throw new Error('Invalid GLB header')
  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, end)))
  if ([...json.buffers || [], ...json.images || []].some(entry => 'uri' in entry)) {
    throw new Error('Only embedded GLB buffers and images are supported')
  }
  const manager = new LoadingManager()
  manager.setURLModifier(url => {
    if (!url.startsWith('blob:')) throw new Error('External resources are disabled')
    return url
  })
  const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)
  const gltf = await new GLTFLoader(manager).parseAsync(data, '')
  return { root: gltf.scene, format: 'GLB' }
}
