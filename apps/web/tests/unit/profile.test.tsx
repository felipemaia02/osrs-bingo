import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AxiosError, AxiosHeaders } from 'axios'
import i18n from '../../src/lib/i18n'
import { fetchSession } from '../../src/features/auth/api/authApi'
import {
  addAccount,
  fetchProfile,
  removeCharacter,
  renameAccount,
  runAccountAction,
  savePreferences,
  uploadCharacter,
} from '../../src/features/profiles/api/profileApi'
import { ProfilePage } from '../../src/features/profiles/pages/ProfilePage'
import type { LinkedAccount, Profile } from '../../src/features/profiles/types'
import { zoneLabel } from '../../src/features/profiles/timezones'
import { renderApp } from '../render'

const USER = { id: 'user-1', discord_id: '336288077507198977', username: 'felps_', is_admin: false }

function account(overrides: Partial<LinkedAccount>): LinkedAccount {
  return {
    id: 'main',
    rsn: 'felps',
    is_main: true,
    wom_status: 'found',
    total_level: 2277,
    ehp: 1402.6,
    ehb: 918.4,
    boss_kc: 21340,
    combat: {
      attack: 99,
      strength: 98,
      defence: 90,
      hitpoints: 97,
      ranged: 95,
      prayer: 77,
      magic: 94,
    },
    wom_updated_at: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
    checked_at: new Date().toISOString(),
    wom_url: 'https://wiseoldman.net/players/felps',
    ...overrides,
  }
}

function profile(accounts: LinkedAccount[], overrides: Partial<Profile> = {}): Profile {
  return {
    discord_id: USER.discord_id,
    username: USER.username,
    timezone: null,
    activity: null,
    accounts,
    totals: { boss_kc: 0, ehb: 0, counted: 0, total: accounts.length, not_found: [] },
    ...overrides,
  }
}

function apiError(status: number, detail: string): AxiosError {
  const error = new AxiosError('failed')
  error.response = {
    status,
    data: { detail },
    statusText: '',
    headers: {},
    config: { headers: new AxiosHeaders() },
  }
  return error
}

const MAIN = account({
  wikisync: {
    status: 'found',
    quest_points: 343,
    quests_completed: 184,
    quests_total: 184,
    hard_diaries: 1,
    diaries: [
      { region: 'Ardougne', easy: true, medium: true, hard: false, elite: false },
      { region: 'Karamja', easy: true, medium: true, hard: true, elite: true },
    ],
    key_quests: [
      { code: 'DT2', name: 'Desert Treasure II - The Fallen Empire', done: true },
      { code: 'SotN', name: 'Secrets of the North', done: false },
    ],
  },
})
const ALT = account({
  wikisync: { status: 'not_found', diaries: [] },
  id: 'alt',
  rsn: 'felps iron',
  is_main: false,
  total_level: 1985,
  boss_kc: 6915,
  wom_url: 'https://wiseoldman.net/players/felps%20iron',
})
const GHOST = account({
  id: 'ghost',
  rsn: 'felps skiller',
  is_main: false,
  wom_status: 'not_found',
  total_level: null,
  ehp: null,
  ehb: null,
  boss_kc: null,
  combat: null,
  wom_updated_at: null,
})

beforeEach(async () => {
  vi.clearAllMocks()
  await i18n.changeLanguage('en')
  vi.mocked(fetchSession).mockResolvedValue(USER)
})

