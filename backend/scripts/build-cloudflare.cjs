const { cpSync, readFileSync } = require('node:fs');
const { join } = require('node:path');
const { buildSync } = require('esbuild');
const { ModuleKind, ScriptTarget, transpileModule } = require('typescript');

const root = join(__dirname, '..');
const source = readFileSync(join(root, 'src/cloudflareEntry.ts'), 'utf8');
// Keep the Node implementations selected by Express and Mongoose package resolution.
// A browser-platform bundle replaces required modules inside Express's body parser.
const entry = transpileModule(source, {
  compilerOptions: { module: ModuleKind.ESNext, target: ScriptTarget.ES2022 },
}).outputText;

buildSync({
  absWorkingDir: root,
  stdin: { contents: entry, resolveDir: join(root, 'dist'), sourcefile: 'cloudflareEntry.ts' },
  outfile: 'dist/cloudflare/cloudflareEntry.mjs',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'es2022',
  external: [
    'cloudflare:*',
    // Optional MongoDB integrations absent from this deployment.
    '@mongodb-js/zstd', '@aws-sdk/credential-providers', 'mongodb-client-encryption',
    'gcp-metadata', 'kerberos', 'snappy', 'socks',
  ],
  // CommonJS dependencies can load native modules in workerd. Absent optional
  // npm integrations retain the MODULE_NOT_FOUND behavior the driver expects.
  banner: { js: `var require = (specifier) => {
    const builtin = process.getBuiltinModule(specifier);
    if (builtin !== undefined) return builtin;
    throw Object.assign(new Error("Cannot find module: " + specifier), { code: "MODULE_NOT_FOUND" });
  };` },
});

// Only the ESM entry and curated knowledge files belong in the Worker upload.
cpSync(join(root, 'dist/ai/knowledge'), join(root, 'dist/cloudflare/ai/knowledge'), { recursive: true });
