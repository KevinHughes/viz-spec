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
