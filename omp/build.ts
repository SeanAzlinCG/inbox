if (Bun.version !== '1.4.4') throw new Error(`Use Bun 1.4.4 to build the omp extension, not ${Bun.version}.`)

// Bun writes source path comments relative to the working directory.
process.chdir(import.meta.dir)
const result = await Bun.build({
  entrypoints: ['./src/host.ts'],
  target: 'bun',
  format: 'esm',
  banner: `// Built by omp/build.ts with Bun ${Bun.version}. Do not edit.`,
})
if (!result.success) throw new AggregateError(result.logs, 'Could not build the omp extension')
const output = 'dist/host.js'
const bundle = result.outputs[0]!
if (process.argv.includes('--check')) {
  const current = Bun.file(output)
  if (!(await current.exists()) || (await current.text()) !== (await bundle.text())) {
    throw new Error('Missing or outdated omp/dist/host.js. Run bun omp/build.ts from the repository root.')
  }
} else {
  await Bun.write(output, bundle)
}
