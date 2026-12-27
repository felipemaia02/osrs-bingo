import '@testing-library/jest-dom'

// jsdom has no object URLs; the screenshot preview only needs a stable string.
if (!URL.createObjectURL) {
  URL.createObjectURL = () => 'blob:preview'
  URL.revokeObjectURL = () => undefined
}

vi.mock('../src/features/events/api/eventsApi', () => ({
  fetchEvents: vi.fn().mockResolvedValue([]),
  createEvent: vi.fn(),
  updateEvent: vi.fn(),
  updateEventRules: vi.fn(),
  addRulesAddendum: vi.fn(),
  setRegistrationOpen: vi.fn(),
  activateEvent: vi.fn(),
  finishEvent: vi.fn(),
  // Default: a draft that can be activated (feature 073).
  fetchEventReadiness: vi.fn().mockResolvedValue({ items: [], ready: true }),
}))

vi.mock('../src/features/auth/api/authApi', () => ({
  fetchSession: vi
    .fn()
    .mockResolvedValue({ id: 'admin-1', discord_id: '123', username: 'Admin', is_admin: true }),
  logout: vi.fn().mockResolvedValue(undefined),
  discordLoginUrl: 'http://localhost:8000/auth/discord/login',
}))
vi.mock('../src/features/teams/api/teamsApi', () => ({
  fetchTeams: vi.fn().mockResolvedValue([]),
  fetchPlayers: vi.fn().mockResolvedValue({
    items: [],
    total: 0,
    offset: 0,
    limit: 25,
    counts: { pending: 0, unassigned: 0, assigned: 0 },
  }),
  fetchOwnRegistration: vi.fn().mockResolvedValue(null),
  createPlayer: vi.fn(),
  createTeam: vi.fn(),
  updateTeam: vi.fn(),
  approvePlayer: vi.fn(),
  approveAllPlayers: vi.fn(),
  removePlayer: vi.fn(),
  approveSelectedPlayers: vi.fn(),
  removeSelectedPlayers: vi.fn(),
  fetchTeamBalance: vi.fn().mockResolvedValue({ average_ehb: 0, teams: [] }),
  fetchDraftPreview: vi.fn().mockResolvedValue({ captains: [], players: [], members: [] }),
  updateParticipation: vi.fn(),
  saveDraft: vi.fn(),
  setPlayerTier: vi.fn(),
}))

vi.mock('../src/features/administration/api/administrationApi', () => ({
  fetchUsers: vi
    .fn()
    .mockResolvedValue({ items: [], total: 0, offset: 0, limit: 25, admin_count: 1 }),
  changeRole: vi.fn(),
  removeUserCharacter: vi.fn(),
  uploadUserCharacter: vi.fn(),
  fetchAdministrators: vi.fn().mockResolvedValue([]),
}))

vi.mock('../src/features/cards/api/cardsApi', () => ({
  fetchCards: vi.fn().mockResolvedValue([]),
  createCard: vi.fn(),
  createCardRevision: vi.fn(),
  retireCard: vi.fn(),
  importWorkbookCatalog: vi.fn(),
  resolveWikiImage: vi.fn(),
  searchItems: vi.fn().mockResolvedValue({ ready: true, items: [] }),
  linkCatalogItems: vi.fn(),
  uploadCardArtwork: vi.fn(),
  fetchEhbRates: vi.fn().mockResolvedValue([]),
  matchEhbRate: vi.fn(),
  fetchWikiRates: vi.fn().mockResolvedValue([]),
  previewEstimate: vi.fn().mockResolvedValue({ kills: null, hours: null, drops_without_rate: 0 }),
}))

vi.mock('../src/features/boards/api/boardsApi', () => ({
  fetchAdminBoard: vi.fn().mockResolvedValue(null),
  fetchPublicBoard: vi.fn().mockResolvedValue(null),
  saveBoard: vi.fn(),
  updateBoardPosition: vi.fn(),
  updateAllBoardCards: vi.fn(),
}))

