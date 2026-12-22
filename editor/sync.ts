export function start() {
  const doc = orca.document
  if (!doc) throw new Error('Open a file in the Orca editor')
  return doc.session<Uint8Array>({
    decode(content) {
      if (content.kind !== 'bytes') throw new Error('Expected binary content')
      return new Uint8Array(content.bytes)
    },
    encode: value => ({kind: 'bytes', bytes: value.slice().buffer})
  })
}
