import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AxiosError } from 'axios'
import i18n from '../../src/lib/i18n'
import { fetchSession } from '../../src/features/auth/api/authApi'
import { fetchAdminBoard, fetchPublicBoard } from '../../src/features/boards/api/boardsApi'
import type { BoardCardSnapshot, EventBoard } from '../../src/features/boards/types'
import { BoardPage } from '../../src/features/bingo/pages/BoardPage'
import {
  activateEvent,
  fetchEvents,
  updateEventRules,
} from '../../src/features/events/api/eventsApi'
import { AdminEventsPage } from '../../src/features/events/pages/AdminEventsPage'
import type { BingoEvent } from '../../src/features/events/types'
import {
  addAdjustment,
  fetchOwnTeamScore,
  fetchRanking,
  fetchTeamScore,
} from '../../src/features/scoring/api/scoringApi'
import { RankingPage } from '../../src/features/scoring/pages/RankingPage'
import {
  fetchTeamActivity,
  fetchTeamActivitySummary,
  startWorking,
  stopWorking,
} from '../../src/features/bingo/api/activityApi'
import type { Ranking, TeamScore } from '../../src/features/scoring/types'
import { fetchOwnRegistration } from '../../src/features/teams/api/teamsApi'
import { fetchOwnSubmissions } from '../../src/features/submissions/api/submissionsApi'
import type { Submission } from '../../src/features/submissions/types'
import { renderApp } from '../render'

const EVENT: BingoEvent = {
  id: 'event-1',
  name: 'Autumn Bingo 2026',
  description: null,
  status: 'active',
  start_at: '2026-10-01T12:00:00Z',
  end_at: '2026-12-01T12:00:00Z',
  rules_text: 'Drops only count during the event.\nOne screenshot per item.',
  created_at: '2026-10-01T12:00:00Z',
  updated_at: '2026-10-01T12:00:00Z',
}

function card(name: string): BoardCardSnapshot {
  return {
    card_id: name,
    slug: name.toLowerCase(),
    card_revision: 1,
    name,
    description: null,
    difficulty: 'Mid',
    tile_score: 10,
    completion_requirement: 8,
    drops: [
      {
        key: 'head',
        name: `${name} Head`,
        progress_weight: 1,
        aliases: [],
        verification_note: null,
        counting_restriction: null,
      },
    ],
    wiki_image: null,
    fallback_image_accepted: true,
    rule_note: null,
    provenance: {
      source: 'admin',
      source_ref: null,
      source_cells: [],
      derived_from_revision: null,
    },
  }
}

const NAMES = [
  'Vorkath',
  'Zulrah',
  'Cerberus',
  'Hydra',
  'Sire',
  'Kraken',
  'Barrows',
  'Gauntlet',
  'Corp',
]
const BOARD: EventBoard = {
  event_id: EVENT.id,
  status: 'published',
  revision: 1,
  rows: 3,
  columns: 3,
  row_bonus: 25,
  column_bonus: 30,
  complete: true,
  created_at: EVENT.created_at,
  updated_at: EVENT.updated_at,
  published_at: EVENT.created_at,
  positions: NAMES.map((name, index) => ({
    position: index + 1,
    row: Math.floor(index / 3) + 1,
    column: (index % 3) + 1,
    card: card(name),
  })),
}

const SCORE: TeamScore = {
  event_id: EVENT.id,
  team_id: 'sa',
  team_name: 'Saradomin',
  team_color: '#2F5592',
  total: 55,
  tile_points: 30,
  completed_tiles: 3,
  tile_count: 9,
  rows: 3,
  columns: 3,
  bonus_points: 0,
  completed_bonus: 0,
  bonus_count: 0,
  completed_rows: [1],
  completed_columns: [],
  row_points: 25,
  column_points: 0,
  row_bonus: 25,
  column_bonus: 30,
  max_total: 255,
  closest_lines: [{ axis: 'column', line: 2, completed: 2, total: 3, bonus: 30 }],
  tiles: [
    ...[1, 2, 3].map((position) => ({
      position,
      row: 1,
      column: position,
      bonus: false,
      progress: 8,
      requirement: 8,
      complete: true,
      points: 10,
      drops: [{ drop_key: 'head', drop_name: 'Head', count: 8, progress: 8 }],
    })),
    {
      position: 4,
      row: 2,
      column: 1,
      bonus: false,
      progress: 6,
      requirement: 8,
      complete: false,
      points: 0,
      drops: [{ drop_key: 'head', drop_name: 'Hydra Head', count: 6, progress: 6 }],
    },
  ],
  calculated_at: '2026-10-23T12:00:00Z',
}

