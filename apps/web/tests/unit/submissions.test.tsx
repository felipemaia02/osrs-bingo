import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AxiosError } from 'axios'
import i18n from '../../src/lib/i18n'
import { fetchSession } from '../../src/features/auth/api/authApi'
import { fetchPublicBoard } from '../../src/features/boards/api/boardsApi'
import type { BoardCardSnapshot, EventBoard } from '../../src/features/boards/types'
import { fetchEvents } from '../../src/features/events/api/eventsApi'
import type { BingoEvent } from '../../src/features/events/types'
import {
  acceptSubmission,
  attachScreenshot,
  createSubmission,
  fetchOwnSubmissions,
  fetchReviewQueue,
  fetchTileHistory,
  rejectSubmission,
  revertRejection,
  revertSubmission,
} from '../../src/features/submissions/api/submissionsApi'
import { BoardPage } from '../../src/features/bingo/pages/BoardPage'
import { MySubmissionsPage } from '../../src/features/submissions/pages/MySubmissionsPage'
import { ReviewPage } from '../../src/features/submissions/pages/ReviewPage'
import type { ReviewItem, Submission } from '../../src/features/submissions/types'
import * as teamsApi from '../../src/features/teams/api/teamsApi'
import { renderApp } from '../render'

const EVENT: BingoEvent = {
  id: 'event-1',
  name: 'Autumn Bingo 2026',
  description: null,
  status: 'active',
  start_at: '2026-10-01T12:00:00Z',
  end_at: '2026-12-01T12:00:00Z',
  created_at: '2026-10-01T12:00:00Z',
  updated_at: '2026-10-01T12:00:00Z',
}
const PLAYER_USER = { id: 'user-1', discord_id: '1', username: 'Holy Hal', is_admin: false }

