import { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import ErrorBoundary from './components/ErrorBoundary';
import { AppShell } from './components/layout/AppShell';
import { resolveAppBasename } from './lib/appBase';
const Home = lazy(() => import('./pages/Home').then((m) => ({ default: m.Home })));
const Leads = lazy(() => import('./pages/Leads').then((m) => ({ default: m.Leads })));
const Campaigns = lazy(() => import('./pages/Campaigns').then((m) => ({ default: m.Campaigns })));
const CampaignDetail = lazy(() => import('./pages/CampaignDetail').then((m) => ({ default: m.CampaignDetail })));
const Profile = lazy(() => import('./pages/Profile').then((m) => ({ default: m.Profile })));
const Login = lazy(() => import('./pages/Login').then((m) => ({ default: m.Login })));
const Signup = lazy(() => import('./pages/SignUp').then((m) => ({ default: m.Signup })));
const Domains = lazy(() => import('./pages/Domains').then((m) => ({ default: m.Domains })));
const Inbox = lazy(() => import('./pages/Inbox').then((m) => ({ default: m.Inbox })));
const Approvals = lazy(() => import('./pages/Approvals'));
const TownCrier = lazy(() => import('./pages/TownCrier').then((m) => ({ default: m.TownCrier })));
const ContentStudio = lazy(() => import('./pages/ContentStudio').then((m) => ({ default: m.ContentStudio })));
const AdminDashboard = lazy(() => import('./pages/AdminDashboard').then((m) => ({ default: m.AdminDashboard })));
const DeveloperDocs = lazy(() => import('./pages/DeveloperDocs').then((m) => ({ default: m.DeveloperDocs })));
const OAuthConsent = lazy(() => import('./pages/OAuthConsent').then((m) => ({ default: m.OAuthConsent })));

const routerBasename =
  typeof window === 'undefined'
    ? import.meta.env.BASE_URL.replace(/\/+$/, '') || '/'
    : resolveAppBasename(import.meta.env.BASE_URL, window.location.pathname);

const ProtectedRoute = ({ children }: { children: JSX.Element }) => {
  const { user, loading } = useAuth();
  if (loading) return <div className="text-center py-20 text-thistle-500 font-medium">Authenticating session...</div>;
  if (!user) return <Navigate to="/login" replace />;
  return (
    <AppShell>
      <Suspense fallback={<PageLoading />}>{children}</Suspense>
    </AppShell>
  );
};

function PageLoading() {
  return <div role="status" className="text-center py-20 text-thistle-500 text-sm font-medium">Loading…</div>;
}

function AppRoutes() {
  return (
    <Suspense fallback={<PageLoading />}>
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/signup" element={<Signup />} />
      <Route path="/oauth/consent" element={<OAuthConsent />} />
      <Route path="/docs" element={<DeveloperDocs />} />
      <Route path="/developers" element={<DeveloperDocs />} />

      <Route path="/" element={<ProtectedRoute><Home /></ProtectedRoute>} />
      <Route path="/leads" element={<ProtectedRoute><Leads /></ProtectedRoute>} />
      <Route path="/campaigns" element={<ProtectedRoute><Campaigns /></ProtectedRoute>} />
      <Route path="/campaigns/:id" element={<ProtectedRoute><CampaignDetail /></ProtectedRoute>} />
      <Route path="/town-crier" element={<ProtectedRoute><TownCrier /></ProtectedRoute>} />
      <Route path="/studio" element={<ProtectedRoute><ContentStudio /></ProtectedRoute>} />
      <Route path="/domains" element={<ProtectedRoute><Domains /></ProtectedRoute>} />
      <Route path="/inbox" element={<ProtectedRoute><Inbox /></ProtectedRoute>} />
      <Route path="/approvals" element={<ProtectedRoute><Approvals /></ProtectedRoute>} />
      <Route path="/profile" element={<ProtectedRoute><Profile /></ProtectedRoute>} />
      <Route path="/admin" element={<ProtectedRoute><AdminDashboard /></ProtectedRoute>} />
    </Routes>
    </Suspense>
  );
}

function App() {
  return (
    <BrowserRouter basename={routerBasename}>
      <AuthProvider>
        <ToastProvider>
          <ErrorBoundary>
            <AppRoutes />
          </ErrorBoundary>
        </ToastProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;