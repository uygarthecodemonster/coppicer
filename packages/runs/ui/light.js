// Everything on the map that glows or flows is drawn by the graphics card
// (WebGL 2). It only draws: what it draws is decided in stage.js and sky.js.
// Without a graphics card the page still works, with the plain wires of the map.
import { eyeOf } from "./camera.js";

const MOST = 12;
/** A browser throws away light that covers nothing, so light covers as much as it is bright. */
const SHINE = `vec4 shine(vec3 light) { vec3 kept = min(light, 1.0); return vec4(kept, max(kept.r, max(kept.g, kept.b))); }`;

const GROUND = {
  vertex: `#version 300 es
    out vec2 clip;
    void main() {
      clip = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
      gl_Position = vec4(clip, 0.0, 1.0);
    }`,
  // A field of dots. Agents at work light up the dots around them, and everything that happens sends a wave through it.
  fragment: `#version 300 es
    precision highp float;
    in vec2 clip;
    uniform mat3 ground;
    uniform int lamps, waves;
    uniform vec4 lamp[${MOST}], wave[${MOST}];
    uniform vec3 lampTint[${MOST}], waveTint[${MOST}];
    out vec4 color;
    ${SHINE}
    void main() {
      color = vec4(0.0);
      vec3 seen = ground * vec3(clip, 1.0);
      if (seen.z <= 0.0) return;
      vec2 at = seen.xy / seen.z;
      float soft = length(vec2(length(dFdx(at)), length(dFdy(at)))) * 0.62;
      vec2 cell = round(at / 28.0) * 28.0;
      if (distance(at, cell) > 13.0) return;
      vec3 tint = vec3(0.13, 0.165, 0.18);
      vec2 push = vec2(0.0);
      float size = 1.15;
      for (int i = 0; i < lamps; i++) {
        vec2 away = cell - lamp[i].xy;
        float close = exp(-dot(away, away) / (lamp[i].z * lamp[i].z)) * lamp[i].w;
        tint += lampTint[i] * close * 0.55;
        size += close * 0.85;
      }
      for (int i = 0; i < waves; i++) {
        vec2 away = cell - wave[i].xy;
        float far = length(away);
        float front = (far - wave[i].z * 620.0) / 58.0;
        float crest = exp(-front * front) * wave[i].w * exp(-wave[i].z * 1.7);
        push += away / max(far, 1.0) * crest * 8.0;
        tint += waveTint[i] * crest * 1.5;
        size += crest * 2.0;
      }
      size = max(size, soft * 0.55);
      float dotted = 1.0 - smoothstep(size - soft, size + soft, distance(at, cell + push));
      color = shine(tint * dotted * clamp(1.7 - soft * 0.22, 0.0, 1.0));
    }`,
};

const WIRE = {
  vertex: `#version 300 es
    layout(location = 0) in vec4 spot;
    layout(location = 1) in vec3 way;
    uniform mat4 view;
    uniform vec4 eye;
    uniform float total, wide;
    uniform vec2 rise;
    out vec2 at;
    // The same as riseAt in camera.js.
    float lift(float part) {
      float low = min(rise.x, rise.y);
      return low + (rise.x - low) * (1.0 - smoothstep(0.0, 0.3, part)) + (rise.y - low) * smoothstep(0.7, 1.0, part);
    }
    void main() {
      float part = spot.w / total;
      vec3 here = vec3(spot.xy, lift(part));
      // The band turns its flat side to the eye, also where the wire climbs. Otherwise it folds there, and flickers.
      vec3 along = vec3(way.xy, (lift(part + 0.01) - lift(part - 0.01)) / (0.02 * total));
      vec3 across = cross(along, eye.xyz - here * eye.w);
      float off = spot.z * wide * way.z;
      gl_Position = view * vec4(here + across / max(length(across), 1e-6) * off, 1.0);
      at = vec2(spot.w, off);
    }`,
  // A thin line, filled with light up to "grown", and comets that fly along it while its data is in use.
  fragment: `#version 300 es
    precision highp float;
    in vec2 at;
    uniform vec3 base, tint;
    uniform float total, wide, core, grown, lit, flow, gap, time, dash;
    out vec4 color;
    ${SHINE}
    void main() {
      float off = abs(at.y);
      float soft = fwidth(at.y);
      float line = 1.0 - smoothstep(core - soft * 0.5, core + soft * 0.5, off);
      float glow = exp(-off * off / (wide * wide * 0.12));
      float reach = 1.0 - smoothstep(grown - 14.0, grown, at.x);
      float cut = dash > 0.0 ? smoothstep(0.42, 0.5, abs(fract(at.x / dash) - 0.5) * 2.0) : 1.0;
      vec3 sum = base * line * cut;
      sum += tint * reach * lit * (line + glow * 0.22);
      float tip = exp(-abs(at.x - grown) / 16.0) * (1.0 - step(total, grown)) * step(0.5, grown);
      sum += tint * tip * (line + glow) * 1.1;
      if (flow > 0.0) {
        float part = fract((at.x - time * 150.0) / gap);
        float comet = pow(part, 6.0) * (1.0 - smoothstep(0.9, 1.0, part));
        sum += (tint * glow * 0.75 + mix(tint, vec3(1.0), 0.65) * line) * comet * flow * reach;
      }
      color = shine(sum);
    }`,
};

