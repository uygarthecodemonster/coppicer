// Turns the 3D picture into pixel art: few big pixels, few colours, a dark line around everything, and lamps that glow.
import { THREE } from "./kit.js";

const PALETTE = `05060d 0d1020 171b30 23283e 31374f 434a62 585f75 6f7588 888d9b 9fa2aa b5b6ba cbcac9 dedcd6 f0eee6 ffffff
2b282b 454143 625d5d 7f7977 9d9690 bab2a8 d6cdbf 5a3312 8f561b c5842a eeb33f ffd977 fff2b8 5e1f22 9c3230 d9513c f57f4d ffb27a
122a5c 1d4a94 2f78cf 5aa9ff 9ad3ff d3f1ff 1c6f86 35b4cf 6fdcf5 b8f6ff 163f35 247050 3fa26a 79cf7f c0f09a
7a2a58 c24b86 ff7ab8 ffb9d9 3a2a6b 6a4fb0 a58cf0 d6c8ff 6c8f2c b6e35a e6ff9f 7f90b2 a3b4d2 c4d2e8`
  .split(/\s+/)
  .map((hex) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255));

/** Colours as the eye compares them (OKLab). */
const seen = ([r, g, b]) => {
  const [x, y, z] = [r, g, b].map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)),
    l = Math.cbrt(0.4122 * x + 0.5363 * y + 0.0515 * z),
    m = Math.cbrt(0.2119 * x + 0.6807 * y + 0.1074 * z),
    s = Math.cbrt(0.0883 * x + 0.2817 * y + 0.63 * z);
  return [0.2105 * l + 0.7936 * m - 0.0041 * s, 1.978 * l - 2.4286 * m + 0.4506 * s, 0.0259 * l + 0.7828 * m - 0.8087 * s];
};
/** For every colour there is (32 steps each way): the nearest one of the palette. */
function nearest() {
  const own = PALETTE.map(seen),
    data = new Uint8Array(32 * 32 * 32 * 4);
  for (let b = 0; b < 32; b += 1)
    for (let g = 0; g < 32; g += 1)
      for (let r = 0; r < 32; r += 1) {
        const [l, u, v] = seen([r / 31, g / 31, b / 31]);
        let best = 0,
          least = 9;
        for (let i = 0; i < own.length; i += 1) {
          const far = (l - own[i][0]) ** 2 + 2.2 * ((u - own[i][1]) ** 2 + (v - own[i][2]) ** 2);
          if (far < least) {
            least = far;
            best = i;
          }
        }
        data.set([...PALETTE[best].map((value) => Math.round(value * 255)), 255], (g * 1024 + b * 32 + r) * 4);
      }
  const map = new THREE.DataTexture(data, 1024, 32);
  map.needsUpdate = true;
  return map;
}

export function pixels(renderer) {
  const target = new THREE.WebGLRenderTarget(4, 4, {
    type: THREE.HalfFloatType,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    depthTexture: new THREE.DepthTexture(4, 4),
  });
  const material = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      picture: { value: target.texture },
      depths: { value: target.depthTexture },
      colours: { value: nearest() },
      size: { value: new THREE.Vector2(4, 4) },
      near: { value: 1 },
      far: { value: 700 },
    },
    vertexShader: "varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: `varying vec2 at; uniform sampler2D picture, depths, colours; uniform vec2 size; uniform float near, far;
    float away(vec2 by) { float d = texture2D(depths, at + by / size).x * 2.0 - 1.0; return 2.0 * near * far / (far + near - d * (far - near)); }
    float bayer(vec2 p) { vec2 a = mod(p, 2.0), b = mod(floor(p / 2.0), 2.0); return (4.0 * mod(a.x * 2.0 + a.y * 3.0, 4.0) + mod(b.x * 2.0 + b.y * 3.0, 4.0) + 0.5) / 16.0; }
    void main() {
      vec3 c = texture2D(picture, at).rgb; float z = away(vec2(0.0)), l = away(vec2(-1.0, 0.0)), r = away(vec2(1.0, 0.0)), u = away(vec2(0.0, 1.0)), d = away(vec2(0.0, -1.0));
      float behind = max(max(l, r), max(u, d)) - z, edge = max(l + r - 2.0 * z, u + d - 2.0 * z), limit = 0.2 + z * 0.0035;
      float line = step(limit, behind) * step(limit * 0.8, edge) * step(z, 290.0); c *= mix(1.0, mix(0.2, 0.5, smoothstep(70.0, 150.0, z)), line);
      c *= 1.0 + 0.22 * (1.0 - line) * smoothstep(0.03, 0.1, edge) * step(edge, limit);
      vec3 shine = vec3(0.0); for (int i = 0; i < 20; i++) { float k = float(i), far = 0.8 + k * 0.36; vec2 by = vec2(cos(k * 2.4), sin(k * 2.4)) * far; shine += max(texture2D(picture, at + by / size).rgb - 1.15, 0.0) * exp(-far * 0.32); } c += shine * 0.11;
      c = clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14), 0.0, 1.0); c = pow(c, vec3(1.0 / 2.2)); c = clamp(c + (bayer(floor(gl_FragCoord.xy)) - 0.5) * 0.012, 0.0, 1.0);
      vec3 step32 = floor(c * 31.0 + 0.5); gl_FragColor = texture2D(colours, vec2((step32.b * 32.0 + step32.r + 0.5) / 1024.0, (step32.g + 0.5) / 32.0));
    }`,
  });
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material),
    flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1),
    scene = new THREE.Scene();
  sheet.frustumCulled = false;
  scene.add(sheet);
  return {
    resize(w, h) {
      target.setSize(w, h);
      material.uniforms.size.value.set(w, h);
    },
    draw(world, camera) {
      material.uniforms.near.value = camera.near;
      material.uniforms.far.value = camera.far;
      renderer.setRenderTarget(target);
      renderer.render(world, camera);
      const { calls, triangles } = renderer.info.render;
      renderer.setRenderTarget(null);
      renderer.render(scene, flat);
      return { calls, triangles };
    },
    end() {
      target.dispose();
      material.dispose();
    },
  };
}
