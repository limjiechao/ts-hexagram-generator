import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: [
    './src/readout.ts',
    './src/build-readout.ts',
    './src/ledger.ts',
    './src/moving-line-marks.ts',
    './src/typst-export.ts',
  ],
  platform: 'node',
})
