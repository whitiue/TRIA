/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        tria: {
          bg: '#4A2F7C',
          panel: '#04355F',
          'panel-login': '#021F54',
          'logo-blue': '#0A74FF',
          action: '#2E86DE',
          'action-hover': '#2473C4',
          pill: '#5B54D6',
          'pill-hover': '#4E47C2',
          'arrow-bg': '#5CB32E',
          'arrow-bg-hover': '#4E9D25',
          'arrow-icon': '#04355F',
          alert: '#FACC15',
          rec: '#EF4444',
        },
      },
      fontFamily: {
        sans: ['Montserrat', 'Open Sans', 'system-ui', 'sans-serif'],
      },
      keyframes: {
        'alert-in': {
          '0%': { opacity: '0', transform: 'translateY(-10px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        'border-flash': {
          '0%, 100%': { boxShadow: '0 0 0 0 rgba(239, 68, 68, 0)' },
          '35%': { boxShadow: '0 0 0 4px rgba(239, 68, 68, 0.85)' },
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
        'alert-in': 'alert-in 0.35s ease-out',
        'border-flash': 'border-flash 1.1s ease-out',
        'conveyor-move': 'conveyor-move 4s ease-in-out infinite',
        'scan-line': 'scan-line 2.6s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};
