# Write your first visualizer

This takes you from nothing to a visualizer of your own that plays: soft rings that drift outward and swell with the bass.

You need to know some JavaScript. If [WebGPU](https://webgpufundamentals.org) is new to you, you can still follow along and change things to see what happens.

![Blue rings on black](../examples/rings/thumbnail.webp)

You need [Node](https://nodejs.org) 24.2 or later, [Google Chrome](https://www.google.com/chrome/) for the tests, and a copy of this repository. In its folder, run `npm install` once.

The finished example is in [`examples/rings`](../examples/rings), and the [specification](../SPEC.md) explains everything that this page only mentions.

## 1. Make a folder

Copy `examples/rings` to `examples/my-rings`, or make an empty folder with that name and add the three files below.

If you copied it, delete `thumbnail.webp`, as you will draw your own.

## 2. Say what it is: `manifest.json`

```json
{
  "format": 1,
  "id": "example.rings",
  "version": "1.0.0",
  "title": "Rings",
  "description": "Soft rings that drift outward and swell with the bass.",
  "authors": ["The authors of viz-spec"],
  "manufacturer": "viz-spec",
  "license": "MIT",
  "categories": ["patterns"],
  "tags": ["example"],
  "entry": "main.js",
  "thumbnail": "thumbnail.webp",
  "inputs": [
    { "name": "color", "type": "color", "label": "Color", "default": [0.2, 0.7, 1, 1] },
    { "name": "speed", "type": "float", "label": "Speed", "hint": "How fast the rings move", "default": 0.3, "min": 0, "max": 1 },
    { "name": "count", "type": "long", "label": "Rings", "default": 6, "values": [3, 6, 12], "labels": ["Few", "Some", "Many"] }
  ],
  "presets": [
    { "name": "Blue", "values": {} },
    { "name": "Slow Embers", "values": { "color": [1, 0.4, 0.1, 1], "speed": 0.1, "count": 12 } }
  ],
  "defaultPreset": "Blue"
}
```

- `id` must be unique and should never change, as people's settings and presets belong to it. Change it to one of your own, such as `yourname.my-rings`. Put your own name in `authors`, and choose a `title`.
- `manufacturer` is for a company or product that it comes from. Leave it out if there is none. [`categories`](../SPEC.md#categories) says what kind of visualizer it is.
- `entry` is `main.js`, although you write `main.ts`. The packer turns one into the other.
- `inputs` are what people can change while it plays. A player makes a control for each: a color field, a slider and a few buttons here.
- `presets` are ready-made settings. What a preset leaves out has its default.

## 3. Draw: `main.ts`

```ts
import type { VizModule } from '../../format/types.ts'
import shader from './rings.wgsl'

const rings: VizModule = {
  async create({ device, format, params }) {
    const module = device.createShaderModule({ label: 'rings', code: shader })
    const pipeline = await device.createRenderPipelineAsync({
      label: 'rings',
      layout: 'auto',
      vertex: { module },
      fragment: { module, targets: [{ format }] },
    })
    const values = new Float32Array(8)
    const uniforms = device.createBuffer({
      label: 'rings',
      size: values.byteLength,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    })
    const bindGroup = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: uniforms } }],
    })
    let phase = 0
    let swell = 0

    return {
      frame({ encoder, output, width, height, dt, signals }) {
        // Adding up keeps the rings in place when the speed changes.
        phase = (phase + dt * (params.speed as number)) % 1
        // Follows the bass softly, so that nothing flashes.
        swell += (signals.bass - swell) * (1 - Math.exp(-dt * 4))

        values.set(params.color as number[])
        values.set([width / height, phase, params.count as number, swell], 4)
        device.queue.writeBuffer(uniforms, 0, values)

        const pass = encoder.beginRenderPass({ colorAttachments: [{ view: output, loadOp: 'clear', storeOp: 'store' }] })
        pass.setPipeline(pipeline)
        pass.setBindGroup(0, bindGroup)
        pass.draw(3)
        pass.end()
      },
    }
  },
}

export default rings
```

`create` runs once, when the visualizer starts, and makes what it needs on the GPU. The player then calls `frame` for every picture. Three habits matter:

- **Move with `dt`**, the seconds since the last frame, so that it has the same speed on every screen.
- **Read `params` in each frame.** The player changes the values in there when someone moves a slider or picks a preset, so there is nothing else to do for simple inputs.
- **Smooth what you take from `signals`.** A level can jump within one frame. A large part of the picture that jumps with it is a flash.

## 4. Color the pixels: `rings.wgsl`

```wgsl
struct Uniforms {
  color: vec4f,
  aspect: f32,
  phase: f32,
  count: f32,
  swell: f32,
}

@group(0) @binding(0) var<uniform> u: Uniforms;

struct Corner {
  @builtin(position) position: vec4f,
  @location(0) place: vec2f,
}

// One triangle that covers the whole picture. In it, place goes from -1 to 1.
@vertex
fn vertexMain(@builtin(vertex_index) index: u32) -> Corner {
  let place = vec2f(f32((index << 1) & 2), f32(index & 2)) * 2 - 1;
  return Corner(vec4f(place, 0, 1), place);
}

@fragment
fn fragmentMain(corner: Corner) -> @location(0) vec4f {
  // Rings stay round in a window of any shape.
  let radius = length(corner.place * vec2f(u.aspect, 1));
  let wave = 0.5 + 0.5 * cos(6.2832 * (radius * u.count * 0.5 - u.phase));
  let width = mix(6.0, 2.0, u.swell);
  let light = pow(wave, width) * exp(-0.8 * radius);
  return vec4f(u.color.rgb * light, 1);
}
```

The order and the types in `Uniforms` have to match what `main.ts` writes into `values`: four floats of color, then four more.

## 5. Try it

A visualizer needs a thumbnail. This draws it:

    node tools/viz.ts pictures examples/my-rings

Then play it. This opens a page in your browser, with controls for the inputs:

    node tools/viz.ts run examples/my-rings

Leave it open while you work. After a change, click "Load again". Under Sound, you can choose some music.

## 6. Test it

    node tools/viz.ts test examples/my-rings

This plays every preset. It fails if something goes wrong, if the picture is black or if it doesn't move.

It also looks for flashes, which can trigger seizures. If it finds any, slow down or soften what flashes. Please don't share a visualizer that fails here.

## 7. Make the file

    node tools/viz.ts pack examples/my-rings

That writes `yourname.my-rings.viz`, which holds everything and plays anywhere that `.viz` files do.

## In plain JavaScript

You don't need TypeScript or the packer. Name the file `main.js`, put the shader into it as text, and leave out the types. [`examples/bars`](../examples/bars) is made that way.

## Where to go from here

- Add pictures for the presets: put `"presetThumbnails": "presets.webp"` into the manifest, and draw the pictures again.
- Add an [`image` input](../SPEC.md#images), so that people can use their own pictures. [`examples/inputs`](../examples/inputs) has an input of each type.
- Read what [the signals](../SPEC.md#signals) offer besides the bass.
- [The tools](tools.md) can do a little more than this page shows.