const BOX = {
  vertex: `#version 300 es
    uniform mat4 view;
    uniform vec4 box;
    uniform float rise, reach;
    out vec2 at;
    void main() {
      vec2 corner = vec2(gl_VertexID % 2 == 0 ? -1.0 : 1.0, gl_VertexID < 2 ? -1.0 : 1.0);
      at = corner * (box.zw * 0.5 + reach);
      gl_Position = view * vec4(box.xy + box.zw * 0.5 + at, rise, 1.0);
    }`,
  // The light or the shadow of a card, with a spark that runs around the edge of an agent at work.
  fragment: `#version 300 es
    precision highp float;
    in vec2 at;
    uniform vec4 box;
    uniform vec3 tint;
    uniform float reach, power, round, spark, shade, edge, time;
    out vec4 color;
    ${SHINE}
    void main() {
      vec2 off = abs(at) - box.zw * 0.5 + round;
      float far = length(max(off, 0.0)) + min(max(off.x, off.y), 0.0) - round;
      float fall = exp(-max(far, 0.0) / reach * 3.6) * (1.0 - smoothstep(reach * 0.7, reach, far));
      // A light around something never falls on its words.
      if (edge > 0.0) fall *= smoothstep(-1.0, 0.5, far);
      if (shade > 0.0) {
        color = vec4(0.0, 0.0, 0.0, fall * shade);
        return;
      }
      float soft = fwidth(far);
      float ring = 1.0 - smoothstep(0.9, 1.3 + soft, abs(far - 0.6));
      float part = fract(atan(at.y / box.w, at.x / box.z) / 6.28318 - time * 0.24);
      float run = mix(1.0, pow(part, 5.0) * 2.4 * (1.0 - smoothstep(0.975, 1.0, part)) + 0.16, spark);
      color = shine((tint * fall * mix(0.5, 0.2 + run * 0.5, spark) + mix(tint, vec3(1.0), 0.35 * spark) * ring * run * edge) * power);
    }`,
};

function program(gl, { vertex, fragment }) {
  const made = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(shader));
    gl.attachShader(made, shader);
  }
  gl.linkProgram(made);
  const places = new Map();
  return { made, at: (name) => places.get(name) ?? places.set(name, gl.getUniformLocation(made, name)).get(name) };
}

/** The widest that light may be on both sides of a wire. */
const WIDEST = 15;

/**
 * A band along a path, a step of `fine` apart: where each point is, on which
 * side, how far along, which way the path goes there, and how much of its width
 * the band has. In a tight corner it's narrower, or it would fold over itself.
 */
export function ribbon(path, fine) {
  const total = path.getTotalLength();
  const pieces = Math.max(1, Math.ceil(total / fine));
  const points = Array.from({ length: pieces + 1 }, (_, index) => path.getPointAtLength((total * index) / pieces));
  const at = (index) => points[Math.min(pieces, Math.max(0, index))];
  const heading = (index) => Math.atan2(at(index + 1).y - at(index).y, at(index + 1).x - at(index).x);
  const room = points.map((_, index) => {
    if (index === 0 || index === pieces) return 1;
    const bend = Math.abs(Math.atan2(Math.sin(heading(index) - heading(index - 1)), Math.cos(heading(index) - heading(index - 1))));
    return Math.min(1, total / pieces / Math.max(0.001, bend) / (WIDEST * 1.2));
  });
  const values = points.flatMap(({ x, y }, index) => {
    const [before, after] = [at(index - 1), at(index + 1)];
    const length = Math.hypot(after.x - before.x, after.y - before.y) || 1;
    const wide = Math.max(0.25, Math.min(...[-2, -1, 0, 1, 2].map((by) => (room[index + by] ?? 1) + Math.abs(by) * 0.12)));
    const way = [(after.x - before.x) / length, (after.y - before.y) / length, wide];
    const along = (total * index) / pieces;
    return [x, y, -1, along, ...way, x, y, 1, along, ...way];
  });
  return { total, values: new Float32Array(values), count: values.length / 7 };
}

