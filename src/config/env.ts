export const env = {
  useMocks: import.meta.env.VITE_USE_MOCKS !== 'false',
  apiBaseUrl: import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000',
  wsBaseUrl: import.meta.env.VITE_WS_BASE_URL ?? 'ws://localhost:8000',
  cameraStreamUrl: import.meta.env.VITE_CAMERA_STREAM_URL?.trim() ?? '',
} as const;
