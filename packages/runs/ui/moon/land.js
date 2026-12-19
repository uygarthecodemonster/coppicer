// The Moon: grey dust, craters, stones, footprints, a black sky and the Earth.
import { ROUND, SOLID, THREE, bends, block, many, stone, white } from "./kit.js";

export const hash = (x, y) => {
  let n = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
};
const ease = (t) => t * t * (3 - 2 * t),
  mix = (a, b, t) => a + (b - a) * t;
const noise = (x, y) => {
  const ix = Math.floor(x),
    iy = Math.floor(y),
    u = ease(x - ix),
    v = ease(y - iy);
  return mix(mix(hash(ix, iy), hash(ix + 1, iy), u), mix(hash(ix, iy + 1), hash(ix + 1, iy + 1), u), v);
};

const CRATERS = [
  [-17, -22, 6],
  [19, -26, 7],
  [0, -48, 10],
  [-46, -40, 12],
  [50, -44, 13],
  [-70, 16, 11],
  [72, 14, 12],
  [-27, 62, 8],
  [31, 64, 9],
  [2, 60, 5],
  [-84, 54, 14],
  [82, 60, 15],
  [4, -92, 17],
  [-9, 21, 2.6],
  [12, 26, 3],
  [-21, 14, 3],
  [25, 8, 3.2],
  [-4, 43, 4],
];
/** How high the ground is. `level` says for every place whether it has to be flat there (1) or not (0). */
export function heightOf(x, z, level) {
  let y = (noise(x * 0.07 + 9, z * 0.07) - 0.45) * 4.4 + (noise(x * 0.2, z * 0.2 + 5) - 0.5) * 1.1;
  for (const [cx, cz, r] of CRATERS) {
    const far = Math.hypot(x - cx, z - cz) / r;
    if (far < 1.7) y += far < 1 ? (far ** 2.4 - 1) * r * 0.26 + far ** 6 * r * 0.12 : (1 - (far - 1) / 0.7) ** 2 * r * 0.12;
  }
  return mix(y, 0, level(x, z));
}

/** Small craters and dust are worked out for every pixel, so the ground stays rich from near and far. */
const DUST = `
float dice(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float cloud(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(dice(i), dice(i + vec2(1, 0)), f.x), mix(dice(i + vec2(0, 1)), dice(i + vec2(1, 1)), f.x), f.y); }
vec2 craters(vec2 p, float size, float many) { vec2 slope = vec2(0.0), cell = floor(p / size);
  for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) { vec2 c = cell + vec2(x, y); if (dice(c + 7.3) > many) continue; vec2 to = p - (c + 0.2 + 0.6 * vec2(dice(c), dice(c + 31.7))) * size; float r = size * (0.12 + 0.26 * dice(c + 3.1)), q = length(to) / r;
    if (q < 1.7) slope += normalize(to + 0.0001) * (q < 1.0 ? q * q * 1.15 : -(1.7 - q) * 0.75); } return slope; }`;