describe('My profile', () => {
  it('shows the Discord identity, accounts with WOM stats and the balance totals', async () => {
    vi.mocked(fetchProfile).mockResolvedValue(
      profile([MAIN, ALT, GHOST], {
        totals: { boss_kc: 28255, ehb: 1229.1, counted: 2, total: 3, not_found: ['felps skiller'] },
        tier: 'end',
      }),
    )
    renderApp(<ProfilePage />, '/profile')

    expect(await screen.findByText('Discord ID 336288077507198977')).toBeInTheDocument()
    expect(screen.getByText(/Your progression:/)).toHaveTextContent('Your progression:End game')
    expect(screen.getByText('Automatic · from your Discord login')).toBeInTheDocument()

    const main = screen.getByRole('article', { name: 'Main account felps' })
    expect(within(main).getByText('Main · default for bingo')).toBeInTheDocument()
    expect(within(main).getByText('Found on Wise Old Man')).toBeInTheDocument()
    expect(within(main).getByText('2,277')).toBeInTheDocument()
    expect(within(main).getByText('1,402.6')).toBeInTheDocument()
    expect(within(main).getByText('21,340')).toBeInTheDocument()
    expect(within(main).getByText(/Updated on Wise Old Man 2 hours ago/)).toBeInTheDocument()
    const combat = within(main).getByLabelText('Combat levels')
    expect(within(combat).getByText('Strength').nextSibling).toHaveTextContent('98')
    expect(within(combat).getByText('Prayer').nextSibling).toHaveTextContent('77')
    expect(within(main).getByRole('link', { name: 'Open profile on WOM' })).toHaveAttribute(
      'href',
      'https://wiseoldman.net/players/felps',
    )

    // Key quests with a check mark; no achievement diaries (045).
    const quests = within(main).getByRole('region', { name: 'Quests' })
    expect(within(quests).getByText('Quest points').nextSibling).toHaveTextContent('343')
    expect(within(quests).getByText('Quests', { selector: 'dt' }).nextSibling).toHaveTextContent(
      '184/184',
    )
    const keyQuests = within(quests).getByRole('list', { name: 'Key quests' })
    expect(
      within(keyQuests).getByTitle('Desert Treasure II - The Fallen Empire: complete'),
    ).toHaveTextContent('DT2 complete')
    expect(within(keyQuests).getByTitle('Secrets of the North: not complete')).toHaveTextContent(
      'SotN not complete',
    )
    expect(within(quests).queryByText(/diar/i)).toBeNull()

    const alt = screen.getByRole('article', { name: 'Alt account felps iron' })
    expect(
      within(alt).getByText(/No WikiSync data. Install the WikiSync plugin/),
    ).toBeInTheDocument()
    expect(within(alt).getByText('Alt · experience only')).toBeInTheDocument()
    expect(within(alt).getByRole('button', { name: 'Make main' })).toBeInTheDocument()

    const ghost = screen.getByRole('article', { name: 'Alt account felps skiller' })
    expect(within(ghost).getByText('Not found on Wise Old Man')).toBeInTheDocument()
    expect(within(ghost).getByRole('button', { name: 'Track on WOM' })).toBeInTheDocument()
    expect(within(ghost).getByRole('button', { name: 'Remove' })).toBeInTheDocument()

    const balance = screen.getByRole('region', { name: 'Experience for team balance' })
    expect(within(balance).getByText('28,255')).toBeInTheDocument()
    expect(within(balance).getByText('1,229.1')).toBeInTheDocument()
    expect(
      within(balance).getByText('2 of 3 accounts counted · felps skiller not found'),
    ).toBeInTheDocument()
  })

  it('adds the first account as main and shows API errors inside the modal', async () => {
    vi.mocked(fetchProfile).mockResolvedValue(profile([]))
    vi.mocked(addAccount)
      .mockRejectedValueOnce(apiError(409, 'This account is already linked to another player'))
      .mockResolvedValueOnce(profile([MAIN]))
    const user = userEvent.setup()
    renderApp(<ProfilePage />, '/profile')

    await user.click(await screen.findByRole('button', { name: 'Add account' }))
    const dialog = screen.getByRole('dialog', { name: 'Add account' })
    expect(
      within(dialog).getByText('Your first account becomes your main, the default for bingo.'),
    ).toBeInTheDocument()
    await user.type(within(dialog).getByLabelText('RuneScape name (RSN)'), 'felps')
    await user.click(within(dialog).getByRole('button', { name: 'Add account' }))

    expect(
      await within(dialog).findByText('This account is already linked to another player.'),
    ).toBeInTheDocument()
    expect(within(dialog).getByLabelText('RuneScape name (RSN)')).toHaveValue('felps')

    await user.click(within(dialog).getByRole('button', { name: 'Add account' }))
    expect(await screen.findByText('felps added.')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('article', { name: 'Main account felps' })).toBeInTheDocument()
    expect(vi.mocked(addAccount).mock.calls[0][0]).toBe('felps')
  })

  it('runs account actions and shows the refresh cooldown on the card', async () => {
    vi.mocked(fetchProfile).mockResolvedValue(profile([MAIN, ALT]))
    vi.mocked(runAccountAction).mockImplementation(async ({ action }) => {
      if (action === 'refresh') throw apiError(429, 'Updated less than an hour ago')
      return profile([
        { ...ALT, is_main: true },
        { ...MAIN, is_main: false },
      ])
    })
    const user = userEvent.setup()
    renderApp(<ProfilePage />, '/profile')

    const main = await screen.findByRole('article', { name: 'Main account felps' })
    await user.click(within(main).getByRole('button', { name: 'Update from WOM' }))
    expect(
      await within(main).findByText('Updated less than an hour ago. Try again later.'),
    ).toBeInTheDocument()

    const alt = screen.getByRole('article', { name: 'Alt account felps iron' })
    await user.click(within(alt).getByRole('button', { name: 'Make main' }))
    expect(
      await screen.findByRole('article', { name: 'Main account felps iron' }),
    ).toBeInTheDocument()
    expect(vi.mocked(runAccountAction).mock.calls[1][0]).toEqual({
      accountId: 'alt',
      action: 'main',
    })
  })

  it('removes alts from the menu but never the main while alts exist', async () => {
    vi.mocked(fetchProfile).mockResolvedValue(profile([MAIN, ALT]))
    vi.mocked(runAccountAction).mockResolvedValue(profile([MAIN]))
    const user = userEvent.setup()
    renderApp(<ProfilePage />, '/profile')

    const main = await screen.findByRole('article', { name: 'Main account felps' })
    await user.click(within(main).getByRole('button', { name: 'More options for felps' }))
    expect(screen.queryByRole('menuitem', { name: 'Remove' })).toBeNull()
    await user.keyboard('{Escape}')

    const alt = screen.getByRole('article', { name: 'Alt account felps iron' })
    await user.click(within(alt).getByRole('button', { name: 'More options for felps iron' }))
    await user.click(screen.getByRole('menuitem', { name: 'Remove' }))

    await waitFor(() =>
      expect(screen.queryByRole('article', { name: 'Alt account felps iron' })).toBeNull(),
    )
    expect(vi.mocked(runAccountAction).mock.calls[0][0]).toEqual({
      accountId: 'alt',
      action: 'remove',
    })
  })

  it('renames an account after a name change in game (115)', async () => {
    vi.mocked(fetchProfile).mockResolvedValue(profile([MAIN, GHOST]))
    vi.mocked(renameAccount)
      .mockRejectedValueOnce(apiError(422, 'No OSRS account has this name'))
      .mockResolvedValueOnce(profile([MAIN, { ...ALT, id: 'ghost', rsn: 'felps new' }]))
    const user = userEvent.setup()
    renderApp(<ProfilePage />, '/profile')

    const ghost = await screen.findByRole('article', { name: 'Alt account felps skiller' })
    await user.click(within(ghost).getByRole('button', { name: 'More options for felps skiller' }))
    await user.click(screen.getByRole('menuitem', { name: 'I changed my name' }))
    const dialog = screen.getByRole('dialog', { name: 'New name for felps skiller' })
    await user.type(within(dialog).getByLabelText('New RuneScape name (RSN)'), 'felps nwe')
    await user.click(within(dialog).getByRole('button', { name: 'Save new name' }))

    expect(
      await within(dialog).findByText('No OSRS account has this name. Check the spelling.'),
    ).toBeInTheDocument()
    const field = within(dialog).getByLabelText('New RuneScape name (RSN)')
    await user.clear(field)
    await user.type(field, 'felps new')
    await user.click(within(dialog).getByRole('button', { name: 'Save new name' }))

    expect(await screen.findByText('felps skiller is now felps new.')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('article', { name: 'Alt account felps new' })).toBeInTheDocument()
    expect(vi.mocked(renameAccount).mock.calls[1][0]).toEqual({
      accountId: 'ghost',
      rsn: 'felps new',
    })
  })

  it('keeps the last stats when Wise Old Man is unavailable', async () => {
    vi.mocked(fetchProfile).mockResolvedValue(profile([{ ...MAIN, wom_status: 'unavailable' }]))
    renderApp(<ProfilePage />, '/profile')

    const main = await screen.findByRole('article', { name: 'Main account felps' })
    expect(
      within(main).getByText("Couldn't reach Wise Old Man, try again later"),
    ).toBeInTheDocument()
    expect(within(main).getByText('21,340')).toBeInTheDocument()
  })

  it('shows each account bosses (raids apart, excluded crossed out) and all skills', async () => {
    vi.mocked(fetchProfile).mockResolvedValue(
      profile([
        account({
          bosses: { brutus: 3000, vorkath: 1500, zulrah: 500, chambers_of_xeric: 400 },
          skills: { slayer: 95, agility: 87, attack: 99 },
        }),
      ]),
    )
    renderApp(<ProfilePage />, '/profile')

    const main = await screen.findByRole('article', { name: 'Main account felps' })
    const bosses = await within(main).findByRole('region', { name: 'Bosses' })
    await waitFor(() =>
      expect(within(bosses).getByText('Boss KC (counted)').nextSibling).toHaveTextContent('2,000'),
    )
    expect(within(bosses).getByText('Raids KC').nextSibling).toHaveTextContent('400')
    const top = within(bosses).getByRole('list', { name: 'Top bosses' })
    expect(within(top).getAllByRole('listitem')[0]).toHaveTextContent('Brutus 3,000')

    // Only combat skills and Slayer are shown (045).
    expect(within(main).queryByText('Agility')).toBeNull()
    expect(within(main).queryByText('Woodcutting')).toBeNull()
  })

  it('finds a time zone by country or UTC offset and saves it (043)', async () => {
    vi.mocked(fetchProfile).mockResolvedValue(profile([MAIN], { timezone: 'Europe/London' }))
    vi.mocked(savePreferences).mockResolvedValue(
      profile([MAIN], { timezone: 'America/Sao_Paulo', activity: 'one_to_three_h' }),
    )
    const user = userEvent.setup()
    renderApp(<ProfilePage />, '/profile')

    const save = await screen.findByRole('button', { name: 'Save preferences' })
    expect(screen.getByText(zoneLabel('Europe/London'))).toBeInTheDocument()
    expect(save).toBeDisabled()

    const search = screen.getByRole('combobox', { name: 'Time zone' })
    await user.type(search, '-3')
    expect(await screen.findByRole('option', { name: 'Sao Paulo (UTC−03:00)' })).toBeInTheDocument()
    await user.clear(search)
    await user.type(search, 'brasil')
    await user.click(await screen.findByRole('option', { name: 'Sao Paulo (UTC−03:00)' }))
    expect(screen.getByText('Sao Paulo (UTC−03:00)')).toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: '1 to 3 h per day' }))
    await user.click(save)

    expect(await screen.findByText('Preferences saved.')).toBeInTheDocument()
    expect(vi.mocked(savePreferences).mock.calls[0][0]).toEqual({
      timezone: 'America/Sao_Paulo',
      activity: 'one_to_three_h',
    })
  })

  it('offers common zones first and the full list on demand (043)', async () => {
    vi.mocked(fetchProfile).mockResolvedValue(profile([MAIN], { timezone: 'Europe/London' }))
    const user = userEvent.setup()
    renderApp(<ProfilePage />, '/profile')

    await user.click(await screen.findByRole('combobox', { name: 'Time zone' }))
    const list = screen.getByRole('listbox', { name: 'Time zones' })
    expect(within(list).getByText('Common time zones')).toBeInTheDocument()
    const common = within(list).getAllByRole('option').length
    expect(common).toBeLessThan(40)
    await user.click(within(list).getByRole('button', { name: 'Show all time zones' }))
    expect(within(list).getAllByRole('option').length).toBeGreaterThan(common)
  })

  it("suggests the browser's time zone when none is saved", async () => {
    vi.mocked(fetchProfile).mockResolvedValue(profile([MAIN]))
    renderApp(<ProfilePage />, '/profile')

    const browser = Intl.DateTimeFormat().resolvedOptions().timeZone
    expect(await screen.findByText(zoneLabel(browser))).toBeInTheDocument()
    expect(screen.getByText('Detected from your browser. Save to keep it.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save preferences' })).toBeEnabled()
  })

  it('asks visitors to log in', async () => {
    vi.mocked(fetchSession).mockResolvedValue(null)
    renderApp(<ProfilePage />, '/profile')

    expect(await screen.findByText(/Log in to see your profile/)).toBeInTheDocument()
    expect(fetchProfile).not.toHaveBeenCalled()
  })

  it('welcomes a new user with what to fill in (074)', async () => {
    vi.mocked(fetchProfile).mockResolvedValue(profile([]))
    renderApp(<ProfilePage />, '/profile?welcome=1')

    const welcome = await screen.findByRole('region', { name: 'Welcome to OSRS Bingo!' })
    expect(within(welcome).getAllByRole('listitem')).toHaveLength(4)
    expect(within(welcome).getByRole('link', { name: 'Done — go to the bingo' })).toHaveAttribute(
      'href',
      '/',
    )
  })

  it('shows no welcome on a normal visit', async () => {
    vi.mocked(fetchProfile).mockResolvedValue(profile([MAIN]))
    renderApp(<ProfilePage />, '/profile')
    expect(await screen.findByText(/Discord ID/)).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Welcome to OSRS Bingo!' })).toBeNull()
  })
})

