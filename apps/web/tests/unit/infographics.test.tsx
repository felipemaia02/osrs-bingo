import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { AxiosError, type AxiosResponse } from 'axios'
import i18n from '../../src/lib/i18n'
import { fetchAdminBoard } from '../../src/features/boards/api/boardsApi'
import type { EventBoard } from '../../src/features/boards/types'
import { fetchEvents } from '../../src/features/events/api/eventsApi'
import type { BingoEvent } from '../../src/features/events/types'
import {
  fetchInfographics,
  removeInfographic,
  reorderTitledImages,
  saveGpMade,
  saveGpPlayers,
  saveTitledImage,
  uploadFixedImage,
  uploadTeamLogo,
  uploadTileInfographic,
} from '../../src/features/infographics/api/infographicsApi'
import { formatGp, parseGp } from '../../src/features/infographics/gp'
import { MAX_ITEMS, playerGpLine, readPlayerGp } from '../../src/features/infographics/playerGp'
import { useTileUpload } from '../../src/features/infographics/hooks/useTileUpload'
import { planFiles, shortNames, suggestTeam } from '../../src/features/infographics/matching'
import { EndOfBingoPage } from '../../src/features/infographics/pages/EndOfBingoPage'
import { EndOfBingoPreviewContent } from '../../src/features/infographics/pages/EndOfBingoPreviewContent'
import { EndOfBingoPreviewPage } from '../../src/features/infographics/pages/EndOfBingoPreviewPage'
import { fetchPodiumPreview, fetchRanking } from '../../src/features/scoring/api/scoringApi'
import type { Podium, Ranking } from '../../src/features/scoring/types'
import { renderApp } from '../render'

const TEAMS = [
  { id: 't1', name: 'Mack Daddies' },
  { id: 't2', name: 'Landmines and the Chillers' },
]
const image = (name: string, type = 'image/webp') => new File(['x'], name, { type })

describe('Infographic file names (126)', () => {
  it('suggests the only team that contains the short name', () => {
    expect(shortNames([image('Mack-1.webp'), image('mack-2.webp'), image('mines-1.webp')])).toEqual(
      ['mack', 'mines'],
    )
    expect(suggestTeam('mines', TEAMS)).toBe('t2')
    expect(suggestTeam('a', TEAMS)).toBe('')
    expect(suggestTeam('poogie', TEAMS)).toBe('')
  })

  it('says why a file cannot be sent', () => {
    const huge = image('mack-3.webp')
    Object.defineProperty(huge, 'size', { value: 6 * 1024 * 1024 })
    const files = [
      image('mack-1.webp'),
      image('mack-99.webp'),
      image('poogie-1.webp'),
      image('results.webp'),
      image('mack-2.gif', 'image/gif'),
      huge,
      image('mines-2.webp'),
      image('mines-2.png', 'image/png'),
    ]
    const planned = planFiles(files, { mack: 't1', mines: 't2', poogie: '' }, new Set([1, 2, 3]))
    expect(planned.map((item) => item.problem)).toEqual([
      null,
      'tile',
      'team',
      'name',
      'type',
      'size',
      'duplicate',
      'duplicate',
    ])
    expect(planned[0]).toMatchObject({ teamId: 't1', position: 1 })
  })
})

describe('GP amounts (127)', () => {
  it('reads what players write and refuses what is not clear', () => {
    for (const text of ['3.48B', '3,48b', '3480 M', '3480000000', '3,480,000,000', '3.480.000.000'])
      expect(parseGp(text)).toBe(3_480_000_000)
    expect(parseGp('0')).toBe(0)
    for (const text of ['', '3.48', '-5M', 'lots', '1.2.3B', '99999999B'])
      expect(parseGp(text)).toBeNull()
  })

  it('shortens without rounding up', () => {
    expect(
      [3_480_000_000, 999_999_999, 750_000_000, 12_500, 900].map((gp) => formatGp(gp, 'en')),
    ).toEqual(['3.48B', '999.99M', '750M', '12.5K', '900'])
    expect(formatGp(3_480_000_000, 'pt')).toBe('3,48B')
  })
})

