// Plain JavaScript, with the shader as text in the same file. A player can run this as it is.
const BARS = 48

const shader = `
struct Uniforms { low: vec4f, high: vec4f }
@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var<storage, read> heights: array<f32, ${BARS}>;

struct Corner { @builtin(position) position: vec4f, @location(0) place: vec2f }

// One triangle that covers the whole picture. In it, place goes from 0 to 1.
@vertex
fn vertexMain(@builtin(vertex_index) index: u32) -> Corner {
  let place = vec2f(f32((index << 1) & 2), f32(index & 2));
  return Corner(vec4f(place * 2 - 1, 0, 1), place);
}

@fragment
fn fragmentMain(corner: Corner) -> @location(0) vec4f {
  let bar = corner.place.x * ${BARS};
  let height = heights[min(u32(bar), ${BARS - 1})];
  let isInside = f32(abs(fract(bar) - 0.5) < 0.4 && corner.place.y < height);
  return vec4f(mix(u.low.rgb, u.high.rgb, corner.place.y) * isInside, 1);
}`

export default {
  async create({ device, format, params }) {
    const module = device.createShaderModule({ label: 'bars', code: shader })
    const pipeline = await device.createRenderPipelineAsync({
      label: 'bars',
      layout: 'auto',
      vertex: { module },
      fragment: { module, targets: [{ format }] },
    })
    const colors = device.createBuffer({ label: 'colors', size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
    const heights = new Float32Array(BARS)
    const heightBuffer = device.createBuffer({ label: 'heights', size: heights.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST })
    const bindGroup = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: colors } }, { binding: 1, resource: { buffer: heightBuffer } }],
    })

    return {
      frame({ encoder, output, dt, signals }) {
        for (let bar = 0; bar < BARS; bar++) {
          // Each bar is a little higher in tone than the last by the same step, as ears hear it.
          const from = Math.floor(256 ** (bar / BARS)) - 1
          const to = Math.max(from + 1, Math.floor(256 ** ((bar + 1) / BARS)) - 1)
          let level = 0
          for (let bin = from; bin < to; bin++) level = Math.max(level, signals.spectrum[bin])
          // Rises and falls softly, so that nothing flashes.
          const speed = level > heights[bar] ? 12 : 4
          heights[bar] += (0.05 + 0.85 * level - heights[bar]) * (1 - Math.exp(-dt * speed))
        }
        device.queue.writeBuffer(heightBuffer, 0, heights)
        device.queue.writeBuffer(colors, 0, new Float32Array([...params.low, ...params.high]))

        const pass = encoder.beginRenderPass({ colorAttachments: [{ view: output, loadOp: 'clear', storeOp: 'store' }] })
        pass.setPipeline(pipeline)
        pass.setBindGroup(0, bindGroup)
        pass.draw(3)
        pass.end()
      },
    }
  },
}