describe('Character image (125)', () => {
  const PNG = new File(['png'], 'me.png', { type: 'image/png' })

  beforeEach(async () => {
    vi.clearAllMocks()
    await i18n.changeLanguage('en')
    vi.mocked(fetchSession).mockResolvedValue(USER)
  })

  it('uploads, shows and removes the image', async () => {
    vi.mocked(fetchProfile).mockResolvedValue(profile([MAIN]))
    vi.mocked(uploadCharacter).mockResolvedValue(profile([MAIN], { character_version: 'v1' }))
    vi.mocked(removeCharacter).mockResolvedValue(profile([MAIN], { character_version: null }))
    renderApp(<ProfilePage />, '/profile')
    const user = userEvent.setup()

    const panel = await screen.findByRole('region', { name: 'Character image' })
    expect(panel).toHaveTextContent('No image yet.')
    await user.upload(within(panel).getByLabelText('Character image file'), PNG)

    expect(await within(panel).findByText('Image saved.')).toBeInTheDocument()
    expect(within(panel).getByRole('img', { name: 'Your character' })).toHaveAttribute(
      'src',
      expect.stringContaining('/profile/me/character?v=v1'),
    )
    await user.click(within(panel).getByRole('button', { name: 'Remove' }))
    expect(await within(panel).findByText('Image removed.')).toBeInTheDocument()
    expect(panel).toHaveTextContent('No image yet.')
  })

  it('explains how to get the image from DropTracker until there is one (128)', async () => {
    vi.mocked(fetchProfile).mockResolvedValue(profile([{ ...MAIN, rsn: 'Iron Maia_' }]))
    vi.mocked(uploadCharacter).mockResolvedValue(profile([MAIN], { character_version: 'v1' }))
    renderApp(<ProfilePage />, '/profile')
    const panel = await screen.findByRole('region', { name: 'Character image' })
    const guide = within(panel).getByRole('group')

    expect(guide).toHaveAttribute('open')
    expect(guide).toHaveTextContent('small picture next to your name')
    expect(within(guide).getByRole('link', { name: 'Open my DropTracker page' })).toHaveAttribute(
      'href',
      'https://www.droptracker.io/players/iron-maia',
    )
    await userEvent.setup().upload(within(panel).getByLabelText('Character image file'), PNG)
    await waitFor(() => expect(guide).not.toHaveAttribute('open'))
  })

  it('opens the DropTracker home page without a linked account (128)', async () => {
    vi.mocked(fetchProfile).mockResolvedValue(profile([]))
    renderApp(<ProfilePage />, '/profile')
    expect(
      await screen.findByRole('link', { name: 'Open DropTracker and search for your name' }),
    ).toHaveAttribute('href', 'https://www.droptracker.io')
  })

  it('refuses other files before sending and shows API errors', async () => {
    vi.mocked(fetchProfile).mockResolvedValue(profile([MAIN]))
    vi.mocked(uploadCharacter).mockRejectedValue(apiError(413, 'Character image is too large'))
    renderApp(<ProfilePage />, '/profile')
    const user = userEvent.setup({ applyAccept: false })
    const panel = await screen.findByRole('region', { name: 'Character image' })
    const input = within(panel).getByLabelText('Character image file')

    await user.upload(input, new File(['x'], 'me.jpg', { type: 'image/jpeg' }))
    expect(within(panel).getByRole('alert')).toHaveTextContent('Use a PNG or WebP image.')
    expect(uploadCharacter).not.toHaveBeenCalled()

    await user.upload(input, PNG)
    await waitFor(() =>
      expect(within(panel).getByRole('alert')).toHaveTextContent(
        'The image must be 5 MB or smaller.',
      ),
    )
  })
})
