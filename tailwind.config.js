/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [__dirname + '/src/**/*.{ts,tsx,html}'],
  theme: {
    extend: {
      colors: {
        wx: { DEFAULT: '#07C160', dark: '#06AD56', light: '#E8F8EF' },
        page: '#F2F3F5'
      },
      fontFamily: {
        sans: ['-apple-system', 'BlinkMacSystemFont', '"PingFang SC"', '"Microsoft YaHei"', 'sans-serif']
      }
    }
  },
  plugins: []
}