beforeEach(async () => {
  vi.clearAllMocks()
  await i18n.changeLanguage('en')
  vi.mocked(fetchSession).mockResolvedValue({
    id: 'u1',
    discord_id: '1',
    username: 'Holy Hal',
    is_admin: false,
  })
  vi.mocked(fetchEvents).mockResolvedValue([EVENT])
  vi.mocked(fetchPublicBoard).mockResolvedValue(BOARD)
  vi.mocked(fetchOwnTeamScore).mockRejectedValue(new Error('Not on a team'))
  // The viewer plays this event, so the first screen is its board (feature 026).
  vi.mocked(fetchOwnRegistration).mockResolvedValue({
    id: 'p1',
    event_id: EVENT.id,
    team_id: null,
    display_name: 'Holy Hal',
    status: 'approved',
  })
})

describe('team progress on the board', () => {
  it('shows the own team score and per-tile progress', async () => {
    vi.mocked(fetchOwnTeamScore).mockResolvedValue(SCORE)
    const user = userEvent.setup()
    renderApp(<BoardPage />, '/board')

    const panel = await screen.findByRole('region', { name: "Your team's score" })
    // Team name and the number only; the header leaves the team to this panel (045).
    expect(panel).toHaveTextContent('SaradominScore 55')
    expect(panel).not.toHaveTextContent('Official')
    // The name isn't repeated by an initials emblem.
    expect(within(panel).queryByText('SA')).toBeNull()
    expect(screen.queryByText('Your team')).toBeNull()
    // Feature 070: total against the maximum, stat blocks and the closest bonus.
    expect(panel).toHaveTextContent('55/ 255 pts')
    expect(within(panel).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '22')
    expect(panel).toHaveTextContent('Tiles3/930 pts')
    expect(panel).toHaveTextContent('Rows1/325 pts')
    expect(panel).toHaveTextContent('Columns0/30 pts')
    expect(within(panel).getByRole('listitem')).toHaveTextContent('Column 2 — 2/3 tiles+30')
    expect(screen.queryByText(/Progress unavailable/)).toBeNull()

    const grid = screen.getByRole('region', { name: '3 by 3 board' })
    // Row 1's bonus is earned: its axis label turns into a check (070 FR-005).
    expect(within(grid).getAllByText('✓')).toHaveLength(1)
    expect(within(grid).getAllByText('Complete +10')).toHaveLength(3)
    const hydra = within(grid).getByRole('button', { name: /^Hydra,/ })
    expect(hydra).toHaveAccessibleName(/progress 6 of 8/)
    expect(within(hydra).getByText('6 / 8')).toBeInTheDocument()

    await user.click(hydra)
    const detail = screen.getByRole('complementary', { name: 'Tile detail' })
    expect(detail).toHaveTextContent('Team progress: 6 of 8 · worth 10 pts once')
    expect(detail).toHaveTextContent('Hydra Head × 6')
  })

  it('hides completed tiles as blank spaces when asked, and remembers it (118)', async () => {
    localStorage.clear()
    vi.mocked(fetchOwnTeamScore).mockResolvedValue(SCORE)
    const user = userEvent.setup()
    const { unmount } = renderApp(<BoardPage />, '/board')

    const grid = await screen.findByRole('region', { name: '3 by 3 board' })
    await within(grid).findAllByText('Complete +10')
    await user.click(within(grid).getByRole('button', { name: /^Vorkath,/ }))
    const toggle = screen.getByRole('checkbox', { name: 'Hide completed' })
    expect(toggle).not.toBeChecked()

    await user.click(toggle)
    // Row 1 is complete: its three tiles leave, the others keep their places.
    expect(within(grid).queryByRole('button', { name: /^Vorkath,/ })).toBeNull()
    expect(within(grid).getAllByRole('button')).toHaveLength(6)
    expect(screen.getByText('3 completed tiles hidden')).toBeInTheDocument()
    // The open detail of a hidden tile closes.
    expect(screen.getByRole('complementary', { name: 'Tile detail' })).toHaveTextContent(
      'Select a tile',
    )

    await user.click(screen.getByRole('button', { name: 'List view' }))
    expect(screen.queryByRole('heading', { name: 'Row 1', level: 2 })).toBeNull()
    expect(screen.getByRole('heading', { name: 'Row 2', level: 2 })).toBeInTheDocument()
    unmount()

    renderApp(<BoardPage />, '/board')
    expect(await screen.findByRole('checkbox', { name: 'Hide completed' })).toBeChecked()
    localStorage.clear()
  })

  it('offers no hide toggle without a team score (118)', async () => {
    renderApp(<BoardPage />, '/board')
    await screen.findByRole('region', { name: '3 by 3 board' })
    expect(screen.queryByRole('checkbox', { name: 'Hide completed' })).toBeNull()
  })

  it('shows partial progress on the mobile mini-map too (104)', async () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockReturnValue({
        matches: false,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }),
    )
    vi.mocked(fetchOwnTeamScore).mockResolvedValue(SCORE)
    renderApp(<BoardPage />, '/board')

    const map = await screen.findByRole('region', { name: 'Board mini-map' })
    expect(
      await within(map).findByRole('button', { name: /^Hydra,.*progress 6 of 8/ }),
    ).toBeInTheDocument()
    expect(within(map).getAllByRole('button', { name: /progress \d+ of/ })).toHaveLength(1)
    vi.unstubAllGlobals()
  })

  it('makes completed tiles stand out and drops their requirement row (063)', async () => {
    vi.mocked(fetchOwnTeamScore).mockResolvedValue(SCORE)
    renderApp(<BoardPage />, '/board')

    const grid = await screen.findByRole('region', { name: '3 by 3 board' })
    await within(grid).findAllByText('Complete +10')
    const vorkath = within(grid).getByRole('button', { name: /^Vorkath,/ })
    expect(vorkath).toHaveClass('bg-rs-success-bg', 'border-rs-success')
    expect(within(vorkath).queryByText('Req. 8')).toBeNull()
    expect(within(vorkath).queryByText('10 pts')).toBeNull()

    const hydra = within(grid).getByRole('button', { name: /^Hydra,/ })
    expect(hydra).toHaveClass('bg-rs-surface')
    expect(within(hydra).getByText('Req. 8')).toBeInTheDocument()
    expect(within(hydra).getByText('10 pts')).toBeInTheDocument()
  })

  it('keeps the notice for players without a team', async () => {
    renderApp(<BoardPage />, '/board')

    expect((await screen.findAllByText(/Progress unavailable/)).length).toBeGreaterThan(0)
    expect(screen.queryByRole('region', { name: "Your team's score" })).toBeNull()
  })
})

