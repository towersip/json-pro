import { useState, useEffect } from 'react'

export type ThemeMode = 'dark' | 'light' | 'system'

export function useTheme() {
  const [theme, setTheme] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem('macjson_theme') as ThemeMode
    return saved || 'dark'
  })

  const [resolvedTheme, setResolvedTheme] = useState<'dark' | 'light'>('dark')

  useEffect(() => {
    const root = document.documentElement

    const applyTheme = () => {
      let isDark = theme === 'dark'
      if (theme === 'system') {
        isDark = window.matchMedia('(prefers-color-scheme: dark)').matches
      }

      if (isDark) {
        root.classList.add('dark')
        root.classList.remove('light')
        setResolvedTheme('dark')
      } else {
        root.classList.remove('dark')
        root.classList.add('light')
        setResolvedTheme('light')
      }
    }

    applyTheme()
    localStorage.setItem('macjson_theme', theme)

    if (theme === 'system') {
      const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
      const listener = () => applyTheme()
      mediaQuery.addEventListener('change', listener)
      return () => mediaQuery.removeEventListener('change', listener)
    }
  }, [theme])

  const toggleTheme = () => {
    if (theme === 'dark') setTheme('light')
    else if (theme === 'light') setTheme('system')
    else setTheme('dark')
  }

  return { theme, resolvedTheme, setTheme, toggleTheme }
}
