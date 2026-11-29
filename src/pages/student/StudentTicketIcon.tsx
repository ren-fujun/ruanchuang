import type { LucideIcon } from 'lucide-react'
import {
  BedDouble,
  BookOpen,
  ClipboardCheck,
  FileBadge,
  GraduationCap,
  HandCoins,
  HeartHandshake,
  LibraryBig,
  ShieldCheck,
  Stethoscope,
  Tag,
  Users,
  Utensils,
  Wallet,
  Wifi,
  Wrench,
} from 'lucide-react'

const categories: Record<string, { icon: LucideIcon; tone: string }> = {
  宿舍生活: { icon: BedDouble, tone: 'peach' },
  餐饮服务: { icon: Utensils, tone: 'peach' },
  校园设施: { icon: Wrench, tone: 'sky' },
  教务教学: { icon: BookOpen, tone: 'lavender' },
  考试考务: { icon: ClipboardCheck, tone: 'sky' },
  学籍证明: { icon: FileBadge, tone: 'lavender' },
  毕业就业: { icon: GraduationCap, tone: 'butter' },
  图书馆: { icon: LibraryBig, tone: 'sage' },
  医疗健康: { icon: Stethoscope, tone: 'peach' },
  奖助资助: { icon: HandCoins, tone: 'butter' },
  缴费财务: { icon: Wallet, tone: 'sage' },
  心理支持: { icon: HeartHandshake, tone: 'sage' },
  安全保卫: { icon: ShieldCheck, tone: 'butter' },
  网络服务: { icon: Wifi, tone: 'sky' },
  团学活动: { icon: Users, tone: 'lavender' },
}

export function StudentTicketIcon({ category }: { category: string }) {
  const style = categories[category]
  const Icon = style?.icon ?? Tag
  const tone = style?.tone ?? 'paper'
  return <span className="student-ticket-icon" data-tone={tone} aria-hidden="true"><Icon size={22} strokeWidth={1.7} /></span>
}
