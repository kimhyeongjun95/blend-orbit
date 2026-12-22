import * as THREE from 'three'
import { check, decode } from './dna.js'

function collections({ blocks, data, link, label, field }) {
  const layers = new Map()
  const seen = new Set()
  let remaining = blocks.length
  function* list(c, name, type) {
    for (let node = link(c, name + '.first', c.local); node; node = link(node, 'next', c.local)) {
      check(--remaining >= 0 && node.type === type, 'Broken collection list')
      yield node
    }
  }
  function visit(c, path, hidden, depth) {
    if (!c || seen.has(c)) return
    check(depth < 64 && c.type === 'Collection')
    seen.add(c)
    const flag = data.getUint8(field(c, 'flag'))
    if (!(flag & 32)) path = path ? path + '/' + label(c) : label(c)
    hidden ||= Boolean(flag & 1)
    for (const node of list(c, 'gobject', 'CollectionObject')) {
      const object = link(node, 'ob')
      if (!layers.has(object) || !hidden) layers.set(object, { path: path || label(c), hidden })
    }
    for (const node of list(c, 'children', 'CollectionChild')) {
      visit(link(node, 'collection'), path, hidden, depth + 1)
    }
  }
  const all = blocks.filter(b => b.type === 'Collection')
  for (const c of all) if (data.getUint8(field(c, 'flag')) & 32) visit(c, '', false, 0)
  for (const c of all) visit(c, '', false, 0)
  return layers
}

function attributes(mesh, { data, layout, field, link, text }) {
  const result = new Map()
  const local = (b, path) => link(b, path, mesh.local)
  const modern = layout.get('Mesh').fields.has('attribute_storage')
  const paths = modern ? ['attribute_storage.dna_attributes'] : ['vdata.layers', 'ldata.layers', 'pdata.layers']
  for (const path of paths) {
    const array = local(mesh, path)
    if (!array) continue
    const type = modern ? 'Attribute' : 'CustomDataLayer'
    const stride = layout.get(type).size
    check(array.type === type && stride && array.size <= stride * 1024)
    for (let offset = 0; offset + stride <= array.size; offset += stride) {
      const row = { at: array.at + offset, size: stride, type }
      const key = modern ? local(row, 'name') : null
      const name = modern ? key && text(key.at, Math.min(64, key.size)) : text(field(row, 'name', 64), 64)
      if (!['position', '.corner_vert', 'material_index'].includes(name)) continue
      let buffer = local(row, 'data')
      const single = modern && (buffer?.type === 'AttributeSingle' ||
        (buffer?.type === 'AttributeArray' && data.getUint8(field(buffer, 'is_single'))))
      if (modern && buffer) buffer = local(buffer, 'data')
      if (buffer) result.set(name, { ...buffer, single })
    }
  }
  return result
}

function transform(b, d, cache, depth = 0) {
  if (cache.has(b)) return cache.get(b)
  check(depth < 64 && b.type === 'Object', 'Invalid Blender object parent')
  const values = (name, n = 3) => {
    const at = d.field(b, name, n * 4)
    return Array.from({ length: n }, (_, i) => d.float(at + 4 * i))
  }
  const vector = name => new THREE.Vector3(...values(name))
  const mode = d.data.getInt16(d.field(b, 'rotmode', 2), true)
  const rotation = prefix => {
    const q = new THREE.Quaternion()
    if (!mode) {
      const [w, x, y, z] = values(prefix + 'quat', 4)
      return q.set(x, y, z, w).normalize()
    }
    if (mode < 0) return q.setFromAxisAngle(vector(prefix + 'rotAxis').normalize(), values(prefix + 'rotAngle', 1)[0])
    const order = ['', 'ZYX', 'YZX', 'ZXY', 'XZY', 'YXZ', 'XYZ'][mode]
    check(order)
    return q.setFromEuler(new THREE.Euler(...values(prefix + 'rot'), order))
  }
  const matrix = new THREE.Matrix4().compose(vector('loc').add(vector('dloc')),
    rotation('d').multiply(rotation('')), vector('size').multiply(vector('dscale')))
  const parent = d.link(b, 'parent')
  if (parent) {
    matrix.premultiply(new THREE.Matrix4().fromArray(values('parentinv', 16)))
    matrix.premultiply(transform(parent, d, cache, depth + 1))
  }
  check(matrix.elements.every(n => Math.abs(n) < 1e12))
  cache.set(b, matrix)
  return matrix
}

