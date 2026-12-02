import {load} from "./compiler.wasm-runtime.js";

async function bytes(name) {
  const response = await fetch(name);
  if (!response.ok) throw new Error("Could not load the Java compiler files.");
  return new Int8Array(await response.arrayBuffer());
}

async function initialize() {
  const [runtime, sdk, classlib] = await Promise.all([
    bytes("./compiler.wasm").then(binary => load(binary)),
    bytes("./compile-classlib-teavm.bin"),
    bytes("./runtime-classlib-teavm.bin"),
  ]);
  const compiler = runtime.exports.createCompiler();
  compiler.setSdk(sdk);
  compiler.setTeaVMClasslib(classlib);
  return compiler;
}

let compilerPromise;

self.addEventListener("message", async ({data}) => {
  const {files, main} = data;
  const maxOutput = 12000;
  let output = "";
  const append = line => { output = (output + line).slice(0, maxOutput); };
  let subscription;
  try {
    const compiler = await (compilerPromise ??= initialize().catch(error => {
      compilerPromise = undefined;
      throw error;
    }));
    compiler.clearSourceFiles();
    compiler.clearOutputFiles();
    for (const {path, content} of files) compiler.addSourceFile(path, content);
    subscription = compiler.onDiagnostic(({fileName, lineNumber, severity, message}) => {
      const location = fileName ? fileName + ":" + lineNumber + ": " : "";
      append(location + severity + ": " + message + "\n");
    });
    self.postMessage({phase: "Compiling Java…"});
    if (!await compiler.compile() || !await compiler.generateWebAssembly({
      outputName: "practice", mainClass: main, asyncEnabled: false,
    })) {
      self.postMessage({output: output || "The code could not be compiled."});
      return;
    }

    self.postMessage({phase: "Running tests…"});
    const program = await load(compiler.getWebAssemblyOutputFile("practice.wasm"), {
      noAutoImports: true,
      installImports(imports) {
        const putCharacter = code => {
          if (output.length < maxOutput) output += String.fromCharCode(code);
        };
        imports.teavmConsole.putcharStdout = putCharacter;
        imports.teavmConsole.putcharStderr = putCharacter;
      },
    });
    await program.exports.main([]);
    self.postMessage({output: output || "The program finished without output."});
  } catch (error) {
    self.postMessage({output: output + "Java could not finish: " + error.message});
  } finally {
    subscription?.destroy();
  }
});
