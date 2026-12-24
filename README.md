# viz-spec

The specification of `.viz` files, with samples, and tools to read, check, test and run them.

A `.viz` file is one music visualizer: a program that draws with [WebGPU](https://www.w3.org/TR/webgpu/) and moves to music, with its settings, presets and images, in a single zip file.

![Two pictures from the example Inputs: a ball at dusk, and a box at sea](examples/inputs/presets.webp)

- **[The specification](SPEC.md)** says what is in a file, and what a program that plays it must do.
- **[Write your first visualizer](docs/first-visualizer.md)** goes through a small one, step by step. You can use TypeScript or plain JavaScript.
- **[The tools](docs/tools.md)** work on `.viz` files, and on folders with their source.

> [!WARNING]
> **Flashing lights.** Flashing pictures can trigger seizures in people with photosensitive epilepsy. The examples here were tested for flashes, but files from elsewhere may flash. If you may be sensitive, don't play visualizers without advice from a doctor.

## Try it

You need [Node](https://nodejs.org) 24.2 or later, and a browser with WebGPU, such as Chrome, Edge, Firefox or Safari. In a copy of this repository:

    npm install
    node tools/viz.ts run examples/inputs samples/valid/rings.viz

That opens a page where they play, with controls for their inputs. It moves to a built-in beat, a sound file or the microphone.

| Command | |
|---|---|
| `node tools/viz.ts read <file>` | Shows what is in a file |
| `node tools/viz.ts check <file>` | Checks it against the specification, without running it |
| `node tools/viz.ts test <file>` | Plays it in Chrome, and finds errors, black pictures, leaks and flashes |
| `node tools/viz.ts run <file>` | Plays it for you |
| `node tools/viz.ts pack <folder>` | Makes a file from its source |

A `.viz` file is a program. The tools keep it off the network and away from your files, but play only files from people you trust. [More about this](SPEC.md#security)

## What is here

| Folder | What it holds |
|---|---|
| [`SPEC.md`](SPEC.md) | The specification |
| [`docs`](docs) | The tutorial, and a page about the tools |
| [`schema`](schema/manifest.schema.json) | A JSON Schema for the manifest, for editors and other tools |
| [`format`](format) | The types of a visualizer, and code that reads and validates files. It needs only [fflate](https://github.com/101arrowz/fflate), and works in browsers too. |
| [`examples`](examples) | Source of three small visualizers: `rings`, `bars` in plain JavaScript, and `inputs`, with an input of each type |
| [`samples`](samples) | `.viz` files to test a player or a reader with, valid and invalid ones |
| [`player`](player) | A small player for web pages, which `run` and `test` use |
| [`tools`](tools) | The tools |

## Who uses it

The format was made for Morphyre Visualizers, a desktop app that plays hundreds of them. Its reader is the one in `format`.

To write a player of your own, start with [what it must do](SPEC.md#conformance). [`player/engine.ts`](player/engine.ts) shows one way.

## Take part

Questions, mistakes in the text and ideas for the format are welcome as issues. [CONTRIBUTING](CONTRIBUTING.md) says how the format changes.

## License

Everything here is under the [MIT license](LICENSE), the specification and the images included. You can write programs that read, make or play `.viz` files without asking, and your visualizers have whatever license you choose.
