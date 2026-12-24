import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AxiosError } from 'axios'
import i18n from '../../src/lib/i18n'
import { fetchAdministrators } from '../../src/features/administration/api/administrationApi'
import { fetchSession, logout } from '../../src/features/auth/api/authApi'
import { fetchEvents } from '../../src/features/events/api/eventsApi'
import type { BingoEvent } from '../../src/features/events/types'
import * as api from '../../src/features/teams/api/teamsApi'
import { TeamsPage } from '../../src/features/teams/pages/TeamsPage'
import type { Player, Team, PlayerFilters, PlayerPage } from '../../src/features/teams/types'
import { renderApp } from '../render'

const EVENT: BingoEvent = {
  id: 'event-1',
  name: 'Summer Bingo',
  description: null,
  status: 'draft',
  start_at: '2026-10-03T12:00:00Z',
  end_at: '2026-10-10T12:00:00Z',
  created_at: '2026-10-01T12:00:00Z',
  updated_at: '2026-10-01T12:00:00Z',
}
const PLAYER: Player = {
  id: 'player-1',
  event_id: EVENT.id,
  display_name: 'Thunder Crab',
  team_id: null,
  status: 'pending',
}
const TEAM: Team = { id: 'team-1', event_id: EVENT.id, name: 'Crabs', color: null, member_count: 0 }
const USER = { id: 'user-1', discord_id: '123', username: 'Crab', is_admin: false }

function pageOf(players: Player[], filters: PlayerFilters): PlayerPage {
  const counts = { pending: 0, unassigned: 0, assigned: 0 }
  for (const player of players)
    if (player.status !== 'removed')
      counts[player.status === 'pending' ? 'pending' : player.team_id ? 'assigned' : 'unassigned']++
  const filtered = players.filter((player) => {
    const group =
      player.status === 'pending' ? 'pending' : player.team_id ? 'assigned' : 'unassigned'
    return (
      player.status !== 'removed' &&
      group === filters.group &&
      player.display_name.toLowerCase().includes(filters.search.toLowerCase()) &&
      (!filters.team_id || player.team_id === filters.team_id)
    )
  })
  return {
    items: filtered.slice(filters.offset, filters.offset + filters.limit),
    total: filtered.length,
    offset: filters.offset,
    limit: filters.limit,
    counts,
  }
}
function setPlayers(players: Player[]) {
  vi.mocked(api.fetchPlayers).mockImplementation(async (_eventId, filters) =>
    pageOf(players, filters),
  )
}

beforeEach(async () => {
  vi.clearAllMocks()
  await i18n.changeLanguage('en')
  vi.mocked(fetchSession).mockResolvedValue(USER)
  vi.mocked(fetchEvents).mockImplementation(async (status) => (status === 'active' ? [] : [EVENT]))
  vi.mocked(api.fetchTeams).mockResolvedValue([TEAM])
  setPlayers([])
  vi.mocked(api.fetchOwnRegistration).mockResolvedValue(null)
})

async function openAdministration() {
  vi.mocked(fetchSession).mockResolvedValue({ ...USER, is_admin: true })
  renderApp(<TeamsPage />, '/teams')
  const user = userEvent.setup()
  await screen.findByRole('option', { name: 'Summer Bingo · Draft' })
  await user.selectOptions(screen.getByLabelText('Event'), EVENT.id)
  return user
}

it('requires login and prevents participant administration', async () => {
  vi.mocked(fetchSession).mockResolvedValue(null)
  renderApp(<TeamsPage />, '/teams')
  expect(
    await screen.findByText('Only administrators can manage participants.'),
  ).toBeInTheDocument()
  for (const link of screen.getAllByRole('link', { name: 'Log in with Discord' })) {
    expect(link).toHaveAttribute('href', '/login')
  }
  expect(api.fetchPlayers).not.toHaveBeenCalled()
})

