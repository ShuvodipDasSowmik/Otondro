import { Navigate, Route, Routes } from 'react-router-dom'
import AdminLayout from './components/layouts/AdminLayout.jsx'
import BankLayout from './components/layouts/BankLayout.jsx'
import { homeFor, useAuth } from './features/auth/AuthContext.jsx'
import { RequireAdmin, RequireBank, SessionGate } from './features/auth/guards.jsx'
import AdminBanks from './pages/admin/AdminBanks.jsx'
import AdminLogin from './pages/admin/AdminLogin.jsx'
import * as adminLater from './pages/admin/later.jsx'
import BankCases from './pages/bank/BankCases.jsx'
import BankDocuments from './pages/bank/BankDocuments.jsx'
import BankFreezes from './pages/bank/BankFreezes.jsx'
import BankLogin from './pages/bank/BankLogin.jsx'
import BankNotices from './pages/bank/BankNotices.jsx'
import BankPending from './pages/bank/BankPending.jsx'
import BankSignup from './pages/bank/BankSignup.jsx'
import BankSuspended from './pages/bank/BankSuspended.jsx'
import CaseDetail from './pages/bank/CaseDetail.jsx'
import * as bankLater from './pages/bank/later.jsx'

function Home() {
  const { user } = useAuth()
  return <Navigate to={user ? homeFor(user) : '/bank/login'} replace />
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<SessionGate><Home /></SessionGate>} />
      <Route path="/admin/login" element={<AdminLogin />} />
      <Route path="/bank/login" element={<BankLogin />} />
      <Route path="/bank/signup" element={<BankSignup />} />
      <Route path="/bank/pending" element={<RequireBank access="pending"><BankPending /></RequireBank>} />
      <Route path="/bank/suspended" element={<RequireBank access="suspended"><BankSuspended /></RequireBank>} />

      <Route path="/admin" element={<RequireAdmin><AdminLayout /></RequireAdmin>}>
        <Route index element={<Navigate to="banks" replace />} />
        <Route path="overview" element={<adminLater.Activity />} />
        <Route path="banks" element={<AdminBanks />} />
        <Route path="runs" element={<adminLater.Runs />} />
        <Route path="costs" element={<adminLater.Costs />} />
        <Route path="settings" element={<adminLater.Settings />} />
      </Route>

      <Route path="/bank" element={<RequireBank><BankLayout /></RequireBank>}>
        <Route index element={<Navigate to="cases" replace />} />
        <Route path="cases" element={<BankCases />} />
        <Route path="cases/:caseId" element={<CaseDetail />} />
        <Route path="freezes" element={<BankFreezes />} />
        <Route path="notices" element={<BankNotices />} />
        <Route path="documents" element={<BankDocuments />} />
        <Route path="corrections" element={<bankLater.Corrections />} />
        <Route path="settings" element={<bankLater.Settings />} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
