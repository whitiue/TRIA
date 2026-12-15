import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ProtectedRoute } from './components/ProtectedRoute';
import { Alerts } from './pages/Alerts';
import { Indicators } from './pages/Indicators';
import { LineConfigPage } from './pages/LineConfig';
import { LineDetail } from './pages/LineDetail';
import { Lines } from './pages/Lines';
import { Login } from './pages/Login';
import { useAuthStore } from './store/useAuthStore';

export default function App() {
  const initialized = useAuthStore((s) => s.initialized);
  const hydrateSession = useAuthStore((s) => s.hydrateSession);

  useEffect(() => {
    void hydrateSession();
  }, [hydrateSession]);

  if (!initialized) {
    return (
      <div className="min-h-screen bg-tria-bg flex items-center justify-center text-tria-muted text-sm">
        Verificando sesión...
      </div>
    );
  }

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<Login />} />

        <Route element={<ProtectedRoute />}>
          <Route path="/lineas" element={<Lines />} />
          <Route path="/lineas/:id" element={<LineDetail />} />
          <Route path="/lineas/:id/configuracion" element={<LineConfigPage />} />
          <Route path="/lineas/:id/indicadores" element={<Indicators />} />
          <Route path="/alertas" element={<Alerts />} />
        </Route>

        <Route path="*" element={<Navigate to="/lineas" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
