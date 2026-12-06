'use client'

import { useMemo, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { Input } from '@/components/ui/input'

export const MAX_TAGS = 12

/**
 * Chip editor for fandom tags. Enter / comma adds, Backspace on an empty field removes
 * the last chip. Suggestions = tags already used in the event (minus the chosen ones),
 * filtered by what's typed. De-duplicated case-insensitively, capped at MAX_TAGS.
 */
export function TagInput({ value, onChange, suggestions, tone = 'sky' }: {
  value: string[]
  onChange: (tags: string[]) => void
  suggestions: string[]
  tone?: 'sky' | 'conv'
}) {
  const { t } = useT()
  const [draft, setDraft] = useState('')
  const full = value.length >= MAX_TAGS
  const chosen = useMemo(() => new Set(value.map((v) => v.toLowerCase())), [value])
  const q = draft.trim().toLowerCase()
  const shown = suggestions.filter((s) => !chosen.has(s.toLowerCase()) && (!q || s.toLowerCase().includes(q))).slice(0, 12)

  function add(raw: string) {
    const tag = raw.trim().replace(/\s+/g, ' ').slice(0, 40)
    setDraft('')
    if (!tag || full || chosen.has(tag.toLowerCase())) return
    onChange([...value, tag])
  }

  const chip = tone === 'conv' ? 'border-conv/40 bg-conv/12 text-conv' : 'border-sky/40 bg-sky/12 text-sky'

  return (
    <div>
      <div className="flex flex-wrap items-center gap-1.5">
        {value.map((tag) => (
          <span key={tag} className={cn('inline-flex min-h-8 items-center gap-1 rounded-full border pl-2.5 pr-1 text-xs font-medium max-sm:min-h-9', chip)}>
            {tag}
            <button
              type="button"
              onClick={() => onChange(value.filter((v) => v !== tag))}
              className="flex size-6 items-center justify-center rounded-full hover:bg-foreground/10"
              aria-label={t('intel.removeTag', { tag })}
            >
              <X className="size-3" />
            </button>
          </span>
        ))}
        {!full && (
          <Input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(draft) }
              else if (e.key === 'Backspace' && !draft && value.length) onChange(value.slice(0, -1))
            }}
            onBlur={() => { if (draft.trim()) add(draft) }}
            placeholder={t('intel.tagsPlaceholder')}
            aria-label={t('intel.tags')}
            className="h-8 w-36 flex-1 text-xs max-sm:h-9"
          />
        )}
      </div>
      {shown.length > 0 && !full && (
        <div className="mt-2">
          <p className="mb-1 text-[11px] text-faint">{t('intel.suggestions')}</p>
          <div className="flex flex-wrap gap-1">
            {shown.map((s) => (
              <button
                key={s}
                type="button"
                // mousedown so the input's blur doesn't commit the half-typed draft first
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => add(s)}
                className="inline-flex min-h-7 items-center gap-0.5 rounded-full border border-dashed border-border px-2 text-[11px] text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground max-sm:min-h-8"
              >
                <Plus className="size-3" />{s}
              </button>
            ))}
          </div>
        </div>
      )}
      <p className="mt-1.5 text-[11px] text-faint">{t('intel.tagsHint', { n: MAX_TAGS })}</p>
    </div>
  )
}
