/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        tria: {
          bg: '#0D1117',
          panel: '#151A22',
          elevated: '#1B212B',
          'panel-login': '#151A22',
          border: '#262C36',
          'border-strong': '#363E4B',
          text: '#E6EDF3',
          muted: '#8B949E',
          'logo-blue': '#58A6FF',
          action: '#2F80ED',
          'action-hover': '#388BFD',
          pill: '#2F80ED',
          'pill-hover': '#388BFD',
          'arrow-bg': '#3FB950',
          'arrow-bg-hover': '#56D364',
          'arrow-icon': '#0D1117',
          alert: '#E3B341',
          rec: '#F85149',
          dev: '#C678DD',
        },
      },
      fontFamily: {
        sans: ['Montserrat', 'Open Sans', 'system-ui', 'sans-serif'],
        display: ['Montserrat', 'system-ui', 'sans-serif'],
        body: ['Open Sans', 'system-ui', 'sans-serif'],
      },
      keyframes: {
        'alert-in': {
          '0%': { opacity: '0', transform: 'translateY(-6px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        'border-flash': {
          '0%, 100%': { borderColor: '#262C36' },
          '35%': { borderColor: '#F85149' },
        },
        'conveyor-move': {
          '0%': { transform: 'translateX(-16px)' },
          '50%': { transform: 'translateX(16px)' },
          '100%': { transform: 'translateX(-16px)' },
        },
        'scan-line': {
          '0%, 100%': { transform: 'translateY(-36px)', opacity: '0.35' },
          '50%': { transform: 'translateY(36px)', opacity: '0.85' },
        },
      },
      animation: {
        'alert-in': 'alert-in 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
        'border-flash': 'border-flash 1.1s ease-out',
        'conveyor-move': 'conveyor-move 4s ease-in-out infinite',
        'scan-line': 'scan-line 2.6s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};
