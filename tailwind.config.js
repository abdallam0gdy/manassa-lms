/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Cairo', 'system-ui', '-apple-system', 'sans-serif'],
        cairo: ['Cairo', 'system-ui', '-apple-system', 'sans-serif'],
      },
      colors: {
        brand: {
          primary: 'rgb(var(--color-primary-rgb) / <alpha-value>)',
          secondary: 'rgb(var(--color-secondary-rgb) / <alpha-value>)',
        },
      },
    },
  },
  plugins: [],
};

