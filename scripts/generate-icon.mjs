import fs from 'fs'
import path from 'path'
import zlib from 'zlib'

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i]
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1))
    }
  }
  return (c ^ 0xffffffff) >>> 0
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length, 0)
  const typeBuf = Buffer.from(type, 'ascii')
  const crcBuf = Buffer.alloc(4)
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0)
  return Buffer.concat([len, typeBuf, data, crcBuf])
}

function encodePng(width, height, rgba) {
  const stride = width * 4
  const raw = Buffer.alloc((stride + 1) * height)
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride)
  }

  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // RGBA
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  const compressed = zlib.deflateSync(raw, { level: 9 })
  return Buffer.concat([signature, pngChunk('IHDR', ihdr), pngChunk('IDAT', compressed), pngChunk('IEND', Buffer.alloc(0))])
}

function renderIconRgba(size) {
  const buf = Buffer.alloc(size * size * 4)
  const radius = size * 0.2

  function setPx(x, y, r, g, b, a = 255) {
    const idx = (y * size + x) * 4
    buf[idx] = r
    buf[idx + 1] = g
    buf[idx + 2] = b
    buf[idx + 3] = a
  }

  function inRoundedRect(x, y, margin, rad) {
    const x0 = margin
    const y0 = margin
    const x1 = size - 1 - margin
    const y1 = size - 1 - margin
    if (x < x0 || x > x1 || y < y0 || y > y1) return false
    const cx = x < x0 + rad ? x0 + rad : x > x1 - rad ? x1 - rad : x
    const cy = y < y0 + rad ? y0 + rad : y > y1 - rad ? y1 - rad : y
    const dx = x - cx
    const dy = y - cy
    return dx * dx + dy * dy <= rad * rad
  }

  const pad = Math.max(1, Math.round(size * 0.04))
  const innerPad = Math.max(2, Math.round(size * 0.16))

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!inRoundedRect(x, y, pad, radius)) {
        setPx(x, y, 0, 0, 0, 0)
        continue
      }

      // 深炭黑外框背景
      const border = !inRoundedRect(x, y, pad + Math.max(1, Math.round(size * 0.03)), radius * 0.85)
      if (border) {
        setPx(x, y, 39, 39, 42, 255)
        continue
      }

      // 內部像素草方塊圖騰（8x8 網格）
      if (x >= innerPad && x < size - innerPad && y >= innerPad && y < size - innerPad) {
        const gx = Math.floor(((x - innerPad) / (size - innerPad * 2)) * 8)
        const gy = Math.floor(((y - innerPad) / (size - innerPad * 2)) * 8)

        const isGrassTop = gy <= 2 || (gy === 3 && (gx === 1 || gx === 3 || gx === 4 || gx === 6))
        if (isGrassTop) {
          const shade = (gx + gy) % 3 === 0 ? 18 : 0
          setPx(x, y, 34 - shade / 2, 197 - shade, 94 - shade / 2, 255)
        } else {
          // 泥土塊像素紋理
          const speck = (gx * 7 + gy * 13) % 5 === 0
          const dark = (gx + gy) % 2 === 0
          if (speck) {
            setPx(x, y, 161, 98, 7, 255)
          } else if (dark) {
            setPx(x, y, 113, 63, 18, 255)
          } else {
            setPx(x, y, 133, 77, 14, 255)
          }
        }
      } else {
        // 深色底座
        setPx(x, y, 24, 24, 27, 255)
      }
    }
  }
  return buf
}

function buildIco(pngBuffers) {
  const count = pngBuffers.length
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0) // reserved
  header.writeUInt16LE(1, 2) // type = ICO
  header.writeUInt16LE(count, 4)

  const dirEntries = []
  let offset = 6 + count * 16

  for (const { size, data } of pngBuffers) {
    const entry = Buffer.alloc(16)
    entry[0] = size >= 256 ? 0 : size
    entry[1] = size >= 256 ? 0 : size
    entry[2] = 0
    entry[3] = 0
    entry.writeUInt16LE(1, 4)
    entry.writeUInt16LE(32, 6)
    entry.writeUInt32LE(data.length, 8)
    entry.writeUInt32LE(offset, 12)
    dirEntries.push(entry)
    offset += data.length
  }

  return Buffer.concat([header, ...dirEntries, ...pngBuffers.map((p) => p.data)])
}

const buildDir = path.resolve('build')
fs.mkdirSync(buildDir, { recursive: true })

const sizes = [16, 32, 48, 64, 128, 256]
const pngs = sizes.map((size) => ({
  size,
  data: encodePng(size, size, renderIconRgba(size))
}))

fs.writeFileSync(path.join(buildDir, 'icon.png'), pngs[pngs.length - 1].data)
fs.writeFileSync(path.join(buildDir, 'icon.ico'), buildIco(pngs))
console.log('Generated build/icon.png and build/icon.ico successfully.')
