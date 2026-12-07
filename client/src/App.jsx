import { Routes, Route } from 'react-router';
import RequireAuth from './auth/RequireAuth.jsx';
import AppShell from './components/AppShell.jsx';
import Home from './pages/Home.jsx';
import Login from './pages/Login.jsx';
import Register from './pages/Register.jsx';
import Jobs from './pages/Jobs.jsx';
import JobForm from './pages/JobForm.jsx';
import JobDetail from './pages/JobDetail.jsx';
import More from './pages/More.jsx';
import Shifts from './pages/Shifts.jsx';
import Placeholder from './pages/Placeholder.jsx';
import Payslips from './pages/Payslips.jsx';
import PayslipUpload from './pages/PayslipUpload.jsx';
import PayslipDetail from './pages/PayslipDetail.jsx';
import Pension from './pages/Pension.jsx';
import ShiftMode from './pages/ShiftMode.jsx';
import TaxCheck from './pages/TaxCheck.jsx';
import VerifyEmail from './pages/VerifyEmail.jsx';

export default function App() {
  return (
    <Routes>
      <Route path="login" element={<Login />} />
      <Route path="register" element={<Register />} />
      <Route path="verify-email" element={<VerifyEmail />} />
      <Route element={<RequireAuth />}>
        <Route element={<AppShell />}>
          <Route index element={<Home />} />
          <Route path="shifts" element={<Shifts />} />
          <Route path="payslips" element={<Payslips />} />
          <Route path="payslips/upload" element={<PayslipUpload />} />
          <Route path="payslips/:id" element={<PayslipDetail />} />
          <Route path="pension" element={<Pension />} />
          <Route path="shift-mode" element={<ShiftMode />} />
          <Route path="tax-check" element={<TaxCheck />} />
          <Route path="jobs" element={<Jobs />} />
          <Route path="jobs/new" element={<JobForm />} />
          <Route path="jobs/:id" element={<JobDetail />} />
          <Route path="jobs/:id/edit" element={<JobForm />} />
          <Route path="more" element={<More />} />
          <Route path="*" element={<Placeholder title="Page not found" />} />
        </Route>
      </Route>
    </Routes>
  );
}
