import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import { AdminShell } from './admin/admin-shell';
import { AdminBuyerProfilePage } from './admin/buyer-profile-page';
import { AdminBuyersPage } from './admin/buyers-page';
import { AdminChainDetailPage } from './admin/chain-detail-page';
import { AdminDisputeDetailPage } from './admin/dispute-detail-page';
import { AdminDisputesPage } from './admin/disputes-page';
import { AdminInvoiceStatementPage } from './admin/invoice-statement-page';
import { AdminInvoicesPage } from './admin/invoices-page';
import { AdminOverviewPage } from './admin/overview-page';
import { AdminStaffPage } from './admin/staff-page';
import { AdminVenuesPage } from './admin/venues-page';
import { LoginScreen } from './auth/login-screen';
import { ResetPasswordScreen } from './auth/reset-password-screen';
import { LocationsRoute } from './venue/locations/locations-page';
import { OfferRoute } from './venue/offer/offer-page';
import { PerformanceRoute } from './venue/performance/performance-page';
import { ProfileRoute } from './venue/profile/profile-page';
import { NotesReportRoute } from './venue/reports/notes-report-page';
import { ReportsRoute } from './venue/reports/reports-page';
import { ChainSettingsRoute } from './venue/settings/settings-page';
import { StaffRoute } from './venue/staff/staff-page';
import { RequireAuth } from './venue/require-auth';
import { DayRoute, RequireOwner, RoleLanding, VenueShell } from './venue/venue-shell';

/**
 * Design-system reference page, for local development only: the production
 * build drops the route and the module (`import.meta.env.DEV` is false there).
 */
const StyleGuide = import.meta.env.DEV
  ? lazy(() => import('./style-guide').then((module) => ({ default: module.StyleGuide })))
  : null;

/** App route map. The /venue area is guarded by the `GET /venues` session probe. */
export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/venue" replace />} />

      {/* Public venue auth — login and forgot are one in-place screen (the
          handoff switches views without navigation); the route still works as
          a deep link into the forgot view. */}
      <Route path="/login" element={<LoginScreen />} />
      <Route path="/forgot-password" element={<LoginScreen initialView="forgot" />} />
      <Route path="/reset-password" element={<ResetPasswordScreen />} />

      {/* Guarded venue area: shell layout + sections. OWNER+ sections are
          nav-gated client-side; the API guards remain the source of truth. */}
      <Route element={<RequireAuth />}>
        <Route path="/venue" element={<VenueShell />}>
          <Route index element={<RoleLanding />} />
          <Route path="day" element={<DayRoute />} />
          <Route path="profile" element={<ProfileRoute />} />
          <Route element={<RequireOwner />}>
            <Route path="performance" element={<PerformanceRoute />} />
            <Route path="locations" element={<LocationsRoute />} />
            <Route path="offer" element={<OfferRoute />} />
            <Route path="reports" element={<Navigate to="/venue/reports/finance" replace />} />
            <Route path="reports/finance" element={<ReportsRoute />} />
            <Route path="reports/notes" element={<NotesReportRoute />} />
            <Route path="staff" element={<StaffRoute />} />
            <Route path="settings" element={<ChainSettingsRoute />} />
          </Route>
        </Route>
      </Route>

      {/* Guarded ADMIN area: role probe inside the shell; non-admins are
          bounced to /venue and the API guards stay the source of truth. */}
      <Route path="/admin" element={<AdminShell />}>
        <Route index element={<AdminOverviewPage />} />
        <Route path="disputes" element={<AdminDisputesPage />} />
        <Route path="disputes/:id" element={<AdminDisputeDetailPage />} />
        <Route path="venues" element={<AdminVenuesPage />} />
        <Route path="chains/:id" element={<AdminChainDetailPage />} />
        <Route path="buyers" element={<AdminBuyersPage />} />
        <Route path="buyers/:id" element={<AdminBuyerProfilePage />} />
        <Route path="invoices" element={<AdminInvoicesPage />} />
        <Route path="invoices/:id" element={<AdminInvoiceStatementPage />} />
        <Route path="staff" element={<AdminStaffPage />} />
      </Route>

      {StyleGuide ? (
        <Route
          path="/style"
          element={
            <Suspense fallback={null}>
              <StyleGuide />
            </Suspense>
          }
        />
      ) : null}

      <Route path="*" element={<Navigate to="/venue" replace />} />
    </Routes>
  );
}
