/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        mac: {
          bg: '#1e1e1e',
          sidebar: '#252526',
          border: '#333333',
          card: '#2d2d2d',
          hover: '#37373d',
          active: '#094771',
          accent: '#007acc',
          text: '#cccccc',
          textBright: '#ffffff',
          textMuted: '#858585',
          jsonKey: '#9cdcfe',
          jsonString: '#ce9178',
          jsonNumber: '#b5cea8',
          jsonBool: '#569cd6',
          jsonNull: '#569cd6',
          jsonIndex: '#4ec9b0',
        }
      },
      fontFamily: {
        sans: [
          '-apple-system',
          'BlinkMacSystemFont',
          '"SF Pro Display"',
          '"SF Pro Text"',
          '"Segoe UI"',
          'Roboto',
          'sans-serif'
        ],
        mono: [
          '"SF Mono"',
          'Menlo',
          'Monaco',
          'Consolas',
          '"Liberation Mono"',
          '"Courier New"',
          'monospace'
        ]
      }
    },
  },
  plugins: [],
}
