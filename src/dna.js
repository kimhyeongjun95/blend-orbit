// Decode the file's own field offsets instead of assuming one Blender build.
export function check(ok, message = 'Invalid Blender data') {
  if (!ok) throw new Error(message)
}

const decoder = new TextDecoder()
function schema(data, text, start, length) {
  let p = start
  const end = start + length
  function take(n) {
    check(p + n <= end, 'Truncated Blender schema')
    p += n
    return p - n
  }
  function count(tag) {
    p += (4 - (p - start) % 4) % 4
    check(text(take(4), 4) === tag, 'Invalid Blender schema')
    const n = data.getUint32(take(4), true)
    check(n <= 65536)
    return n
  }
  function strings(tag) {
    return Array.from({ length: count(tag) }, () => {
      const at = p
      while (data.getUint8(take(1))) check(p - at <= 512)
      return text(at, p - at - 1)
    })
  }
  check(text(take(4), 4) === 'SDNA')
  const names = strings('NAME')
  const types = strings('TYPE')
  p += (4 - (p - start) % 4) % 4
  check(text(take(4), 4) === 'TLEN')
  const short = () => data.getUint16(take(2), true)
  const sizes = types.map(short)
  const layout = new Map()
  let budget = 150000
  const structs = Array.from({ length: count('STRC') }, () => {
    const type = short()
    const fields = new Map()
    let offset = 0
    const n = short()
    check(types[type] && (budget -= n) >= 0)
    for (let i = 0; i < n; i++) {
      const t = short()
      const raw = names[short()]
      check(raw && types[t])
      let size = raw.includes('*') ? 8 : sizes[t]
      for (const [, dim] of raw.matchAll(/\[(\d+)\]/g)) size *= Number(dim)
      fields.set(raw.replace(/^\*+/, '').split('[')[0], { offset, size, type: types[t] })
      offset += size
    }
    layout.set(types[type], { size: sizes[type], fields })
    return types[type]
  })
  return { structs, layout }
}

export function decode(bytes) {
  check(bytes instanceof Uint8Array && bytes.length <= 256 * 1024 * 1024, 'Blender file too large')
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  const text = (at, size) => decoder.decode(bytes.subarray(at, at + size)).split('\0', 1)[0]
  const header = text(0, 17)
  const modern = /^BLENDER17-01v\d{4}/.test(header)
  check(modern || /^BLENDER-v\d{3}/.test(header), 'Expected a 64-bit little-endian Blender file')
  const ptr = at => data.getBigUint64(at, true)
  const int = at => data.getInt32(at, true)
  const float = at => {
    const n = data.getFloat32(at, true)
    check(Math.abs(n) < 1e12, 'Invalid Blender coordinates')
    return n
  }
  const blocks = []
  const byID = new Map()
  const stride = modern ? 32 : 24
  let owner, dna
  for (let p = modern ? 17 : 12; ; ) {
    check(p + stride <= bytes.length && blocks.length < 250000, 'Invalid Blender block table')
    const code = text(p, 4)
    if (code === 'ENDB') break
    const size = modern ? Number(ptr(p + 16)) : int(p + 4)
    const index = int(p + (modern ? 4 : 16))
    const key = ptr(p + 8)
    p += stride
    check(size >= 0 && p + size <= bytes.length)
    const block = { at: p, size, index, key }
    if (code === 'DNA1') dna = block
    // DATA addresses may be reused by another ID in the same file.
    if (code === 'DATA' && owner) {
      owner.local ??= new Map()
      owner.local.set(key, block)
      block.local = owner.local
    } else owner = block
    if (key && code !== 'DATA') byID.set(key, block)
    blocks.push(block)
    p += size
  }
  check(dna && dna.size < 8 * 1024 * 1024, 'Missing Blender schema')
  const { structs, layout } = schema(data, text, dna.at, dna.size)
  for (const b of blocks) b.type = structs[b.index]
  function field(b, path, width = 1) {
    let { at, size, type } = b
    for (const name of path.split('.')) {
      const f = layout.get(type)?.fields.get(name)
      check(f && f.offset + f.size <= size, 'Unsupported Blender field: ' + type + '.' + name)
      at += f.offset
      size = f.size
      type = f.type
    }
    check(size >= width)
    return at
  }
  const link = (b, path, table = byID) => table.get(ptr(field(b, path, 8)))
  const label = b => {
    const length = layout.get('ID').fields.get('name').size
    check(length >= 2 && length <= 1024)
    return text(field(b, 'id.name', length) + 2, length - 2)
  }
  return { data, blocks, byID, layout, field, link, label, text, int, ptr, float }
}
