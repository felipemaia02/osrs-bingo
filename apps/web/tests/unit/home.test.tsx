import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '../../src/lib/i18n'
import i18n from '../../src/lib/i18n'
import { fetchSession } from '../../src/features/auth/api/authApi'
import { fetchPublicBoard } from '../../src/features/boards/api/boardsApi'
import type { EventBoard } from '../../src/features/boards/types'
import { fetchEvents } from '../../src/features/events/api/eventsApi'
import type { BingoEvent } from '../../src/features/events/types'
import { HomePage } from '../../src/features/home/pages/HomePage'
import { fetchOwnTeamScore, fetchPodium } from '../../src/features/scoring/api/scoringApi'
import type { TeamScore } from '../../src/features/scoring/types'
import { fetchOwnSubmissions } from '../../src/features/submissions/api/submissionsApi'
import { fetchOwnTeamHome } from '../../src/features/team/api/teamHomeApi'
import { fetchOwnRegistration } from '../../src/features/teams/api/teamsApi'
import { renderApp } from '../render'

vi.mock('../../src/features/team/api/teamHomeApi', () => ({ fetchOwnTeamHome: vi.fn() }))

const DAY_MS = 86_400_000
const EVENT: BingoEvent = {
  id: 'event-1',
  name: 'Autumn Bingo 2026',
  description: null,
  status: 'active',
  start_at: new Date(Date.now() - DAY_MS).toISOString(),
  end_at: new Date(Date.now() + 3 * DAY_MS + 60_000).toISOString(),
  created_at: '2026-10-01T12:00:00Z',
  updated_at: '2026-10-01T12:00:00Z',
}

const SCORE = {
  event_id: EVENT.id,
  team_id: 'sa',
  team_name: 'Saradomin',
  team_color: '#2F5592',
  total: 55,
  completed_tiles: 3,
  tile_count: 9,
} as TeamScore

beforeEach(async () => {
  vi.clearAllMocks()
  await i18n.changeLanguage('en')
  vi.mocked(fetchEvents).mockResolvedValue([EVENT])
})

describe('Home page (052)', () => {
  it('welcomes visitors with the event, how it works, login and the clan links', async () => {
    vi.mocked(fetchSession).mockResolvedValue(null as never)
    renderApp(<HomePage />, '/')

    expect(
      await screen.findByRole('heading', { name: 'Welcome to OSRS Bingo', level: 1 }),
    ).toBeInTheDocument()
    const event = await screen.findByRole('region', { name: 'Autumn Bingo 2026 is live' })
    expect(event).toHaveTextContent('Live now')
    expect(event).toHaveTextContent('Ends in 3 d')
    expect(within(event).getByRole('link', { name: 'Open board' })).toHaveAttribute(
      'href',
      '/board',
    )
    const how = screen.getByRole('region', { name: 'How it works' })
    expect(within(how).getAllByRole('listitem')).toHaveLength(4)
    expect(within(how).getByRole('link', { name: 'Log in with Discord' })).toHaveAttribute(
      'href',
      '/login',
    )
    expect(within(how).getByRole('link', { name: 'Clan Discord' })).toHaveAttribute(
      'href',
      'https://discord.gg/kBabY3QW6h',
    )
    expect(screen.queryByRole('region', { name: 'My team' })).toBeNull()
  })

  it('summarizes the own team and the next steps for a player on a team', async () => {
    vi.mocked(fetchSession).mockResolvedValue({
      id: 'user-1',
      discord_id: '1',
      username: 'Hal',
      is_admin: false,
    })
    vi.mocked(fetchOwnRegistration).mockResolvedValue({
      id: 'p1',
      event_id: EVENT.id,
      team_id: 'sa',
      display_name: 'Holy Hal',
      status: 'approved',
    } as never)
    vi.mocked(fetchOwnTeamScore).mockResolvedValue(SCORE)
    vi.mocked(fetchOwnTeamHome).mockResolvedValue({
      event_id: EVENT.id,
      team_id: 'sa',
      team_name: 'Saradomin',
      team_color: null,
      emblem_url: null,
      members: [
        {
          player_id: 'p1',
          display_name: 'Holy Hal',
          discord_username: 'hal',
          role: null,
          timezone: null,
          activity: null,
          position: 2,
          tied: false,
          points: 12.5,
          drop_count: 4,
        },
      ],
      recent_drops: [],
    })
    vi.mocked(fetchOwnSubmissions).mockResolvedValue({
      items: [],
      counts: { all: 5, pending: 2, accepted: 2, rejected: 1 },
    })
    renderApp(<HomePage />, '/')

    expect(
      await screen.findByRole('heading', { name: 'Welcome back, Hal', level: 1 }),
    ).toBeInTheDocument()
    const team = await screen.findByRole('region', { name: 'My team' })
    expect(team).toHaveTextContent('Saradomin')
    expect(team).toHaveTextContent('Score 55')
    expect(team).toHaveTextContent('Tiles done3/9')
    expect(await within(team).findByText('2nd')).toBeInTheDocument()
    expect(team).toHaveTextContent('My points12.5')
    expect(within(team).getByRole('link', { name: 'Open My team' })).toHaveAttribute(
      'href',
      '/team',
    )

    const next = screen.getByRole('region', { name: 'Next steps' })
    expect(await within(next).findByText('2 submissions waiting for review')).toBeInTheDocument()
    expect(within(next).getByText('1 submission rejected')).toBeInTheDocument()
    expect(within(next).getByRole('link', { name: 'Submit a drop' })).toBeInTheDocument()
    // Players on a team don't need the introduction.
    expect(screen.queryByRole('region', { name: 'How it works' })).toBeNull()
  })

  it('says when no event is open', async () => {
    vi.mocked(fetchEvents).mockResolvedValue([])
    renderApp(<HomePage />, '/')

    expect(await screen.findByText(/No event is open right now./)).toBeInTheDocument()
  })
})