function snapshot(name: string, requires: boolean): BoardCardSnapshot {
  return {
    card_id: `card-${name}`,
    slug: name.toLowerCase(),
    card_revision: 2,
    name,
    description: null,
    difficulty: 'Mid',
    tile_score: 10,
    completion_requirement: 8,
    drops: [
      {
        key: `${name}-unique`,
        name: `${name} Unique`,
        progress_weight: 2,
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
    requires_preverification: requires,
  }
}

const BOARD: EventBoard = {
  event_id: EVENT.id,
  status: 'published',
  revision: 1,
  rows: 3,
  columns: 3,
  complete: true,
  created_at: EVENT.created_at,
  updated_at: EVENT.updated_at,
  published_at: EVENT.created_at,
  positions: [
    { position: 1, row: 1, column: 1, card: snapshot('Vorkath', false) },
    {
      position: 2,
      row: 1,
      column: 2,
      card: { ...snapshot('Theatre', true), rule_note: 'Screenshot your ToB KC before the event.' },
    },
  ],
}

function submission(overrides: Partial<Submission>): Submission {
  return {
    id: 'sub-1',
    event_id: EVENT.id,
    kind: 'drop',
    status: 'pending',
    position: 1,
    row: 1,
    column: 1,
    card_id: 'card-Vorkath',
    card_revision: 2,
    card_name: 'Vorkath',
    drop_key: 'Vorkath-unique',
    drop_name: 'Vorkath Unique',
    progress_weight: 2,
    quantity: 1,
    note: null,
    submitted_at: '2026-10-22T18:00:00Z',
    reviewed_at: null,
    reviewer_name: null,
    rejection_reason: null,
    rejection_note: null,
    ...overrides,
  }
}

beforeEach(async () => {
  vi.clearAllMocks()
  await i18n.changeLanguage('en')
  vi.mocked(fetchSession).mockResolvedValue(PLAYER_USER)
  vi.mocked(fetchEvents).mockResolvedValue([EVENT])
  vi.mocked(fetchPublicBoard).mockResolvedValue(BOARD)
  vi.mocked(fetchOwnSubmissions).mockResolvedValue({
    items: [],
    counts: { all: 0, pending: 0, accepted: 0, rejected: 0 },
  })
  vi.mocked(teamsApi.fetchOwnRegistration).mockResolvedValue({
    id: 'player-1',
    event_id: EVENT.id,
    display_name: 'Holy Hal',
    team_id: 'team-1',
    status: 'approved',
  })
  vi.mocked(teamsApi.fetchTeams).mockResolvedValue([
    { id: 'team-1', event_id: EVENT.id, name: 'Saradomin', color: null, member_count: 6 },
  ])
})

describe('My submissions', () => {
  it('lists own submissions with status tabs, progress and rejection reasons', async () => {
    vi.mocked(fetchOwnSubmissions).mockResolvedValue({
      items: [
        submission({ id: 'a', status: 'accepted', reviewer_name: 'felps_' }),
        submission({
          id: 'b',
          status: 'rejected',
          rejection_reason: 'unreadable_screenshot',
          reviewer_name: 'felps_',
        }),
        submission({
          id: 'c',
          kind: 'preverification',
          position: 2,
          card_name: 'Theatre',
          drop_key: null,
          drop_name: null,
          progress_weight: null,
        }),
      ],
      counts: { all: 3, pending: 1, accepted: 1, rejected: 1 },
    })
    const user = userEvent.setup()
    renderApp(<MySubmissionsPage />, '/submissions')

    expect(await screen.findByText('Autumn Bingo 2026 · Saradomin')).toBeInTheDocument()
    expect(await screen.findByText('+2 progress on Vorkath')).toBeInTheDocument()
    expect(screen.getByText('unreadable screenshot')).toBeInTheDocument()
    expect(screen.getByText('Pre-verification · Theatre')).toBeInTheDocument()
    expect(
      screen.getByText("Until it's accepted, drops for this card don't count yet."),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Rejected 1' }))
    expect(screen.queryByText('+2 progress on Vorkath')).toBeNull()
    expect(screen.getByText('unreadable screenshot')).toBeInTheDocument()
  })

  it('asks for the pre-verification first, then sends drops of that card', async () => {
    vi.mocked(createSubmission).mockResolvedValue(submission({}))
    const user = userEvent.setup()
    renderApp(<MySubmissionsPage />, '/submissions')

    await user.click(await screen.findByRole('button', { name: 'Submit with screenshot' }))
    const dialog = screen.getByRole('dialog', { name: 'Submit with screenshot' })
    await user.click(within(dialog).getByRole('radio', { name: /Theatre/ }))
    expect(within(dialog).getByText('Theatre needs a pre-verification first')).toBeInTheDocument()
    expect(within(dialog).getByText('Screenshot your ToB KC before the event.')).toBeInTheDocument()
    expect(within(dialog).queryByRole('radio', { name: /Theatre Unique/ })).toBeNull()

    await user.click(within(dialog).getByRole('button', { name: 'Send pre-verification' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Attach a screenshot.')

    const file = new File([new Uint8Array([137, 80, 78, 71])], 'kc.png', { type: 'image/png' })
    await user.upload(within(dialog).getByLabelText('Choose screenshots'), file)
    await user.click(within(dialog).getByRole('button', { name: 'Send pre-verification' }))

    await waitFor(() => expect(createSubmission).toHaveBeenCalledOnce())
    expect(vi.mocked(createSubmission).mock.calls[0][0]).toEqual({
      eventId: EVENT.id,
      payload: {
        kind: 'preverification',
        position: 2,
        dropKey: null,
        note: '',
        screenshots: [file],
      },
    })
    expect(
      await screen.findByText("Pre-verification sent. You can now send this card's drops."),
    ).toBeInTheDocument()
  })

  it('sends one item of a card with its screenshot', async () => {
    vi.mocked(createSubmission).mockResolvedValue(submission({}))
    const user = userEvent.setup()
    renderApp(<MySubmissionsPage />, '/submissions')

    await user.click(await screen.findByRole('button', { name: 'Submit with screenshot' }))
    const dialog = screen.getByRole('dialog', { name: 'Submit with screenshot' })
    await user.click(within(dialog).getByRole('radio', { name: /Vorkath/ }))
    await user.click(within(dialog).getByRole('radio', { name: /Vorkath Unique/ }))
    const file = new File([new Uint8Array([255, 216, 255])], 'drop.jpg', { type: 'image/jpeg' })
    await user.upload(within(dialog).getByLabelText('Choose screenshots'), file)
    await user.click(within(dialog).getByRole('button', { name: 'Send' }))

    await waitFor(() => expect(createSubmission).toHaveBeenCalledOnce())
    expect(vi.mocked(createSubmission).mock.calls[0][0].payload).toMatchObject({
      kind: 'drop',
      position: 1,
      dropKey: 'Vorkath-unique',
    })
  })

  it('sends several screenshots in one submission and lets the player remove one (093)', async () => {
    vi.mocked(createSubmission).mockResolvedValue(submission({}))
    const user = userEvent.setup()
    renderApp(<MySubmissionsPage />, '/submissions')

    await user.click(await screen.findByRole('button', { name: 'Submit with screenshot' }))
    const dialog = screen.getByRole('dialog', { name: 'Submit with screenshot' })
    await user.click(within(dialog).getByRole('radio', { name: /Theatre/ }))
    const image = (name: string) =>
      new File([new Uint8Array([137, 80, 78, 71])], name, { type: 'image/png' })
    const [bank, vale, totem] = [image('bank.png'), image('vale.png'), image('totem.png')]
    await user.upload(within(dialog).getByLabelText('Choose screenshots'), [bank, vale])
    await user.upload(within(dialog).getByLabelText('Add more screenshots'), totem)
    expect(within(dialog).getByText('3 / 10')).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Remove screenshot 2' }))
    expect(within(dialog).getByText('2 / 10')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Send pre-verification' }))

    await waitFor(() => expect(createSubmission).toHaveBeenCalledOnce())
    expect(vi.mocked(createSubmission).mock.calls[0][0].payload.screenshots).toEqual([bank, totem])
  })

  it('refuses more than ten screenshots (093)', async () => {
    const user = userEvent.setup()
    renderApp(<MySubmissionsPage />, '/submissions')

    await user.click(await screen.findByRole('button', { name: 'Submit with screenshot' }))
    const dialog = screen.getByRole('dialog', { name: 'Submit with screenshot' })
    const files = Array.from(
      { length: 11 },
      (_, index) => new File([new Uint8Array([137])], `${index}.png`, { type: 'image/png' }),
    )
    await user.upload(within(dialog).getByLabelText('Choose screenshots'), files)

    expect(within(dialog).getByRole('alert')).toHaveTextContent('Attach up to 10 screenshots.')
    expect(within(dialog).getByText('0 / 10')).toBeInTheDocument()
  })

  it('browses every screenshot of a submission (093)', async () => {
    vi.mocked(fetchOwnSubmissions).mockResolvedValue({
      items: [submission({ id: 'multi', screenshot_count: 3 })],
      counts: { all: 1, pending: 1, accepted: 0, rejected: 0 },
    })
    const user = userEvent.setup()
    renderApp(<MySubmissionsPage />, '/submissions')

    await user.click(await screen.findByRole('button', { name: 'View screenshot' }))
    const viewer = screen.getByRole('dialog')
    const original = () => within(viewer).getByRole('link', { name: /Open original/ })
    expect(within(viewer).getByText('1 / 3')).toBeInTheDocument()
    expect(original()).toHaveAttribute('href', expect.stringMatching(/\/multi\/screenshot$/))

    await user.click(within(viewer).getByRole('button', { name: 'Next screenshot' }))
    expect(within(viewer).getByText('2 / 3')).toBeInTheDocument()
    expect(original()).toHaveAttribute('href', expect.stringMatching(/\/multi\/screenshots\/1$/))

    await user.keyboard('{ArrowRight}{ArrowRight}')
    expect(within(viewer).getByText('1 / 3')).toBeInTheDocument()
    await user.click(within(viewer).getByRole('button', { name: 'Previous screenshot' }))
    expect(within(viewer).getByText('3 / 3')).toBeInTheDocument()
  })

  it('tells the player when an accepted submission was reverted', async () => {
    vi.mocked(fetchOwnSubmissions).mockResolvedValue({
      items: [
        submission({
          status: 'rejected',
          rejection_reason: 'duplicate',
          reverted_at: '2026-10-23T10:00:00Z',
        }),
      ],
      counts: { all: 1, pending: 0, accepted: 0, rejected: 1 },
    })
    renderApp(<MySubmissionsPage />, '/submissions')

    expect(
      await screen.findByText('Reverted by an admin after being accepted.'),
    ).toBeInTheDocument()
    expect(screen.getByText(/duplicate \(already sent\)/)).toBeInTheDocument()
  })

  it('asks for the screenshot DropTracker missed and sends it (057)', async () => {
    const missing = submission({ id: 'auto-1', source: 'droptracker', has_screenshot: false })
    vi.mocked(fetchOwnSubmissions).mockResolvedValue({
      items: [
        missing,
        submission({ id: 'auto-2', source: 'droptracker', has_screenshot: true }),
        submission({
          id: 'auto-3',
          source: 'droptracker',
          has_screenshot: false,
          status: 'accepted',
        }),
      ],
      counts: { all: 3, pending: 2, accepted: 1, rejected: 0 },
    })
    vi.mocked(attachScreenshot).mockRejectedValueOnce(
      new AxiosError('Conflict', '409', undefined, undefined, {
        status: 409,
        data: { detail: 'Submission already reviewed' },
      } as never),
    )
    const user = userEvent.setup()
    renderApp(<MySubmissionsPage />, '/submissions')

    const warnings = await screen.findAllByText(/DropTracker didn't take a screenshot/)
    expect(warnings).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: 'Send screenshot' }))
    const dialog = screen.getByRole('dialog', { name: 'Vorkath Unique · Vorkath' })
    const file = new File([new Uint8Array([137, 80, 78, 71])], 'drop.png', { type: 'image/png' })
    await user.upload(within(dialog).getByLabelText('Choose a screenshot'), file)
    await user.click(within(dialog).getByRole('button', { name: 'Send screenshot' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/already reviewed/i)

    vi.mocked(attachScreenshot).mockResolvedValue({ ...missing, has_screenshot: true })
    await user.click(within(dialog).getByRole('button', { name: 'Send screenshot' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(vi.mocked(attachScreenshot).mock.calls[1][0]).toEqual({
      submissionId: 'auto-1',
      screenshot: file,
    })
    expect(screen.getByText(/Screenshot sent/)).toBeInTheDocument()
  })

  it('explains why a player without a team cannot submit', async () => {
    vi.mocked(teamsApi.fetchOwnRegistration).mockResolvedValue({
      id: 'player-1',
      event_id: EVENT.id,
      display_name: 'Holy Hal',
      team_id: null,
      status: 'approved',
    })
    renderApp(<MySubmissionsPage />, '/submissions')

    expect(await screen.findByText(/once an administrator puts you on a team/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Submit with screenshot' })).toBeNull()
  })
})

describe('Submit from the board (044)', () => {
  it('sends a drop from the board page', async () => {
    vi.mocked(createSubmission).mockResolvedValue(submission({}))
    const user = userEvent.setup()
    renderApp(<BoardPage />, '/board')

    await user.click(await screen.findByRole('button', { name: 'Submit with screenshot' }))
    const dialog = screen.getByRole('dialog', { name: 'Submit with screenshot' })
    await user.click(within(dialog).getByRole('radio', { name: /Vorkath/ }))
    await user.click(within(dialog).getByRole('radio', { name: /Vorkath Unique/ }))
    const file = new File([new Uint8Array([255, 216, 255])], 'drop.jpg', { type: 'image/jpeg' })
    await user.upload(within(dialog).getByLabelText('Choose screenshots'), file)
    await user.click(within(dialog).getByRole('button', { name: 'Send' }))

    await waitFor(() => expect(createSubmission).toHaveBeenCalledOnce())
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('hides the button from players without a team', async () => {
    vi.mocked(teamsApi.fetchOwnRegistration).mockResolvedValue({
      id: 'player-1',
      event_id: EVENT.id,
      display_name: 'Holy Hal',
      team_id: null,
      status: 'approved',
    })
    renderApp(<BoardPage />, '/board')

    expect(await screen.findByRole('heading', { name: 'Autumn Bingo 2026' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Submit with screenshot' })).toBeNull()
  })
})

describe('Drop review', () => {
  function reviewItem(overrides: Partial<ReviewItem>): ReviewItem {
    return {
      ...submission({}),
      player_id: 'player-1',
      player_name: 'Holy Hal',
      team_id: 'team-1',
      team_name: 'Saradomin',
      team_color: '#2F5592',
      requires_preverification: false,
      preverification_status: null,
      within_event: true,
      ...overrides,
    }
  }
  const GATED_DROP = reviewItem({
    id: 'drop-1',
    position: 2,
    card_name: 'Theatre',
    drop_name: 'Theatre Unique',
    requires_preverification: true,
    preverification_status: 'pending',
  })
  const PREVERIFICATION = reviewItem({
    id: 'pre-1',
    kind: 'preverification',
    position: 2,
    card_name: 'Theatre',
    drop_key: null,
    drop_name: null,
    progress_weight: null,
    requires_preverification: true,
  })

  beforeEach(() => {
    vi.mocked(fetchSession).mockResolvedValue({ ...PLAYER_USER, is_admin: true })
    vi.mocked(fetchReviewQueue).mockResolvedValue({
      items: [GATED_DROP, PREVERIFICATION],
      total: 2,
      offset: 0,
      limit: 50,
      counts: { pending: 2, pending_preverification: 1, pending_drop: 1 },
    })
  })

  it('blocks accepting a drop until its pre-verification is accepted', async () => {
    const user = userEvent.setup()
    renderApp(<ReviewPage />, '/admin/review')

    const detail = await screen.findByRole('region', { name: 'Selected submission' })
    expect(within(detail).getByText('Theatre Unique — Holy Hal')).toBeInTheDocument()
    expect(within(detail).getByText(/Waiting for pre-verification/)).toBeInTheDocument()
    expect(within(detail).getByRole('button', { name: /Accept/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Pre-verification 1' })).toBeInTheDocument()

    await user.keyboard('j')
    const next = screen.getByRole('region', { name: 'Selected submission' })
    expect(within(next).getByText('Initial screenshot — Holy Hal')).toBeInTheDocument()
    vi.mocked(acceptSubmission).mockResolvedValue(submission({ status: 'accepted' }))
    await user.keyboard('a')
    await waitFor(() => expect(acceptSubmission).toHaveBeenCalledOnce())
    expect(vi.mocked(acceptSubmission).mock.calls[0][0]).toBe('pre-1')
    expect(await screen.findByText('Submission accepted.')).toBeInTheDocument()
  })

  it('marks DropTracker drops and handles drops without an image', async () => {
    vi.mocked(fetchReviewQueue).mockResolvedValue({
      items: [
        reviewItem({
          id: 'auto-1',
          source: 'droptracker',
          has_screenshot: false,
          note: 'Automatic · Alchemical Hydra · x1 · 2026-10-24 20:38 UTC',
        }),
      ],
      total: 1,
      offset: 0,
      limit: 50,
      counts: { pending: 1, pending_preverification: 0, pending_drop: 1 },
    })
    renderApp(<ReviewPage />, '/admin/review')

    const detail = await screen.findByRole('region', { name: 'Selected submission' })
    expect(within(detail).getByText('DropTracker')).toBeInTheDocument()
    expect(within(detail).getByText('No screenshot from DropTracker')).toBeInTheDocument()
    expect(within(detail).getByRole('button', { name: /Accept/ })).toBeEnabled()
    expect(screen.getByRole('list', { name: 'Pending submissions' })).toHaveTextContent(
      'DropTracker',
    )
  })

  it('says when the screenshot of a DropTracker drop came from the player (057)', async () => {
    vi.mocked(fetchReviewQueue).mockResolvedValue({
      items: [reviewItem({ id: 'auto-1', source: 'droptracker', screenshot_from_player: true })],
      total: 1,
      offset: 0,
      limit: 50,
      counts: { pending: 1, pending_preverification: 0, pending_drop: 1 },
    })
    renderApp(<ReviewPage />, '/admin/review')

    const detail = await screen.findByRole('region', { name: 'Selected submission' })
    expect(within(detail).getByText('Screenshot sent by the player.')).toBeInTheDocument()
  })

  it('blocks accepting an item no longer on a card fixed during the event (036)', async () => {
    vi.mocked(fetchReviewQueue).mockResolvedValue({
      items: [reviewItem({ id: 'gone-1', drop_removed: true })],
      total: 1,
      offset: 0,
      limit: 50,
      counts: { pending: 1, pending_preverification: 0, pending_drop: 1 },
    })
    renderApp(<ReviewPage />, '/admin/review')

    const detail = await screen.findByRole('region', { name: 'Selected submission' })
    expect(within(detail).getByText(/no longer on this card/)).toBeInTheDocument()
    expect(within(detail).getByRole('button', { name: /Accept/ })).toBeDisabled()
  })

  it('opens the screenshot in a modal and pauses the shortcuts (056)', async () => {
    vi.mocked(fetchReviewQueue).mockResolvedValue({
      items: [reviewItem({ id: 'plain-1' })],
      total: 1,
      offset: 0,
      limit: 50,
      counts: { pending: 1, pending_preverification: 0, pending_drop: 1 },
    })
    const user = userEvent.setup()
    renderApp(<ReviewPage />, '/admin/review')

    const detail = await screen.findByRole('region', { name: 'Selected submission' })
    const thumbnail = within(detail).getByRole('button', { name: 'Open the screenshot' })
    expect(thumbnail.tagName).toBe('BUTTON')
    await user.click(thumbnail)

    const viewer = screen.getByRole('dialog')
    expect(within(viewer).getByRole('img', { name: 'Submission screenshot' })).toHaveAttribute(
      'src',
      expect.stringContaining('plain-1'),
    )
    expect(
      within(viewer).getByRole('link', { name: 'Open original in a new tab' }),
    ).toHaveAttribute('target', '_blank')
    await user.keyboard('a')
    expect(acceptSubmission).not.toHaveBeenCalled()

    await user.click(within(viewer).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it("doesn't let admins review their own submission (054)", async () => {
    vi.mocked(fetchReviewQueue).mockResolvedValue({
      items: [reviewItem({ id: 'own-1', own_submission: true })],
      total: 1,
      offset: 0,
      limit: 50,
      counts: { pending: 1, pending_preverification: 0, pending_drop: 1 },
    })
    const user = userEvent.setup()
    renderApp(<ReviewPage />, '/admin/review')

    const detail = await screen.findByRole('region', { name: 'Selected submission' })
    expect(
      within(detail).getByText('This is your own submission — another admin reviews it.'),
    ).toBeInTheDocument()
    expect(within(detail).queryByRole('button', { name: /Accept/ })).toBeNull()
    expect(within(detail).queryByRole('button', { name: /Reject/ })).toBeNull()
    await user.keyboard('a')
    expect(acceptSubmission).not.toHaveBeenCalled()
  })

  it('rejects with a reason; Other needs a description', async () => {
    vi.mocked(rejectSubmission).mockResolvedValue(submission({ status: 'rejected' }))
    const user = userEvent.setup()
    renderApp(<ReviewPage />, '/admin/review')

    const detail = await screen.findByRole('region', { name: 'Selected submission' })
    const reject = within(detail).getByRole('button', { name: /Reject/ })
    expect(reject).toBeDisabled()
    await user.selectOptions(within(detail).getByLabelText(/Rejection reason/), 'other')
    expect(reject).toBeDisabled()
    await user.type(within(detail).getByLabelText('Describe the reason'), 'Wrong boss')
    await user.click(reject)

    await waitFor(() => expect(rejectSubmission).toHaveBeenCalledOnce())
    expect(vi.mocked(rejectSubmission).mock.calls[0][0]).toEqual({
      submissionId: 'drop-1',
      payload: { reason: 'other', note: 'Wrong boss' },
    })
  })

  it('flags a possible duplicate and shows what the team already has on the tile', async () => {
    vi.mocked(fetchReviewQueue).mockResolvedValue({
      items: [reviewItem({ id: 'dup-1', possible_duplicates: ['auto-9'] })],
      total: 1,
      offset: 0,
      limit: 50,
      counts: { pending: 1, pending_preverification: 0, pending_drop: 1 },
    })
    vi.mocked(fetchTileHistory).mockResolvedValue({
      team_id: 'team-1',
      team_name: 'Saradomin',
      card_name: 'Vorkath',
      progress: 4,
      requirement: 8,
      complete: false,
      items: [
        {
          id: 'auto-9',
          player_name: 'Holy Hal',
          drop_name: 'Vorkath Unique',
          progress_weight: 2,
          status: 'accepted',
          source: 'droptracker',
          submitted_at: '2026-10-22T17:58:00Z',
          has_screenshot: true,
          same_item: true,
          possible_duplicate: true,
        },
      ],
    })
    renderApp(<ReviewPage />, '/admin/review')

    const detail = await screen.findByRole('region', { name: 'Selected submission' })
    expect(within(detail).getByRole('note')).toHaveTextContent('Possible duplicate')
    expect(screen.getByRole('list', { name: 'Pending submissions' })).toHaveTextContent(
      'Possible duplicate',
    )
    const history = await within(detail).findByRole('region', {
      name: 'Already on this tile for Saradomin',
    })
    expect(history).toHaveTextContent('Progress 4 / 8')
    expect(history).toHaveTextContent('Vorkath Unique')
    expect(history).toHaveTextContent('DropTracker')
    expect(fetchTileHistory).toHaveBeenCalledWith('dup-1')
  })

  it('lists accepted submissions and reverts one with a reason', async () => {
    vi.mocked(fetchReviewQueue).mockImplementation(async (_event, _kind, _limit, status) =>
      status === 'accepted'
        ? {
            items: [reviewItem({ id: 'acc-1', status: 'accepted', reviewer_name: 'felps_' })],
            total: 1,
            offset: 0,
            limit: 50,
            counts: { pending: 0, pending_preverification: 0, pending_drop: 0 },
          }
        : {
            items: [],
            total: 0,
            offset: 0,
            limit: 50,
            counts: { pending: 0, pending_preverification: 0, pending_drop: 0 },
          },
    )
    vi.mocked(revertSubmission).mockResolvedValue(submission({ status: 'rejected' }))
    const user = userEvent.setup()
    renderApp(<ReviewPage />, '/admin/review')

    await user.click(await screen.findByRole('button', { name: 'Accepted' }))
    const detail = await screen.findByRole('region', { name: 'Selected submission' })
    expect(within(detail).getByText(/Accepted by felps_/)).toBeInTheDocument()
    expect(within(detail).queryByRole('button', { name: /^Accept/ })).toBeNull()
    const revert = within(detail).getByRole('button', { name: 'Revert' })
    expect(revert).toBeDisabled()
    await user.selectOptions(within(detail).getByLabelText(/Reason for reverting/), 'duplicate')
    await user.click(revert)

    await waitFor(() => expect(revertSubmission).toHaveBeenCalledOnce())
    expect(vi.mocked(revertSubmission).mock.calls[0][0]).toEqual({
      submissionId: 'acc-1',
      payload: { reason: 'duplicate', note: null },
    })
    expect(
      await screen.findByText('Submission reverted. The player sees the reason.'),
    ).toBeInTheDocument()
  })

  it('browses rejected submissions and undoes a wrong rejection (096, 097)', async () => {
    vi.mocked(fetchReviewQueue).mockImplementation(async (_event, _kind, _limit, status) => ({
      items:
        status === 'rejected'
          ? [
              reviewItem({
                id: 'rej-1',
                status: 'rejected',
                reviewer_name: 'felps_',
                rejection_reason: 'duplicate',
              }),
            ]
          : [],
      total: status === 'rejected' ? 1 : 0,
      offset: 0,
      limit: 25,
      counts: { pending: 0, pending_preverification: 0, pending_drop: 0 },
    }))
    const user = userEvent.setup()
    renderApp(<ReviewPage />, '/admin/review')

    await user.click(await screen.findByRole('button', { name: 'Rejected' }))
    const detail = await screen.findByRole('region', { name: 'Selected submission' })
    expect(within(detail).getByText(/Rejected by felps_ · Reason:/)).toBeInTheDocument()
    expect(within(detail).queryByRole('button', { name: /^Accept\s*A$/ })).toBeNull()
    expect(within(detail).queryByRole('button', { name: /^Reject/ })).toBeNull()
    expect(within(detail).queryByRole('button', { name: 'Revert' })).toBeNull()
    expect(fetchReviewQueue).toHaveBeenLastCalledWith('event-1', null, 25, 'rejected', '', 0)
    expect(screen.getByRole('searchbox', { name: 'Search player or item' })).toBeInTheDocument()

    // 097: a wrong rejection is undone by accepting it.
    vi.mocked(revertRejection).mockResolvedValue(submission({ status: 'accepted' }))
    await user.click(within(detail).getByRole('button', { name: 'Accept instead' }))
    await waitFor(() => expect(vi.mocked(revertRejection).mock.calls[0]?.[0]).toBe('rej-1'))
    expect(
      await screen.findByText('Rejection undone. The submission is accepted and counts again.'),
    ).toBeInTheDocument()
  })

  it('pages through a long queue and crosses pages with J/K (095)', async () => {
    const TOTAL = 30
    vi.mocked(fetchReviewQueue).mockImplementation(
      async (_event, _kind, limit, _status, _search, offset = 0) => ({
        items: Array.from({ length: Math.min(limit, TOTAL - offset) }, (_, at) =>
          reviewItem({ id: `sub-${offset + at}`, player_name: `Player ${offset + at + 1}` }),
        ),
        total: TOTAL,
        offset,
        limit,
        counts: { pending: TOTAL, pending_preverification: 0, pending_drop: TOTAL },
      }),
    )
    const user = userEvent.setup()
    renderApp(<ReviewPage />, '/admin/review')

    expect(await screen.findByText('1–25 of 30 · 25 per page')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled()
    expect(fetchReviewQueue).toHaveBeenLastCalledWith('event-1', null, 25, 'pending', '', 0)

    await user.click(screen.getByRole('button', { name: 'Next page' }))
    expect(await screen.findByText('26–30 of 30 · 25 per page')).toBeInTheDocument()
    expect(fetchReviewQueue).toHaveBeenLastCalledWith('event-1', null, 25, 'pending', '', 25)
    let detail = screen.getByRole('region', { name: 'Selected submission' })
    expect(within(detail).getByText('26 of 30')).toBeInTheDocument()

    await user.keyboard('k')
    expect(await screen.findByText('1–25 of 30 · 25 per page')).toBeInTheDocument()
    detail = await screen.findByRole('region', { name: 'Selected submission' })
    await waitFor(() => expect(within(detail).getByText('25 of 30')).toBeInTheDocument())

    await user.click(screen.getByRole('button', { name: /^Drops/ }))
    await waitFor(() =>
      expect(fetchReviewQueue).toHaveBeenLastCalledWith('event-1', 'drop', 25, 'pending', '', 0),
    )
  })
})
