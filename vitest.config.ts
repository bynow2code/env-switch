import { defineConfig } from 'vitest/config'
import { resolve } from 'node:path'

const alias = { '@': resolve(__dirname, 'src/renderer/src') }

export default defineConfig({
  test: {
    projects: [
      {
        resolve: { alias },
        test: {
          name: 'main',
          environment: 'node',
          include: ['tests/main/**/*.test.ts']
        }
      },
      {
        resolve: { alias },
        test: {
          name: 'renderer',
          environment: 'jsdom',
          include: ['tests/renderer/**/*.test.ts'],
          setupFiles: ['tests/renderer/jsdomShims.ts']
        }
      }
    ]
  }
})