const PLAYER = { id: 'p1', event_id: EVENT.id, team_id: null, display_name: 'Thunder Crab' }
const USER = { id: 'user-1', discord_id: '1', username: 'Crab', is_admin: false }
const DRAFT: BingoEvent = {
  ...EVENT,
  id: 'draft-1',
  name: 'Winter Bingo',
  status: 'draft',
  registration_open: true,
  start_at: new Date(Date.now() + 5 * DAY_MS).toISOString(),
  end_at: new Date(Date.now() + 12 * DAY_MS).toISOString(),
}

describe('Events and rules on the home page (068)', () => {
  beforeEach(() => {
    vi.mocked(fetchSession).mockResolvedValue(USER)
    vi.mocked(fetchOwnRegistration).mockResolvedValue(null)
  })

  it('shows the active event in one line and the draft only as the join banner', async () => {
    vi.mocked(fetchEvents).mockResolvedValue([DRAFT, EVENT])
    renderApp(<HomePage />, '/')

    expect(
      await screen.findByRole('region', { name: 'Autumn Bingo 2026 is live' }),
    ).toBeInTheDocument()
    expect(
      await screen.findByRole('region', { name: 'Registration open: Winter Bingo' }),
    ).toBeInTheDocument()
    // No separate card for the draft (068 revision 1).
    expect(screen.queryByRole('region', { name: 'Winter Bingo' })).toBeNull()
    expect(fetchEvents).toHaveBeenCalledWith(['active', 'draft'])
  })

  it('invites a player who has not joined from the banner', async () => {
    vi.mocked(fetchEvents).mockResolvedValue([DRAFT])
    renderApp(<HomePage />, '/')

    const banner = await screen.findByRole('region', { name: 'Registration open: Winter Bingo' })
    expect(within(banner).getByRole('link', { name: 'Join the bingo' })).toHaveAttribute(
      'href',
      `/events/${DRAFT.id}/join`,
    )
    expect(banner).toHaveTextContent('Starts in 5 d')
  })

  it('asks visitors to log in to join', async () => {
    vi.mocked(fetchSession).mockResolvedValue(null as never)
    vi.mocked(fetchEvents).mockResolvedValue([DRAFT])
    renderApp(<HomePage />, '/')

    const banner = await screen.findByRole('region', { name: 'Registration open: Winter Bingo' })
    expect(within(banner).getByRole('link', { name: 'Log in with Discord' })).toHaveAttribute(
      'href',
      '/login',
    )
  })

  it('offers joining an active event only while registrations are open (085)', async () => {
    vi.mocked(fetchEvents).mockResolvedValue([{ ...EVENT, registration_open: true }])
    renderApp(<HomePage />, '/')

    const banner = await screen.findByRole('region', {
      name: 'Registration open: Autumn Bingo 2026',
    })
    expect(within(banner).getByRole('link', { name: 'Join the bingo' })).toHaveAttribute(
      'href',
      `/events/${EVENT.id}/join`,
    )
  })

  it('shows the registration in the banner once joined', async () => {
    vi.mocked(fetchEvents).mockResolvedValue([DRAFT])
    vi.mocked(fetchOwnRegistration).mockResolvedValue({
      ...PLAYER,
      event_id: DRAFT.id,
      status: 'pending',
      account_id: 'acc-1',
      buy_in_status: 'pending',
    } as never)
    renderApp(<HomePage />, '/')

    expect(await screen.findByText('Registration pending approval')).toBeInTheDocument()
    expect(screen.getByText('Playing as')).toBeInTheDocument()
    expect(screen.getByText('Buy-in not paid yet')).toBeInTheDocument()
    const banner = screen.getByRole('region', { name: 'Registration open: Winter Bingo' })
    expect(banner).toHaveTextContent("You're registered.")
    expect(within(banner).queryByRole('link', { name: 'Join the bingo' })).toBeNull()
  })

  it('lets a removed player join again (047)', async () => {
    vi.mocked(fetchEvents).mockResolvedValue([DRAFT])
    vi.mocked(fetchOwnRegistration).mockResolvedValue({
      ...PLAYER,
      event_id: DRAFT.id,
      status: 'removed',
    } as never)
    renderApp(<HomePage />, '/')

    const banner = await screen.findByRole('region', { name: 'Registration open: Winter Bingo' })
    expect(within(banner).getByRole('link', { name: 'Join the bingo' })).toBeInTheDocument()
  })

  it('shows the rules at a glance and opens all of them in a modal', async () => {
    vi.mocked(fetchEvents).mockResolvedValue([
      {
        ...EVENT,
        buy_in: '5M gp',
        rules_text: 'Screenshots must show the chat timestamp.',
        rules_addenda: [{ text: 'Pets count once.', added_at: '2026-10-03T12:00:00Z' }],
      },
    ])
    vi.mocked(fetchPublicBoard).mockResolvedValue({ row_bonus: 50, column_bonus: 40 } as never)
    const user = userEvent.setup()
    renderApp(<HomePage />, '/')

    const rules = await screen.findByRole('region', { name: 'Rules' })
    expect(within(rules).getAllByRole('listitem')).toHaveLength(8)
    // DropTracker screenshot minimum (083).
    expect(within(rules).getByText(/minimum screenshot value/)).toHaveTextContent('30k gp')
    expect(
      within(rules).getByText(/How to pay is explained in the event rules/),
    ).toBeInTheDocument()
    expect(within(rules).queryByText(/paid to an admin/i)).toBeNull()
    await user.click(within(rules).getByRole('button', { name: 'Read all rules' }))

    const dialog = screen.getByRole('dialog', { name: 'Rules' })
    expect(within(dialog).getByRole('region', { name: 'The basics' })).toBeInTheDocument()
    const scoring = within(dialog).getByRole('region', { name: 'Scoring' })
    expect(await within(scoring).findByText('+50')).toBeInTheDocument()
    expect(within(scoring).getByText('+40')).toBeInTheDocument()
    const own = within(dialog).getByRole('region', { name: 'Event rules' })
    expect(own).toHaveTextContent('Screenshots must show the chat timestamp.')
    expect(own).toHaveTextContent('Pets count once.')
    await user.click(within(dialog).getAllByRole('button', { name: 'Close' })[0])
    expect(screen.queryByRole('dialog', { name: 'Rules' })).toBeNull()
  })

  it.each([
    ['pt', 'Inscrição aguardando aprovação'],
    ['es', 'Inscripción pendiente de aprobación'],
  ])('localizes the registration in %s', async (language, text) => {
    await i18n.changeLanguage(language)
    vi.mocked(fetchEvents).mockResolvedValue([DRAFT])
    vi.mocked(fetchOwnRegistration).mockResolvedValue({
      ...PLAYER,
      event_id: DRAFT.id,
      status: 'pending',
    } as never)
    renderApp(<HomePage />, '/')
    expect(await screen.findByText(text)).toBeInTheDocument()
  })
})