function geometry(mesh, d, budget) {
  const { int, float, link, field, ptr, byID } = d
  const count = name => int(field(mesh, name, 4))
  const verts = count('totvert'), faces = count('totpoly'), loops = count('totloop')
  if (!faces) return
  check(verts > 0 && faces > 0 && loops >= 3 * faces && (budget.loops -= loops) >= 0, 'Mesh limit exceeded')
  const attr = attributes(mesh, d)
  const positions = attr.get('position'), corners = attr.get('.corner_vert'), indices = attr.get('material_index')
  const offsets = link(mesh, 'poly_offset_indices', mesh.local)
  check(positions?.size >= verts * 12 && corners?.size >= loops * 4 && offsets?.size >= 4 * (faces + 1),
    'Unsupported Blender mesh attributes')
  if (indices) check(indices.size >= (indices.single ? 4 : faces * 4))
  const slots = link(mesh, 'mat', mesh.local)
  const palette = new Map()
  function color(i) {
    if (!palette.has(i)) {
      const material = slots && i >= 0 && i * 8 + 8 <= slots.size && byID.get(ptr(slots.at + i * 8))
      const rgb = material?.type === 'Material'
        ? ['r', 'g', 'b'].map(key => float(field(material, key, 4))) : [.62, .65, .7]
      check(palette.size < 4096)
      palette.set(i, rgb)
    }
    return palette.get(i)
  }
  const xyz = new Float32Array((loops - faces * 2) * 9)
  const rgb = new Float32Array(xyz.length)
  function point(loop) {
    const v = int(corners.at + loop * 4)
    check(v >= 0 && v < verts, 'Vertex index outside mesh')
    const p = positions.at + 12 * v
    return new THREE.Vector3(float(p), float(p + 4), float(p + 8))
  }
  let cursor = 0, start = 0
  for (let f = 0; f < faces; f++) {
    const end = int(offsets.at + 4 * (f + 1))
    const n = end - start
    check(n >= 3 && end <= loops && n <= 2048)
    const tint = color(indices ? int(indices.at + 4 * (indices.single ? 0 : f)) : 0)
    const face = Array.from({ length: n }, (_, j) => point(start + j))
    function emit(a, b, c) {
      for (const i of [a, b, c]) {
        face[i].toArray(xyz, cursor)
        rgb.set(tint, cursor)
        cursor += 3
      }
    }
    if (n <= 4) {
      emit(0, 1, 2)
      if (n === 4) emit(0, 2, 3)
    } else {
      const normal = new THREE.Vector3()
      for (let j = 0; j < n; j++) normal.add(new THREE.Vector3().crossVectors(face[j], face[(j + 1) % n]))
      const axis = normal.clone().normalize()
      const u = face[1].clone().sub(face[0]).normalize()
      const v = axis.cross(u)
      const flat = face.map(p => new THREE.Vector2(u.dot(p), v.dot(p)))
      for (const tri of THREE.ShapeUtils.triangulateShape(flat, [])) emit(...tri)
    }
    start = end
  }
  check(start === loops)
  const result = new THREE.BufferGeometry()
  result.setAttribute('position', new THREE.BufferAttribute(xyz.subarray(0, cursor), 3))
  result.setAttribute('color', new THREE.BufferAttribute(rgb.subarray(0, cursor), 3))
  result.computeVertexNormals()
  return result
}

export function readBlend(bytes) {
  const d = decode(bytes)
  const group = new THREE.Group()
  group.rotation.x = -Math.PI / 2
  const layers = collections(d)
  const transforms = new Map(), meshes = new Map()
  const budget = { loops: 1500000 }
  let triangles = 0
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: .78 })
  for (const object of d.blocks) {
    if (object.type !== 'Object') continue
    const mesh = d.link(object, 'data')
    if (mesh?.type !== 'Mesh') continue
    if (!meshes.has(mesh)) meshes.set(mesh, geometry(mesh, d, budget))
    const geo = meshes.get(mesh)
    if (!geo) continue
    triangles += geo.attributes.position.count / 3
    check(group.children.length < 10000 && triangles <= 2000000, 'Scene limit exceeded')
    const model = new THREE.Mesh(geo, material)
    model.matrixAutoUpdate = false
    model.matrix.copy(transform(object, d, transforms))
    model.name = d.label(object)
    const layer = layers.get(object)
    model.userData.layer = layer?.path || 'Scene'
    model.visible = !layer?.hidden && !(d.data.getUint8(d.field(object, 'restrictflag')) & 1)
    group.add(model)
  }
  check(group.children.length, 'No supported Blender mesh objects')
  group.updateMatrixWorld(true)
  return group
}
