import { Routes, Route, Navigate } from 'react-router-dom'
import { BoardPage } from '../../features/bingo/pages/BoardPage'
import { HomePage } from '../../features/home/pages/HomePage'
import { AdminEventsPage } from '../../features/events/pages/AdminEventsPage'
import { LoginPage } from '../../features/auth/pages/LoginPage'
import { TeamsPage } from '../../features/teams/pages/TeamsPage'

import { NotFoundPage } from '../../components/common/status/StatusScreens'
import { AdminRoute } from '../../features/administration/components/AdminRoute'
import { AdministratorsPage } from '../../features/administration/pages/AdministratorsPage'
import { AdminHomePage } from '../../features/administration/pages/AdminHomePage'
import { AuditLogPage } from '../../features/audit/pages/AuditLogPage'
import { RankingPage } from '../../features/scoring/pages/RankingPage'
import { BoardBuilderPage } from '../../features/boards/pages/BoardBuilderPage'
import { CardCatalogPage } from '../../features/cards/pages/CardCatalogPage'
import { MySubmissionsPage } from '../../features/submissions/pages/MySubmissionsPage'
import { JoinEventPage } from '../../features/join/pages/JoinEventPage'
import { EndOfBingoPage } from '../../features/infographics/pages/EndOfBingoPage'
import { EndOfBingoPreviewContent } from '../../features/infographics/pages/EndOfBingoPreviewContent'
import { EndOfBingoPreviewPage } from '../../features/infographics/pages/EndOfBingoPreviewPage'
import { ProfilePage } from '../../features/profiles/pages/ProfilePage'
import { ReviewPage } from '../../features/submissions/pages/ReviewPage'
import { TeamHomePage } from '../../features/team/pages/TeamHomePage'
import { TeamDraftPage } from '../../features/team/pages/TeamDraftPage'

export function AppRouter() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/" element={<HomePage />} />
      <Route path="/board" element={<BoardPage />} />
      <Route path="/events" element={<Navigate to="/" replace />} />
      <Route path="/rules" element={<Navigate to="/" replace />} />
      <Route path="/events/:eventId/join" element={<JoinEventPage />} />
      <Route path="/submissions" element={<MySubmissionsPage />} />
      <Route path="/profile" element={<ProfilePage />} />
      <Route path="/team" element={<TeamHomePage />} />
      <Route path="/team/draft" element={<TeamDraftPage />} />
      <Route path="/teams" element={<Navigate to="/admin/teams" replace />} />
      <Route path="/admin" element={<AdminRoute />}>
        <Route index element={<AdminHomePage />} />
        <Route path="review" element={<ReviewPage />} />
        <Route path="events" element={<AdminEventsPage />} />
        <Route path="events/:eventId/end-of-bingo" element={<EndOfBingoPage />} />
        <Route path="events/:eventId/end-of-bingo/preview" element={<EndOfBingoPreviewPage />} />
        <Route
          path="events/:eventId/end-of-bingo/preview/content"
          element={<EndOfBingoPreviewContent />}
        />
        <Route path="teams" element={<TeamsPage />} />
        <Route path="draft" element={<Navigate to="/admin/teams?tab=draft" replace />} />
        <Route path="cards" element={<CardCatalogPage />} />
        <Route path="boards" element={<BoardBuilderPage />} />
        <Route path="administrators" element={<AdministratorsPage />} />
        <Route path="ranking" element={<RankingPage />} />
        <Route path="audit" element={<AuditLogPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  )
}
