import { Routes, Route } from 'react-router';
import AppShell from './components/AppShell.jsx';
import Home from './pages/Home.jsx';
import Placeholder from './pages/Placeholder.jsx';

export default function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<Home />} />
        <Route path="shifts" element={<Placeholder title="Shifts" stage={4} />} />
        <Route path="payslips" element={<Placeholder title="Payslips" stage={7} />} />
        <Route path="jobs" element={<Placeholder title="Jobs" stage={2} />} />
        <Route path="more" element={<Placeholder title="More" stage={11} />} />
        <Route path="*" element={<Placeholder title="Page not found" />} />
      </Route>
    </Routes>
  );
}
