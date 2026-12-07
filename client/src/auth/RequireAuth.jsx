import { Navigate, Outlet, useLocation } from 'react-router';
import { useAuth } from './AuthContext.jsx';
import { PageLoader } from '../components/Loader.jsx';

export default function RequireAuth() {
  const { user } = useAuth();
  const location = useLocation();
  if (user === undefined) return <PageLoader fullScreen label="Opening ShiftSync…" />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (!user.emailVerified) return <Navigate to="/verify-email" replace />;
  return <Outlet />;
}
