// Building blocks. Many small parts become one mesh with one material, so a whole base costs few draw calls.
import * as THREE from "./three.module.min.js";

// The planet is a little ball. The world is worked out on a flat map around the ship (its middle is the pole), and only what
// is drawn gets wrapped around the ball, so light and shadows stay as simple as on a flat floor.
export const ROUND = 150;
const round = { value: ROUND };
/** Where a place of the flat map is on the ball. */
export const wrapped = (x, y, z, to = new THREE.Vector3()) => {
  const far = Math.hypot(x, z),
    a = far / ROUND,
    k = far > 0.0001 ? (Math.sin(a) * (ROUND + y)) / far : 0;
  return to.set(x * k, Math.cos(a) * (ROUND + y) - ROUND, z * k);
};
THREE.ShaderChunk.common += "\n#ifndef WRAPPED\n#define WRAPPED\nuniform float ballOf;\n#endif\n";
THREE.ShaderChunk.project_vertex = `vec4 mvPosition = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
  mvPosition = instanceMatrix * mvPosition;
#endif
#ifndef UPRIGHT
if ( ballOf > 0.0 ) {
  vec3 spot = ( modelMatrix * mvPosition ).xyz; float far = max( length( spot.xz ), 0.0001 ), a = far / ballOf;
  mvPosition = viewMatrix * vec4( spot.xz / far * sin( a ) * ( ballOf + spot.y ), cos( a ) * ( ballOf + spot.y ) - ballOf, 1.0 ).xzyw;
} else
#endif
mvPosition = modelViewMatrix * mvPosition;
gl_Position = projectionMatrix * mvPosition;`;
export const bends = (material, more) => {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.ballOf = round;
    more?.(shader);
  };
  return material;
};

/** The one material almost everything has. Every corner brings its own colour, how much it shines by itself, and (for many of one kind) whether it takes the colour of its owner. */
const solid = () =>
  bends(new THREE.MeshLambertMaterial({ vertexColors: true }), (shader) => {
    shader.vertexShader = `attribute float lit;\nattribute float own;\nvarying float vLit;\n${shader.vertexShader}`
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvLit = lit;")
      .replace("#include <color_vertex>", "#include <color_vertex>\n#ifdef USE_INSTANCING_COLOR\nvColor.rgb = mix(color.rgb, instanceColor.rgb, own);\n#endif");
    shader.fragmentShader = `varying float vLit;\n${shader.fragmentShader}`.replace(
      "#include <emissivemap_fragment>",
      "totalEmissiveRadiance += diffuseColor.rgb * vLit;",
    );
  });
export const SOLID = solid();
/** The same for something too tall to follow the ball: the ship. */
export const UPRIGHT = solid();
UPRIGHT.defines = { UPRIGHT: 1 };
export const GLASS = bends(new THREE.MeshBasicMaterial({ color: "#9fdcff", transparent: true, opacity: 0.16, depthWrite: false }));
/** A light whose colour changes. `power` above 1 makes it glow. */
export const lamp = (colour, power = 2.2) => {
  const material = bends(new THREE.MeshBasicMaterial({ color: colour }));
  material.userData.power = power;
  material.color.multiplyScalar(power);
  return material;
};
export const tint = (material, colour, power = material.userData.power ?? 1) => material.color.set(colour).multiplyScalar(power);
/** A surface whose colour changes. */
export const paintable = () => bends(new THREE.MeshLambertMaterial());
/** A beam of light that fades on its way up. */
export const beamed = (colour, opacity) =>
  bends(
    new THREE.MeshBasicMaterial({
      color: colour,
      transparent: true,
      opacity,
      depthWrite: false,
      vertexColors: true,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    }),
  );

const made = new Map();
const once = (key, make) => {
  if (!made.has(key)) made.set(key, make());
  return made.get(key);
};
export const shaft = (top, foot, high) =>
  once(`shaft${top}/${foot}/${high}`, () => {
    const shape = new THREE.CylinderGeometry(top, foot, high, 24, 6, true),
      at = shape.attributes.position,
      tones = new Float32Array(at.count * 3);
    for (let i = 0; i < at.count; i += 1) tones.fill((0.5 - at.getY(i) / high) ** 1.4, i * 3, i * 3 + 3);
    shape.setAttribute("color", new THREE.BufferAttribute(tones, 3));
    shape.translate(0, high / 2, 0);
    return shape;
  });
export const ball = (r = 1, fine = 14) => once(`ball${r}/${fine}`, () => new THREE.SphereGeometry(r, fine, Math.round(fine * 0.7)));
export const bowl = (r, from = 0, to = Math.PI / 2, fine = 22) =>
  once(`bowl${r}/${from}/${to}`, () => new THREE.SphereGeometry(r, fine, 10, 0, Math.PI * 2, from, to - from));
