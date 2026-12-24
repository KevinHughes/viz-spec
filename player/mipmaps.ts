const SHADER = `
@group(0) @binding(0) var source: texture_2d<f32>;
@group(0) @binding(1) var linearSampler: sampler;

struct Corner { @builtin(position) position: vec4f, @location(0) uv: vec2f }

@vertex
fn vertexMain(@builtin(vertex_index) index: u32) -> Corner {
  let uv = vec2f(f32((index << 1) & 2), f32(index & 2));
  return Corner(vec4f(uv.x * 2 - 1, 1 - uv.y * 2, 0, 1), uv);
}

@fragment
fn fragmentMain(corner: Corner) -> @location(0) vec4f {
  return textureSample(source, linearSampler, corner.uv);
}`

interface Downsampler { pipeline: GPURenderPipeline; sampler: GPUSampler }
const downsamplers = new WeakMap<GPUDevice, Map<GPUTextureFormat, Downsampler>>()

function downsamplerFor(device: GPUDevice, format: GPUTextureFormat): Downsampler {
  let byFormat = downsamplers.get(device)
  if (!byFormat) downsamplers.set(device, (byFormat = new Map()))
  let downsampler = byFormat.get(format)
  if (!downsampler) {
    const module = device.createShaderModule({ label: 'mipmaps', code: SHADER })
    downsampler = {
      pipeline: device.createRenderPipeline({
        label: 'mipmaps',
        layout: 'auto',
        vertex: { module },
        fragment: { module, targets: [{ format }] },
      }),
      sampler: device.createSampler({ minFilter: 'linear', magFilter: 'linear' }),
    }
    byFormat.set(format, downsampler)
  }
  return downsampler
}

export function mipLevelCount(width: number, height: number): number {
  return Math.floor(Math.log2(Math.max(width, height))) + 1
}

/** Fills each mip level of a 2D texture from the level above it. */
export function generateMipmaps(device: GPUDevice, texture: GPUTexture, levels: number): void {
  const { pipeline, sampler } = downsamplerFor(device, texture.format)
  const encoder = device.createCommandEncoder({ label: 'mipmaps' })
  for (let level = 1; level < levels; level++) {
    const bindGroup = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: texture.createView({ baseMipLevel: level - 1, mipLevelCount: 1 }) },
        { binding: 1, resource: sampler },
      ],
    })
    const pass = encoder.beginRenderPass({
      label: 'mipmaps',
      colorAttachments: [
        { view: texture.createView({ baseMipLevel: level, mipLevelCount: 1 }), loadOp: 'clear', storeOp: 'store' },
      ],
    })
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, bindGroup)
    pass.draw(3)
    pass.end()
  }
  device.queue.submit([encoder.finish()])
}