describe('Finished event podium (071)', () => {
  const FINISHED: BingoEvent = {
    ...EVENT,
    id: 'done-1',
    name: 'Summer Bingo',
    status: 'finished',
    finished_at: new Date(Date.now() - 2 * DAY_MS).toISOString(),
  }
  const team = (position: number, name: string, total: number) => ({
    position,
    tied: false,
    team_id: name.toLowerCase(),
    team_name: name,
    team_color: null,
    total,
    completed_tiles: position * 2,
    completed_lines: 3 - position,
    members: [`${name} player`],
    captain: `${name} captain`,
    captain_id: `${name.toLowerCase()}-cap`,
    character_version: position === 1 ? 'v1' : null,
    tiles: [
      {
        position: 1,
        complete: position === 1,
        progress: position === 1 ? 2 : 0.5,
        requirement: 2,
        drops:
          position === 1
            ? [{ name: 'Unique', player: 'Holy Hal', quantity: 2, progress: 2, manual: false }]
            : position === 2
              ? [{ name: null, player: null, quantity: 1, progress: 0.5, manual: true }]
              : [],
      },
      { position: 2, complete: false, progress: 0, requirement: 2, drops: [] },
    ],
  })
  const card = (name: string) => ({
    card_id: name,
    card_revision: 1,
    slug: name,
    name,
    description: null,
    difficulty: 'Low',
    tile_score: 5,
    completion_requirement: 2,
    drops: [],
    wiki_image: null,
    fallback_image_accepted: true,
    rule_note: null,
  })
  const BOARD = {
    event_id: 'done-1',
    status: 'published',
    revision: 1,
    rows: 1,
    columns: 1,
    positions: [
      { position: 1, row: 1, column: 1, card: card('Barrows') },
      { position: 2, row: 2, column: 1, bonus: true, card: card('Nex') },
    ],
  } as unknown as EventBoard
  const PODIUM = {
    event_id: FINISHED.id,
    event_name: FINISHED.name,
    start_at: FINISHED.start_at,
    end_at: FINISHED.end_at,
    finished_at: FINISHED.finished_at!,
    final: true,
    teams: [team(1, 'Saradomin', 320), team(2, 'Zamorak', 250), team(3, 'Guthix', 90)],
    contributors: [],
    infographics: [],
    fixed: [],
    images: [],
    gp_made: [],
    gp_players: [],
    logos: [],
  }
  const contributor = (name: string, team_id: string, contribution: number) => ({
    player_id: name,
    display_name: name,
    team_id,
    contribution,
    team_share: contribution / 100,
    tier: contribution > 20 ? ('end' as const) : null,
    character_version: contribution > 20 ? 'c1' : null,
  })

  beforeEach(() => {
    vi.mocked(fetchPublicBoard).mockResolvedValue(BOARD)
    vi.mocked(fetchSession).mockResolvedValue(null as never)
    vi.mocked(fetchEvents).mockImplementation(async (status) =>
      status === 'finished' ? [FINISHED] : [],
    )
  })

  it('celebrates the champion and the top 3 for everyone', async () => {
    vi.mocked(fetchPodium).mockResolvedValue(PODIUM)
    renderApp(<HomePage />, '/')

    const podium = await screen.findByRole('region', { name: 'Summer Bingo' })
    expect(podium).toHaveTextContent('Bingo finished')
    expect(podium).toHaveTextContent('Final results')
    const places = within(podium).getAllByRole('listitem')
    expect(places[0]).toHaveTextContent('ChampionSaradomin320')
    expect(places[1]).toHaveTextContent('2ndZamorak250')
    expect(places[2]).toHaveTextContent('3rdGuthix90')
    expect(places[0]).toHaveTextContent('2 tiles · 2 bingos')
    expect(fetchPodium).toHaveBeenCalledWith(FINISHED.id)
  })

  it("shows the captain's character, and the team without one when it can't load (125)", async () => {
    vi.mocked(fetchPodium).mockResolvedValue(PODIUM)
    renderApp(<HomePage />, '/')

    const image = await screen.findByRole('img', {
      name: 'Saradomin captain, captain of Saradomin',
    })
    expect(image).toHaveAttribute(
      'src',
      expect.stringContaining('/events/done-1/podium/players/saradomin-cap/character?v=v1'),
    )
    expect(screen.queryByRole('img', { name: /captain of Zamorak/ })).toBeNull()
    fireEvent.error(image)
    expect(screen.queryByRole('img', { name: /captain of/ })).toBeNull()
    expect(screen.getByRole('region', { name: 'Summer Bingo' })).toHaveTextContent('Saradomin320')
  })

  it('marks the tiles each team completed and opens their details (125)', async () => {
    vi.mocked(fetchPodium).mockResolvedValue(PODIUM)
    renderApp(<HomePage />, '/')
    const user = userEvent.setup()

    const barrows = await screen.findByRole('button', {
      name: 'Barrows, Easy, 5 pts. Completed by Saradomin',
    })
    expect(barrows.querySelectorAll('[data-done="true"]')).toHaveLength(1)
    expect(barrows.querySelectorAll('[data-done="false"]')).toHaveLength(2)
    const bonus = screen.getByRole('group', { name: 'Bonus cards' })
    expect(
      within(bonus).getByRole('button', { name: /Nex.*Not completed by any podium team/ }),
    ).toBeInTheDocument()

    await user.click(barrows)
    const dialog = screen.getByRole('dialog', { name: 'Barrows' })
    const results = within(dialog).getByRole('list', { name: 'Result by team' })
    expect(results).toHaveTextContent('SaradominCompletedZamorak0.5 of 2Guthix0.5 of 2')
    expect(
      within(dialog).getByRole('list', { name: 'Drops of Saradomin that counted' }),
    ).toHaveTextContent('2× UniqueHoly Hal')
    await user.click(within(dialog).getByRole('button', { name: 'Zamorak' }))
    expect(dialog).toHaveTextContent('Manual progress +0.5')

    await user.keyboard('{ArrowRight}')
    const next = screen.getByRole('dialog', { name: 'Nex' })
    expect(next).toHaveTextContent('No drops counted for Zamorak on this tile.')
    await user.click(within(next).getByRole('button', { name: 'Previous tile' }))
    expect(screen.getByRole('dialog', { name: 'Barrows' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('shows a team infographic with its drops on request, else the drops (126)', async () => {
    vi.mocked(fetchPodium).mockResolvedValue({
      ...PODIUM,
      infographics: [{ id: 'i1', team_id: 'saradomin', position: 1, version: 'v9' }],
    })
    renderApp(<HomePage />, '/')
    const user = userEvent.setup()

    expect(await screen.findByRole('button', { name: /^Nex/ })).not.toHaveAccessibleName(
      /infographic/,
    )
    await user.click(await screen.findByRole('button', { name: /^Barrows.*Has an infographic/ }))
    const dialog = screen.getByRole('dialog', { name: 'Barrows' })
    const image = within(dialog).getByRole('img', { name: 'Infographic of Saradomin on Barrows' })
    expect(image).toHaveAttribute(
      'src',
      expect.stringContaining('/events/done-1/podium/infographics/i1?v=v9'),
    )
    expect(within(dialog).queryByRole('list', { name: /Drops of/ })).toBeNull()
    await user.click(within(dialog).getByRole('button', { name: 'Show drops' }))
    expect(within(dialog).getByRole('list', { name: /Drops of Saradomin/ })).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Zamorak' }))
    expect(within(dialog).queryByRole('img', { name: /Infographic/ })).toBeNull()
    expect(dialog).toHaveTextContent('Manual progress +0.5')
  })

  it("shows the drops when the infographic can't load, and no extras without images (126)", async () => {
    vi.mocked(fetchPodium).mockResolvedValue({
      ...PODIUM,
      infographics: [{ id: 'i1', team_id: 'saradomin', position: 1, version: 'v9' }],
    })
    renderApp(<HomePage />, '/')
    await userEvent.setup().click(await screen.findByRole('button', { name: /^Barrows/ }))

    fireEvent.error(screen.getByRole('img', { name: /Infographic of/ }))
    expect(screen.getByRole('list', { name: /Drops of Saradomin/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Show drops' })).toBeNull()
    expect(screen.queryByRole('tablist')).toBeNull()
  })

  it('shows a tab for each result that has content (127)', async () => {
    vi.mocked(fetchPodium).mockResolvedValue({
      ...PODIUM,
      contributors: [contributor('Hal', 'saradomin', 40)],
      fixed: [
        { id: 'f1', slot: 'honourable', version: 'v1' },
        { id: 'f2', slot: 'driest_individual', version: 'v2' },
      ],
      images: [
        { id: 'i2', title: 'Most EHB', version: 'v3', card_version: 'c3' },
        { id: 'i3', title: 'Luck', version: 'v4', card_version: null },
      ],
    })
    renderApp(<HomePage />, '/')
    const user = userEvent.setup()

    const tabs = await screen.findAllByRole('tab')
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      'Board stats',
      'Point contributors',
      'Honourable drops',
      'Driest moments',
      'Interesting stats',
    ])
    expect(await screen.findByRole('button', { name: /^Barrows/ })).toBeInTheDocument()

    await user.click(tabs[1])
    await user.keyboard('{ArrowRight}')
    expect(tabs[2]).toHaveFocus()
    const drops = screen.getByRole('img', { name: 'Honourable drops' })
    expect(drops).toHaveAttribute(
      'src',
      expect.stringContaining('/events/done-1/podium/infographics/f1?v=v1'),
    )
    expect(screen.queryByRole('button', { name: /^Barrows/ })).toBeNull()
    fireEvent.error(drops)
    expect(screen.getByText("This image couldn't be loaded.")).toBeInTheDocument()

    await user.click(tabs[3])
    expect(screen.getByRole('img', { name: 'Driest moments: Individual' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Team' })).toBeNull()

    await user.click(tabs[4])
    const box = screen.getByRole('button', { name: 'Most EHB' })
    expect(box.querySelector('img')?.src).toContain('/i2?v=c3')
    expect(screen.getByRole('button', { name: 'Luck' }).querySelector('img')?.src).toContain(
      '/i3?v=v4',
    )
    await user.click(box)
    expect(
      within(screen.getByRole('dialog', { name: 'Most EHB' })).getByRole('img', {
        name: 'Most EHB',
      }),
    ).toHaveAttribute('src', expect.stringContaining('/podium/infographics/i2?v=v3'))
  })

  it("shows each team's GP (127)", async () => {
    vi.mocked(fetchPodium).mockResolvedValue({
      ...PODIUM,
      gp_made: [
        { team_id: 'zamorak', amount: 3_489_900_000 },
        { team_id: 'saradomin', amount: 750_000_000 },
      ],
    })
    renderApp(<HomePage />, '/')
    await userEvent.setup().click(await screen.findByRole('tab', { name: 'GP made' }))
    const cards = within(screen.getByRole('tabpanel')).getAllByRole('listitem')
    expect(cards.map((card) => card.textContent)).toEqual(['Zamorak3.48B', 'Saradomin750M'])
  })

  it('shows the GP of the top 10 players, everyone on click, and finds a name (130)', async () => {
    const players = Array.from({ length: 12 }, (_, index) => ({
      name: `Player ${index + 1}`,
      team_name: index === 11 ? null : 'Guthix',
      team_color: null,
      // The second and the third made the same.
      amount: (index === 2 ? 11 : 12 - index) * 1_000_000,
      player_id: null,
      character_version: null,
      tier: null,
      items: [],
    }))
    vi.mocked(fetchPodium).mockResolvedValue({ ...PODIUM, gp_players: players })
    renderApp(<HomePage />, '/')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('tab', { name: 'GP made' }))
    const panel = within(screen.getByRole('tabpanel'))
    const places = () =>
      panel
        .getAllByRole('row')
        .slice(1)
        .map((row) => within(row).getAllByRole('cell')[0].textContent)

    expect(places()).toEqual(['1', '2', '2', '4', '5', '6', '7', '8', '9', '10'])
    await user.click(panel.getByRole('button', { name: 'Show all (12)' }))
    expect(places()).toHaveLength(12)
    await user.click(panel.getByRole('button', { name: 'Show top 10' }))
    expect(places()).toHaveLength(10)
    await user.type(panel.getByRole('searchbox', { name: 'Find a player' }), 'player 12')
    expect(places()).toEqual(['12'])
    expect(panel.queryByRole('button', { name: /Show/ })).toBeNull()
  })

  it("shows the players' characters, tiers and top items (131)", async () => {
    vi.mocked(fetchPodium).mockResolvedValue({
      ...PODIUM,
      gp_players: [
        {
          name: 'Ozzy',
          team_name: 'Guthix',
          team_color: null,
          amount: 9_000_000,
          player_id: 'p9',
          character_version: 'c9',
          tier: 'late',
          items: [
            { name: 'Seers ring', quantity: 2, amount: 4_000_000, icon_url: 'https://wiki/s.png' },
            { name: 'Mystery', quantity: 1, amount: 1_000_000, icon_url: null },
            { name: 'Coal', quantity: 1, amount: 900, icon_url: null },
            { name: 'Bones', quantity: 1, amount: 100, icon_url: null },
          ],
        },
      ],
    })
    renderApp(<HomePage />, '/')
    await userEvent.setup().click(await screen.findByRole('tab', { name: 'GP made' }))
    const panel = within(screen.getByRole('tabpanel'))
    expect(panel.getByRole('columnheader', { name: 'Top items' })).toBeInTheDocument()
    const [, row] = panel.getAllByRole('row')
    const sources = [...row.querySelectorAll('img')].map((image) => image.src)
    expect(sources[0]).toContain('/podium/players/p9/character?v=c9')
    expect(sources).toContain('https://wiki/s.png')
    expect(row).toHaveTextContent('Late game')
    const cells = within(row).getAllByRole('cell')
    expect(cells[2]).toHaveTextContent('9M')
    const drops = within(cells[3])
    const names = () => drops.getAllByRole('listitem').map((item) => item.textContent)
    expect(names()).toEqual(['Seers ring x24M', 'MYMystery1M', 'COCoal900'])
    await userEvent.click(drops.getByRole('button', { name: 'Show all drops (4)' }))
    expect(names()).toHaveLength(4)
    await userEvent.click(drops.getByRole('button', { name: 'Show top 3' }))
    expect(names()).toHaveLength(3)
  })

  it('filters the GP of the players by team and type, and shows the team logos (132)', async () => {
    const row = (name: string, team: string | null, tier: 'late' | 'mid', amount: number) => ({
      name,
      team_name: team,
      team_color: null,
      amount,
      player_id: null,
      character_version: null,
      tier,
      items: [],
    })
    vi.mocked(fetchPodium).mockResolvedValue({
      ...PODIUM,
      gp_made: [{ team_id: 'zamorak', amount: 9 }],
      logos: [{ id: 'l1', team_id: 'zamorak', version: 'v1' }],
      gp_players: [
        row('Ana', 'Guthix', 'late', 4),
        row('Bob', 'Zamorak', 'mid', 3),
        row('Cid', 'Zamorak', 'late', 2),
        row('Dan', null, 'late', 1),
      ],
    })
    renderApp(<HomePage />, '/')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('tab', { name: 'GP made' }))
    const panel = within(screen.getByRole('tabpanel'))
    expect(panel.getByRole('listitem').querySelector('img')?.src).toContain(
      '/podium/infographics/l1?v=v1',
    )
    const teams = within(panel.getByRole('group', { name: 'Team' })).getAllByRole('button')
    expect(teams.map((team) => team.textContent)).toEqual(['All teams', 'Zamorak', 'Guthix'])
    const rows = () =>
      panel
        .getAllByRole('row')
        .slice(1)
        .map((item) => within(item).getAllByRole('cell')[0].textContent)
    await user.click(teams[1])
    expect(rows()).toEqual(['2', '3'])
    expect(panel.getByRole('status')).toHaveTextContent('2 players')
    await user.click(panel.getByRole('button', { name: 'Late game' }))
    expect(rows()).toEqual(['3'])
    await user.click(teams[2])
    await user.click(panel.getByRole('button', { name: 'Mid game' }))
    expect(panel.getByText('No players match these filters.')).toBeInTheDocument()
  })

  it('shows the team logo wherever the page names the team, and the dot without one (133)', async () => {
    vi.mocked(fetchPodium).mockResolvedValue({
      ...PODIUM,
      contributors: [contributor('Hal', 'saradomin', 9), contributor('Pete', 'zamorak', 4)],
      logos: [{ id: 'l1', team_id: 'zamorak', version: 'v1' }],
    })
    renderApp(<HomePage />, '/')
    const isLogo = (image: Element) =>
      (image as HTMLImageElement).src.includes('infographics/l1?v=v1')
    const logosIn = (element: Element) => [...element.querySelectorAll('img')].filter(isLogo)
    const podium = await screen.findByRole('region', { name: 'Summer Bingo' })
    const [saradomin, zamorak] = within(podium).getAllByRole('listitem')
    // Large behind the captain and small beside the name.
    expect(logosIn(zamorak)).toHaveLength(2)
    expect(logosIn(saradomin)).toHaveLength(0)

    const user = userEvent.setup()
    await user.click(await screen.findByRole('tab', { name: 'Point contributors' }))
    const panel = within(screen.getByRole('tabpanel'))
    const chip = panel.getByRole('button', { name: 'Zamorak' })
    expect(logosIn(chip)).toHaveLength(1)
    const row = (name: RegExp) =>
      panel.getAllByRole('row').find((item) => name.test(item.textContent!))!
    expect(logosIn(row(/Zamorak/))).toHaveLength(1)
    expect(logosIn(row(/Saradomin/))).toHaveLength(0)
    expect(row(/Saradomin/).querySelector('[data-done]')).not.toBeNull()

    fireEvent.error(logosIn(row(/Zamorak/))[0])
    expect(logosIn(row(/Zamorak/))).toHaveLength(0)
    expect(row(/Zamorak/).querySelector('[data-done]')).not.toBeNull()
  })

  it('chooses between the driest teams and players when both were sent (127)', async () => {
    vi.mocked(fetchPodium).mockResolvedValue({
      ...PODIUM,
      fixed: [
        { id: 'f1', slot: 'driest_team', version: 'v1' },
        { id: 'f2', slot: 'driest_individual', version: 'v2' },
      ],
    })
    renderApp(<HomePage />, '/')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('tab', { name: 'Driest moments' }))
    expect(screen.getByRole('img', { name: 'Driest moments: Team' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Individual' }))
    expect(screen.getByRole('img', { name: 'Driest moments: Individual' })).toBeInTheDocument()
  })

  it('lists and filters the point contributors (127)', async () => {
    vi.mocked(fetchPodium).mockResolvedValue({
      ...PODIUM,
      contributors: [
        contributor('Holy Hal', 'saradomin', 62.5),
        contributor('Tumékén', 'zamorak', 30),
        contributor('Zero Zed', 'saradomin', 0),
      ],
    })
    renderApp(<HomePage />, '/')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('tab', { name: 'Point contributors' }))

    const panel = screen.getByRole('tabpanel')
    const names = () =>
      within(panel)
        .getAllByRole('row')
        .slice(1)
        .map((row) => within(row).getAllByRole('cell')[1].textContent)
    expect(panel).toHaveTextContent('Top contributor · SaradominHoly Hal62.5 pts')
    expect(panel).not.toHaveTextContent('Top contributor · Guthix')
    expect(names()).toEqual(['Holy HalSaradomin', 'TumékénZamorak', '?Zero ZedSaradomin'])
    expect(within(panel).getAllByRole('row')[1]).toHaveTextContent('End game62.562.5% of team')
    expect(panel.querySelector('td img')).toHaveAttribute(
      'src',
      expect.stringContaining('/events/done-1/podium/players/Holy Hal/character?v=c1'),
    )

    await user.click(within(panel).getByRole('button', { name: 'Saradomin' }))
    expect(names()).toEqual(['Holy HalSaradomin', '?Zero ZedSaradomin'])
    await user.click(within(panel).getByRole('button', { name: 'End game' }))
    expect(within(panel).getByRole('status')).toHaveTextContent('1 player')
    await user.click(within(panel).getByRole('button', { name: 'All teams' }))
    await user.type(within(panel).getByLabelText('Find a player'), 'tumeken')
    expect(names()).toEqual(['TumékénZamorak'])
    await user.type(within(panel).getByLabelText('Find a player'), 'x')
    expect(panel).toHaveTextContent('No players match these filters.')
  })

  it('leaves only the live event beside the result, and the usual home without one (125)', async () => {
    vi.mocked(fetchEvents).mockImplementation(async (status) =>
      status === 'finished'
        ? [FINISHED]
        : [
            { ...EVENT, id: 'live', name: 'Live bingo', status: 'active' },
            { ...EVENT, id: 'next', name: 'Next bingo', status: 'draft', registration_open: true },
          ],
    )
    vi.mocked(fetchPodium).mockResolvedValue(PODIUM)
    const { unmount } = renderApp(<HomePage />, '/')

    const page = await screen.findByRole('main')
    expect(await within(page).findByRole('region', { name: 'Summer Bingo' })).toBeInTheDocument()
    expect(page).toHaveTextContent('Live bingo')
    for (const name of [/Registration open/, 'Rules', 'How it works'])
      expect(within(page).queryByRole('heading', { name })).toBeNull()
    unmount()

    vi.mocked(fetchPodium).mockClear().mockRejectedValue(new Error('No podium'))
    renderApp(<HomePage />, '/')
    for (const name of [/Registration open/, 'Rules', 'How it works'])
      expect(await screen.findByRole('heading', { name })).toBeInTheDocument()
    expect(fetchPodium).toHaveBeenCalledTimes(1)
  })

  it('says results are being confirmed and shows the own team result', async () => {
    vi.mocked(fetchSession).mockResolvedValue({
      id: 'user-1',
      discord_id: '1',
      username: 'Hal',
      is_admin: false,
    })
    vi.mocked(fetchOwnRegistration).mockResolvedValue({
      id: 'p1',
      event_id: FINISHED.id,
      team_id: 'zamorak',
      display_name: 'Holy Hal',
      status: 'approved',
    } as never)
    vi.mocked(fetchOwnTeamScore).mockResolvedValue({
      ...SCORE,
      team_id: 'zamorak',
      team_name: 'Zamorak',
      total: 250,
    })
    vi.mocked(fetchPodium).mockResolvedValue({ ...PODIUM, final: false })
    renderApp(<HomePage />, '/')

    const podium = await screen.findByRole('region', { name: 'Summer Bingo' })
    expect(podium).toHaveTextContent('Results being confirmed')
    expect(
      await within(podium).findByText('Your team Zamorak finished 2nd with 250 pts.'),
    ).toBeInTheDocument()
  })

  it('stays hidden more than a week after the event finished', async () => {
    vi.mocked(fetchEvents).mockImplementation(async (status) =>
      status === 'finished'
        ? [{ ...FINISHED, finished_at: new Date(Date.now() - 8 * DAY_MS).toISOString() }]
        : [],
    )
    renderApp(<HomePage />, '/')

    expect(await screen.findByText(/No event is open right now./)).toBeInTheDocument()
    expect(fetchPodium).not.toHaveBeenCalled()
    expect(screen.queryByText('Bingo finished')).toBeNull()
  })
})
