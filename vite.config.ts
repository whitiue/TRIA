import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Tauri espera rutas relativas o puerto fijo en desarrollo
  clearScreen: false,
  server: {
    port: 5173,
    strictPort: true,
  },
});
