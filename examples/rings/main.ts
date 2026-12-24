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
