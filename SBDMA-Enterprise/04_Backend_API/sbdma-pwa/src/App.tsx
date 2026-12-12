import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth/AuthContext';
import { Layout } from './components/Layout';
import { LoadingState } from './components/States';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { InventoryPage } from './pages/InventoryPage';
import { TransportPage } from './pages/TransportPage';
import { LaboratoryPage } from './pages/LaboratoryPage';
import { WorkflowPage } from './pages/WorkflowPage';
import { InspectionPage } from './pages/InspectionPage';
import { MasterDataPage } from './pages/MasterDataPage';
import { ComplaintsPage } from './pages/ComplaintsPage';
import { DocumentsPage } from './pages/DocumentsPage';
import { SecurityAdminPage } from './pages/SecurityAdminPage';
import { IntegrationPage, NotificationsPage } from './pages/IntegrationPage';
import { ImportPage } from './pages/ImportPage';
import { RegistrationPage } from './pages/RegistrationPage';

function ProtectedLayout() {
  const { token, loading } = useAuth();
  if (loading) return <LoadingState label="جارٍ التحقق من الجلسة…" />;
  if (!token) return <Navigate to="/login" replace />;
  return <Layout />;
}

export default function App() {
  const basename = import.meta.env.BASE_URL.replace(/\/+$/, '') || '/';
  return (
    <AuthProvider>
      <BrowserRouter basename={basename}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route element={<ProtectedLayout />}>
            <Route index element={<DashboardPage />} />
            <Route path="inventory" element={<InventoryPage />} />
            <Route path="transport" element={<TransportPage />} />
            <Route path="import" element={<ImportPage />} />
        <Route path="registration" element={<RegistrationPage />} />
            <Route path="laboratory" element={<LaboratoryPage />} />
            <Route path="workflow" element={<WorkflowPage />} />
            <Route path="inspection" element={<InspectionPage />} />
            <Route path="master-data" element={<MasterDataPage />} />
            <Route path="complaints" element={<ComplaintsPage />} />
            <Route path="documents" element={<DocumentsPage />} />
            <Route path="security" element={<SecurityAdminPage />} />
            <Route path="integration" element={<IntegrationPage />} />
            <Route path="notifications" element={<NotificationsPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