export const tube = (top, foot, high, sides = 16) => once(`tube${top}/${foot}/${high}/${sides}`, () => new THREE.CylinderGeometry(top, foot, high, sides));
export const pill = (r, long) => once(`pill${r}/${long}`, () => new THREE.CapsuleGeometry(r, long, 4, 10));
export const hoop = (r, thick, turn = Math.PI * 2) => once(`hoop${r}/${thick}/${turn}`, () => new THREE.TorusGeometry(r, thick, 6, 28, turn));
export const turned = (key, points, sides = 20) =>
  once(
    `turned${key}`,
    () =>
      new THREE.LatheGeometry(
        [...points].reverse().map(([x, y]) => new THREE.Vector2(x, y)),
        sides,
      ),
  );
/** The same, but open on one side: from and to are angles, 0 is the front. */
export const shell = (key, points, from, to, sides = 30) =>
  once(
    `shell${key}`,
    () =>
      new THREE.LatheGeometry(
        [...points].reverse().map(([x, y]) => new THREE.Vector2(x, y)),
        sides,
        from,
        to - from,
      ),
  );
export const stone = (r, seed = 0) =>
  once(`stone${r}/${seed}`, () => {
    const shape = new THREE.IcosahedronGeometry(r, 1),
      at = shape.attributes.position;
    for (let i = 0; i < at.count; i += 1) {
      const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)],
        k = 0.82 + 0.3 * Math.abs(Math.sin(x * 5.1 + seed) * Math.cos(z * 4.3 + y * 3.7 + seed));
      at.setXYZ(i, x * k, y * k * 0.78, z * k);
    }
    shape.computeVertexNormals();
    return shape;
  });
export const block = (wide, high, deep) => once(`block${wide}/${high}/${deep}`, () => new THREE.BoxGeometry(wide, high, deep));

const matrix = new THREE.Matrix4(),
  place = new THREE.Vector3(),
  turn = new THREE.Quaternion(),
  angles = new THREE.Euler(),
  scale = new THREE.Vector3();
export class Kit {
  constructor() {
    this.parts = [];
    this.base = new THREE.Matrix4();
  }
  /** Everything added next stands here. */
  from(x = 0, y = 0, z = 0, by = 0, size = 1) {
    this.base.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, by, 0)), new THREE.Vector3(size, size, size));
    return this;
  }
  /** Puts a shape of one colour somewhere. `lit` is how much it shines, `size` a number or three. The colour "own" is the one of whoever it belongs to. */
  add(shape, colour, at = [0, 0, 0], { turned: by = [0, 0, 0], size = 1, lit = 0 } = {}) {
    const copy = shape.index ? shape.toNonIndexed() : shape.clone(),
      count = copy.attributes.position.count,
      c = new THREE.Color(colour === "own" ? "#ffffff" : colour),
      colours = new Float32Array(count * 3);
    copy.applyMatrix4(
      matrix
        .compose(place.set(...at), turn.setFromEuler(angles.set(...by)), typeof size === "number" ? scale.setScalar(size) : scale.set(...size))
        .premultiply(this.base),
    );
    for (let i = 0; i < count; i += 1) c.toArray(colours, i * 3);
    this.parts.push([
      copy.attributes.position.array,
      copy.attributes.normal.array,
      colours,
      new Float32Array(count).fill(lit),
      new Float32Array(count).fill(colour === "own" ? 1 : 0),
    ]);
    return this;
  }
  shape() {
    const shape = new THREE.BufferGeometry(),
      join = (k, size) => {
        const whole = new Float32Array(this.parts.reduce((sum, part) => sum + part[k].length, 0));
        let at = 0;
        for (const part of this.parts) {
          whole.set(part[k], at);
          at += part[k].length;
        }
        return new THREE.BufferAttribute(whole, size);
      };
    shape.setAttribute("position", join(0, 3));
    shape.setAttribute("normal", join(1, 3));
    shape.setAttribute("color", join(2, 3));
    shape.setAttribute("lit", join(3, 1));
    shape.setAttribute("own", join(4, 1));
    return shape;
  }
  mesh(material = SOLID) {
    const mesh = new THREE.Mesh(this.shape(), material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }
}
/** Instances bring their own colour, so their shape is white. */
export const white = (shape) => {
  const copy = shape.index ? shape.toNonIndexed() : shape.clone();
  copy.setAttribute("color", new THREE.BufferAttribute(new Float32Array(copy.attributes.position.count * 3).fill(1), 3));
  copy.setAttribute("own", new THREE.BufferAttribute(new Float32Array(copy.attributes.position.count).fill(1), 1));
  return copy;
};
const point = new THREE.Object3D();
/** Many of one shape: a list of [x, y, z, size, turn, colour]. */
export function many(shape, material, list, casts = true) {
  const mesh = new THREE.InstancedMesh(shape, material, Math.max(1, list.length));
  mesh.count = list.length;
  mesh.castShadow = casts;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  list.forEach(([x, y, z, size, turn, colour], i) => {
    point.position.set(x, y, z);
    point.rotation.set(0, turn, 0);
    if (Array.isArray(size)) point.scale.set(...size);
    else point.scale.setScalar(size);
    point.updateMatrix();
    mesh.setMatrixAt(i, point.matrix);
    mesh.setColorAt(i, new THREE.Color(colour));
  });
  return mesh;
}
export { THREE };