describe('time estimates on the board (060)', () => {
  it('shows the whole-tile estimate, drop rates and what the team still needs', async () => {
    const hydraCard = {
      ...card('Hydra'),
      drops: [{ ...card('Hydra').drops[0], drop_rate: '1/64' }],
      kills_per_hour: 24,
      estimate: { kills: 512, hours: 21.3, drops_without_rate: 0 },
    }
    vi.mocked(fetchPublicBoard).mockResolvedValue({
      ...BOARD,
      positions: BOARD.positions.map((item) =>
        item.position === 4 ? { ...item, card: hydraCard } : item,
      ),
    })
    vi.mocked(fetchOwnTeamScore).mockResolvedValue({
      ...SCORE,
      tiles: SCORE.tiles.map((tile) =>
        tile.position === 4
          ? { ...tile, remaining_estimate: { kills: 128, hours: 5.3, drops_without_rate: 0 } }
          : tile,
      ),
    })
    const user = userEvent.setup()
    renderApp(<BoardPage />, '/board')

    const grid = await screen.findByRole('region', { name: '3 by 3 board' })
    await within(grid).findAllByText('Complete +10')
    await user.click(within(grid).getByRole('button', { name: /^Hydra,/ }))

    const detail = screen.getByRole('complementary', { name: 'Tile detail' })
    expect(detail).toHaveTextContent('Whole tile: ≈ 512 kills · ≈ 21.3 h')
    expect(detail).toHaveTextContent('Still needed: ≈ 128 kills · ≈ 5.3 h')
    expect(detail).toHaveTextContent('1/64')
  })
})

