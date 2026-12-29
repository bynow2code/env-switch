// 从 src/renderer/public 的 SVG 母版生成打包用图标到 build/（参考 easy-ops）
//   build/icon.png        -> electron-builder 默认图标 / Linux extraResources
//   build/icon-mac.png    -> macOS 图标（更克制的 mac 专用源，electron-builder 转 icns）
//   build/icon.ico        -> Windows EXE / NSIS 图标
//   build/icons/<size>.png -> Linux hicolor 图标集（16~512）
//
// 应用图标源用 logo.svg（图形贴边填满画布），不用 favicon.svg（四周留白，只适合浏览器标签页）。

const fs = require('fs')
const path = require('path')
const os = require('os')
const sharp = require('sharp')
const pngToIco = require('png-to-ico').default

const svgDir = path.join(__dirname, 'src', 'renderer', 'public')
const outDir = path.join(__dirname, 'build')
const iconsDir = path.join(outDir, 'icons')
const svgPath = path.join(svgDir, 'logo.svg')
const macSvgPath = path.join(svgDir, 'logo-mac.svg')

async function renderPngBuffer(size, sourceSvgPath = svgPath) {
  return sharp(fs.readFileSync(sourceSvgPath))
    .resize(size, size, { kernel: sharp.kernel.lanczos3 })
    .png({ compressionLevel: 6 })
    .toBuffer()
}

async function main() {
  if (!fs.existsSync(svgPath)) {
    console.error('找不到 SVG:', svgPath)
    process.exit(1)
  }

  fs.mkdirSync(outDir, { recursive: true })
  fs.mkdirSync(iconsDir, { recursive: true })

  fs.writeFileSync(path.join(outDir, 'icon.png'), await renderPngBuffer(1024))

  // 运行时窗口图标（window.ts 读取 out/renderer/logo-win.png）与打包图标保持同步
  fs.writeFileSync(path.join(svgDir, 'logo-win.png'), await renderPngBuffer(256))

  if (!fs.existsSync(macSvgPath)) {
    throw new Error('找不到 macOS 图标源文件: ' + macSvgPath)
  }
  fs.writeFileSync(path.join(outDir, 'icon-mac.png'), await renderPngBuffer(1024, macSvgPath))

  // Linux hicolor 图标集
  for (const size of [16, 24, 32, 48, 64, 128, 256, 512]) {
    fs.writeFileSync(path.join(iconsDir, `${size}x${size}.png`), await renderPngBuffer(size))
  }

  // Windows ICO：多尺寸合成
  const icoSizes = [256, 128, 64, 48, 32, 16]
  const tmpDir = path.join(os.tmpdir(), `envswitch-gen-icons-${Date.now()}`)
  fs.mkdirSync(tmpDir, { recursive: true })
  const tmpPaths = []
  for (const size of icoSizes) {
    const tmpPath = path.join(tmpDir, `logo-${size}.png`)
    fs.writeFileSync(tmpPath, await renderPngBuffer(size))
    tmpPaths.push(tmpPath)
  }
  const icoBuffer = await pngToIco(tmpPaths)
  fs.writeFileSync(path.join(outDir, 'icon.ico'), icoBuffer)
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  } catch (e) {
    console.warn('[WARN] 无法清理系统临时目录，忽略:', tmpDir)
  }

  console.log('已生成 build/icon.png / icon-mac.png / icon.ico / icons/*')
  console.log('完成!')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
