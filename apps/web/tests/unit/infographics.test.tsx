import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AxiosError, type AxiosResponse } from 'axios'
import i18n from '../../src/lib/i18n'
import { fetchAdminBoard } from '../../src/features/boards/api/boardsApi'
import type { EventBoard } from '../../src/features/boards/types'
import { fetchEvents } from '../../src/features/events/api/eventsApi'
import type { BingoEvent } from '../../src/features/events/types'
import {
  addTitledImage,
  fetchInfographics,
  removeInfographic,
  reorderTitledImages,
  uploadTileInfographic,
} from '../../src/features/infographics/api/infographicsApi'
import { useTileUpload } from '../../src/features/infographics/hooks/useTileUpload'
import { planFiles, shortNames, suggestTeam } from '../../src/features/infographics/matching'
import { fetchRanking, fetchTeamScore } from '../../src/features/scoring/api/scoringApi'
import { RankingPage } from '../../src/features/scoring/pages/RankingPage'
import type { Ranking, TeamScore } from '../../src/features/scoring/types'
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

describe('Infographics on the ranking page (126)', () => {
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
    vi.mocked(fetchTeamScore).mockResolvedValue({ tiles: [] } as unknown as TeamScore)
    vi.mocked(fetchAdminBoard).mockResolvedValue(BOARD)
    vi.mocked(fetchInfographics).mockResolvedValue({
      tiles: [{ id: 'i1', team_id: 't1', position: 1, version: 'v1' }],
      images: [
        { id: 'a', title: 'GP', version: 'v1' },
        { id: 'b', title: 'Top scorers', version: 'v1' },
      ],
    })
  })

  const open = () => renderApp(<RankingPage />, '/admin/ranking')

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
    const matrix = await screen.findByRole('region', { name: 'Tiles by team' })
    expect(await within(matrix).findByText('1/2 images')).toBeInTheDocument()
    expect(within(matrix).getByText('0/2 images')).toBeInTheDocument()

    await user.click(
      within(matrix).getByRole('button', { name: 'Add infographic: Mack Daddies · 2. Nex' }),
    )
    const dialog = screen.getByRole('dialog', { name: 'Mack Daddies · 2. Nex' })
    expect(within(dialog).queryByRole('button', { name: 'Remove' })).toBeNull()
    await user.upload(within(dialog).getByLabelText('Infographic file'), image('whatever.webp'))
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
        name: 'See or replace infographic: Mack Daddies · 1. Barrows',
      }),
    )
    const dialog = screen.getByRole('dialog')
    expect(
      within(dialog).getByRole('img', { name: 'Infographic: Mack Daddies · 1. Barrows' }),
    ).toHaveAttribute('src', expect.stringContaining('/admin/events/e1/infographics/i1/image?v=v1'))
    await user.click(within(dialog).getByRole('button', { name: 'Remove' }))
    expect(removeInfographic).not.toHaveBeenCalled()
    await user.click(within(dialog).getByRole('button', { name: 'Yes, remove' }))
    expect(vi.mocked(removeInfographic).mock.calls[0][0]).toEqual({ eventId: 'e1', id: 'i1' })
    expect(await screen.findByText('Removed: Mack Daddies · 1. Barrows')).toBeInTheDocument()
  })

  it('adds and orders the titled images', async () => {
    vi.mocked(addTitledImage).mockResolvedValue({ id: 'c', title: 'Luck', version: 'v1' })
    vi.mocked(reorderTitledImages).mockResolvedValue({ tiles: [], images: [] })
    open()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Move Top scorers up' }))
    expect(vi.mocked(reorderTitledImages).mock.calls[0][0]).toEqual({
      eventId: 'e1',
      ids: ['b', 'a'],
    })

    await user.click(screen.getByRole('button', { name: 'Add image' }))
    const dialog = screen.getByRole('dialog')
    const save = within(dialog).getByRole('button', { name: 'Save' })
    await user.type(within(dialog).getByLabelText('Title'), ' Luck ')
    expect(save).toBeDisabled()
    await user.upload(within(dialog).getByLabelText('Image file'), image('luck.webp'))
    await user.click(save)
    expect(await screen.findByText('Saved: Luck')).toBeInTheDocument()
    expect(vi.mocked(addTitledImage).mock.calls[0][0]).toMatchObject({ title: 'Luck' })
  })

  it('has no infographic controls for drafts', async () => {
    vi.mocked(fetchRanking).mockResolvedValue({ ...RANKING, event_status: 'draft' })
    open()
    expect(await screen.findByRole('region', { name: 'Tiles by team' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /infographic|Add image/i })).toBeNull()
    expect(fetchInfographics).not.toHaveBeenCalled()
  })
})