describe('who is working on a tile (061)', () => {
  const since = '2026-10-23T12:00:00Z'
  const later = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()
  const pete = {
    player_id: 'p2',
    name: 'Prayer Pete',
    since,
    expires_at: later,
    is_you: false,
  }

  it('shows a small count on the tile and lets the player join and leave', async () => {
    vi.mocked(fetchOwnTeamScore).mockResolvedValue(SCORE)
    vi.mocked(fetchTeamActivity).mockResolvedValue({ tiles: [{ position: 4, players: [pete] }] })
    vi.mocked(startWorking).mockResolvedValue({
      tiles: [
        {
          position: 4,
          players: [{ ...pete, player_id: 'p1', name: 'Holy Hal', is_you: true }, pete],
        },
      ],
    })
    vi.mocked(stopWorking).mockResolvedValue({ tiles: [{ position: 4, players: [pete] }] })
    const user = userEvent.setup()
    renderApp(<BoardPage />, '/board')

    const grid = await screen.findByRole('region', { name: '3 by 3 board' })
    const hydra = await within(grid).findByRole('button', {
      name: /^Hydra,.*working on it: Prayer Pete/,
    })
    expect(within(hydra).getByText('1')).toBeInTheDocument()

    await user.click(hydra)
    const section = screen.getByRole('region', { name: 'Working on this' })
    expect(section).toHaveTextContent('Prayer Pete')
    await user.click(within(section).getByRole('button', { name: "I'm working on this" }))

    expect(startWorking).toHaveBeenCalledWith(EVENT.id, 4)
    expect(await within(section).findByText('You')).toBeInTheDocument()
    expect(section).toHaveTextContent('for 7 more days')
    expect(within(hydra).getByText('2')).toBeInTheDocument()

    await user.click(within(section).getByRole('button', { name: 'Stop working on this' }))
    expect(stopWorking).toHaveBeenCalledWith(EVENT.id, 4)
    await waitFor(() => expect(within(section).queryByText('You')).toBeNull())
  })

  it('stays hidden for players without a team', async () => {
    renderApp(<BoardPage />, '/board')

    expect((await screen.findAllByText(/Progress unavailable/)).length).toBeGreaterThan(0)
    expect(fetchTeamActivity).not.toHaveBeenCalled()
  })

  it('clears a complete tile and offers no button on it (121)', async () => {
    vi.mocked(fetchOwnTeamScore).mockResolvedValue(SCORE)
    // A mark read before the score said the tile was complete.
    vi.mocked(fetchTeamActivity).mockResolvedValue({ tiles: [{ position: 1, players: [pete] }] })
    const user = userEvent.setup()
    renderApp(<BoardPage />, '/board')

    const grid = await screen.findByRole('region', { name: '3 by 3 board' })
    await within(grid).findAllByText('Complete +10')
    const vorkath = within(grid).getByRole('button', { name: /^Vorkath,/ })
    expect(vorkath).not.toHaveAccessibleName(/working on it/)

    await user.click(vorkath)
    const section = screen.getByRole('region', { name: 'Working on this' })
    expect(section).toHaveTextContent('Tile complete — nobody needs to work on it.')
    expect(section).not.toHaveTextContent('Prayer Pete')
    expect(within(section).queryByRole('button')).toBeNull()
  })
})

describe('team activity table (122)', () => {
  const asCaptain = () =>
    vi.mocked(fetchOwnRegistration).mockResolvedValue({
      id: 'p1',
      event_id: EVENT.id,
      team_id: 'sa',
      display_name: 'Holy Hal',
      status: 'approved',
      role: 'captain',
    })

  it('lets the captain see who works on what, and who is idle', async () => {
    asCaptain()
    vi.mocked(fetchOwnTeamScore).mockResolvedValue(SCORE)
    vi.mocked(fetchTeamActivitySummary).mockResolvedValue({
      team_id: 'sa',
      team_name: 'Saradomin',
      members: [
        {
          player_id: 'p2',
          name: 'Prayer Pete',
          since: '2026-10-23T12:00:00Z',
          tiles: [
            {
              position: 4,
              name: 'Hydra',
              progress: 6,
              requirement: 8,
              since: '2026-10-23T12:00:00Z',
            },
            {
              position: 5,
              name: 'Sire',
              progress: 0.5,
              requirement: 2,
              since: '2026-10-24T12:00:00Z',
            },
          ],
        },
        { player_id: 'p3', name: 'Alice Idle', since: null, tiles: [] },
      ],
    })
    const user = userEvent.setup()
    renderApp(<BoardPage />, '/board')

    const panel = await screen.findByRole('region', { name: "Your team's score" })
    await user.click(await within(panel).findByRole('button', { name: 'Team activity' }))

    const dialog = await screen.findByRole('dialog', { name: 'Team activity — Saradomin' })
    expect(fetchTeamActivitySummary).toHaveBeenCalledWith({ kind: 'own', eventId: EVENT.id })
    expect(dialog).toHaveTextContent('1 of 2 members are working on 2 tiles')
    const rows = within(dialog).getAllByRole('row')
    expect(rows[1]).toHaveTextContent('Prayer Pete')
    expect(rows[1]).toHaveTextContent('Hydra · 6/8')
    expect(rows[1]).toHaveTextContent('Sire · 0.5/2')
    expect(rows[2]).toHaveTextContent('Alice IdleNot working on anything')
  })

  it("isn't offered to players who aren't the captain", async () => {
    vi.mocked(fetchOwnTeamScore).mockResolvedValue(SCORE)
    renderApp(<BoardPage />, '/board')

    const panel = await screen.findByRole('region', { name: "Your team's score" })
    expect(within(panel).queryByRole('button', { name: 'Team activity' })).toBeNull()
  })
})

