import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18n from '../../src/lib/i18n'
import { fetchSession } from '../../src/features/auth/api/authApi'
import { fetchEvents } from '../../src/features/events/api/eventsApi'
import { AxiosError } from 'axios'
import {
  changeRole,
  fetchUsers,
  removeUserCharacter,
  uploadUserCharacter,
} from '../../src/features/administration/api/administrationApi'
import { AppRouter } from '../../src/app/router'
import { fetchSiteStatus } from '../../src/features/maintenance/siteStatusApi'
import { ErrorBoundary } from '../../src/components/common/status/ErrorBoundary'
import { fetchAdminBoard } from '../../src/features/boards/api/boardsApi'
import type { EventBoard } from '../../src/features/boards/types'
import { fetchCards } from '../../src/features/cards/api/cardsApi'
import type { CardSummary } from '../../src/features/cards/types'
import { fetchPlayers } from '../../src/features/teams/api/teamsApi'
import { renderApp } from '../render'

const USER = { id: 'admin', discord_id: '111', username: 'Administrator', is_admin: true }

beforeEach(async () => {
  vi.clearAllMocks()
  vi.mocked(fetchUsers).mockResolvedValue({
    items: [{ ...USER, id: 'target', username: 'Player', is_admin: false, rsn: 'Zezima' }],
    total: 1,
    offset: 0,
    limit: 25,
    admin_count: 1,
  })
  await i18n.changeLanguage('en')
  vi.mocked(fetchSession).mockResolvedValue(USER)
  vi.mocked(fetchEvents).mockResolvedValue([])
})

it('asks anonymous admin visitors to log in (feature 027)', async () => {
  vi.mocked(fetchSession).mockResolvedValue(null)
  renderApp(<AppRouter />, '/admin/teams')
  expect(await screen.findByRole('heading', { name: 'Log in to continue' })).toBeInTheDocument()
  expect(screen.getAllByRole('link', { name: 'Log in with Discord' })[0]).toHaveAttribute(
    'href',
    '/login',
  )
})

it('blocks regular users from the private portal and navigation', async () => {
  vi.mocked(fetchSession).mockResolvedValue({ ...USER, is_admin: false })
  renderApp(<AppRouter />, '/admin')
  expect(
    await screen.findByRole('heading', { name: 'You need a higher level to enter' }),
  ).toBeInTheDocument()
  expect(
    screen.queryByRole('navigation', { name: 'Administration sections' }),
  ).not.toBeInTheDocument()
})

it('routes an already authenticated administrator from login to the portal', async () => {
  renderApp(<AppRouter />, '/login')
  expect(await screen.findByRole('heading', { name: 'Administration' })).toBeInTheDocument()
  expect(screen.getByRole('navigation', { name: 'Administration sections' })).toBeInTheDocument()
})

it('makes every overview card a complete navigation link', async () => {
  const user = userEvent.setup()
  renderApp(<AppRouter />, '/admin')

  const destinations = [
    ['/admin/events', 'Create, activate and finish. Only one can be active.'],
    ['/admin/teams', 'Approve requests and build teams for the draft event.'],
    ['/admin/cards', 'Bosses, drops, progress weights and revisions.'],
    ['/admin/boards', 'Choose the board size, cards and positions for each event.'],
    ['/admin/administrators', 'App roles, independent of Discord.'],
    ['/admin/ranking', "Compare teams and each player's contribution."],
    ['/admin/review', "Accept or reject players' submissions with the screenshot."],
  ]
  for (const [path, description] of destinations) {
    const text = await screen.findByText(description)
    expect(text.closest('a')).toHaveAttribute('href', path)
  }

  await user.click(screen.getByText('Create, activate and finish. Only one can be active.'))
  expect(await screen.findByRole('button', { name: 'New event' })).toBeInTheDocument()
})

it('sends the former events page home and keeps event management in the portal', async () => {
  const user = userEvent.setup()
  renderApp(<AppRouter />, '/events')
  await screen.findByRole('heading', { level: 1, name: /Welcome/ })
  expect(screen.queryByRole('button', { name: 'New event' })).not.toBeInTheDocument()
  const adminEvents = (await screen.findAllByRole('link', { name: 'Events' })).find(
    (link) => link.getAttribute('href') === '/admin/events',
  )
  await user.click(adminEvents!)
  expect(await screen.findByRole('button', { name: 'New event' })).toBeInTheDocument()
})

