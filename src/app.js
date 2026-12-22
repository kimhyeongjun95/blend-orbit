import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { parseModel } from './formats.js'
import { start } from '../editor/sync.ts'

const ko = navigator.language.startsWith('ko')
const label = (en, kr) => ko ? kr : en
const el = id => document.getElementById(id)
const view = document.querySelector('main')
const layer = el('layer'), wire = el('wire'), status = el('status')
document.documentElement.lang = ko ? 'ko' : 'en'
layer.ariaLabel = label('Collection', '컬렉션')
wire.ariaLabel = wire.title = wire.querySelector('span').textContent = label('Wireframe', '와이어프레임')
el('front').textContent = label('Front', '정면')
el('top').textContent = label('Top', '위')
el('reset').querySelector('span').textContent = label('Fit', '화면 맞춤')

const scene = new T.Scene()
const camera = new T.PerspectiveCamera(38, 1, .01, 1000)
const key = new T.DirectionalLight(0xfff4e2, 2.1)
key.position.set(3,5,4)
const rim = new T.DirectionalLight(0xcee5ff, 1.3)
rim.position.set(-3,2,-3)
scene.add(key, rim, new T.HemisphereLight(0xffffff, 0xd7dfef, 1.65))
let renderer, controls, root, version = 0
let meshes = []
const materials = new Set()
const home = new T.Vector3(.65,.48,1).normalize()

function draw() {
  renderer.render(scene, camera)
  renderer.domElement.dataset.triangles = renderer.info.render.triangles
}

function fit(direction = home) {
  const box = new T.Box3()
  let count = 0, triangles = 0
  for (const {mesh} of meshes) {
    if (!mesh.visible) continue
    count++
    const geo = mesh.geometry
    triangles += (geo.index || geo.attributes.position).count / 3
    if (!geo.boundingBox) geo.computeBoundingBox()
    box.union(geo.boundingBox.clone().applyMatrix4(mesh.matrixWorld))
  }
  if (box.isEmpty()) return
  el('count').textContent = label(count + ' meshes   /   ', '메시 ' + count + '개   /   ') +
    label(Math.round(triangles).toLocaleString() + ' triangles', '삼각형 ' + Math.round(triangles).toLocaleString() + '개')
  const radius = Math.max(box.getSize(new T.Vector3()).length() / 2, .001)
  const distance = radius * 1.11 / Math.sin(Math.atan(Math.tan(camera.fov * Math.PI / 360) * Math.min(camera.aspect, 1)))
  box.getCenter(controls.target)
  camera.position.copy(controls.target).addScaledVector(direction, distance)
  camera.near = radius / 1000
  controls.minDistance = radius / 80
  controls.maxDistance = distance * 12
  camera.far = distance * 15
  camera.updateProjectionMatrix()
  controls.update()
  draw()
}

function filter() {
  const value = layer.value
  for (const {mesh, visible, path} of meshes) {
    mesh.visible = value === '*' || (value === '' ? visible : path === value || path.startsWith(value + '/'))
  }
  fit()
}

function applyWireframe() {
  for (const material of materials) material.wireframe = wire.ariaPressed === 'true'
  draw()
}

function clear() {
  if (root) scene.remove(root)
  for (const {mesh} of meshes) mesh.geometry.dispose()
  for (const material of materials) {
    for (const texture of Object.values(material)) {
      if (!texture?.isTexture) continue
      texture.image?.close?.()
      texture.dispose()
    }
    material.dispose()
  }
  root = null
  meshes = []
  materials.clear()
}

function show(model) {
  root = model.root
  const paths = new Set()
  root.traverse(mesh => {
    if (mesh.isLight) mesh.visible = false
    if (!mesh.isMesh) return
    let path
    for (let node = mesh; node && !path; node = node.parent) {
      path = node.userData.sourceLayer || node.userData.layer
    }
    path = String(path || mesh.name || 'Scene')
    const parts = path.split('/')
    for (let i = 1; i <= Math.min(parts.length, 32); i++) paths.add(parts.slice(0, i).join('/'))
    meshes.push({mesh, visible: mesh.visible, path})
    for (const material of [mesh.material].flat()) materials.add(material)
  })
  if (!meshes.length) throw new Error('No supported meshes')
  layer.replaceChildren(new Option(label('All meshes', '전체 메시'), '*'))
  if (meshes.some(m => !m.visible) && meshes.some(m => m.visible)) {
    layer.prepend(new Option(label('Visible collections', '표시 중인 컬렉션'), ''))
  }
  for (const name of [...paths].sort()) layer.add(new Option(name, name))
  layer.selectedIndex = 0
  layer.hidden = layer.length <= 2 && !meshes.some(m => !m.visible)
  el('format').textContent = model.format
  scene.add(root)
  root.updateMatrixWorld(true)
  filter()
  applyWireframe()
  el('tools').hidden = false
  status.hidden = true
  wire.disabled = false
}

function fail(error) {
  clear()
  if (renderer) draw()
  status.hidden = false
  status.textContent = label('Cannot preview this file. ', '미리보기를 열지 못했습니다. ') + error.message
}

async function replace(bytes) {
  const ticket = ++version
  clear()
  draw()
  el('tools').hidden = layer.hidden = wire.disabled = true
  el('format').textContent = el('count').textContent = ''
  status.hidden = false
  status.replaceChildren(document.createElement('progress'))
  try {
    const model = await parseModel(bytes)
    if (ticket === version) show(model)
  } catch (error) {
    if (ticket === version) fail(error)
  }
}

async function init() {
  renderer = new T.WebGLRenderer({ antialias:true, alpha:true })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  renderer.domElement.addEventListener('webglcontextlost', () => {
    status.textContent = label('Restoring the 3D view…', '3D 화면을 복구하는 중입니다.')
    status.hidden = false
  })
  renderer.domElement.addEventListener('webglcontextrestored', () => {
    if (root) status.hidden = true
    draw()
  })
  view.prepend(renderer.domElement)
  controls = new OrbitControls(camera, renderer.domElement)
  controls.addEventListener('change', draw)
  function resize() {
    if (!view.clientWidth || !view.clientHeight) return
    renderer.setSize(view.clientWidth, view.clientHeight, false)
    camera.aspect = view.clientWidth / view.clientHeight
    camera.updateProjectionMatrix()
    draw()
  }
  resize()
  new ResizeObserver(resize).observe(view)
  layer.onchange = filter
  wire.onclick = () => {
    wire.ariaPressed = String(wire.ariaPressed !== 'true')
    applyWireframe()
  }
  el('front').onclick = () => fit(new T.Vector3(0,0,1))
  el('top').onclick = () => fit(new T.Vector3(0,1,.0001))
  el('reset').onclick = () => fit()
  const doc = await start()
  doc.onReplace(replace)
  await replace(doc.value)
}
init().catch(fail)
