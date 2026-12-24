# The tools

One command line does everything:

    node tools/viz.ts <command> <file or folder> ...

It needs [Node](https://nodejs.org) 24.2 or later, and `npm install` once. `test` and `pictures` also need Google Chrome.

Most commands take `.viz` files, and also folders with the source of a visualizer, which they pack in memory first. You can name several. Each gets a line that starts with `ok` or `FAIL`, and the exit code is 1 if one failed.

- [Read](#read)
- [Check](#check)
- [Test](#test)
- [Run](#run)
- [Pack](#pack) and [unpack](#unpack)
- [Pictures](#pictures)
- [Use the code](#use-the-code)

## Read

    node tools/viz.ts read samples/valid/inputs.viz

Shows the title, authors, license, manufacturer, categories, inputs, presets and files. With `--json`, it prints the whole manifest instead.

## Check

    node tools/viz.ts check samples/valid/*.viz

Checks a file against the [specification](../SPEC.md) without running it: the zip, the manifest, the images that it names, whether the code is a module without imports, and [shared files](../SPEC.md#shared-files) beside it.

It tells apart errors, which break the rules, and warnings, such as a field that may be misspelled.

## Test

    node tools/viz.ts test my-rings

Checks the file, and then plays it in Chrome, without a window and with the built-in beat. It fails if:

- something goes wrong, such as an error in the code or on the GPU, with any preset, or with [no image](../SPEC.md#images) for its images
- the picture is black or doesn't move in the first two seconds
- it doesn't take a new size
- it keeps more and more buffers and textures while presets change
- it [flashes](../SPEC.md#flashes) more than three times in a second over a large area, in 10 seconds of each preset

Other presets may be dark on purpose, so it only lists those that are nearly black.

For flashes, each preset takes a few seconds. `--flash-presets 20` watches only the usual one and 20 others.

**It can't find everything.** Other music can still make a visualizer flash. So look at yours with music of your own too.

Set `VIZ_BROWSER=msedge` to use Edge instead. `VIZ_BROWSER_FLAGS` adds flags for the browser, such as `--use-webgpu-adapter=swiftshader` to draw without a graphics card.

## Run

    node tools/viz.ts run my-rings samples/valid/rings.viz

Opens a page in your usual browser that plays them, with controls for the presets and the inputs. Choose a sound file or the microphone under Sound. Without either, the built-in beat plays.

After you change the source of a visualizer, click "Load again". Changing the list needs a new start.

Each visualizer runs in a worker of its own, without a network.

`--no-open` only prints the address, and `--port 8080` sets its port. Only this computer can open it.

The player is for trying things out. It turns sound into [signals](../SPEC.md#signals) in a simple way, so other players may follow music better.

## Pack

    node tools/viz.ts pack my-rings --out build

Makes a `.viz` file from a folder, named after its `id`. Without `--out`, it goes into the current folder, and replaces an older one.

| In the folder | What happens to it |
|---|---|
| `manifest.json` | It goes in as it is. |
| `main.ts` or `main.js` | It becomes the `entry`, with everything that it imports. `.wgsl` files are imported as text. The code is minified. |
| The thumbnail and the [pictures of the presets](../SPEC.md#pictures-of-the-presets) | They go in as they are. |
| `assets/` | All of it goes in, except hidden files. Images for inputs have to be in here. |

[Shared files](../SPEC.md#shared-files) that the manifest lists are looked for beside the folder. They go into the package, so that it works anywhere. With `--shared-apart`, they go into a `Shared` folder beside it instead, which other visualizers can use too.

Packing isn't required. A zip file with plain JavaScript in it is a valid `.viz` file as well, as long as [the names are right](../SPEC.md#the-file).

## Unpack

    node tools/viz.ts unpack samples/valid/rings.viz --out rings-inside

Writes the files to a new folder. The code is what the packer made of it, and not the original source.

## Pictures

    node tools/viz.ts pictures my-rings

Draws the thumbnail into the folder. If the manifest has `presetThumbnails`, it draws the pictures of the presets too. Do that again after adding, removing or moving presets.

The thumbnail shows what is there after 4 seconds, at frame 240. `--frame 900` takes another.

## Use the code

[`format`](../format) has no other parts of this repository in it, so you can copy it into a project of your own:

```ts
import { openPackage } from './format/package.ts'

const { manifest, file } = openPackage(bytes) // throws an Error that says what is wrong
const code = file(manifest.entry)
```

- `package.ts` opens a file, `zip.ts` reads `Shared.zip`, and `validate.ts` checks a manifest.
- `params.ts` fits values to their inputs, and works out what a preset means.
- `types.ts` has the types, also of what the code of a visualizer gets.

In an editor that knows [JSON Schema](https://json-schema.org), name [the schema](../schema/manifest.schema.json) for your `manifest.json`, and it points out mistakes as you type. VS Code takes this in the manifest itself:

    "$schema": "https://raw.githubusercontent.com/KevinHughes/viz-spec/main/schema/manifest.schema.json",
