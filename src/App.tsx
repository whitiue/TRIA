import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ProtectedRoute } from './components/ProtectedRoute';
import { Alerts } from './pages/Alerts';
import { Indicators } from './pages/Indicators';
import { LineConfigPage } from './pages/LineConfig';
import { LineDetail } from './pages/LineDetail';
import { Lines } from './pages/Lines';
import { Login } from './pages/Login';

export default function App() {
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