it('approves all pending requests only in the selected event', async () => {
  setPlayers([PLAYER])
  vi.mocked(api.approveAllPlayers).mockImplementation(async () => {
    setPlayers([{ ...PLAYER, status: 'approved' }])
    return { approved_count: 1 }
  })
  const user = await openAdministration()
  await user.click(await screen.findByRole('button', { name: 'Approve all (1)…' }))
  const dialog = screen.getByRole('dialog', { name: 'Approve 1 request?' })
  expect(dialog).toHaveTextContent('Thunder Crab become approved, without a team.')
  await user.click(within(dialog).getByRole('button', { name: 'Approve 1' }))
  expect(vi.mocked(api.approveAllPlayers).mock.calls[0][0]).toEqual({ eventId: EVENT.id })
  expect(await screen.findByText('No pending requests.')).toBeInTheDocument()
})

it('confirms removal and refreshes the participant list', async () => {
  setPlayers([PLAYER])
  vi.mocked(api.removePlayer).mockImplementation(async () => {
    setPlayers([])
    return { ...PLAYER, status: 'removed' }
  })
  const user = await openAdministration()
  await user.click(await screen.findByRole('button', { name: 'Remove Thunder Crab' }))
  const dialog = screen.getByRole('dialog', { name: 'Remove registration?' })
  expect(api.removePlayer).not.toHaveBeenCalled()
  await user.click(within(dialog).getByRole('button', { name: 'Confirm removal' }))
  expect(await screen.findByText('Registration removed.')).toBeInTheDocument()
  expect(vi.mocked(api.removePlayer).mock.calls[0][0]).toEqual({
    eventId: EVENT.id,
    playerId: PLAYER.id,
  })
  expect(screen.queryByText('Thunder Crab')).not.toBeInTheDocument()
})

it('shows approval conflicts without assigning a team', async () => {
  setPlayers([PLAYER])
  const error = new AxiosError('conflict')
  error.response = {
    status: 409,
    data: { detail: 'Only pending registrations can be approved' },
  } as never
  vi.mocked(api.approvePlayer).mockRejectedValue(error)
  const user = await openAdministration()
  await user.click(await screen.findByRole('button', { name: 'Approve Thunder Crab' }))
  expect(await screen.findByText('This request is no longer pending.')).toBeInTheDocument()
  expect(screen.queryByLabelText('Team for Thunder Crab')).not.toBeInTheDocument()
})

it('approves a pending player as reviewer in one step (079)', async () => {
  setPlayers([PLAYER])
  vi.mocked(api.approvePlayer).mockResolvedValue({
    ...PLAYER,
    status: 'approved',
    role: 'reviewer',
  })
  const user = await openAdministration()
  await user.click(await screen.findByRole('button', { name: 'Approve Thunder Crab as reviewer' }))
  expect(await screen.findByText('Thunder Crab approved as reviewer.')).toBeInTheDocument()
  expect(vi.mocked(api.approvePlayer).mock.calls[0][0]).toEqual({
    eventId: EVENT.id,
    playerId: PLAYER.id,
    role: 'reviewer',
  })
})

it('offers Reviewer but not Captain to players without a team (079)', async () => {
  setPlayers([PLAYER])
  const user = await openAdministration()
  await user.click(await screen.findByRole('button', { name: 'Edit Thunder Crab' }))
  const dialog = screen.getByRole('dialog', { name: 'Edit Thunder Crab' })
  const role = within(dialog).getByLabelText('Role')
  expect(within(role).getByRole('option', { name: 'Reviewer' })).toBeInTheDocument()
  expect(within(role).queryByRole('option', { name: 'Captain' })).toBeNull()
})

it('clears privileged UI after logout', async () => {
  const user = await openAdministration()
  await user.click(screen.getAllByRole('button', { name: /account$/ })[0])
  await user.click(await screen.findByRole('menuitem', { name: 'Log out' }))
  await waitFor(() => expect(logout).toHaveBeenCalled())
  expect(
    await screen.findByText('Only administrators can manage participants.'),
  ).toBeInTheDocument()
  expect(screen.queryByLabelText('Event')).not.toBeInTheDocument()
})

