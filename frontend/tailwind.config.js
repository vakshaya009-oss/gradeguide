/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'sans-serif'],
        serif: ['Newsreader', 'Georgia', 'serif'],
      },
      colors: {
        ink: {
          50: '#f6f7f9',
          100: '#eceef2',
          200: '#d5dae2',
          300: '#b1b9c8',
          400: '#8793aa',
          500: '#687690',
          600: '#535f77',
          700: '#444d61',
          800: '#3b4252',
          900: '#1f2532',
          950: '#111620',
        },
        pastel: {
          canvas: '#f5f3ff',
          lavender: '#ede9fe',
          mint: '#ecfdf5',
          sky: '#e0f2fe',
          peach: '#fff7ed',
          rose: '#fdf2f8',
        },
        neon: {
          violet: '#7c3aed',
          cyan: '#06b6d4',
          pink: '#ec4899',
          mint: '#10b981',
        },
      },
    },
  },
  plugins: [],
};