/** Null where there is no WebGL 2. */
export function makeLight(canvas) {
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: false, premultipliedAlpha: true, powerPreference: "low-power" });
  if (!gl) return null;
  if ("drawingBufferColorSpace" in gl) gl.drawingBufferColorSpace = "display-p3";
  let parts;
  let strips;
  const prepare = () => {
    parts = { ground: program(gl, GROUND), wire: program(gl, WIRE), box: program(gl, BOX), empty: gl.createVertexArray() };
    strips = new Map();
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  };
  prepare();
  // The system takes the graphics card away now and then, for example after sleep.
  canvas.addEventListener("webglcontextlost", (event) => event.preventDefault());
  canvas.addEventListener("webglcontextrestored", prepare);

  function strip(path, fine) {
    const key = path.getAttribute("d");
    const known = strips.get(key);
    if (known) return known;
    if (strips.size > 400) {
      for (const { buffer, shape } of strips.values()) {
        gl.deleteBuffer(buffer);
        gl.deleteVertexArray(shape);
      }
      strips.clear();
    }
    const { total, values, count } = ribbon(path, fine);
    const shape = gl.createVertexArray();
    const buffer = gl.createBuffer();
    gl.bindVertexArray(shape);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, values, gl.STATIC_DRAW);
    for (const [place, size, offset] of [[0, 4, 0], [1, 3, 16]]) {
      gl.enableVertexAttribArray(place);
      gl.vertexAttribPointer(place, size, gl.FLOAT, false, 28, offset);
    }
    const made = { total, count, shape, buffer };
    strips.set(key, made);
    return made;
  }

  const set = {
    number: (part, values) => Object.entries(values).forEach(([name, value]) => gl.uniform1f(part.at(name), value)),
    tint: (part, name, value) => gl.uniform3fv(part.at(name), value),
  };

  return {
    lengthOf: (path, fine = 7) => strip(path, fine).total,

    /** `ground` is drawn first, then each group with its own way to the screen. */
    draw({ time, ground, groups }) {
      if (gl.isContextLost()) return;
      const sharp = Math.min(2, window.devicePixelRatio || 1);
      const [width, height] = [Math.round(canvas.clientWidth * sharp), Math.round(canvas.clientHeight * sharp)];
      if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
      gl.viewport(0, 0, width, height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);

      if (ground) {
        const part = parts.ground;
        gl.useProgram(part.made);
        gl.bindVertexArray(parts.empty);
        gl.uniformMatrix3fv(part.at("ground"), false, ground.matrix);
        for (const [one, many] of [["lamp", ground.lamps.slice(0, MOST)], ["wave", ground.waves.slice(-MOST)]]) {
          gl.uniform1i(part.at(`${one}s`), many.length);
          if (many.length === 0) continue;
          gl.uniform4fv(part.at(one), many.flatMap(({ at }) => at));
          gl.uniform3fv(part.at(`${one}Tint`), many.flatMap(({ tint }) => tint));
        }
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }

      for (const { view, boxes, wires, fine } of groups) {
        const box = (list) => {
          if (list.length === 0) return;
          gl.useProgram(parts.box.made);
          gl.bindVertexArray(parts.empty);
          gl.uniformMatrix4fv(parts.box.at("view"), false, view);
          for (const { at, rise = 0, reach, tint = [0, 0, 0], power = 1, round = 14, spark = 0, shade = 0, over = false } of list) {
            gl.uniform4fv(parts.box.at("box"), at);
            set.tint(parts.box, "tint", tint);
            set.number(parts.box, { rise, reach, power, round, spark, shade, edge: over ? 1 : 0, time });
            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
          }
        };
        box(boxes.filter((item) => !item.over));
        gl.useProgram(parts.wire.made);
        gl.uniformMatrix4fv(parts.wire.at("view"), false, view);
        gl.uniform4fv(parts.wire.at("eye"), eyeOf(view));
        for (const { path, rise = [0, 0], base, tint, ...numbers } of wires) {
          const { total, count, shape } = strip(path, fine);
          gl.bindVertexArray(shape);
          gl.uniform2fv(parts.wire.at("rise"), rise);
          set.tint(parts.wire, "base", base);
          set.tint(parts.wire, "tint", tint);
          set.number(parts.wire, { total, time, ...numbers });
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, count);
        }
        box(boxes.filter((item) => item.over));
      }
    },
  };
}
