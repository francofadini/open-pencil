// Entry of `bridge/openpencil-headless.mjs` (see ./headless.ts). Answers go to stdout, one per
// line, so whatever else the libraries log goes to stderr.
import { serveCoworkHeadless } from '#cli/cowork/headless'

console.log = console.error
console.info = console.error
await serveCoworkHeadless()