export function ground(level, tread) {
  const rings = 120,
    round = 220,
    points = [],
    used = [],
    faces = [],
    edge = Math.min(ROUND * Math.PI * 0.97, 250);
  for (let r = 0; r <= rings; r += 1)
    for (let i = 0; i <= round; i += 1) {
      const u = r / rings,
        far = edge * (u * 0.6 + u ** 3 * 0.4),
        a = (i / round) * Math.PI * 2,
        x = Math.sin(a) * far,
        z = Math.cos(a) * far;
      points.push(x, heightOf(x, z, level), z);
      used.push(tread(x, z));
      if (r < rings && i < round) {
        const p = r * (round + 1) + i,
          q = p + round + 1;
        faces.push(p, q, p + 1, q, q + 1, p + 1);
      }
    }
  const shape = new THREE.BufferGeometry();
  shape.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
  shape.setAttribute("tread", new THREE.Float32BufferAttribute(used, 1));
  shape.setIndex(faces);
  shape.computeVertexNormals();
  const material = bends(new THREE.MeshLambertMaterial({ color: "#8d8b8c" }), (shader) => {
    shader.vertexShader = `attribute float tread;\nvarying float vTread;\nvarying vec3 vGround;\n${shader.vertexShader}`.replace(
      "#include <begin_vertex>",
      "#include <begin_vertex>\nvGround = position; vTread = tread;",
    );
    shader.fragmentShader = `varying float vTread;\nvarying vec3 vGround;\n${shader.fragmentShader}`
      .replace("#include <common>", `#include <common>\n${DUST}`)
      .replace(
        "#include <color_fragment>",
        "{ vec2 p = vGround.xz; float tone = 0.74 + 0.36 * cloud(p * 0.13) + 0.2 * cloud(p * 0.5 + 40.0); float grain = dice(floor(p * 3.0)); tone += (grain > 0.95 ? 0.2 : grain < 0.05 ? -0.2 : 0.0) * (1.0 - vTread); tone = mix(tone, 1.3, vTread * 0.75); diffuseColor.rgb *= tone * mix(vec3(1.05, 1.0, 0.95), vec3(0.93, 0.98, 1.08), cloud(p * 0.07 + 9.0)); }",
      )
      .replace(
        "#include <normal_fragment_maps>",
        "{ vec2 s = craters(vGround.xz, 8.0, 0.5) * 0.6 + craters(vGround.xz + 13.0, 3.6, 0.45) * 0.6 + 0.35 * (vec2(cloud(vGround.xz * 2.0), cloud(vGround.xz * 2.0 + 17.0)) - 0.5); s *= 1.0 - vTread * 0.9; normal = normalize(normal - (viewMatrix * vec4(s.x, 0.0, s.y, 0.0)).xyz); }",
      );
  });
  const mesh = new THREE.Mesh(shape, material);
  mesh.receiveShadow = true;
  return mesh;
}

export function rocks(level) {
  const list = [];
  for (let i = 0; i < 900; i += 1) {
    const far = 9 + Math.sqrt(hash(i, 1)) * 130,
      a = hash(i, 2) * 6.283,
      x = Math.sin(a) * far,
      z = Math.cos(a) * far,
      big = hash(i, 3) < 0.16;
    if (level(x, z) > (big ? 0.02 : 0.5)) continue;
    list.push([
      x,
      heightOf(x, z, level) + 0.02,
      z,
      big ? 0.5 + hash(i, 4) * 1.3 : 0.12 + hash(i, 4) * 0.22,
      hash(i, 5) * 6,
      ["#7d7a7b", "#92908f", "#a5a29e", "#6b6a6e"][i % 4],
    ]);
  }
  return many(white(stone(1, 2)), SOLID, list);
}

/** Footprints along every way somebody walks, and the tracks of the wheels. `walks` is a list of [from, to, wheels]. */
export function prints(walks, level) {
  const list = [],
    lie = (x, z, turn, size, dark) => list.push([x, heightOf(x, z, level) + 0.02, z, size, turn, dark]);
  walks.forEach(([a, b, wheels], w) => {
    const [dx, dz] = [b[0] - a[0], b[1] - a[1]],
      long = Math.hypot(dx, dz),
      turn = Math.atan2(dx, dz),
      [nx, nz] = [dz / long, -dx / long],
      gap = wheels ? 0.2 : 0.34;
    for (let i = 0; i * gap < long; i += 1) {
      const u = (i * gap) / long,
        sway = Math.sin(u * 5 + w * 2) * (wheels ? 0.5 : 0.22);
      for (const s of wheels ? [-1, 1] : [i % 2 ? 1 : -1]) {
        const off = sway + s * (wheels ? 0.42 : 0.12) + (wheels ? 0 : (hash(i, w) - 0.5) * 0.12);
        lie(a[0] + dx * u + nx * off, a[1] + dz * u + nz * off, turn, wheels ? [0.24, 1, 0.12] : [0.18, 1, 0.26], i % 3 ? "#57565b" : "#4d4c52");
      }
    }
  });
  return many(white(block(1, 0.012, 1)), SOLID, list, false);
}