describe('pre-verification on the board (062)', () => {
  function preverification(position: number, status: Submission['status']): Submission {
    return {
      id: `pv-${position}`,
      event_id: EVENT.id,
      kind: 'preverification',
      status,
      position,
      row: 1,
      column: position,
      card_id: 'c',
      card_revision: 1,
      card_name: '',
      drop_key: null,
      drop_name: null,
      progress_weight: null,
      quantity: 1,
      note: null,
      submitted_at: '2026-10-23T12:00:00Z',
      reviewed_at: null,
      reviewer_name: null,
      rejection_reason: null,
      rejection_note: null,
    }
  }

  it("shows the player's own state on each tile that needs one", async () => {
    const gated = (name: string) => ({ ...card(name), requires_preverification: true })
    vi.mocked(fetchPublicBoard).mockResolvedValue({
      ...BOARD,
      positions: BOARD.positions.map((item) =>
        item.position <= 3 ? { ...item, card: gated(item.card.name) } : item,
      ),
    })
    vi.mocked(fetchOwnRegistration).mockResolvedValue({
      id: 'p1',
      event_id: EVENT.id,
      team_id: 'sa',
      display_name: 'Holy Hal',
      status: 'approved',
    })
    vi.mocked(fetchOwnSubmissions).mockResolvedValue({
      items: [
        preverification(2, 'pending'),
        preverification(3, 'rejected'),
        preverification(3, 'accepted'),
      ],
      counts: { all: 3, pending: 1, accepted: 1, rejected: 1 },
    })
    renderApp(<BoardPage />, '/board')

    const grid = await screen.findByRole('region', { name: '3 by 3 board' })
    expect(
      await within(grid).findByRole('button', { name: /^Vorkath,.*Pre-verification needed/ }),
    ).toBeInTheDocument()
    expect(
      within(grid).getByRole('button', { name: /^Zulrah,.*Pre-verification pending/ }),
    ).toBeInTheDocument()
    expect(
      within(grid).getByRole('button', { name: /^Cerberus,.*Pre-verified/ }),
    ).toBeInTheDocument()
    expect(within(grid).getByRole('button', { name: /^Hydra,/ })).not.toHaveAccessibleName(
      /Pre-verif/,
    )
  })

  it('shows the pre-verification steps in the tile panel (101)', async () => {
    const gated = (name: string) => ({ ...card(name), requires_preverification: true })
    vi.mocked(fetchPublicBoard).mockResolvedValue({
      ...BOARD,
      positions: BOARD.positions.map((item) =>
        item.position === 2 ? { ...item, card: gated(item.card.name) } : item,
      ),
    })
    vi.mocked(fetchOwnRegistration).mockResolvedValue({
      id: 'p1',
      event_id: EVENT.id,
      team_id: 'sa',
      display_name: 'Holy Hal',
      status: 'approved',
    })
    vi.mocked(fetchOwnSubmissions).mockResolvedValue({
      items: [preverification(2, 'pending')],
      counts: { all: 1, pending: 1, accepted: 0, rejected: 0 },
    })
    const user = userEvent.setup()
    renderApp(<BoardPage />, '/board')

    const grid = await screen.findByRole('region', { name: '3 by 3 board' })
    await user.click(await within(grid).findByRole('button', { name: /^Zulrah,.*pending/ }))
    const box = screen.getAllByRole('region', { name: 'Pre-verification' })[0]
    expect(box).toHaveTextContent(
      'before your first drop, send a screenshot of your starting point',
    )
    const steps = within(box).getAllByRole('listitem')
    expect(steps[0]).toHaveTextContent('done')
    expect(steps[1]).toHaveAttribute('aria-current', 'step')
    expect(steps[1]).toHaveTextContent('An admin checks it')
  })
})

describe('board help', () => {
  it('explains this board line bonuses and shows the written rules', async () => {
    const user = userEvent.setup()
    renderApp(<BoardPage />, '/board')

    await user.click(await screen.findByRole('button', { name: 'How tiles are completed' }))
    const dialog = screen.getByRole('dialog', { name: 'How tiles are completed' })
    expect(dialog).toHaveTextContent(
      'Completing all 3 tiles of a row gives +25 points; all 3 tiles of a column, +30 points.',
    )
    expect(within(dialog).getByText(/Drops only count during the event\./)).toBeInTheDocument()
  })
})

