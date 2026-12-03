// Routing utama
import { Routes, Route, Navigate } from 'react-router-dom';
import ProtectedRoute from './components/ProtectedRoute';
import Login from './pages/Login';
import Setup from './pages/Setup';
import Dashboard from './pages/Dashboard';
import FindingsList from './pages/FindingsList';
import FindingNew from './pages/FindingNew';
import FindingDetail from './pages/FindingDetail';
import AdminSettings from './pages/AdminSettings';

export default function App() {
  return (
    <Routes>
      <Route path="/setup" element={<Setup />} />
      <Route path="/login" element={<Login />} />
      <Route path="/dashboard" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
      <Route path="/findings" element={<ProtectedRoute><FindingsList /></ProtectedRoute>} />
      <Route path="/findings/new" element={<ProtectedRoute><FindingNew /></ProtectedRoute>} />
      <Route path="/findings/:id" element={<ProtectedRoute><FindingDetail /></ProtectedRoute>} />
      <Route path="/admin" element={<ProtectedRoute><AdminSettings /></ProtectedRoute>} />
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}
