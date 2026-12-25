/** Builds the browser FPS client, and the MCP App as one self-contained HTML file. */
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

process.chdir(fileURLToPath(new URL("..", import.meta.url)));
await rm("dist", { recursive: true, force: true });
await mkdir("dist", { recursive: true });

const shared = {
  bundle: true,
  format: "esm",
  target: "es2022",
  minify: true,
  legalComments: "none",
  logLevel: "warning",
  loader: { ".glb": "binary", ".webp": "binary" },
};

await build({ ...shared, entryPoints: ["client/web.ts"], outfile: "dist/app.js" });

const {
  outputFiles: [script],
} = await build({ ...shared, entryPoints: ["client/mcp-app.ts"], write: false });

const html = await readFile("client/mcp-app.html", "utf8");
await writeFile(
  "dist/mcp-app.html",
  html.replace("/*SCRIPT*/", () => script.text.replace(/<\/script/gi, "<\\/script")),
);

await cp("client/index.html", "dist/index.html");
await cp("client/app.css", "dist/app.css");