describe('End of event screen (127)', () => {
  const ranked = (team_id: string, team_name: string, position: number) => ({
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
  const RANKING = {
    event_id: 'e1',
    event_name: 'Summer Bingo',
    event_status: 'finished',
    rows: 1,
    columns: 2,
    tile_count: 2,
    bonus_count: 0,
    row_bonus: 5,
    column_bonus: 5,
    calculated_at: '2026-12-20T12:00:00Z',
    teams: TEAMS.map((item, index) => ranked(item.id, item.name, index + 1)),
    players: [],
  } as Ranking
  const BOARD = {
    event_id: 'e1',
    positions: ['Barrows', 'Nex'].map((name, index) => ({
      position: index + 1,
      card: { name },
    })),
  } as unknown as EventBoard

  beforeEach(async () => {
    vi.clearAllMocks()
    await i18n.changeLanguage('en')
    vi.mocked(fetchEvents).mockResolvedValue([
      { id: 'e1', name: 'Summer Bingo', status: 'finished' } as BingoEvent,
    ])
    vi.mocked(fetchRanking).mockResolvedValue(RANKING)
    vi.mocked(fetchAdminBoard).mockResolvedValue(BOARD)
    vi.mocked(fetchInfographics).mockResolvedValue({
      tiles: [{ id: 'i1', team_id: 't1', position: 1, version: 'v1' }],
      fixed: [{ id: 'f1', slot: 'driest_team', version: 'v1' }],
      images: [
        { id: 'a', title: 'GP', version: 'v1', card_version: null },
        { id: 'b', title: 'Top scorers', version: 'v1', card_version: 'c1' },
      ],
      gp_made: [{ team_id: 't1', amount: 3_480_000_000 }],
      gp_players: [],
      logos: [],
    })
  })

  const SCREEN = '/admin/events/e1/end-of-bingo'
  const open = (route = SCREEN) =>
    renderApp(
      <Routes>
        <Route path="/admin/events/:eventId/end-of-bingo" element={<EndOfBingoPage />} />
        <Route
          path="/admin/events/:eventId/end-of-bingo/preview"
          element={<EndOfBingoPreviewPage />}
        />
        <Route
          path="/admin/events/:eventId/end-of-bingo/preview/content"
          element={<EndOfBingoPreviewContent />}
        />
      </Routes>,
      route,
    )

  it('checks the files, keeps going after a failure and retries only that one', async () => {
    vi.mocked(uploadTileInfographic).mockImplementation(async ({ position, teamId }) => {
      if (position === 1 && vi.mocked(uploadTileInfographic).mock.calls.length === 1)
        throw new Error('Offline')
      return { id: 'x', team_id: teamId, position, version: 'v' }
    })
    open()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Upload infographics' }))
    const dialog = screen.getByRole('dialog')
    await user.upload(within(dialog).getByLabelText('Infographic files'), [
      image('mack-1.webp'),
      image('mines-2.webp'),
      image('blue-2.webp'),
    ])

    const list = within(dialog).getByRole('list', { name: 'Files' })
    expect(list).toHaveTextContent(
      'mack-1.webp → Mack Daddies · 1. BarrowsReplaces the current image',
    )
    expect(list).toHaveTextContent('blue-2.webpChoose the team of this name')
    expect(uploadTileInfographic).not.toHaveBeenCalled()
    await user.selectOptions(within(dialog).getByLabelText(/^blue/), 't1')
    await user.click(within(dialog).getByRole('button', { name: 'Send 3 images' }))

    await user.click(await within(dialog).findByRole('button', { name: 'Try again (1)' }))
    expect(await screen.findByText('3 infographics saved.')).toBeInTheDocument()
    expect(
      vi.mocked(uploadTileInfographic).mock.calls.map(([sent]) => [sent.teamId, sent.position]),
    ).toEqual([
      ['t1', 1],
      ['t2', 2],
      ['t1', 2],
      ['t1', 1],
    ])
  })

  it('waits and goes on when the server limits the changes', async () => {
    const limited = new AxiosError('Limited')
    limited.response = { status: 429, data: {} } as AxiosResponse
    vi.mocked(uploadTileInfographic)
      .mockRejectedValueOnce(limited)
      .mockResolvedValue({} as never)
    const file = image('mack-2.webp')
    const [planned] = planFiles([file], { mack: 't1' }, new Set([2]))
    const client = new QueryClient()
    const { result } = renderHook(() => useTileUpload('e1'), {
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    })
    vi.useFakeTimers()
    try {
      let all: Promise<boolean>
      await act(async () => {
        all = result.current.send([planned])
      })
      expect(result.current.states.get(file)?.status).toBe('waiting')
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_000)
        expect(await all).toBe(true)
      })
      expect(result.current.states.get(file)?.status).toBe('sent')
      expect(uploadTileInfographic).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it("shows each team's count, and sends one image from its cell with any file name", async () => {
    vi.mocked(uploadTileInfographic).mockResolvedValue({} as never)
    open()
    const user = userEvent.setup()
    const matrix = await screen.findByRole('region', { name: 'Tile infographics' })
    expect(await within(matrix).findByText('1/4 images')).toBeInTheDocument()
    expect(within(matrix).getByText('1/2 images')).toBeInTheDocument()
    expect(within(matrix).getByText('0/2 images')).toBeInTheDocument()

    await user.click(
      within(matrix).getByRole('button', { name: 'Add image: Mack Daddies · 2. Nex' }),
    )
    const dialog = screen.getByRole('dialog', { name: 'Mack Daddies · 2. Nex' })
    expect(within(dialog).queryByRole('button', { name: 'Remove' })).toBeNull()
    await user.upload(within(dialog).getByLabelText('Image file'), image('whatever.webp'))
    expect(await screen.findByText('Saved: Mack Daddies · 2. Nex')).toBeInTheDocument()
    expect(vi.mocked(uploadTileInfographic).mock.calls[0][0]).toMatchObject({
      eventId: 'e1',
      teamId: 't1',
      position: 2,
    })
  })

  it('shows the current image of a cell and removes it after confirming', async () => {
    vi.mocked(removeInfographic).mockResolvedValue()
    open()
    const user = userEvent.setup()
    await user.click(
      await screen.findByRole('button', {
        name: 'See or replace image: Mack Daddies · 1. Barrows',
      }),
    )
    const dialog = screen.getByRole('dialog')
    expect(
      within(dialog).getByRole('img', { name: 'Image: Mack Daddies · 1. Barrows' }),
    ).toHaveAttribute('src', expect.stringContaining('/admin/events/e1/infographics/i1/image?v=v1'))
    await user.click(within(dialog).getByRole('button', { name: 'Remove' }))
    expect(removeInfographic).not.toHaveBeenCalled()
    await user.click(within(dialog).getByRole('button', { name: 'Yes, remove' }))
    expect(vi.mocked(removeInfographic).mock.calls[0][0]).toEqual({ eventId: 'e1', id: 'i1' })
    expect(await screen.findByText('Removed: Mack Daddies · 1. Barrows')).toBeInTheDocument()
  })

  it('adds, orders and edits the interesting stats', async () => {
    vi.mocked(saveTitledImage).mockResolvedValue({
      id: 'c',
      title: 'Luck',
      version: 'v1',
      card_version: 'c1',
    })
    vi.mocked(reorderTitledImages).mockResolvedValue({
      tiles: [],
      fixed: [],
      images: [],
      gp_made: [],
      gp_players: [],
      logos: [],
    })
    open()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Move Top scorers up' }))
    expect(vi.mocked(reorderTitledImages).mock.calls[0][0]).toEqual({
      eventId: 'e1',
      ids: ['b', 'a'],
    })

    await user.click(screen.getByRole('button', { name: 'Add stat' }))
    let dialog = screen.getByRole('dialog')
    const save = within(dialog).getByRole('button', { name: 'Save' })
    await user.type(within(dialog).getByLabelText('Title'), ' Luck ')
    expect(save).toBeDisabled()
    await user.upload(within(dialog).getByLabelText('Infographic'), image('luck.webp'))
    expect(save).toBeDisabled()
    await user.upload(within(dialog).getByLabelText('Card image'), image('icon.webp'))
    await user.click(save)
    expect(await screen.findByText('Saved: Luck')).toBeInTheDocument()
    expect(vi.mocked(saveTitledImage).mock.calls[0][0]).toMatchObject({
      id: null,
      title: 'Luck',
      image: expect.objectContaining({ name: 'luck.webp' }),
      card: expect.objectContaining({ name: 'icon.webp' }),
    })

    await user.click(screen.getByRole('button', { name: 'Edit GP' }))
    dialog = screen.getByRole('dialog')
    await user.type(within(dialog).getByLabelText('Title'), ' made')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Saved: GP made')).toBeInTheDocument()
    expect(vi.mocked(saveTitledImage).mock.calls[1][0]).toEqual({
      eventId: 'e1',
      id: 'a',
      title: 'GP made',
      image: null,
      card: null,
    })
  })

  it('says which sections have images and sends a fixed one', async () => {
    vi.mocked(uploadFixedImage).mockResolvedValue({ id: 'x', slot: 'honourable', version: 'v' })
    open()
    const user = userEvent.setup()
    const driest = await screen.findByRole('region', { name: 'Driest moments' })
    expect(await within(driest).findByText('1 image')).toBeInTheDocument()
    expect(
      within(driest).getByRole('button', {
        name: 'Add image: Driest moments · Individual',
      }),
    ).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Honourable drops' })).toHaveTextContent('Empty')
    const contributors = screen.getByRole('region', { name: 'Point contributors' })
    expect(contributors).toHaveTextContent('Automatic')
    expect(within(contributors).queryByRole('button')).toBeNull()

    const drops = screen.getByRole('region', { name: 'Honourable drops' })
    await user.click(within(drops).getByRole('button', { name: /Honourable drops/ }))
    const dialog = screen.getByRole('dialog', { name: 'Honourable drops' })
    const input = within(dialog).getByLabelText('Image file')
    vi.mocked(uploadFixedImage).mockRejectedValueOnce(new Error('Offline'))
    await user.upload(input, image('drops.webp'))
    expect(await within(dialog).findByRole('alert')).toBeInTheDocument()
    await user.upload(input, image('drops.webp'))
    expect(await screen.findByText('Saved: Honourable drops')).toBeInTheDocument()
    expect(vi.mocked(uploadFixedImage).mock.calls[1][0]).toMatchObject({
      eventId: 'e1',
      slot: 'honourable',
    })
  })

  it('types the GP of each team', async () => {
    vi.mocked(saveGpMade).mockResolvedValue({} as never)
    open()
    const user = userEvent.setup()
    const gp = await screen.findByRole('region', { name: 'GP made' })
    expect(await within(gp).findByText('3.48B')).toBeInTheDocument()
    expect(gp).toHaveTextContent('Filled in')

    await user.click(within(gp).getByRole('button', { name: 'Edit GP of each team' }))
    const dialog = screen.getByRole('dialog', { name: 'GP of each team' })
    const mack = within(dialog).getByLabelText('Mack Daddies')
    const mines = within(dialog).getByLabelText('Landmines and the Chillers')
    const save = within(dialog).getByRole('button', { name: 'Save' })
    expect(mack).toHaveValue('3,480,000,000')
    await user.type(mines, '3.02')
    expect(mines).toBeInvalid()
    expect(save).toBeDisabled()
    await user.type(mines, 'B')
    expect(mines).toHaveAccessibleDescription('= 3,020,000,000 gp')
    await user.clear(mack)
    await user.click(save)
    expect(await screen.findByText('GP saved.')).toBeInTheDocument()
    expect(vi.mocked(saveGpMade).mock.calls[0][0]).toEqual({
      eventId: 'e1',
      amounts: { t1: null, t2: 3_020_000_000 },
    })
  })

  it('sends the logo of a team and shows it on its GP card (132)', async () => {
    vi.mocked(fetchInfographics).mockResolvedValue({
      tiles: [],
      fixed: [],
      images: [],
      gp_made: [{ team_id: 't1', amount: 3_480_000_000 }],
      gp_players: [],
      logos: [{ id: 'l1', team_id: 't1', version: 'v1' }],
    })
    vi.mocked(uploadTeamLogo).mockResolvedValue({ id: 'l2', team_id: 't2', version: 'v1' })
    open()
    const user = userEvent.setup()
    const gp = await screen.findByRole('region', { name: 'GP made' })
    const card = (await within(gp).findByText('3.48B')).closest('li')!
    expect(card.querySelector('img')?.src).toContain('/infographics/l1/image?v=v1')
    const logos = screen.getByRole('region', { name: 'Team logos' })
    expect(logos).toHaveTextContent('1 image')
    expect(within(logos).getByRole('button', { name: /Mack Daddies logo/ })).toBeInTheDocument()

    await user.click(within(logos).getByRole('button', { name: /Landmines and the Chillers logo/ }))
    const dialog = screen.getByRole('dialog', { name: 'Landmines and the Chillers logo' })
    const file = new File(['x'], 'any name.png', { type: 'image/png' })
    await user.upload(dialog.querySelector('input[type=file]') as HTMLInputElement, file)
    expect(await screen.findByText('Saved: Landmines and the Chillers logo')).toBeInTheDocument()
    expect(vi.mocked(uploadTeamLogo).mock.calls[0][0]).toEqual({
      eventId: 'e1',
      teamId: 't2',
      image: file,
    })
  })

  it('shows what is filled in for the teams and the players (134)', async () => {
    const player = (name: string, amount: number) => ({
      name,
      team_name: null,
      team_color: null,
      amount,
      player_id: null,
      character_version: null,
      tier: null,
      items: [],
    })
    vi.mocked(fetchInfographics).mockResolvedValue({
      tiles: [],
      fixed: [],
      images: [],
      gp_made: [{ team_id: 't2', amount: 2_000_000 }],
      gp_players: [player('A', 4e6), player('B', 3e6), player('C', 2e6), player('D', 1e6)],
      logos: [],
    })
    open()
    const teams = await screen.findByRole('group', { name: 'GP of each team' })
    await within(teams).findByText('2M')
    expect(
      within(teams)
        .getAllByRole('listitem')
        .map((row) => row.textContent),
    ).toEqual(['Landmines and the Chillers2M', 'Mack DaddiesNot filled in'])
    const players = screen.getByRole('group', { name: 'GP of each player' })
    expect(
      within(players)
        .getAllByRole('listitem')
        .map((row) => row.textContent),
    ).toEqual(['1A4M', '2B3M', '3C2M'])
    expect(players).toHaveTextContent('4 players in the list')
  })

  it('pastes the GP of each player and checks it before saving (130)', async () => {
    vi.mocked(fetchRanking).mockResolvedValue({
      ...RANKING,
      players: [
        { player_id: 'p1', display_name: 'Flock Cam 26', team_id: 't1', contribution: 1 },
        { player_id: 'p2', display_name: 'Frangud', team_id: 't2', contribution: 1 },
      ],
    })
    vi.mocked(saveGpPlayers).mockResolvedValue({} as never)
    open()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Edit GP of each player' }))
    const dialog = screen.getByRole('dialog', { name: 'GP of each player' })
    const box = within(dialog).getByLabelText('One player per line: name, GP and drops')
    const save = within(dialog).getByRole('button', { name: 'Save' })
    expect(save).toBeDisabled()

    await user.click(box)
    await user.paste('RSN\tGP\nflock_cam 26\t1,200,000,000\nFrangud 750M\nFrangud 1M\nOzzy 2.5')
    expect(dialog).toHaveTextContent('2 of 2 players found in the event.')
    expect(dialog).toHaveTextContent('2 lines to fix before saving')
    expect(dialog).toHaveTextContent('Line 4: repeated player')
    expect(dialog).toHaveTextContent('Line 5: no name and GP')
    expect(save).toBeDisabled()

    await user.clear(box)
    await user.paste(
      'flock_cam 26\t1,200,000,000\tSeers ring x2\t4M\tTorva platebody\t700M\nFrangud 750M\nOzzy 2.5B',
    )
    expect(dialog).toHaveTextContent('1 name not found.')
    await user.click(save)
    expect(await screen.findByText('GP saved.')).toBeInTheDocument()
    expect(vi.mocked(saveGpPlayers).mock.calls[0][0]).toEqual({
      eventId: 'e1',
      players: [
        {
          name: 'flock_cam 26',
          amount: 1_200_000_000,
          team_id: 't1',
          player_id: 'p1',
          items: [
            { name: 'Seers ring', quantity: 2, amount: 4_000_000 },
            { name: 'Torva platebody', quantity: 1, amount: 700_000_000 },
          ],
        },
        { name: 'Frangud', amount: 750_000_000, team_id: 't2', player_id: 'p2', items: [] },
        { name: 'Ozzy', amount: 2_500_000_000, team_id: null, player_id: null, items: [] },
      ],
    })
  })

  it('has nothing to prepare for drafts', async () => {
    vi.mocked(fetchRanking).mockResolvedValue({ ...RANKING, event_status: 'draft' })
    open()
    expect(await screen.findByText(/once the event is active/)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Preview' })).toBeNull()
    expect(fetchInfographics).not.toHaveBeenCalled()
  })

  it('previews the page in desktop and phone width', async () => {
    open()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('link', { name: 'Preview' }))
    const frame = screen.getByTitle('Preview')
    expect(frame).toHaveAttribute('src', `${SCREEN}/preview/content`)
    await user.click(screen.getByRole('button', { name: 'Phone' }))
    expect(frame).toHaveClass('w-[390px]')
  })

  it("shows the page of a running bingo with the administrators' images", async () => {
    vi.mocked(fetchPodiumPreview).mockResolvedValue({
      event_id: 'e1',
      event_name: 'Summer Bingo',
      start_at: '2026-12-06T20:00:00Z',
      end_at: '2026-12-27T20:00:00Z',
      finished_at: null,
      final: true,
      teams: [
        {
          position: 1,
          tied: false,
          team_id: 't1',
          team_name: 'Mack Daddies',
          team_color: null,
          total: 10,
          completed_tiles: 1,
          completed_lines: 0,
          members: [],
          captain: 'Mack',
          captain_id: 'p1',
          character_version: 'c1',
          tiles: [],
        },
      ],
      contributors: [],
      infographics: [],
      fixed: [{ id: 'f1', slot: 'honourable', version: 'v1' }],
      images: [],
      gp_made: [],
      gp_players: [],
      logos: [],
    } as Podium)
    vi.mocked(fetchEvents).mockResolvedValue([
      {
        id: 'e1',
        name: 'Summer Bingo',
        status: 'active',
        start_at: '2026-12-06T20:00:00Z',
        end_at: '2026-12-27T20:00:00Z',
      } as BingoEvent,
    ])
    open(`${SCREEN}/preview/content`)

    expect(await screen.findByText(/Preview, not the final result/)).toBeInTheDocument()
    expect(screen.queryByText('Final results')).toBeNull()
    expect(screen.getByRole('img', { name: 'Mack, captain of Mack Daddies' })).toHaveAttribute(
      'src',
      expect.stringContaining('/admin/events/e1/podium/players/p1/character?v=c1'),
    )
    await userEvent.setup().click(screen.getByRole('tab', { name: 'Honourable drops' }))
    expect(screen.getByRole('img', { name: 'Honourable drops' })).toHaveAttribute(
      'src',
      expect.stringContaining('/admin/events/e1/infographics/f1/image?v=v1'),
    )
  })
})

describe('readPlayerGp (130)', () => {
  it('reads names with spaces and numbers, in the ways a sheet or a person writes them', () => {
    const { rows, problems, header } = readPlayerGp(
      'Player GP\n\nFlock Cam 26 1.2B\nZezima, 750m gp\nB A L D Y Y\t12,500\n007 3\nTie n: 1.5 M',
      [],
    )
    expect(header).toBe('Player GP')
    expect(problems).toEqual([])
    expect(rows.map((row) => [row.name, row.amount])).toEqual([
      ['Flock Cam 26', 1_200_000_000],
      ['Zezima', 750_000_000],
      ['B A L D Y Y', 12_500],
      ['007', 3],
      ['Tie n', 1_500_000],
    ])
  })
  it('reads the item columns, with tabs or |, and writes them back the same (131)', () => {
    const { rows, problems, header } = readPlayerGp(
      'RSN | Total GP | Item 1 | Item 1 Value | Item 2 | Item 2 Value |\n' +
        'Ozzy | 1,200,000,000 | 2x Seers ring | 4M gp | Torva platebody | 700M |\n' +
        'Zezima\t9M\t\t\tHorn of Bran x3\t1M\t\t',
      [],
    )
    expect(header).toContain('Item 1 Value')
    expect(problems).toEqual([])
    expect(rows.map((row) => row.items)).toEqual([
      [
        { name: 'Seers ring', quantity: 2, amount: 4_000_000 },
        { name: 'Torva platebody', quantity: 1, amount: 700_000_000 },
      ],
      [{ name: 'Horn of Bran', quantity: 3, amount: 1_000_000 }],
    ])
    expect(readPlayerGp(rows.map(playerGpLine).join('\n'), []).rows).toEqual(rows)
  })

  it('reads columns separated by a comma with spaces (131)', () => {
    const { rows, problems, header } = readPlayerGp(
      'RSN , Total GP , Item 1 , Item 1 Value , ...\nMeat Wad , 1,010 , Dom x2 , 0 , Seers ring , 1,010',
      [],
    )
    expect(header).toContain('Total GP')
    expect(problems).toEqual([])
    expect(rows).toEqual([
      {
        name: 'Meat Wad',
        amount: 1010,
        player: null,
        items: [
          { name: 'Dom', quantity: 2, amount: 0 },
          { name: 'Seers ring', quantity: 1, amount: 1010 },
        ],
      },
    ])
  })

  it('points out an item without a value, a value without an item and too many items (131)', () => {
    const { rows, problems } = readPlayerGp(
      `A|1M|Torva\nB|1M||5M\nC|1M${'|a|1'.repeat(MAX_ITEMS + 1)}\nD|1M|Torva|lots`,
      [],
    )
    expect(rows).toEqual([])
    expect(problems.map((problem) => [problem.line, problem.kind])).toEqual([
      [1, 'items'],
      [2, 'items'],
      [3, 'items'],
      [4, 'items'],
    ])
  })
})
