const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const template = fs.readFileSync(path.join(root, "src", "index.html"), "utf8");
const cssFiles = ["base.css", "workspace.css"];
const jsFiles = ["data.js", "solver.js", "app.js"];
const css = cssFiles.map(file =>
  fs.readFileSync(path.join(root, "src", "styles", file), "utf8").trim()
).join("\n\n");
const js = jsFiles.map(file =>
  fs.readFileSync(path.join(root, "src", "scripts", file), "utf8").trim()
).join("\n\n");

if (!template.includes("<!-- STYLES -->") || !template.includes("<!-- SCRIPTS -->")) {
  throw new Error("Build placeholders are missing from src/index.html.");
}

const output = template
  .replace("<!-- STYLES -->", `<style>\n${css}\n  </style>`)
  .replace("<!-- SCRIPTS -->", `<script>\n${js}\n  </script>`);
const destination = path.join(root, "Schedule_Optimizer.html");
fs.writeFileSync(destination, output, "utf8");
console.log(`Built ${path.relative(root, destination)} from ${cssFiles.length} CSS and ${jsFiles.length} JavaScript modules.`);