it('opens the oldest draft, hides finished events and keeps queries scoped', async () => {
  const other = {
    ...EVENT,
    id: 'event-2',
    name: 'Winter Bingo',
    created_at: '2026-10-05T12:00:00Z',
  }
  const finished = { ...EVENT, id: 'event-3', name: 'Old Bingo', status: 'finished' as const }
  vi.mocked(fetchSession).mockResolvedValue({ ...USER, is_admin: true })
  vi.mocked(fetchEvents).mockImplementation(async (status) =>
    status === 'active' ? [] : [other, EVENT, finished],
  )
  vi.mocked(api.fetchPlayers).mockImplementation(async (eventId, filters) =>
    pageOf(eventId === EVENT.id ? [PLAYER] : [], filters),
  )
  const user = userEvent.setup()
  renderApp(<TeamsPage />, '/teams')

  // No active event: the draft created first is opened without choosing.
  expect(await screen.findByText('Thunder Crab')).toBeInTheDocument()
  expect(screen.getByLabelText('Event')).toHaveValue(EVENT.id)
  expect(screen.queryByRole('option', { name: 'Old Bingo · Finished' })).toBeNull()

  await user.selectOptions(screen.getByLabelText('Event'), other.id)
  expect(await screen.findByText('No pending requests.')).toBeInTheDocument()
  expect(screen.queryByText('Thunder Crab')).not.toBeInTheDocument()
  expect(api.fetchPlayers).toHaveBeenCalledWith(
    other.id,
    expect.objectContaining({ offset: 0, group: 'pending' }),
  )
})

it('opens the active event before any draft', async () => {
  const active = { ...EVENT, id: 'event-9', name: 'Live Bingo', status: 'active' as const }
  vi.mocked(fetchSession).mockResolvedValue({ ...USER, is_admin: true })
  vi.mocked(fetchEvents).mockResolvedValue([EVENT, active])
  renderApp(<TeamsPage />, '/teams')

  await waitFor(() => expect(screen.getByLabelText('Event')).toHaveValue(active.id))
})

