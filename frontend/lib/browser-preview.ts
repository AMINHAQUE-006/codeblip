import type { Loader, Plugin } from "esbuild-wasm";

type Files = Record<string, string>;
let compiler: Promise<typeof import("esbuild-wasm")> | undefined;
async function engine() {
  compiler ??= import("esbuild-wasm/esm/browser.js")
    .then(async (e) => {
      await e.initialize({ wasmURL: "/editor-assets/esbuild.wasm" });
      return e;
    })
    .catch((e) => {
      compiler = undefined;
      throw e;
    });
  return compiler;
}
const libs: Record<string, string> = {
  react: "react",
  "react-dom": "dom",
  "react-dom/client": "client",
  "react/jsx-runtime": "jsx",
};
function resolvePath(base: string, name: string) {
  const url = new URL(name, "https://workspace.invalid/" + base);
  if (url.origin !== "https://workspace.invalid")
    throw new Error("External project resources are unavailable.");
  return decodeURIComponent(url.pathname.slice(1));
}
function virtualFiles(files: Files): Plugin {
  return {
    name: "workspace",
    setup(build) {
      build.onResolve({ filter: /.*/ }, (args) => {
        if (Object.hasOwn(libs, args.path))
          return { path: args.path, namespace: "library" };
        if (args.importer && !/^[./]/.test(args.path))
          throw new Error("Unsupported dependency: " + args.path);
        const base = resolvePath(args.importer, args.path);
        const path = [
          base,
          ...[
            ".js",
            ".jsx",
            ".ts",
            ".tsx",
            ".json",
            "/index.js",
            "/index.jsx",
          ].map((x) => base + x),
        ].find((p) => Object.hasOwn(files, p));
        if (!path) throw new Error("File not found: " + base);
        return { path, namespace: "project" };
      });
      build.onLoad({ filter: /.*/, namespace: "library" }, (args) => ({
        contents: "module.exports=window.CodeBlipReact." + libs[args.path],
      }));
      build.onLoad({ filter: /.*/, namespace: "project" }, (args) => {
        const ext = args.path.split(".").pop() ?? "";
        const loader: Loader =
          (
            {
              js: "jsx",
              jsx: "jsx",
              ts: "ts",
              tsx: "tsx",
              css: "css",
              json: "json",
              svg: "dataurl",
            } as Record<string, Loader>
          )[ext] ?? "text";
        return { contents: files[args.path], loader };
      });
    },
  };
}
const bridge = `(()=>{let lines=0;const send=(level,args)=>{if(++lines>500)return;
 const text=args.map(v=>{try{return typeof v==="string"?v:JSON.stringify(v)??String(v)}catch{return String(v)}}).join(" ").slice(0,4000);
 parent.postMessage({channel:"codeblip-output",level,text},"*")};
 for(const level of ["log","info","warn","error","debug"]){console[level]=(...args)=>send(level,args)}
 addEventListener("error",e=>send("error",[e.message||"Resource failed to load."]));
 addEventListener("unhandledrejection",e=>send("error",[String(e.reason)]));})();`;
function script(text: string) {
  return "<script>" + text.replace(/<\/script/gi, "<\\/script") + "</script>";
}
export async function buildPreview(files: Files, react: boolean) {
  if (!Object.hasOwn(files, "index.html"))
    throw new Error("Create index.html to preview this project.");
  const template = document.createElement("template");
  template.innerHTML = files["index.html"];
  const templateRoot = template.content;
  const scripts: string[] = [];
  const styles: string[] = [];
  for (const tag of templateRoot.querySelectorAll<HTMLLinkElement>(
    'link[rel="stylesheet"]',
  )) {
    const name = resolvePath("index.html", tag.getAttribute("href") ?? "");
    if (!Object.hasOwn(files, name))
      throw new Error("Stylesheet not found: " + name);
    styles.push(files[name]);
    tag.remove();
  }
  for (const tag of templateRoot.querySelectorAll<HTMLScriptElement>(
    "script",
  )) {
    const src = tag.getAttribute("src");
    if (!src && tag.type !== "module") continue;
    const name = src
      ? resolvePath("index.html", src)
      : "__inline" + scripts.length + ".js";
    if (!src) files[name] = tag.textContent ?? "";
    if (!Object.hasOwn(files, name))
      throw new Error("Script not found: " + name);
    if (tag.type === "module" || react) {
      const esbuild = await engine();
      const result = await esbuild.build({
        entryPoints: ["/" + name],
        plugins: [virtualFiles(files)],
        bundle: true,
        format: "iife",
        jsx: "automatic",
        write: false,
        outdir: "/out",
        logLevel: "silent",
      });
      for (const out of result.outputFiles)
        (out.path.endsWith(".css") ? styles : scripts).push(out.text);
    } else scripts.push(files[name]);
    tag.remove();
  }
  let vendor = "";
  if (react) {
    const response = await fetch("/editor-assets/react.js");
    if (!response.ok) throw new Error("React runtime assets are missing.");
    vendor = await response.text();
  }
  const policy =
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'";
  return (
    '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' +
    policy +
    '"><meta name="referrer" content="no-referrer">' +
    script(bridge) +
    (vendor ? script(vendor) : "") +
    styles
      .map((s) => "<style>" + s.replace(/<\/style/gi, "<\\/style") + "</style>")
      .join("") +
    template.innerHTML +
    scripts.map(script).join("")
  );
}
