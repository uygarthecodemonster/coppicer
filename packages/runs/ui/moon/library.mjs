// Makes three.module.min.js: only what the ship uses of three.js (https://threejs.org, MIT licence), without the
// shaders of materials that nothing here has. Run it again after using a new part:
// node library.mjs <folder of three> <folder of esbuild>
import { readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url)),
  [three, builder] = process.argv.slice(2).map((path) => resolve(path)),
  { build } = await import(pathToFileURL(join(builder, "lib", "main.js")));
const used = new Set(
  readdirSync(here)
    .filter((name) => name.endsWith(".js") && !name.includes(".min."))
    .flatMap((name) => [...readFileSync(join(here, name), "utf8").matchAll(/THREE\.([A-Z]\w+)/g)].map(([, part]) => part)),
);
const unused =
  /^(mesh(matcap|normal|phong|physical|standard|toon)|linedashed|sprite|cube|equirect|backgroundCube|background|lights_(physical|phong|toon)\w*|clearcoat\w*|iridescence\w*|transmission\w*|gradientmap\w*|envmap_physical\w*|cube_uv\w*|lightprobes?\w*|bumpmap\w*|displacementmap\w*|normalmap\w*|normal_pars_maps|roughness\w*|metalness\w*|logdepthbuf\w*|skinning\w*|skin\w*|morph\w*)\.glsl\.js$/;
const { metafile } = await build({
  stdin: { contents: `export { ${[...used].sort().join(", ")} } from ${JSON.stringify(join(three, "src", "Three.js"))};`, resolveDir: here },
  bundle: true,
  format: "esm",
  minify: true,
  metafile: true,
  outfile: join(here, "three.module.min.js"),
  banner: { js: "/*! three.js, https://threejs.org, MIT licence. Made by library.mjs. */" },
  plugins: [
    {
      name: "without",
      setup(run) {
        run.onLoad({ filter: /\.glsl\.js$/ }, ({ path }) => {
          if (!unused.test(basename(path))) return null;
          const names = [...readFileSync(path, "utf8").matchAll(/export (?:const (\w+)|(default))/g)];
          return { contents: names.map(([, name]) => (name ? `export const ${name} = "";` : 'export default "";')).join("\n") };
        });
      },
    },
  ],
});
console.log(Math.round(Object.values(metafile.outputs)[0].bytes / 1024), "KB with", used.size, "parts");
