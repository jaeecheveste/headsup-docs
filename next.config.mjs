/** @type {import('next').NextConfig} */
const nextConfig = {
  // pdfjs-dist has an optional Node-only dependency the browser bundle never needs.
  webpack: (config) => {
    config.resolve.alias.canvas = false
    return config
  },
}
export default nextConfig
