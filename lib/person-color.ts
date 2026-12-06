// Person colour name → Tailwind dot class. Shared everywhere a person swatch renders.
export const COLOR_BG_MAP: Record<string, string> = {
  purple: 'bg-purple-500', blue: 'bg-blue-500', green: 'bg-green-500',
  yellow: 'bg-yellow-500', red: 'bg-red-500', pink: 'bg-pink-500',
  orange: 'bg-orange-500', teal: 'bg-teal-500',
}

export function personColorClass(color: string | null | undefined) {
  return (color && COLOR_BG_MAP[color]) || 'bg-slate-400'
}

export function initial(name: string | null | undefined) {
  return (name?.trim()?.[0] ?? '?').toUpperCase()
}
