import React from 'react'

interface AppLogoProps {
  className?: string
  size?: number
}

export const AppLogo: React.FC<AppLogoProps> = ({ className = 'w-20 h-20', size = 80 }) => {
  return (
    <svg
      viewBox="0 0 128 128"
      className={className}
      width={size}
      height={size}
      xmlns="http://www.w3.org/2000/svg"
      style={{ display: 'block', flexShrink: 0 }}
    >
      <defs>
        <linearGradient id="logoBgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#252733" />
          <stop offset="50%" stopColor="#1a1b24" />
          <stop offset="100%" stopColor="#0f1016" />
        </linearGradient>

        <linearGradient id="logoBorderGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.9" />
          <stop offset="40%" stopColor="#818cf8" stopOpacity="0.75" />
          <stop offset="100%" stopColor="#c084fc" stopOpacity="0.5" />
        </linearGradient>

        <linearGradient id="logoBracketGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#38bdf8" />
          <stop offset="50%" stopColor="#818cf8" />
          <stop offset="100%" stopColor="#c084fc" />
        </linearGradient>

        <radialGradient id="logoCoreGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.35" />
          <stop offset="60%" stopColor="#818cf8" stopOpacity="0.15" />
          <stop offset="100%" stopColor="#818cf8" stopOpacity="0" />
        </radialGradient>

        <filter id="logoFilterGlow" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="3" result="blur" />
          <feComposite in="SourceGraphic" in2="blur" operator="over" />
        </filter>
      </defs>

      {/* macOS Squircle Body */}
      <rect
        x="8"
        y="8"
        width="112"
        height="112"
        rx="26"
        fill="url(#logoBgGrad)"
        stroke="url(#logoBorderGrad)"
        strokeWidth="2.5"
      />

      {/* Inner Glow Aura */}
      <circle cx="64" cy="64" r="38" fill="url(#logoCoreGlow)" />

      {/* Left Curly Bracket { */}
      <path
        d="M 49 33 C 41 33 37 38 37 46 L 37 53 C 37 58 34 61 28 64 C 34 67 37 70 37 75 L 37 82 C 37 90 41 95 49 95"
        fill="none"
        stroke="url(#logoBracketGrad)"
        strokeWidth="6"
        strokeLinecap="round"
        strokeLinejoin="round"
        filter="url(#logoFilterGlow)"
      />

      {/* Right Curly Bracket } */}
      <path
        d="M 79 33 C 87 33 91 38 91 46 L 91 53 C 91 58 94 61 100 64 C 94 67 91 70 91 75 L 91 82 C 91 90 87 95 79 95"
        fill="none"
        stroke="url(#logoBracketGrad)"
        strokeWidth="6"
        strokeLinecap="round"
        strokeLinejoin="round"
        filter="url(#logoFilterGlow)"
      />

      {/* JSON Node Accents / Sparkles */}
      <circle cx="64" cy="52" r="3.5" fill="#facc15" filter="url(#logoFilterGlow)" />
      <circle cx="64" cy="76" r="3.5" fill="#38bdf8" filter="url(#logoFilterGlow)" />
    </svg>
  )
}
