# The `.viz` format

A `.viz` file is one visualizer: a program that draws to the screen with WebGPU and moves to music, with its settings and images. This is the specification of version 1 of the format. If you have never written one, [start here](docs/first-visualizer.md).

- [The file](#the-file)
- [Manifest](#manifest): [inputs](#inputs), [events](#events), [presets](#presets), [images](#images), [text](#text)
- [Code](#code): [what it gets](#what-the-code-gets), [frames](#frames), [signals](#signals), [errors](#errors), [flashes](#flashes)
- [Shared files](#shared-files)
- [Limits](#limits)
- [Security](#security)
- [Versions](#versions)
- [Conformance](#conformance)

**Words.** A *player* is any program that plays `.viz` files. An *author* writes a visualizer, and a *person* watches it and changes its inputs. "Must" is a requirement. "Should" is what to do unless there is a good reason not to. "May" and "can" are free choices.

Where this page and the code in this repository differ, this page counts. Please [report it](CONTRIBUTING.md).

## The file

A `.viz` file is a normal zip file, with entries that are stored or deflated:

| File | Contents |
|---|---|
| `manifest.json` | Required. What it is, its inputs and its presets, as JSON in UTF-8 |
| `main.js` | Required. A JavaScript module without imports. Shaders are in it as text. |
| `thumbnail.webp` | Required. A picture of it, as a WebP image of 480x270 |
| `presets.webp` | Optional. [Pictures of the presets](#pictures-of-the-presets) |
| `assets/` | Optional. Images and any other data |

Only `manifest.json` must have this name. The manifest says where the others are.

A path in the file is relative and has forward slashes. It must not be empty, start with `/` or a drive letter, or contain `..` or a backslash. Upper and lower case count.

Names in the zip should be plain ASCII. Others are in UTF-8, with the flag of the zip format that says so, which some programs leave out. No two files may have the same name.

A player may refuse a file with other paths in the zip, and must never use them, such as to write a file.

The media type is not registered. Use `application/zip`, or `application/octet-stream`.

## Manifest

```json
{
  "format": 1,
  "id": "example.tunnel",
  "version": "1.0.0",
  "title": "Tunnel",
  "authors": ["Ada Example"],
  "manufacturer": "Old Demos",
  "license": "MIT",
  "source": { "project": "Old Demos", "file": "tunnel.js", "url": "https://example.com/old-demos" },
  "categories": ["tunnel", "fractals"],
  "entry": "main.js",
  "thumbnail": "thumbnail.webp",
  "presetThumbnails": "presets.webp",
  "inputs": [
    { "name": "speed", "type": "float", "label": "Speed", "default": 1, "min": 0, "max": 4 }
  ],
  "presets": [{ "name": "Fast", "values": { "speed": 3 } }],
  "defaultPreset": "Fast"
}
```

| Field | | Meaning |
|---|---|---|
| `format` | Required | `1`. See [Versions](#versions) |
| `id` | Required | Like `author.name`: two or more parts with dots between them, each made of lowercase letters, digits and hyphens. It must be unique, and must never change, as settings and people's own presets refer to it. |
| `version` | Required | The version of the visualizer, as text |
| `title` | Required | The name that people see |
| `authors` | Required | A list of names |
| `license` | Required | The license of this visualizer, such as `MIT`. Use an [SPDX identifier](https://spdx.org/licenses/) if there is one. `Unknown` means that no license was found. |
| `entry` | Required | The path of the code |
| `thumbnail` | Required | The path of the picture |
| `inputs` | Required | A list of [inputs](#inputs). Can be empty |
| `presets` | Required | A list of [presets](#presets). Can be empty |
| `defaultPreset` | Optional | The name of the preset that it starts with. Without it, it starts with the defaults of the inputs. |
| `description` | Optional | One or two sentences |
| `source` | Optional | The older work that it is based on, if any: `project`, which is required here, and optional `file` and `url`. A player doesn't use it to find the code, which is in `entry`. |
| `manufacturer` | Optional | The company, product or group that it comes from, such as `Morphyre`. The people who made it are in `authors`. |
| `categories` | Optional | A list of the [kinds of visualizer](#categories) that it is, such as `tunnel`. The main one is first. |
| `tags` | Optional | A list of any other words that describe it |
| `presetThumbnails` | Optional | The path of the [pictures of the presets](#pictures-of-the-presets) |
| `requires` | Optional | `features` is a list of [WebGPU features](https://www.w3.org/TR/webgpu/#feature-index), such as `"float32-filterable"`, that it can't run without |
| `shared` | Optional | Every [shared file](#shared-files) that it uses |

`version`, `title`, `license`, `manufacturer`, and each name in a list must not be empty.

A player must refuse a file with a manifest that breaks these rules, and should list what is wrong. It must ignore fields that it doesn't know.

On a GPU that lacks a feature in `requires`, a player must not start the visualizer, and should say why.

[`schema/manifest.schema.json`](schema/manifest.schema.json) has most of the rules for editors and other tools. It can't say all of them, such as that names are unique.

### Inputs

Inputs are what people can change while the visualizer plays. Their types follow [ISF](https://isf.video), apart from `text`.

| Type | Value in `params` | Fields |
|---|---|---|
| `float` | Number | `default`, `min`, `max` |
| `long` | Number, one of `values` | `default`, `values`, `labels` |
| `bool` | `true` or `false` | `default` |
| `color` | `[red, green, blue, alpha]`, normally from 0 to 1 | `default` |
| `point2D` | `[x, y]` | `default`, optional `min` and `max`, which are also two numbers |
| `event` | `true` or `false`. See [Events](#events) | Optional `mode` |
| `image` | Path of an image. See [Images](#images) | `default`, optional `choices` |
| `text` | Text. See [Text](#text) | `default`, optional `choices` |

Each also has a `name`, which is its name in the code and must be unique. Optional are:

- `label`: what people see. Without it, they see the `name`. Keep it [short](#labels).
- `hint`: a tooltip that says more.
- `group`: a heading to put it under.

All fields in the table are required unless they are called optional. A default must fit its input: it is between `min` and `max`, or one of the `values`. `min` must not be above `max`. `values` and `labels` of a `long` have the same length, which is at least 1, and no label is empty.

Here is one of each, and an event with a `mode`:

```json
[
  { "name": "speed", "type": "float", "label": "Speed", "default": 1, "min": 0, "max": 4 },
  { "name": "shape", "type": "long", "label": "Shape", "default": 0, "values": [0, 1], "labels": ["Ball", "Cube"] },
  { "name": "mirror", "type": "bool", "label": "Mirror", "default": false },
  { "name": "color", "type": "color", "label": "Color", "default": [1, 0.5, 0, 1] },
  { "name": "center", "type": "point2D", "label": "Center", "default": [0, 0], "min": [-1, -1], "max": [1, 1] },
  { "name": "burst", "type": "event", "label": "Burst" },
  { "name": "glow", "type": "event", "mode": "hold", "label": "Glow" },
  { "name": "sky", "type": "image", "label": "Sky", "default": "assets/blue.webp", "choices": ["assets/red.webp"] },
  { "name": "words", "type": "text", "label": "Words", "default": "Hello" }
]
```

A player must fit a new value to its input before the code sees it:

- It moves a `float` or `point2D` between `min` and `max`, and takes the nearest of the `values` of a `long`.
- It cuts off [text](#text) that is too long.
- It ignores a value of the wrong type, and one that isn't among the `choices`. The `default` always counts as one of the `choices`.

#### Labels

The `label` of an input should be as short and concise as possible, ideally no more than one or two words. What needs more words can go in the `hint`.

| Instead of | Use |
|---|---|
| Number of stars | Star count |
| Reaction to music | Reactivity |
| Heat and dust | Heat / dust |

The `label` of an [event](#events) should ideally be one or two short words, like a verb such as "Bloom", "Glow", "Explode", "Pulse", "Step", "Pause" or "Advance". Or, if the event adds an element to the visualization, name the element, such as "Rays", "Rain" or "Flowers".

### Events

People set off an `event` with a button. Its `mode` says what the button does:

| `mode` | |
|---|---|
| `trigger` | Each press makes it `true` for one frame. This is what an event without a `mode` does. |
| `hold` | It is `true` for as long as the button is held down, like the key of a piano |
| `toggle` | Each press turns it on or off, and it stays so |

An event is `false` when the visualizer starts, except that a player may turn one on again that was on before it started the same visualizer anew.

However short a press is, the code must see it: a player must draw at least one frame with the `true` of a `trigger` or a `hold`.

Use a `bool` instead of a `toggle` for what belongs to the look of a visualizer, as [presets](#presets) can set only that.

`mode` is newer than the rest of format 1. A player that doesn't know it takes every event for a `trigger`, so a visualizer should also make sense with that.

### Categories

Categories are for menus and filters, so a visualizer should have only a few: usually one to three. Use these names where they fit, so that every player puts the same things together:

| Category | |
|---|---|
| `fire` | Flames, embers and burning things |
| `flight` | The view flies through a place or past things |
| `fractals` | Shapes made of smaller copies of themselves |
| `kaleidoscope` | Mirrored and repeated pictures |
| `lines` | Lines, strands of light, and shapes drawn as wire |
| `liquid` | Water, drops and whatever flows or melts together |
| `organic` | Living things, or what looks alive |
| `particles` | Swarms of points, sparks or stars |
| `patterns` | Flat designs, plasma and fields of color |
| `shapes` | Solid objects and figures |
| `space` | Stars, planets and skies |
| `spectrum` | Shows how loud each pitch is |
| `text` | Words and signs |
| `tunnel` | The inside of a tunnel or tube |
| `waveform` | Shows the sound wave |

Other names are allowed. Write them in lowercase, as people would read them.

A player must accept any name. It should ignore upper and lower case when it compares categories or manufacturers.

### Presets

A preset has a `name`, which must be unique and not empty, and `values` for some of the inputs. The other inputs return to their defaults. It can also have `tags`, a list of words.

```json
{ "name": "Slow Embers", "values": { "color": [1, 0.4, 0.1, 1], "speed": 0.1 } }
```

Each value must belong to an input that exists, and fit its type. Numbers are fitted as [above](#inputs): between `min` and `max`, or to the nearest of the `values`.

A preset says nothing about [events](#events). A player ignores a value for one, and an event that is on, or waiting for the next frame, stays.

#### Pictures of the presets

`presetThumbnails` names one WebP image with a picture of every preset, for the place where people choose one. Each picture is 240x135.

They are in the order of the `presets` list, from left to right and then down, 10 in a row. With fewer than 10 presets, the image is only as wide as its pictures. A last row that isn't full is black at the end.

So 3 presets make an image of 720x135, and 134 make one of 2400x1890. [`format/preset-sheet.ts`](format/preset-sheet.ts) has the same rules as code.

A player must open a file that names the image but doesn't hold it. The presets then have no pictures.

### Images

The value of an `image` input is a path in the package, or of a [shared file](#shared-files). The image is a WebP, PNG or JPEG file. The code passes the path to `ctx.texture`.

With `choices`, a player should offer those and the default. Without, it should offer every image that any `image` input of the visualizer uses, also in its presets.

There are two more values. Both start with a slash, so they can't be mistaken for a path:

- **`/no-image`** means no image. `ctx.texture` and `ctx.bytes` must give a single pixel of transparent black for it, `bytes` as a PNG file, so most visualizers need nothing special. A default, a choice or a preset can have this value too.
- **`/own-image/<id>`** is an image that a person added to their player. The `<id>` is the SHA-256 of the file, as 64 lowercase hexadecimal digits. A manifest must not name one.

A player should let people choose both for any `image` input, whatever its `choices` are. An image of a person's own is a WebP, PNG or JPEG of any shape, from 1 to 4096 pixels on a side, and it may be transparent. If it is gone, `ctx.texture` and `ctx.bytes` give the image of the preset, or the default, and the value in `params` stays.

For authors, this means:

- Don't rely on the size or shape of an image, or on more files beside it. A skybox from six files, for example, needs a way to show a single image.
- Pass `ctx.params[name]` on as it is, as it may not be a path. [`format/image-values.ts`](format/image-values.ts) has these values as code.
- An image doesn't change by itself when its input does. Load the new one in [`paramChanged`](#code).

### Text

A `text` input without `choices` is a field where people type what they like: up to 500 characters, or nothing at all. A player must cut off longer text. Characters are counted as in JavaScript, so most emoji count as two or more. With `choices`, people pick one of those or the default. A choice has from 1 to 500 characters, and there is at least one.

```json
{ "name": "font", "type": "text", "label": "Font", "default": "Arial", "choices": ["Georgia", "Impact"] }
```

The value can change with each letter that someone types. Computers have different fonts, so name only common ones, or draw the letters yourself. [`examples/inputs`](examples/inputs) draws words on a canvas and uses them on the GPU.

## Code

The entry is a JavaScript module, in UTF-8 and without imports. Its default export is an object with a `create` function, which gets a context and returns, or promises, the object that draws. The exact types are in [`format/types.ts`](format/types.ts).

```ts
export default {
  async create(ctx) {
    // Load images and make pipelines here.
    return {
      resize(width, height) {},  // before the first frame, and when the size changes
      frame(f) {},               // draw to f.output with f.encoder
      paramChanged(name) {},     // only needed for changes that take work. May be async
      dispose() {},              // only needed for timers and other things that aren't cleaned up
    }
  },
}
```

Only `frame` is required. The code runs in a [worker](https://developer.mozilla.org/docs/Web/API/Web_Workers_API), so there is no `window` and no `document`. For a 2D canvas, use `OffscreenCanvas`.

`create` runs each time the visualizer starts. A player may keep the module in memory, so the code around `create` may not run again. So keep what changes inside `create`, and not at the top level of the module.

`paramChanged` is called once for each input whose value has changed, after `ctx.params` has all of the new values. So with a preset, it never sees half of it. It isn't called when a `trigger` returns to `false` after its frame, but it is when a `hold` or a `toggle` does.

### What the code gets

| In `ctx` | Use |
|---|---|
| `device` | The WebGPU device. Buffers, textures and query sets made with it are destroyed for you when the visualizer ends. Destroy yourself what you replace while it plays, but not the device. |
| `format` | The texture format of `f.output` |
| `params` | The current value of each input, by its name. Read it in each frame. It is always the same object. |
| `random()` | A number from 0 up to 1. Use it instead of `Math.random`, so that tests repeat, and so that all displays show the same. |
| `texture(path, options)` | Loads a WebP, PNG or JPEG image as a texture that shaders can read |
| `text(path)` | Reads a file as UTF-8 text |
| `bytes(path)` | Reads a file as an `ArrayBuffer`, which is yours to change |

The last three return promises, and work at any time, not only in `create`. They fail if there is no such file.

The options of `texture` are `mipmaps`, to add smaller versions for smooth shrinking, `srgb`, to use the format `rgba8unorm-srgb` instead of `rgba8unorm`, and `label`. The usage of the texture is `TEXTURE_BINDING`, `COPY_DST` and `RENDER_ATTACHMENT`. The first row of the texture is the top of the image. Its alpha isn't multiplied into its colors, and color profiles are ignored. Don't rely on the rotation that a JPEG can ask for.

The device must have all features of the GPU, and its highest limits for `maxTextureDimension2D`, `maxBufferSize` and `maxStorageBufferBindingSize`. Other limits are the defaults of WebGPU, and code must not rely on more.

`random()` depends only on a seed that the player chooses. A player that shows the same visualizer in several places should give each the same seed.

Players use different web engines, which don't all accept the same code. So play your visualizer in more than one.

### Frames

| In `f` | Meaning |
|---|---|
| `encoder` | Record commands here. The player submits them after `frame` returns. |
| `output` | Draw the picture here. It holds nothing from the last frame, and can only be drawn to, not read. Alpha is ignored. |
| `width`, `height` | The size in pixels |
| `time` | Seconds since the start |
| `dt` | Seconds since the last frame, at most 0.1, and 0 for the first |
| `frame` | The number of the frame, from 0 |
| `signals` | The music |

`time` is the sum of `dt`. A player may let it run a little faster or slower than a clock, to keep several displays together.

Base motion on `dt` or `time`, not on the number of frames: screens have different frame rates, and a player can limit it.

A player should draw the first frame out of sight, to see whether it works. To build on the last picture, as for trails, draw to a texture of your own and copy it to `output` at the end.

### Signals

| Field | Meaning |
|---|---|
| `bass`, `mid`, `treble` | How loud each part of the sound is, from 0 to 1. They meet at about 150 and 2,000 Hz. |
| `energy` | About the average of those three |
| `beat` | Jumps up to at most 1 with a beat, and falls until the next |
| `beatAverage` | The average of `beat` lately |
| `syncPhase` | The place in the current beat, from 0 up to 1 |
| `syncSpeed` | Beats per second |
| `waveform` | The latest 512 samples of the sound, from -1 to 1, oldest first |
| `waveHistory` | The latest 4,096 samples, in the same way |
| `spectrum` | 512 levels from 0 to 1, from low to high, each about 43 Hz wide |

There are 44,100 or 48,000 samples in a second. The last three are `Float32Array`s.

What a player must take care of:

- **No number is ever `NaN` or infinite.** Visualizers add sounds up, so a single one could spoil them for good.
- **The levels are evened out**, so quiet music moves a visualizer about as much as loud music does.
- **They don't jump too often**, as faster changes can [flash](#flashes): bass, mids and beat together no more than about three times a second, and the treble four times.
- **There is always something to hear.** While no sound input is in use, a built-in beat should take over, with the same fields. Silence in a sound input is only silence. The one in [`player/signals.ts`](player/signals.ts) has 120 beats per minute.

For authors: the object and its arrays are reused, so copy anything you keep after the frame.

### Errors

| What happens | What the player does |
|---|---|
| `create` or the first frame fails, or causes a GPU error | It says so. What was playing should go on. |
| `frame` throws, `paramChanged` throws, or there is a GPU error later | It stops the visualizer and shows black, or another visualizer. |
| The promise of `paramChanged` fails, as for an image that can't be read | It says so, and the visualizer goes on. |
| The code doesn't return for about 10 seconds | It stops the visualizer. |

When a visualizer ends while a file is on its way, the promise for that file never settles.

`dispose` is called when a visualizer ends, if `create` had finished. Stop timers there. A player may also end the whole worker instead, without calling it, so don't count on it for anything else.

### Flashes

Flashing pictures can trigger seizures in people with photosensitive epilepsy. No large part of the picture may flash more than three times in any second, with any preset and any music. The general flash threshold of [WCAG 2.3.1](https://www.w3.org/WAI/WCAG22/Understanding/three-flashes-or-below-threshold.html) says what counts as a flash, and as large.

[`viz test`](docs/tools.md#test) measures it, with the built-in beat. A player should warn people, as no test finds everything.

## Shared files

Several visualizers can use the same files. Those are in a folder named `Shared`, beside the `.viz` files:

```
viz/
  aurora.viz
  nebula.viz
  Shared/
    skies/blue.webp
```

`Shared.zip` works too, instead of the folder or as well. It holds what the folder would, such as `skies/blue.webp`. A zip of the folder itself, as the Finder makes, is fine.

A path that starts with `Shared/` means either one. It works in `image` inputs, their `choices`, presets, and `ctx.texture`, `ctx.text` and `ctx.bytes`. The manifest lists every shared file that the visualizer uses:

```json
{
  "shared": ["Shared/skies/blue.webp"],
  "inputs": [{ "name": "sky", "type": "image", "default": "Shared/skies/blue.webp" }]
}
```

- A player looks in the package first, under the same path, then in the folder, then in the zip. So a `.viz` that holds its own copy of `Shared/skies/blue.webp` works anywhere.
- Files should load when they are first used. If a file is missing, `ctx.texture` and the others fail with an error that names it.
- All lowercase works too: a `shared` folder, `shared.zip`, and paths that start with `shared/`, in any mix. If both spellings exist, the capitalized one wins. The case of everything after that must match exactly, also on disks that ignore it.
- Paths can't leave the folder. Besides what isn't allowed in any path, colons, control characters and empty parts aren't, nor is a part that is a single dot.

To give someone a single file, [pack it](docs/tools.md#pack) with its own copies of the shared files.

## Limits

| What | Most |
|---|---|
| A `.viz` file or `Shared.zip`, unpacked | 1 GiB in all |
| One shared file, unpacked | 64 MiB |
| An image | 67 million pixels, such as 8192x8192, and the GPU's `maxTextureDimension2D` on a side |
| An image that a person adds | 4096 pixels on a side. A player should make larger ones smaller. |
| The value of a `text` input | 500 characters |
| The picture | 8.3 million pixels, as many as 3840x2160, in any shape. A player draws larger displays at that size and stretches the picture. |
| Time without an answer | About 10 seconds |

A player must accept files up to the first five limits, and should refuse what is larger.

A visualizer that takes longer than the time of a frame makes the picture stutter. At 60 frames per second, that is 16 ms.

## Security

A `.viz` file is a program, and it may come from anyone. A player must treat its code as not its own:

- It runs in a worker, apart from the page and what that can reach, and can't start more workers. The safest is a new worker for each visualizer, as code can leave things behind in one. A player must not trust messages that come out of it.
- It has no network. In a web page, a content security policy does that. The scripts of the worker need one of their own.
- Through `ctx`, it can read the files in its package, shared files, and images that the person chose to add. A player gives it no others, and no way to write any.
- It gets no sound beyond the [signals](#signals).
- Sizes are checked before anything is unpacked or decoded, so a small file can't fill the memory that way.

This is not a guarantee. The code can still use the GPU and the processor heavily, which can slow down the computer, and it can show flashing pictures. So a player should tell people to play only visualizers from people they trust.

## Versions

`format` goes up only when a change would break existing files. Players ignore fields that they don't know, so new optional fields don't need a new number.

A player must refuse a file with a higher number than it supports. A new type of input is not a new field: an older player refuses a file that has one.

The `version` of a visualizer is for people. Players don't compare it.

## Conformance

**A file** follows this specification if `viz check` finds no errors, its code runs in a worker with only what is described here, and it doesn't [flash](#flashes).

**A player** follows it if it does all that this page says it must. As a start, it has to open every file in [`samples/valid`](samples) and refuse every file in `samples/invalid`.
