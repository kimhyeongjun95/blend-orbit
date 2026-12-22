# Blend Orbit

Open a Blender mesh or a self-contained binary glTF file in an Orca editor tab. Drag to orbit, scroll to zoom and right-drag to pan. Pick a collection to isolate it. Use Front, Top, Fit and Wireframe to inspect the model.

## Install

Use Orca 1.4.318 or later with WebGL 2 enabled.

```sh
orca plugin install kimhyeongjun95/blend-orbit@v0.1.0
```

Review the sandboxed editor permission in Orca, then open a `.blend` or `.glb` file in the workspace. The editor reads the open document, follows replacements on disk and sends no edits. It requests no additional host capabilities. The JavaScript dependencies are bundled. No Blender process or remote rendering service is required.

## File support

- Blender support is experimental. Tested with Blender 5.3 static meshes. Reads 64-bit little-endian files, including Zstandard and gzip compression, with a 128 MiB expanded file limit. Orca may impose a smaller file limit.
- The Blender preview uses base mesh geometry, object transforms, material colors and collection visibility. It does not evaluate modifiers, constraints, rigs, shaders, textures, linked libraries or animation. For a closer view of an evaluated scene, export embedded GLB in Blender.
- GLB 2.0 previews show the initial pose. Embed images and buffers in the binary file. External resources and optional compression decoders are unsupported.
- Use trusted local models. Large geometry and textures may use substantially more memory than their file size.

## Development

The bundled editor is committed for direct Git installation. Use Node.js 22 or later for development.

```sh
npm ci
npm test
npm run build
stage=$(mktemp -d)
cp -R editor orca-plugin.json icon.png "$stage/"
orca plugin check "$stage"
orca plugin test "$stage"
orca plugin dev load "$stage"
```

Keep node_modules outside the folder given to Orca. To run the tests with your own models, open them through the dev plugin. Check collection selection and wireframe, save the model externally, then confirm the tab refreshes without modifying the file.

MIT licensed. See THIRD_PARTY_NOTICES for bundled code.
