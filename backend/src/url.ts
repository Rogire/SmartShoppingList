import { isIP } from 'node:net'

function isPrivateIPv4(ip: string): boolean {
  const parts = ip.split('.').map((part) => Number(part))
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part))) {
    return false
  }

  const [a, b] = parts
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  )
}

function ipv4ToUint16(ipv4: string): [number, number] | null {
  const parts = ipv4.split('.').map((part) => Number(part))
  if (
    parts.length !== 4 ||
    parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)
  ) {
    return null
  }

  return [
    (parts[0] << 8) | parts[1],
    (parts[2] << 8) | parts[3],
  ]
}

function expandIPv6(ip: string): number[] | null {
  const parts = ip.split('::')
  if (parts.length > 2) {
    return null
  }

  const parsePart = (part: string): number[] | null => {
    if (part === '') {
      return []
    }

    const groups = part.split(':')
    const values: number[] = []

    for (const group of groups) {
      if (group.includes('.')) {
        const ipv4 = ipv4ToUint16(group)
        if (!ipv4) {
          return null
        }
        values.push(ipv4[0], ipv4[1])
        continue
      }

      if (!/^[0-9a-fA-F]{1,4}$/.test(group)) {
        return null
      }
      values.push(Number.parseInt(group, 16))
    }

    return values
  }

  const head = parts[0] === '' ? [] : parsePart(parts[0])
  if (!head) {
    return null
  }

  if (parts.length === 1) {
    return head.length === 8 ? head : null
  }

  const tail = parsePart(parts[1] ?? '')
  if (!tail) {
    return null
  }

  const missingGroups = 8 - head.length - tail.length
  if (missingGroups < 0) {
    return null
  }

  return [...head, ...Array<number>(missingGroups).fill(0), ...tail]
}

function isPrivateIPv6(ip: string): boolean {
  if (ip === '::1' || ip === '::') {
    return true
  }

  const groups = expandIPv6(ip)
  if (!groups) {
    return false
  }

  // IPv4-mapped addresses (::ffff:a.b.c.d) and IPv4-compatible
  // addresses (::a.b.c.d) carry a private IPv4 address in their tail.
  if (
    groups.slice(0, 4).every((group) => group === 0) &&
    groups[4] === 0xffff &&
    groups[5] === 0
  ) {
    return isPrivateIPv4(`${groups[6] >> 8}.${groups[6] & 0xff}.${groups[7] >> 8}.${groups[7] & 0xff}`)
  }

  if (groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff) {
    return isPrivateIPv4(`${groups[6] >> 8}.${groups[6] & 0xff}.${groups[7] >> 8}.${groups[7] & 0xff}`)
  }

  if (groups.slice(0, 6).every((group) => group === 0)) {
    return isPrivateIPv4(`${groups[6] >> 8}.${groups[6] & 0xff}.${groups[7] >> 8}.${groups[7] & 0xff}`)
  }

  const firstHex = ip.split(':')[0] ?? '0'
  const first = Number.parseInt(firstHex, 16)

  if (Number.isFinite(first)) {
    if (first >= 0xfc00 && first <= 0xfdff) {
      return true
    }

    if ((first & 0xffc0) === 0xfe80) {
      return true
    }

    if ((first & 0xff00) === 0xff00) {
      return true
    }
  }

  return ip.startsWith('2001:db8:')
}

function isPrivateIp(ip: string): boolean {
  if (isIP(ip) === 4) {
    return isPrivateIPv4(ip)
  }

  if (isIP(ip) === 6) {
    return isPrivateIPv6(ip)
  }

  return false
}

function isPrivateHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '')

  return (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.home.arpa') ||
    host === 'metadata.google.internal'
  )
}

export function safeHttpUrl(value: unknown): URL | null {
  if (typeof value !== 'string') {
    return null
  }

  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    return null
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return null
  }

  if (url.username || url.password) {
    return null
  }

  if (url.port && !['80', '443'].includes(url.port)) {
    return null
  }

  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, '')

  if (isPrivateHostname(hostname) || isPrivateIp(hostname)) {
    return null
  }

  return url
}