import { Navigate, Route, Routes } from 'react-router-dom'
import AdminLayout from './components/layouts/AdminLayout.jsx'
import BankLayout from './components/layouts/BankLayout.jsx'
import { homeFor, useAuth } from './features/auth/AuthContext.jsx'
import { RequireAdmin, RequireBank, SessionGate } from './features/auth/guards.jsx'
import AdminActivity from './pages/admin/AdminActivity.jsx'
import AdminBanks from './pages/admin/AdminBanks.jsx'
import AdminCosts from './pages/admin/AdminCosts.jsx'
import AdminLogin from './pages/admin/AdminLogin.jsx'
import AdminReviews from './pages/admin/AdminReviews.jsx'
import AdminRuns from './pages/admin/AdminRuns.jsx'
import AdminSettings from './pages/admin/AdminSettings.jsx'
import BankCorrections from './pages/bank/BankCorrections.jsx'
import BankCases from './pages/bank/BankCases.jsx'
import BankDocuments from './pages/bank/BankDocuments.jsx'
import BankFreezes from './pages/bank/BankFreezes.jsx'
import BankLogin from './pages/bank/BankLogin.jsx'
import BankNotices from './pages/bank/BankNotices.jsx'
import BankPending from './pages/bank/BankPending.jsx'
import BankSignup from './pages/bank/BankSignup.jsx'
import BankSuspended from './pages/bank/BankSuspended.jsx'
import CaseDetail from './pages/bank/CaseDetail.jsx'
import MlPreview from './pages/demo/MlPreview.jsx'
import MlReviews from './pages/demo/MlReviews.jsx'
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
        <Route path="overview" element={<AdminActivity />} />
        <Route path="banks" element={<AdminBanks />} />
        <Route path="runs" element={<AdminRuns />} />
        <Route path="costs" element={<AdminCosts />} />
        <Route path="reviews" element={<AdminReviews />} />
        {/* Illustration with sample data only, not part of the real workflow. */}
        <Route path="ml-preview" element={<MlPreview />} />
        <Route path="ml-preview/reviews" element={<MlReviews />} />
        <Route path="settings" element={<AdminSettings />} />
      </Route>

      <Route path="/bank" element={<RequireBank><BankLayout /></RequireBank>}>
        <Route index element={<Navigate to="cases" replace />} />
        <Route path="cases" element={<BankCases />} />
        <Route path="cases/:caseId" element={<CaseDetail />} />
        <Route path="freezes" element={<BankFreezes />} />
        <Route path="notices" element={<BankNotices />} />
        <Route path="documents" element={<BankDocuments />} />
        <Route path="corrections" element={<BankCorrections />} />
        <Route path="settings" element={<bankLater.Settings />} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