it('redirects the former team-management route to the protected portal', async () => {
  renderApp(<AppRouter />, '/teams')
  expect(
    await screen.findByRole('heading', { name: 'Teams and registrations', level: 1 }),
  ).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Teams and registrations' })).toHaveAttribute(
    'aria-current',
    'page',
  )
  expect(screen.queryByRole('navigation', { name: 'Administration sections' })).toBeNull()
})

it('manages global administrators without event selection and confirms a grant', async () => {
  const user = userEvent.setup()
  vi.mocked(changeRole).mockImplementation(async () => {
    vi.mocked(fetchUsers).mockResolvedValue({
      items: [{ ...USER, id: 'target', username: 'Player' }],
      total: 1,
      offset: 0,
      limit: 25,
      admin_count: 1,
    })
    return { ...USER, id: 'target', username: 'Player' }
  })
  renderApp(<AppRouter />, '/admin/administrators')
  await user.click(await screen.findByRole('button', { name: 'Grant access to Player' }))
  expect(screen.queryByLabelText('Event')).not.toBeInTheDocument()
  // 055: the grant needs the Discord name typed in.
  const dialog = screen.getByRole('dialog', { name: 'Make Player an administrator?' })
  expect(dialog).toHaveTextContent('RSNZezima')
  expect(dialog).toHaveTextContent('review and revert drops')
  const makeAdmin = within(dialog).getByRole('button', { name: 'Make admin' })
  expect(makeAdmin).toBeDisabled()
  const input = within(dialog).getByLabelText('Type Player to confirm')
  await user.type(input, 'Playe')
  expect(makeAdmin).toBeDisabled()
  expect(changeRole).not.toHaveBeenCalled()
  await user.type(input, 'r ')
  expect(makeAdmin).toBeEnabled()
  await user.click(makeAdmin)
  expect(await screen.findByText('Administrator access updated.')).toBeInTheDocument()
  expect(vi.mocked(changeRole).mock.calls[0][0]).toEqual({ userId: 'target', isAdmin: true })
  expect(
    await screen.findByRole('button', { name: 'Remove access from Player' }),
  ).toBeInTheDocument()
})

it('shows the last-administrator conflict without changing the role', async () => {
  const error = new AxiosError('conflict')
  error.response = {
    status: 409,
    data: { detail: 'Cannot remove the last administrator' },
  } as never
  vi.mocked(changeRole).mockRejectedValue(error)
  vi.mocked(fetchUsers).mockResolvedValue({
    items: [USER],
    total: 1,
    offset: 0,
    limit: 25,
    admin_count: 1,
  })
  const user = userEvent.setup()
  renderApp(<AppRouter />, '/admin/administrators')
  expect(await screen.findByText('1 registered user · 1 administrator')).toBeInTheDocument()
  expect(screen.getByText('You')).toBeInTheDocument()
  expect(screen.getByText('Showing 1–1 of 1')).toBeInTheDocument()
  // 055: RSN column instead of the Discord ID.
  expect(screen.getByRole('columnheader', { name: 'RSN' })).toBeInTheDocument()
  expect(screen.queryByText('Discord ID')).toBeNull()
  expect(screen.queryByText('111')).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Remove access from Administrator' }))
  const dialog = screen.getByRole('dialog', { name: 'Change administrator access?' })
  await user.click(within(dialog).getByRole('button', { name: 'Confirm change' }))
  expect(
    await within(dialog).findByText('At least one administrator must remain.'),
  ).toBeInTheDocument()
  await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  expect(
    await screen.findByRole('button', { name: 'Remove access from Administrator' }),
  ).toBeInTheDocument()
})

it('does not request the user directory for a regular player', async () => {
  vi.mocked(fetchSession).mockResolvedValue({ ...USER, is_admin: false })
  renderApp(<AppRouter />, '/admin/administrators')
  expect(
    await screen.findByRole('heading', { name: 'You need a higher level to enter' }),
  ).toBeInTheDocument()
  expect(fetchUsers).not.toHaveBeenCalled()
})