export function sky() {
  const all = new THREE.Group(),
    points = [],
    tones = [];
  for (let i = 0; i < 2600; i += 1) {
    const a = hash(i, 61) * 6.283,
      up = -0.55 + hash(i, 62) * 1.3,
      flat = Math.sqrt(Math.max(0, 1 - up * up)),
      c = new THREE.Color(["#ffffff", "#bcd4ff", "#ffe0c0"][i % 3]).multiplyScalar(0.3 + hash(i, 63) ** 3 * 1.6);
    points.push(Math.cos(a) * flat * 400, up * 400, Math.sin(a) * flat * 400);
    tones.push(...c.toArray());
  }
  const shape = new THREE.BufferGeometry();
  shape.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
  shape.setAttribute("color", new THREE.Float32BufferAttribute(tones, 3));
  all.add(new THREE.Points(shape, new THREE.PointsMaterial({ size: 1, sizeAttenuation: false, vertexColors: true, depthWrite: false })));
  const earth = new THREE.Mesh(
    new THREE.SphereGeometry(20, 48, 32),
    new THREE.ShaderMaterial({
      uniforms: { time: { value: 0 } },
      vertexShader:
        "varying vec3 n, w; void main() { n = normalize(position); w = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `varying vec3 n, w; uniform float time;
    float dice(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
    float cloud(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(mix(dice(i), dice(i + vec3(1, 0, 0)), f.x), mix(dice(i + vec3(0, 1, 0)), dice(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(dice(i + vec3(0, 0, 1)), dice(i + vec3(1, 0, 1)), f.x), mix(dice(i + vec3(0, 1, 1)), dice(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
    float deep(vec3 p) { return cloud(p) * 0.55 + cloud(p * 2.1) * 0.28 + cloud(p * 4.3) * 0.17; }
    void main() { float a = time * 0.02; vec3 p = vec3(n.x * cos(a) - n.z * sin(a), n.y, n.x * sin(a) + n.z * cos(a)); float land = deep(p * 2.3 + 4.0), white = deep(vec3(p.x * 2.2 + a * 0.6, p.y * 5.0, p.z * 2.2) + 11.0), ice = smoothstep(0.8, 0.9, abs(p.y) + land * 0.12);
      vec3 c = mix(vec3(0.02, 0.1, 0.38), vec3(0.04, 0.3, 0.7), smoothstep(0.3, 0.52, land)); c = mix(c, mix(vec3(0.07, 0.3, 0.1), vec3(0.42, 0.33, 0.14), smoothstep(0.55, 0.68, land)), step(0.525, land)); c = mix(c, vec3(0.85, 0.92, 1.0), max(ice, smoothstep(0.52, 0.6, white)));
      float day = smoothstep(-0.12, 0.5, dot(w, normalize(vec3(-0.75, 0.42, 0.5)))); c *= 0.015 + day * 1.05; gl_FragColor = vec4(c, 1.0); }`,
    }),
  );
  earth.position.set(119, 14, -300);
  all.add(earth);
  const trail = new THREE.Mesh(block(9, 0.35, 0.35), new THREE.MeshBasicMaterial({ color: "#ffffff" }));
  trail.visible = false;
  all.add(trail);
  for (const one of all.children) one.renderOrder = -1;
  return {
    group: all,
    moves(t) {
      earth.material.uniforms.time.value = t;
      const u = (t % 11) / 0.7;
      trail.visible = u < 1;
      if (trail.visible) {
        const n = Math.floor(t / 11);
        trail.position.set(-130 + hash(n, 3) * 160 + u * 46, 50 + hash(n, 4) * 16 - u * 15, -300);
        trail.rotation.z = -0.32;
      }
    },
  };
}
