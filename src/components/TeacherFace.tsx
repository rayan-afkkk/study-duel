import { useMemo } from 'react'
import { TeacherAvatar } from './TeacherAvatar'
import { mascotSvg, type Teacher } from '@/lib/teachers'
import { cn } from '@/lib/utils'

/** A teacher's face: Ms. Noor keeps her animated avatar, the hero teachers use their cartoon mascot. */
export function TeacherFace({ teacher, size = 40, speaking = false, className }: { teacher: Teacher; size?: number; speaking?: boolean; className?: string }) {
  const svg = useMemo(() => mascotSvg(teacher, size), [teacher, size])
  if (teacher.id === 'noor') return <TeacherAvatar speaking={speaking} size={size} className={className} />
  return (
    <span
      className={cn('block overflow-hidden rounded-full transition-transform', speaking && 'animate-pulse', className)}
      style={{ width: size, height: size, background: teacher.bg }}
      // static SVG built from our own teacher list (no user data)
      dangerouslySetInnerHTML={{ __html: svg }}
      aria-hidden
    />
  )
}