it('paginates on the API and resets the page when searching', async () => {
  setPlayers(
    Array.from({ length: 30 }, (_, index) => ({
      ...PLAYER,
      id: `player-${index}`,
      display_name: `Player ${index}`,
    })),
  )
  const user = await openAdministration()
  expect(await screen.findByText('1–25 of 30 · 25 per page')).toBeInTheDocument()
  expect(screen.queryByText('Player 25')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Next' }))
  expect(await screen.findByText('26–30 of 30 · 25 per page')).toBeInTheDocument()
  expect(api.fetchPlayers).toHaveBeenLastCalledWith(
    EVENT.id,
    expect.objectContaining({ offset: 25, limit: 25 }),
  )
  await user.type(screen.getByRole('searchbox'), 'Player 29')
  expect(await screen.findByText('1–1 of 1 · 25 per page')).toBeInTheDocument()
  expect(api.fetchPlayers).toHaveBeenLastCalledWith(
    EVENT.id,
    expect.objectContaining({ offset: 0, search: 'Player 29' }),
  )
  expect(screen.getByRole('tab', { name: 'Pending 30' })).toBeInTheDocument()
})

it('creates a team in a modal and sends "View members" to the draft board', async () => {
  setPlayers([{ ...PLAYER, status: 'approved', team_id: TEAM.id }])
  vi.mocked(api.createTeam).mockResolvedValue(TEAM)
  const user = await openAdministration()
  await user.click(await screen.findByRole('tab', { name: /^Teams/ }))
  expect(screen.queryByLabelText('Team name')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Create team' }))
  const dialog = screen.getByRole('dialog', { name: 'Create team' })
  await user.type(within(dialog).getByLabelText('Team name'), 'Crabs')
  await user.click(within(dialog).getByRole('button', { name: 'Create' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(api.createTeam).toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'View members of Crabs' }))
  expect(screen.getByRole('tab', { name: /Draft/ })).toHaveAttribute('aria-selected', 'true')
  // Teams are formed on the draft board; the list only holds pending requests (076 rev 1).
  expect(api.fetchPlayers).toHaveBeenLastCalledWith(
    EVENT.id,
    expect.objectContaining({ group: 'pending' }),
  )
})

it('renames a team keeping its color', async () => {
  const colored = { ...TEAM, color: '#2F5592' }
  vi.mocked(api.fetchTeams).mockResolvedValue([colored])
  vi.mocked(api.updateTeam).mockResolvedValue({ ...colored, name: 'Lobsters' })
  const user = await openAdministration()
  await user.click(await screen.findByRole('tab', { name: /^Teams/ }))

  await user.click(screen.getByRole('button', { name: 'Edit Crabs' }))
  const dialog = screen.getByRole('dialog', { name: 'Edit Crabs' })
  const name = within(dialog).getByLabelText('Team name')
  expect(name).toHaveValue('Crabs')
  await user.clear(name)
  await user.type(name, 'Lobsters')
  await user.click(within(dialog).getByRole('button', { name: 'Save' }))

  expect(await screen.findByText('Team updated.')).toBeInTheDocument()
  expect(vi.mocked(api.updateTeam).mock.calls[0][0]).toEqual({
    eventId: EVENT.id,
    teamId: TEAM.id,
    payload: { name: 'Lobsters', color: '#2F5592', emblem_url: null },
  })
})

it('renames a team during the event, without creating teams (124)', async () => {
  const active = { ...EVENT, status: 'active' as const }
  vi.mocked(fetchSession).mockResolvedValue({ ...USER, is_admin: true })
  vi.mocked(fetchEvents).mockResolvedValue([active])
  vi.mocked(api.fetchTeams).mockResolvedValue([TEAM])
  vi.mocked(api.updateTeam).mockResolvedValue({ ...TEAM, name: 'Lobsters' })
  const user = userEvent.setup()
  renderApp(<TeamsPage />, '/teams')
  await user.click(await screen.findByRole('tab', { name: /^Teams/ }))

  await user.click(await screen.findByRole('button', { name: 'Edit Crabs' }))
  expect(screen.queryByRole('button', { name: 'Create team' })).not.toBeInTheDocument()
  const dialog = screen.getByRole('dialog', { name: 'Edit Crabs' })
  const name = within(dialog).getByLabelText('Team name')
  await user.clear(name)
  await user.type(name, 'Lobsters')
  await user.click(within(dialog).getByRole('button', { name: 'Save' }))

  expect(await screen.findByText('Team updated.')).toBeInTheDocument()
  expect(vi.mocked(api.updateTeam).mock.calls[0][0].payload.name).toBe('Lobsters')
})

it('returns to the previous page when the last row is removed', async () => {
  const players = Array.from({ length: 26 }, (_, index) => ({
    ...PLAYER,
    id: `player-${index}`,
    display_name: `Player ${index}`,
  }))
  setPlayers(players)
  vi.mocked(api.removePlayer).mockImplementation(async () => {
    setPlayers(players.slice(0, 25))
    return { ...players[25], status: 'removed' }
  })
  const user = await openAdministration()
  await screen.findByText('1–25 of 26 · 25 per page')
  await user.click(screen.getByRole('button', { name: 'Next' }))
  await user.click(await screen.findByRole('button', { name: 'Remove Player 25' }))
  await user.click(screen.getByRole('button', { name: 'Confirm removal' }))
  expect(await screen.findByText('1–25 of 25 · 25 per page')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled()
})

describe('teams v2 selection and columns', () => {
  const pending = (index: number, extra: Partial<Player> = {}): Player => ({
    ...PLAYER,
    id: `p${index}`,
    display_name: `Player ${index}`,
    discord_username: `discord${index}`,
    created_at: '2026-10-21T18:02:00Z',
    ...extra,
  })

  it('shows Discord and request time, with "—" for legacy registrations', async () => {
    setPlayers([pending(1), pending(2, { discord_username: null })])
    await openAdministration()
    const row = (await screen.findByText('Player 1')).closest('tr')!
    expect(row).toHaveTextContent('discord1')
    expect(row).toHaveTextContent(/Oct 21/)
    expect(screen.getByText('Player 2').closest('tr')).toHaveTextContent('—')
    expect(screen.getByText('Editable: draft event')).toBeInTheDocument()
    expect(screen.getByText(/doesn't delete the request/)).toBeInTheDocument()
  })

  it('approves selected registrations and reports skipped ones', async () => {
    setPlayers([pending(1), pending(2), pending(3)])
    vi.mocked(api.approveSelectedPlayers).mockResolvedValue({ changed: 1, skipped: 1 })
    const user = await openAdministration()

    await user.click(await screen.findByRole('checkbox', { name: 'Select Player 1' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select Player 2' }))
    const bar = screen.getByRole('region', { name: 'Bulk actions' })
    expect(bar).toHaveTextContent('2 selected')
    await user.click(within(bar).getByRole('button', { name: 'Approve selected' }))

    expect(vi.mocked(api.approveSelectedPlayers).mock.calls[0][0]).toEqual({
      eventId: EVENT.id,
      playerIds: ['p1', 'p2'],
    })
    expect(
      await screen.findByText('1 approved. 1 skipped because it had already changed.'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Bulk actions' })).not.toBeInTheDocument()
  })

  it('selects the whole page and removes it after confirmation', async () => {
    setPlayers([pending(1), pending(2)])
    vi.mocked(api.removeSelectedPlayers).mockResolvedValue({ changed: 2, skipped: 0 })
    const user = await openAdministration()

    await user.click(await screen.findByRole('checkbox', { name: 'Select all' }))
    expect(screen.getByRole('checkbox', { name: 'Select Player 2' })).toBeChecked()
    await user.click(screen.getByRole('button', { name: 'Remove selected' }))
    const dialog = screen.getByRole('dialog', { name: 'Remove selected registrations?' })
    expect(dialog).toHaveTextContent('Remove 2 selected registrations?')
    await user.click(within(dialog).getByRole('button', { name: 'Confirm removal' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(vi.mocked(api.removeSelectedPlayers).mock.calls[0][0].playerIds).toEqual(['p1', 'p2'])
    expect(await screen.findByText('2 removed.')).toBeInTheDocument()
  })

  it('lets admins approve pending requests during the event (037)', async () => {
    vi.mocked(fetchEvents).mockImplementation(async (status) =>
      status === 'draft' ? [] : [{ ...EVENT, status: 'active' }],
    )
    setPlayers([pending(1)])
    vi.mocked(fetchSession).mockResolvedValue({ ...USER, is_admin: true })
    renderApp(<TeamsPage />, '/teams')
    const user = userEvent.setup()
    await screen.findByRole('option', { name: 'Summer Bingo · Active' })
    await user.selectOptions(screen.getByLabelText('Event'), EVENT.id)

    expect(await screen.findByText('Player 1')).toBeInTheDocument()
    expect(screen.getByText(/During the event/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Approve Player 1' })).toBeInTheDocument()
  })

  it('uses cards without multi-select on mobile', async () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockReturnValue({
        matches: false,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }),
    )
    setPlayers([pending(1), pending(2)])
    const user = await openAdministration()

    expect(await screen.findByRole('link', { name: 'Administration' })).toHaveAttribute(
      'href',
      '/admin',
    )
    expect(screen.getByRole('tab', { name: 'Pending 2' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText(/discord1 · Oct 21/)).toBeInTheDocument()
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Approve Player 1' }))
    expect(api.approvePlayer).toHaveBeenCalled()
    expect(screen.getByText('1–2 of 2')).toBeInTheDocument()
    vi.unstubAllGlobals()
  })
})

describe('participants and team balance (feature 023)', () => {
  const PAID_EVENT = { ...EVENT, buy_in: '5M gp' }
  const ADMIN = { id: 'admin-1', discord_id: '9', username: 'felps_', is_admin: true }
  const approved = (index: number, extra: Partial<Player> = {}): Player => ({
    ...PLAYER,
    id: `a${index}`,
    status: 'approved',
    display_name: `Player ${index}`,
    discord_username: `discord${index}`,
    account_id: `acc${index}`,
    activity: 'one_to_three_h',
    buy_in_status: 'pending',
    ...extra,
  })

  beforeEach(() => {
    vi.mocked(fetchEvents).mockImplementation(async (status) =>
      status === 'active' ? [] : [PAID_EVENT],
    )
    vi.mocked(api.fetchTeamBalance).mockResolvedValue({
      average_ehb: 900,
      teams: [
        {
          team_id: TEAM.id,
          name: 'Crabs',
          color: null,
          player_count: 6,
          boss_kc_total: 67605,
          ehb_total: 1100,
          captain: 'felps_',
          ehb_vs_average: 22,
          players_short: 0,
          balanced: false,
        },
        {
          team_id: 'team-2',
          name: 'Lobsters',
          color: null,
          player_count: 5,
          boss_kc_total: 40000,
          ehb_total: 880,
          captain: null,
          ehb_vs_average: -2,
          players_short: 1,
          balanced: true,
        },
      ],
    })
    vi.mocked(fetchAdministrators).mockResolvedValue([
      ADMIN,
      { ...ADMIN, id: 'admin-2', username: 'mod_bia' },
    ])
  })

  it('shows team balance cards against the average', async () => {
    await openAdministration()

    const crabs = await screen.findByRole('article', { name: 'Crabs' })
    expect(within(crabs).getByText('6 players')).toBeInTheDocument()
    expect(within(crabs).getByText('1,100')).toBeInTheDocument()
    expect(within(crabs).getByText('67,605')).toBeInTheDocument()
    expect(within(crabs).getByText('+22% vs average')).toBeInTheDocument()
    const lobsters = screen.getByRole('article', { name: 'Lobsters' })
    expect(within(lobsters).getByText('No captain')).toBeInTheDocument()
    expect(within(lobsters).getByText(/−2% vs average · 1 player short/)).toBeInTheDocument()
    expect(screen.getByText(/average EHB per team 900/)).toBeInTheDocument()
  })

  it('lists experience, wishes, role and buy-in for each participant', async () => {
    setPlayers(
      [
        approved(1, {
          alt_count: 2,
          boss_kc_total: 17950,
          ehb_total: 845.2,
          timezone: 'America/Sao_Paulo',
          teammates: ['Druid Duda'],
          role: 'reviewer',
          buy_in_status: 'paid',
          buy_in_admin_name: 'felps_',
        }),
        approved(2, { account_id: null, buy_in_status: null, activity: null }),
      ].map((player) => ({ ...player, status: 'pending' as const })),
    )
    await openAdministration()

    const row = (await screen.findByText('Player 1')).closest('tr')!
    expect(row).toHaveTextContent('discord1 · main + 2 alts')
    expect(row).toHaveTextContent('Sao Paulo')
    expect(row).toHaveTextContent('1–3 h/day')
    expect(row).toHaveTextContent('17,950')
    expect(row).toHaveTextContent('845.2')
    expect(row).toHaveTextContent('Druid Duda')
    expect(within(row).getByText('Reviewer')).toBeInTheDocument()
    expect(within(row).getByText('Paid')).toBeInTheDocument()
    expect(within(row).getByText('to felps_')).toBeInTheDocument()
    expect(screen.getByText('Sorted by EHB total ↓')).toBeInTheDocument()
  })

  it('edits role and buy-in, recording who received the payment', async () => {
    setPlayers([approved(1, { status: 'pending', team_id: TEAM.id })])
    vi.mocked(fetchSession).mockResolvedValue(ADMIN)
    vi.mocked(api.updateParticipation)
      .mockRejectedValueOnce(
        new AxiosError('conflict', '409', undefined, undefined, {
          status: 409,
          data: { detail: 'This team already has a captain' },
        } as never),
      )
      .mockResolvedValueOnce(approved(1))
    renderApp(<TeamsPage />, '/teams')
    const user = userEvent.setup()
    await screen.findByRole('option', { name: 'Summer Bingo · Draft' })
    await user.selectOptions(screen.getByLabelText('Event'), EVENT.id)
    await user.click(await screen.findByRole('button', { name: 'Edit Player 1' }))

    const dialog = screen.getByRole('dialog', { name: 'Edit Player 1' })
    await user.selectOptions(within(dialog).getByLabelText('Role'), 'captain')
    await user.selectOptions(within(dialog).getByLabelText('Buy-in'), 'paid')
    const receiver = await within(dialog).findByLabelText('Received by')
    expect(receiver).toHaveValue('admin-1')
    await user.selectOptions(receiver, 'admin-2')
    // Bosses the player does (084), sent in the list's order.
    const bosses = within(dialog).getByRole('group', { name: 'Bosses they do' })
    await user.click(within(bosses).getByRole('checkbox', { name: 'Theatre of Blood' }))
    await user.click(within(bosses).getByRole('checkbox', { name: 'Doom of Mokhaiotl' }))
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))

    expect(await within(dialog).findByText('This team already has a captain.')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Player 1 updated.')).toBeInTheDocument()
    expect(vi.mocked(api.updateParticipation).mock.calls[1][0]).toEqual({
      eventId: EVENT.id,
      playerId: 'a1',
      payload: {
        role: 'captain',
        buy_in_status: 'paid',
        buy_in_admin_id: 'admin-2',
        bosses: ['doom_of_mokhaiotl', 'theatre_of_blood'],
      },
    })
  })

  it('shows the WOM tier and lets an admin override it (069)', async () => {
    setPlayers([
      approved(1, {
        status: 'pending',
        tier: 'end',
        tier_suggested: 'mid',
        tier_overridden: true,
      }),
    ])
    vi.mocked(fetchSession).mockResolvedValue(ADMIN)
    vi.mocked(api.updateParticipation).mockResolvedValue(approved(1))
    vi.mocked(api.setPlayerTier).mockResolvedValue({ tier: 'mid', tier_overridden: false })
    renderApp(<TeamsPage />, '/teams')
    const user = userEvent.setup()
    await screen.findByRole('option', { name: 'Summer Bingo · Draft' })
    await user.selectOptions(screen.getByLabelText('Event'), EVENT.id)

    const row = (await screen.findByText('Player 1')).closest('tr')!
    expect(within(row).getByText('End game')).toBeInTheDocument()
    expect(within(row).getByText('WOM suggests: Mid game')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Edit Player 1' }))
    const dialog = screen.getByRole('dialog', { name: 'Edit Player 1' })
    const tier = within(dialog).getByLabelText(/Progression/)
    expect(tier).toHaveValue('end')
    // Late game sits between Mid and End game (081).
    expect(
      within(tier)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(expect.arrayContaining(['Mid game', 'Late game', 'End game']))
    await user.selectOptions(tier, '')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))

    expect(await screen.findByText('Player 1 updated.')).toBeInTheDocument()
    expect(api.setPlayerTier).toHaveBeenCalledWith(
      { eventId: EVENT.id, playerId: 'a1', tier: null },
      expect.anything(),
    )
  })
})
