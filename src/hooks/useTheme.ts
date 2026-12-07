import { useState, useEffect } from 'react'

export type ThemeMode = 'dark' | 'light' | 'system'
export type AccentColor = 'indigo' | 'violet' | 'cyan' | 'emerald' | 'rose' | 'amber' | 'blue'

export interface AccentConfig {
  id: AccentColor
  label: string
  color: string
  primary: string
  hover: string
  subtle: string
  text: string
  border: string
}

export const ACCENT_PALETTES: Record<AccentColor, AccentConfig> = {
  indigo: {
    id: 'indigo',
    label: '极光紫蓝 (Indigo)',
    color: '#6366f1',
    primary: '#6366f1',
    hover: '#4f46e5',
    subtle: 'rgba(99, 102, 241, 0.15)',
    text: '#818cf8',
    border: 'rgba(99, 102, 241, 0.35)',
  },
  violet: {
    id: 'violet',
    label: '霓虹魅紫 (Violet)',
    color: '#8b5cf6',
    primary: '#8b5cf6',
    hover: '#7c3aed',
    subtle: 'rgba(139, 92, 246, 0.15)',
    text: '#a78bfa',
    border: 'rgba(139, 92, 246, 0.35)',
  },
  cyan: {
    id: 'cyan',
    label: '赛博青碧 (Cyan)',
    color: '#06b6d4',
    primary: '#06b6d4',
    hover: '#0891b2',
    subtle: 'rgba(6, 182, 212, 0.15)',
    text: '#22d3ee',
    border: 'rgba(6, 182, 212, 0.35)',
  },
  emerald: {
    id: 'emerald',
    label: '翡翠雅绿 (Emerald)',
    color: '#10b981',
    primary: '#10b981',
    hover: '#059669',
    subtle: 'rgba(16, 185, 129, 0.15)',
    text: '#34d399',
    border: 'rgba(16, 185, 129, 0.35)',
  },
  rose: {
    id: 'rose',
    label: '日落玫瑰 (Rose)',
    color: '#f43f5e',
    primary: '#f43f5e',
    hover: '#e11d48',
    subtle: 'rgba(244, 63, 94, 0.15)',
    text: '#fb7185',
    border: 'rgba(244, 63, 94, 0.35)',
  },
  amber: {
    id: 'amber',
    label: '暖阳琥珀 (Amber)',
    color: '#f59e0b',
    primary: '#f59e0b',
    hover: '#d97706',
    subtle: 'rgba(245, 158, 11, 0.15)',
    text: '#fbbf24',
    border: 'rgba(245, 158, 11, 0.35)',
  },
  blue: {
    id: 'blue',
    label: '经典蓝 (Classic Blue)',
    color: '#2563eb',
    primary: '#2563eb',
    hover: '#1d4ed8',
    subtle: 'rgba(37, 99, 235, 0.15)',
    text: '#60a5fa',
    border: 'rgba(37, 99, 235, 0.35)',
  }
}

function resolveInitialThemeMode(): ThemeMode {
  try {
    const saved = localStorage.getItem('macjson_theme')
    if (saved === 'dark' || saved === 'light' || saved === 'system') return saved
  } catch {
    // Ignore storage errors
  }
  return 'dark'
}

function resolveInitialAccent(): AccentColor {
  try {
    const saved = localStorage.getItem('macjson_accent') as AccentColor | null
    if (saved && saved in ACCENT_PALETTES) return saved
  } catch {
    // Ignore storage errors
  }
  return 'indigo'
}

function computeResolvedTheme(mode: ThemeMode): 'dark' | 'light' {
  if (mode === 'light') return 'light'
  if (mode === 'dark') return 'dark'
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  }
  return 'dark'
}

export function useTheme() {
  const [theme, setTheme] = useState<ThemeMode>(resolveInitialThemeMode)
  const [accent, setAccent] = useState<AccentColor>(resolveInitialAccent)
  const [resolvedTheme, setResolvedTheme] = useState<'dark' | 'light'>(() => computeResolvedTheme(theme))

  useEffect(() => {
    const root = document.documentElement

    const applyTheme = () => {
      const next = computeResolvedTheme(theme)
      if (next === 'dark') {
        root.classList.add('dark')
        root.classList.remove('light')
      } else {
        root.classList.remove('dark')
        root.classList.add('light')
      }
      setResolvedTheme(next)
    }

    applyTheme()
    try {
      localStorage.setItem('macjson_theme', theme)
    } catch {
      // Ignore storage quota errors
    }

    if (theme === 'system' && typeof window.matchMedia === 'function') {
      const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
      const listener = () => applyTheme()
      mediaQuery.addEventListener('change', listener)
      return () => mediaQuery.removeEventListener('change', listener)
    }
  }, [theme])

  useEffect(() => {
    const root = document.documentElement
    const currentAccent = ACCENT_PALETTES[accent] || ACCENT_PALETTES.indigo

    root.style.setProperty('--accent-primary', currentAccent.primary)
    root.style.setProperty('--accent-hover', currentAccent.hover)
    root.style.setProperty('--accent-subtle', currentAccent.subtle)
    root.style.setProperty('--accent-text', currentAccent.text)
    root.style.setProperty('--accent-border', currentAccent.border)

    try {
      localStorage.setItem('macjson_accent', accent)
    } catch {
      // Ignore storage quota errors
    }
  }, [accent])

  const toggleTheme = () => {
    if (theme === 'dark') setTheme('light')
    else if (theme === 'light') setTheme('system')
    else setTheme('dark')
  }

  const currentAccentConfig = ACCENT_PALETTES[accent] || ACCENT_PALETTES.indigo

  return {
    theme,
    resolvedTheme,
    accent,
    accentConfig: currentAccentConfig,
    setTheme,
    setAccent,
    toggleTheme,
  }
}
