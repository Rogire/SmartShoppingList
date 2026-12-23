import { useState } from 'react'
import type { ProductImageProps } from '../types/props'

function getInitials(value: string): string {
  return value
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')
}

export default function ProductImage({
  src,
  alt,
  title,
  className,
}: ProductImageProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const failed = failedSrc === src

  if (!src || failed) {
    return (
      <span
        className={`product-image product-image--fallback ${className ?? ''}`}
        aria-hidden="true"
      >
        {getInitials(alt)}
      </span>
    )
  }

  return (
    <img
      className={`product-image ${className ?? ''}`}
      src={src}
      alt={alt}
      title={title}
      loading="lazy"
      onError={() => setFailedSrc(src)}
    />
  )
}