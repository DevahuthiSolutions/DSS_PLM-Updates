import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],

  resolve: {
    alias: {
      // Fix: react-transition-group ESM build references removed sub-paths in @babel/runtime 7.21+
      '@babel/runtime/helpers/esm/inheritsLoose':
        path.resolve('./node_modules/@babel/runtime/helpers/inheritsLoose.js'),
      '@babel/runtime/helpers/esm/objectWithoutPropertiesLoose':
        path.resolve('./node_modules/@babel/runtime/helpers/objectWithoutPropertiesLoose.js'),
      '@babel/runtime/helpers/esm/extends':
        path.resolve('./node_modules/@babel/runtime/helpers/extends.js'),
      '@babel/runtime/helpers/esm/assertThisInitialized':
        path.resolve('./node_modules/@babel/runtime/helpers/assertThisInitialized.js'),
    },
  },

  server: {
    port: 5173,
    proxy: {
      '/api':       { target: 'http://localhost:3001', changeOrigin: true },
      '/socket.io': { target: 'http://localhost:3001', ws: true, changeOrigin: true },
    },
  },
});