vi.mock('../src/features/submissions/api/submissionsApi', () => ({
  fetchOwnSubmissions: vi.fn().mockResolvedValue({
    items: [],
    counts: { all: 0, pending: 0, accepted: 0, rejected: 0 },
  }),
  createSubmission: vi.fn(),
  attachScreenshot: vi.fn(),
  screenshotUrl: (id: string) => `http://localhost:8000/submissions/${id}/screenshot`,
  screenshotUrls: ({ id, screenshot_count }: { id: string; screenshot_count?: number }) =>
    Array.from({ length: Math.max(screenshot_count ?? 1, 1) }, (_, index) =>
      index
        ? `http://localhost:8000/submissions/${id}/screenshots/${index}`
        : `http://localhost:8000/submissions/${id}/screenshot`,
    ),
  fetchReviewQueue: vi.fn().mockResolvedValue({
    items: [],
    total: 0,
    offset: 0,
    limit: 50,
    counts: { pending: 0, pending_preverification: 0, pending_drop: 0 },
  }),
  acceptSubmission: vi.fn(),
  rejectSubmission: vi.fn(),
  revertSubmission: vi.fn(),
  revertRejection: vi.fn(),
  holdSubmission: vi.fn(),
  releaseSubmission: vi.fn(),
  revertToHold: vi.fn(),
  fetchTileHistory: vi.fn().mockResolvedValue({
    team_id: 'team',
    team_name: null,
    card_name: '',
    progress: 0,
    requirement: 1,
    complete: false,
    items: [],
  }),
}))

vi.mock('../src/features/scoring/api/scoringApi', () => ({
  // Default: the viewer isn't on a team, so the board shows no progress.
  fetchOwnTeamScore: vi.fn().mockRejectedValue(new Error('Not on a team')),
  fetchRanking: vi.fn(),
  fetchTeamScore: vi.fn(),
  fetchAdjustments: vi.fn().mockResolvedValue([]),
  addAdjustment: vi.fn(),
  removeAdjustment: vi.fn(),
  // Default: no event finished in the last 7 days (071).
  fetchPodium: vi.fn().mockRejectedValue(new Error('No podium')),
  fetchPodiumPreview: vi.fn(),
}))

vi.mock('../src/features/profiles/api/profileApi', () => ({
  fetchProfile: vi.fn(),
  savePreferences: vi.fn(),
  addAccount: vi.fn(),
  runAccountAction: vi.fn(),
  renameAccount: vi.fn(),
  uploadCharacter: vi.fn(),
  removeCharacter: vi.fn(),
  searchMembers: vi.fn().mockResolvedValue([]),
}))

vi.mock('../src/features/infographics/api/infographicsApi', () => ({
  fetchInfographics: vi
    .fn()
    .mockResolvedValue({
      tiles: [],
      fixed: [],
      images: [],
      gp_made: [],
      gp_players: [],
      logos: [],
    }),
  uploadTileInfographic: vi.fn(),
  uploadFixedImage: vi.fn(),
  uploadTeamLogo: vi.fn(),
  saveTitledImage: vi.fn(),
  saveGpMade: vi.fn(),
  saveGpPlayers: vi.fn(),
  reorderTitledImages: vi.fn(),
  removeInfographic: vi.fn(),
}))

vi.mock('../src/features/maintenance/siteStatusApi', () => ({
  fetchSiteStatus: vi
    .fn()
    .mockResolvedValue({ maintenance: false, message: null, christmas_theme: false }),
}))

vi.mock('../src/features/balance/api', () => ({
  fetchBossKcSettings: vi.fn().mockResolvedValue({
    excluded: ['brutus'],
    raids: ['chambers_of_xeric', 'theatre_of_blood'],
    known: ['brutus', 'chambers_of_xeric', 'vorkath'],
  }),
  saveBossKcSettings: vi.fn(),
}))

vi.mock('../src/features/bingo/api/activityApi', () => ({
  fetchTeamActivity: vi.fn().mockResolvedValue({ tiles: [] }),
  fetchAdminTeamActivity: vi.fn().mockResolvedValue({ tiles: [] }),
  fetchTeamActivitySummary: vi.fn(),
  startWorking: vi.fn(),
  stopWorking: vi.fn(),
}))
