import https from 'node:https'
import fs from 'node:fs'

const MAX_REDIRECTS = 5

export function httpsGetJson(url: string, redirects = 0): Promise<any> {
  return new Promise((resolve, reject) => {
    const req = https.get(url, {
      headers: { 'User-Agent': 'EnvSwitch', 'Accept': 'application/vnd.github+json' }
    }, (res) => {
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume()
        if (redirects >= MAX_REDIRECTS) { reject(new Error('重定向次数过多')); return }
        httpsGetJson(res.headers.location, redirects + 1).then(resolve, reject)
        return
      }
      if (res.statusCode && (res.statusCode < 200 || res.statusCode >= 300)) {
        res.resume()
        reject(new Error(`GitHub 请求失败: HTTP ${res.statusCode}`))
        return
      }
      let body = ''
      res.on('data', (c) => { body += c })
      res.on('end', () => {
        try { resolve(JSON.parse(body)) }
        catch (e) { reject(new Error('解析 GitHub 响应失败: ' + (e instanceof Error ? e.message : String(e)))) }
      })
    })
    req.on('error', reject)
  })
}

export function downloadFile(
  url: string,
  destPath: string,
  onProgress: (percent: number) => void,
  redirects = 0
): Promise<string> {
  return new Promise((resolve, reject) => {
    const file = fs.createWriteStream(destPath)
    const req = https.get(url, { headers: { 'User-Agent': 'EnvSwitch' } }, (res) => {
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume()
        file.close(() => {})
        if (redirects >= MAX_REDIRECTS) { reject(new Error('重定向次数过多')); return }
        downloadFile(res.headers.location, destPath, onProgress, redirects + 1).then(resolve, reject)
        return
      }
      if (res.statusCode && (res.statusCode < 200 || res.statusCode >= 300)) {
        res.resume()
        file.close(() => {})
        reject(new Error(`下载失败: HTTP ${res.statusCode}`))
        return
      }
      const total = parseInt(res.headers['content-length'] || '0', 10)
      let received = 0
      res.on('data', (chunk) => {
        received += chunk.length
        if (total > 0) onProgress(Math.round((received / total) * 100))
      })
      res.pipe(file)
      file.on('finish', () => file.close(() => resolve(destPath)))
    })
    req.on('error', (e) => { file.close(() => {}); reject(e) })
    file.on('error', (e) => { file.close(() => {}); reject(e) })
  })
}

export function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error(message)), ms))
  ])
}
