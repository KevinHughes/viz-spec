struct Uniforms {
  color: vec4f,
  center: vec2f,
  aspect: f32,
  angle: f32,
  swell: f32,
  burst: f32,
  shape: f32,
  mirror: f32,
}

@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var smooth_sampler: sampler;
@group(0) @binding(2) var sky: texture_2d<f32>;
@group(0) @binding(3) var words: texture_2d<f32>;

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
  // The first row of an image is its top, while place goes up.
  let screen = corner.place * vec2f(0.5, -0.5) + 0.5;
  let sky_place = vec2f(select(screen.x, 1 - screen.x, u.mirror > 0.5), screen.y);
  // "No image" is a single transparent pixel, so the sky is then black.
  let sky_color = textureSample(sky, smooth_sampler, sky_place);
  var color = sky_color.rgb * sky_color.a;

  // The shape, which turns around its center.
  let offset = (corner.place - u.center) * vec2f(u.aspect, 1);
  let turned = vec2f(cos(u.angle) * offset.x + sin(u.angle) * offset.y, cos(u.angle) * offset.y - sin(u.angle) * offset.x);
  let size = 0.4 + 0.08 * u.swell + 0.3 * u.burst;
  let distance = select(length(turned), max(abs(turned.x), abs(turned.y)) * 1.15, u.shape > 0.5) - size;
  let edge = fwidth(distance);
  let shade = 0.75 + 0.25 * turned.y / size;
  color = mix(color, u.color.rgb * shade, u.color.a * (1 - smoothstep(-edge, edge, distance)));

  // The words, in the lower part.
  let letters = textureSample(words, smooth_sampler, (corner.place * vec2f(u.aspect * 0.5, -2) + vec2f(0.5, -1)));
  return vec4f(mix(color, vec3f(1), letters.a), 1);
}