describe('bonus row on the board', () => {
  it('shows bonus cards under the grid and in the score panel', async () => {
    vi.mocked(fetchPublicBoard).mockResolvedValue({
      ...BOARD,
      bonus_slots: 1,
      positions: [
        ...BOARD.positions,
        { position: 10, row: 4, column: 1, bonus: true, card: card('Nex') },
      ],
    })
    vi.mocked(fetchOwnTeamScore).mockResolvedValue({
      ...SCORE,
      total: 75,
      bonus_points: 20,
      completed_bonus: 1,
      bonus_count: 1,
    })
    renderApp(<BoardPage />, '/board')

    const bonusRow = await screen.findByRole('group', { name: 'Bonus cards' })
    expect(
      within(bonusRow).getByRole('button', { name: /^Nex, bonus card, Medium/ }),
    ).toBeInTheDocument()
    const grid = screen.getByRole('region', { name: '3 by 3 board' })
    expect(within(grid).getAllByRole('button')).toHaveLength(10)
    expect(screen.getByRole('region', { name: "Your team's score" })).toHaveTextContent(
      'Bonus cards1/120 pts',
    )
  })
})

describe('private ranking', () => {
  const RANKING: Ranking = {
    event_id: EVENT.id,
    event_name: EVENT.name,
    event_status: 'active',
    rows: 3,
    columns: 3,
    tile_count: 9,
    bonus_count: 0,
    row_bonus: 25,
    column_bonus: 30,
    calculated_at: '2026-10-23T12:00:00Z',
    teams: [
      {
        position: 1,
        tied: false,
        team_id: 'sa',
        team_name: 'Saradomin',
        team_color: null,
        member_count: 2,
        total: 167,
        pending_submissions: 2,
        tile_points: 125,
        completed_tiles: 12,
        completed_rows: 1,
        row_points: 25,
        completed_columns: 0,
        column_points: 0,
        bonus_points: 0,
        completed_bonus: 0,
      },
      {
        position: 2,
        tied: true,
        team_id: 'za',
        team_name: 'Zamorak',
        team_color: null,
        member_count: 1,
        total: 142,
        tile_points: 112,
        completed_tiles: 11,
        completed_rows: 0,
        row_points: 0,
        completed_columns: 1,
        column_points: 30,
        bonus_points: 0,
        completed_bonus: 0,
      },
      {
        position: 2,
        tied: true,
        team_id: 'gu',
        team_name: 'Guthix',
        team_color: null,
        member_count: 1,
        total: 142,
        tile_points: 117,
        completed_tiles: 11,
        completed_rows: 1,
        row_points: 25,
        completed_columns: 0,
        column_points: 0,
        bonus_points: 0,
        completed_bonus: 0,
      },
      {
        position: 4,
        tied: false,
        team_id: 'ba',
        team_name: 'Bandos',
        team_color: null,
        member_count: 0,
        total: 98,
        tile_points: 98,
        completed_tiles: 9,
        completed_rows: 0,
        row_points: 0,
        completed_columns: 0,
        column_points: 0,
        bonus_points: 0,
        completed_bonus: 0,
      },
    ],
    players: [
      { player_id: 'p1', display_name: 'felps_', team_id: 'sa', contribution: 3.25 },
      { player_id: 'p2', display_name: 'Holy Hal', team_id: 'sa', contribution: 10 / 3 },
      { player_id: 'p3', display_name: 'Chaos Caio', team_id: 'za', contribution: 0 },
    ],
  }

  it('ranks teams with shared positions and shows two-decimal contributions', async () => {
    vi.mocked(fetchSession).mockResolvedValue({
      id: 'a',
      discord_id: '2',
      username: 'felps_',
      is_admin: true,
    })
    vi.mocked(fetchRanking).mockResolvedValue(RANKING)
    const user = userEvent.setup()
    renderApp(<RankingPage />, '/admin/ranking')

    // Feature 077: one card per team with its place, gap to the leader and pending reviews.
    const sara = await screen.findByRole('listitem', { name: 'Saradomin' })
    expect(sara).toHaveTextContent('1st')
    expect(sara).toHaveTextContent('Leading')
    expect(sara).toHaveTextContent('2 submissions to review')
    expect(within(sara).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100')
    const zamorak = screen.getByRole('listitem', { name: 'Zamorak' })
    expect(zamorak).toHaveTextContent('2nd (tie)')
    expect(zamorak).toHaveTextContent('25 pts behind the leader')
    expect(zamorak).toHaveTextContent('Tiles11/9')
    expect(screen.getByRole('listitem', { name: 'Bandos' })).toHaveTextContent('4th')
    expect(screen.getByText(/Line bonuses: row 25 · column 30/)).toBeInTheDocument()

    const contribution = screen.getByRole('region', { name: 'Individual contribution' })
    expect(contribution).toHaveTextContent('Holy Hal3.33')
    // Top players of the event as bars (077 FR-007).
    expect(within(contribution).getByText('Top players')).toBeInTheDocument()
    expect(contribution).toHaveTextContent('felps_3.25')
    await user.click(within(contribution).getByRole('button', { name: 'Zamorak' }))
    expect(contribution).toHaveTextContent('Chaos Caio0.00')
  })

  it("opens a team's board from its card and switches teams (058)", async () => {
    vi.mocked(fetchSession).mockResolvedValue({
      id: 'a',
      discord_id: '2',
      username: 'felps_',
      is_admin: true,
    })
    vi.mocked(fetchRanking).mockResolvedValue(RANKING)
    vi.mocked(fetchAdminBoard).mockResolvedValue(BOARD)
    vi.mocked(fetchTeamScore).mockImplementation(async (_event, teamId) =>
      teamId === 'za'
        ? { ...SCORE, team_id: 'za', team_name: 'Zamorak', total: 10, tiles: [] }
        : SCORE,
    )
    const user = userEvent.setup()
    renderApp(<RankingPage />, '/admin/ranking')

    await user.click(await screen.findByRole('button', { name: 'View Saradomin board' }))
    const dialog = await screen.findByRole('dialog', { name: 'Saradomin board' })
    expect(fetchTeamScore).toHaveBeenCalledWith(EVENT.id, 'sa')
    expect(await within(dialog).findByText('3/9')).toBeInTheDocument()
    const grid = within(dialog).getByRole('region', { name: '3 by 3 board' })
    await user.click(within(grid).getByRole('button', { name: /^Hydra,/ }))
    const detail = within(dialog).getByRole('complementary', { name: 'Tile detail' })
    expect(detail).toHaveTextContent('Team progress: 6 of 8')

    // 114: an admin adds progress checked outside the site, credited to a player.
    vi.mocked(addAdjustment).mockResolvedValue({
      id: 'adj-1',
      team_id: 'sa',
      position: 4,
      card_name: 'Hydra',
      progress: 0.3,
      player_id: 'p1',
      player_name: 'felps_',
      reason: 'ToB completion',
      created_by_name: 'felps_',
      created_at: '2026-10-23T12:00:00Z',
    })
    const manual = within(detail).getByRole('region', { name: 'Manual progress' })
    // Written the Portuguese way: a comma works too.
    await user.type(within(manual).getByLabelText('Progress'), '0,3')
    await user.selectOptions(within(manual).getByLabelText('Credit to'), 'p1')
    await user.type(within(manual).getByLabelText('Reason'), 'ToB completion')
    await user.click(within(manual).getByRole('button', { name: 'Add progress' }))
    await waitFor(() => expect(addAdjustment).toHaveBeenCalledOnce())
    expect(vi.mocked(addAdjustment).mock.calls[0][0]).toEqual({
      eventId: EVENT.id,
      teamId: 'sa',
      payload: { position: 4, progress: 0.3, player_id: 'p1', reason: 'ToB completion' },
    })
    expect(await within(manual).findByRole('status')).toHaveTextContent('Progress added.')

    await user.click(within(dialog).getByRole('button', { name: 'Zamorak' }))
    expect(await screen.findByRole('dialog', { name: 'Zamorak board' })).toBeInTheDocument()
    expect(fetchTeamScore).toHaveBeenLastCalledWith(EVENT.id, 'za')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await user.click(screen.getByRole('button', { name: 'View Guthix board' }))
    expect(await screen.findByRole('dialog', { name: 'Guthix board' })).toBeInTheDocument()
  })
})

describe('event rules', () => {
  const DRAFT: BingoEvent = {
    ...EVENT,
    id: 'draft-1',
    name: 'Winter Bingo',
    status: 'draft',
    rules_text: null,
  }

  beforeEach(() => {
    vi.mocked(fetchSession).mockResolvedValue({
      id: 'a',
      discord_id: '2',
      username: 'felps_',
      is_admin: true,
    })
    vi.mocked(fetchEvents).mockResolvedValue([DRAFT])
  })

  it('saves the written rules and explains a refused activation', async () => {
    vi.mocked(updateEventRules).mockResolvedValue({ ...DRAFT, rules_text: 'Be nice.' })
    vi.mocked(activateEvent).mockRejectedValue(
      new AxiosError('Conflict', '409', undefined, undefined, {
        status: 409,
        data: { detail: 'Set the row and column bonuses on the board before activating' },
      } as never),
    )
    const user = userEvent.setup()
    renderApp(<AdminEventsPage />, '/admin/events')

    await user.click(await screen.findByRole('button', { name: 'Activate event · Winter Bingo' }))
    const confirm = screen.getByRole('dialog', { name: 'Activate event?' })
    await user.click(within(confirm).getByRole('button', { name: 'Activate' }))
    expect(
      await within(confirm).findByText(
        'Set the row and column bonuses in the board builder before activating the event.',
      ),
    ).toBeInTheDocument()
    await user.click(within(confirm).getByRole('button', { name: 'Cancel' }))

    await user.click(screen.getByRole('button', { name: 'Rules · Winter Bingo' }))
    const dialog = screen.getByRole('dialog', { name: 'Rules · Winter Bingo' })
    await user.type(within(dialog).getByLabelText('Rules of the bingo'), '  Be nice.  ')
    await user.click(within(dialog).getByRole('button', { name: 'Save rules' }))

    await waitFor(() => expect(updateEventRules).toHaveBeenCalledOnce())
    expect(vi.mocked(updateEventRules).mock.calls[0][0]).toEqual({
      eventId: 'draft-1',
      rules: { rules_text: 'Be nice.' },
    })
    expect(await screen.findByText('Rules saved.')).toBeInTheDocument()
  })
})

describe('tiles × teams matrix (077)', () => {
  it('shows who completed each tile and what nobody started', async () => {
    vi.mocked(fetchSession).mockResolvedValue({
      id: 'a',
      discord_id: '2',
      username: 'felps_',
      is_admin: true,
    })
    const team = (team_id: string, team_name: string, position: number) => ({
      position,
      tied: false,
      team_id,
      team_name,
      team_color: null,
      member_count: 1,
      total: 0,
      tile_points: 0,
      completed_tiles: 0,
      completed_rows: 0,
      row_points: 0,
      completed_columns: 0,
      column_points: 0,
      bonus_points: 0,
      completed_bonus: 0,
    })
    vi.mocked(fetchRanking).mockResolvedValue({
      event_id: EVENT.id,
      event_name: EVENT.name,
      event_status: 'active',
      rows: 3,
      columns: 3,
      tile_count: 9,
      bonus_count: 0,
      row_bonus: 25,
      column_bonus: 30,
      calculated_at: '2026-10-23T12:00:00Z',
      teams: [team('sa', 'Saradomin', 1), team('za', 'Zamorak', 2)],
      players: [],
    })
    vi.mocked(fetchAdminBoard).mockResolvedValue(BOARD)
    vi.mocked(fetchTeamScore).mockImplementation(async (_event, teamId) =>
      teamId === 'za' ? { ...SCORE, team_id: 'za', team_name: 'Zamorak', tiles: [] } : SCORE,
    )
    renderApp(<RankingPage />, '/admin/ranking')

    const matrix = await screen.findByRole('region', { name: 'Tiles by team' })
    const hydra = within(matrix).getByRole('rowheader', { name: 'Hydra' }).closest('tr')!
    expect(hydra).toHaveTextContent('6/8')
    expect(within(hydra).getByText('Saradomin: 6 of 8')).toBeInTheDocument()
    expect(within(hydra).getByText('Zamorak: not started')).toBeInTheDocument()
    expect(within(matrix).getByText(/Nobody started yet:/).parentElement).not.toHaveTextContent(
      'Hydra',
    )
  })

  it('explains an empty matrix and a ranking with no points yet', async () => {
    vi.mocked(fetchSession).mockResolvedValue({
      id: 'a',
      discord_id: '2',
      username: 'felps_',
      is_admin: true,
    })
    const zero = {
      position: 1,
      tied: false,
      team_id: 'sa',
      team_name: 'Saradomin',
      team_color: null,
      member_count: 0,
      total: 0,
      tile_points: 0,
      completed_tiles: 0,
      completed_rows: 0,
      row_points: 0,
      completed_columns: 0,
      column_points: 0,
      bonus_points: 0,
      completed_bonus: 0,
    }
    vi.mocked(fetchRanking).mockResolvedValue({
      event_id: EVENT.id,
      event_name: EVENT.name,
      event_status: 'draft',
      rows: 6,
      columns: 6,
      tile_count: 0,
      bonus_count: 0,
      row_bonus: null,
      column_bonus: null,
      calculated_at: '2026-10-23T12:00:00Z',
      teams: [zero],
      players: [],
    })
    vi.mocked(fetchAdminBoard).mockResolvedValue({ ...BOARD, positions: [] })
    renderApp(<RankingPage />, '/admin/ranking')

    expect(await screen.findByRole('listitem', { name: 'Saradomin' })).toHaveTextContent(
      'No points yet',
    )
    expect(
      await screen.findByText('The matrix appears once the event board has its cards.'),
    ).toBeInTheDocument()
  })
})
