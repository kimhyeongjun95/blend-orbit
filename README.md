# Blend Orbit

Preview Blender `.blend` files and self-contained glTF `.glb` models in an Orca tab. No Blender installation is required.

![A Blender robot model open in Blend Orbit](images/cover.png)

## Install

[Open Blend Orbit in the Orca marketplace](https://orca.dev/plugins/kimhyeongjun95/blend-orbit) and choose **Open in Orca**. Requires Orca 1.4.318 or later and WebGL 2.

Or install from the command line:

```sh
orca plugin install kimhyeongjun95/blend-orbit@v0.1.1
```

Review the editor permission, then open a `.blend` or `.glb` file. The viewer reads only the open document and refreshes when the file changes on disk. It sends no edits and uses no remote rendering service.

## Inspect a model

Drag to orbit, scroll to zoom and right-drag to pan. Use **Front** or **Top** for a fixed view and **Fit** to frame the model.

Choose a Blender collection to hide the other meshes. Here, **Helmet** isolates the robot’s head and **Wireframe** reveals the mesh edges.

![Helmet collection in wireframe view](images/wire.png)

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
cp -R editor images orca-plugin.json icon.png "$stage/"
orca plugin check "$stage"
orca plugin test "$stage"
orca plugin dev load "$stage"
```

Keep node_modules outside the folder given to Orca. To run the tests with your own models, open them through the dev plugin. Check collection selection and wireframe, save the model externally, then confirm the tab refreshes without modifying the file.

MIT licensed. See THIRD_PARTY_NOTICES for bundled code.
