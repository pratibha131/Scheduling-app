import type { Config } from 'tailwindcss';

export default {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: { ink: '#1f2937', brand: '#2563eb', surface: '#f8fafc' },
      boxShadow: { panel: '0 8px 24px rgb(15 23 42 / 0.08)' },
    },
  },
  plugins: [],
} satisfies Config;