it('shows the 404 screen for unknown pages, also under /admin', async () => {
  const { unmount } = renderApp(<AppRouter />, '/does-not-exist')
  expect(await screen.findByRole('heading', { name: "I can't reach that!" })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Teleport home' })).toHaveAttribute('href', '/')
  unmount()

  renderApp(<AppRouter />, '/admin/nope')
  expect(await screen.findByRole('heading', { name: "I can't reach that!" })).toBeInTheDocument()
})

it('shows the offline screen when the server is unreachable and retries', async () => {
  vi.mocked(fetchSession).mockRejectedValueOnce(new AxiosError('Network Error'))
  const user = userEvent.setup()
  renderApp(<AppRouter />, '/events')

  expect(await screen.findByRole('heading', { name: 'The world is offline' })).toBeInTheDocument()
  vi.mocked(fetchSession).mockResolvedValue(USER)
  await user.click(screen.getByRole('button', { name: 'Try again' }))
  await waitFor(() => expect(screen.queryByText('The world is offline')).toBeNull())
})

it('shows the crash screen instead of a blank page', async () => {
  const Broken = () => {
    throw new Error('boom')
  }
  const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  render(
    <ErrorBoundary>
      <Broken />
    </ErrorBoundary>,
  )
  expect(screen.getByRole('heading', { name: 'You are dead!' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Respawn' })).toBeInTheDocument()
  spy.mockRestore()
})

describe('administration overview status', () => {
  const event = (id: string, status: 'active' | 'draft' | 'finished', name = id) => ({
    id,
    name,
    description: null,
    status,
    start_at: '2026-10-22T12:00:00Z',
    end_at: '2026-11-05T12:00:00Z',
    created_at: '2026-10-01T12:00:00Z',
    updated_at: '2026-10-01T12:00:00Z',
  })
  const card = (id: string, status: 'active' | 'retired') =>
    ({ id, status }) as unknown as CardSummary

  beforeEach(() => {
    const all = [
      event('a', 'active'),
      event('d', 'draft', 'Winter 2026'),
      event('f1', 'finished'),
      event('f2', 'finished'),
    ]
    vi.mocked(fetchEvents).mockImplementation(async (status) =>
      status ? all.filter((item) => item.status === status) : all,
    )
    vi.mocked(fetchPlayers).mockResolvedValue({
      items: [],
      total: 0,
      offset: 0,
      limit: 1,
      counts: { pending: 4, unassigned: 3, assigned: 0 },
    })
    vi.mocked(fetchCards).mockResolvedValue([
      ...Array.from({ length: 36 }, (_, index) => card(`c${index}`, 'active')),
      card('old', 'retired'),
    ])
    vi.mocked(fetchAdminBoard).mockResolvedValue({
      positions: Array.from({ length: 30 }),
    } as unknown as EventBoard)
  })

  it('shows real counts on each overview card', async () => {
    renderApp(<AppRouter />, '/admin')
    const cardFor = async (description: string) =>
      (await screen.findByText(description)).closest('a')!

    const events = await cardFor('Create, activate and finish. Only one can be active.')
    await waitFor(() => expect(events).toHaveTextContent('1 active1 draft2 finished'))
    const teams = await cardFor('Approve requests and build teams for the draft event.')
    await waitFor(() => expect(teams).toHaveTextContent('4 pending3 unassigned'))
    const cards = await cardFor('Bosses, drops, progress weights and revisions.')
    await waitFor(() => expect(cards).toHaveTextContent('36 active1 retired'))
    const boards = await cardFor('Choose the board size, cards and positions for each event.')
    await waitFor(() => expect(boards).toHaveTextContent('Winter 2026 · 30/36'))
    const admins = await cardFor('App roles, independent of Discord.')
    await waitFor(() => expect(admins).toHaveTextContent('1 administrator'))
  })

  it('hides a badge when its data is unavailable instead of inventing a number', async () => {
    vi.mocked(fetchCards).mockRejectedValue(new Error('offline'))
    vi.mocked(fetchEvents).mockImplementation(async (status) =>
      status === 'draft' ? [] : [event('a', 'active')],
    )
    renderApp(<AppRouter />, '/admin')

    const events = (
      await screen.findByText('Create, activate and finish. Only one can be active.')
    ).closest('a')!
    await waitFor(() => expect(events).toHaveTextContent('1 active'))
    expect(events).not.toHaveTextContent('draft')
    const cards = screen.getByText('Bosses, drops, progress weights and revisions.').closest('a')!
    expect(cards).not.toHaveTextContent(/\d/)
    const boards = screen
      .getByText('Choose the board size, cards and positions for each event.')
      .closest('a')!
    expect(boards).not.toHaveTextContent('/36')
    expect(screen.queryByText(/pending/)).not.toBeInTheDocument()
  })
})

describe('maintenance mode (feature 028)', () => {
  beforeEach(() => {
    vi.mocked(fetchSiteStatus).mockResolvedValue({
      maintenance: true,
      message: 'Back at 20:00 UTC.',
      christmas_theme: false,
    })
  })

  it('closes the site for players with the admins message', async () => {
    vi.mocked(fetchSession).mockResolvedValue({ ...USER, is_admin: false })
    renderApp(<AppRouter />, '/events')

    expect(
      await screen.findByRole('heading', { name: 'The world is being updated' }),
    ).toBeInTheDocument()
    expect(screen.getByText('Back at 20:00 UTC. Please come back soon.')).toBeInTheDocument()
  })

  it('lets admins in with a banner', async () => {
    renderApp(<AppRouter />, '/events')

    expect(
      await screen.findByText("Maintenance mode is on — players can't use the site."),
    ).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'The world is being updated' })).toBeNull()
  })
})

it("lets an administrator take down a user's character image (125)", async () => {
  const user = userEvent.setup()
  const target = { ...USER, id: 'target', username: 'Player', is_admin: false }
  const directory = (character_version: string | null) => ({
    items: [{ ...target, character_version }, { ...USER }],
    total: 2,
    offset: 0,
    limit: 25,
    admin_count: 1,
  })
  vi.mocked(fetchUsers).mockResolvedValue(directory('v1'))
  vi.mocked(removeUserCharacter).mockImplementation(async () => {
    vi.mocked(fetchUsers).mockResolvedValue(directory(null))
  })
  renderApp(<AppRouter />, '/admin/administrators')

  await user.click(
    await screen.findByRole('button', { name: "See or change Player's character image" }),
  )
  const dialog = screen.getByRole('dialog', { name: "Player's character" })
  expect(within(dialog).getByRole('img', { name: "Player's character" })).toHaveAttribute(
    'src',
    expect.stringContaining('/admin/users/target/character?v=v1'),
  )
  await user.click(within(dialog).getByRole('button', { name: 'Remove image' }))

  expect(await screen.findByText('Character image removed.')).toBeInTheDocument()
  expect(vi.mocked(removeUserCharacter).mock.calls[0][0]).toBe('target')
  await waitFor(() =>
    expect(screen.getByRole('button', { name: "Add Player's character image" })).toBeVisible(),
  )
})

it('lets an administrator upload a character image for a player (129)', async () => {
  const user = userEvent.setup({ applyAccept: false })
  const player = { ...USER, id: 'target', username: 'Player', is_admin: false, rsn: 'Iron Maia' }
  vi.mocked(uploadUserCharacter).mockResolvedValue({ ...player, character_version: 'v1' })
  vi.mocked(fetchUsers).mockResolvedValue({
    items: [player],
    total: 1,
    offset: 0,
    limit: 25,
    admin_count: 1,
  })
  renderApp(<AppRouter />, '/admin/administrators')

  await user.click(await screen.findByRole('button', { name: "Add Player's character image" }))
  const dialog = screen.getByRole('dialog', { name: "Player's character" })
  expect(dialog).toHaveTextContent('No image yet.')
  expect(within(dialog).queryByRole('button', { name: 'Remove image' })).toBeNull()
  expect(
    within(dialog).getByRole('link', { name: 'Open Iron Maia on DropTracker' }),
  ).toHaveAttribute('href', 'https://www.droptracker.io/players/iron-maia')

  const input = within(dialog).getByLabelText('Character image file')
  await user.upload(input, new File(['x'], 'me.jpg', { type: 'image/jpeg' }))
  expect(within(dialog).getByRole('alert')).toHaveTextContent('Use a PNG or WebP image.')
  expect(uploadUserCharacter).not.toHaveBeenCalled()

  const image = new File(['png'], 'me.png', { type: 'image/png' })
  await user.upload(input, image)
  expect(await screen.findByText("Player's character image saved.")).toBeInTheDocument()
  expect(vi.mocked(uploadUserCharacter).mock.calls[0][0]).toEqual({ userId: 'target', image })
  expect(screen.queryByRole('dialog')).toBeNull()
})
