import { cardImageUrl } from '../cards/artwork'
import { DEFAULT_BONUS_CAP, type EventBoard } from '../boards/types'
import type { TeamScore } from '../scoring/types'
import { normalizeSearch } from '../../lib/text/search'
import type { SubmissionStatus } from '../submissions/types'
import type { PreverificationState, TeamActivity, TierFilter, Tile, TileMatch } from './types'

/** What the viewer may know besides the board: team activity (061) and, for players who can
 * submit, their pre-verification state per position (062). */
export interface ViewerExtras {
  activity?: TeamActivity | null
  preverifications?: Map<number, SubmissionStatus> | null
}

/** Maps the published board snapshot to tiles, with the viewer's team progress and extras. */
export function boardToTiles(
  board: EventBoard,
  score?: TeamScore | null,
  { activity, preverifications }: ViewerExtras = {},
): Tile[] {
  const progress = new Map(score?.tiles.map((tile) => [tile.position, tile]))
  const workers = new Map(activity?.tiles.map((tile) => [tile.position, tile.players]))
  const cap = board.bonus_cap ?? DEFAULT_BONUS_CAP
  return board.positions.map(({ position, row, column, card, bonus, updates }) => {
    const perDrop = Boolean(bonus) && board.bonus_scoring === 'per_drop'
    const tileProgress = toProgress(progress.get(position), perDrop)
    return {
      id: `${card.card_id}:${card.card_revision}`,
      position,
      row,
      col: column,
      name: card.name,
      tier: card.difficulty,
      points: perDrop ? cap : card.tile_score,
      requirement: perDrop ? cap : card.completion_requirement,
      perDrop,
      collectsBoardDrops: Boolean(bonus) && Boolean(card.collects_board_drops),
      drops: card.drops,
      description: card.description,
      ruleNote: card.rule_note,
      rules: card.rules ?? null,
      requiresPreverification: card.requires_preverification ?? false,
      preverification:
        preverifications && card.requires_preverification
          ? toPreverification(preverifications.get(position))
          : undefined,
      bonus: Boolean(bonus),
      imageUrl: cardImageUrl(card),
      imageSourceUrl: card.artwork ? null : (card.wiki_image?.file_page_url ?? null),
      imageAttribution: card.artwork ? null : (card.wiki_image?.attribution ?? null),
      imageArtist: card.artwork?.artist ?? null,
      estimate: card.estimate ?? null,
      progress: tileProgress,
      // Nobody works on a complete tile (121): the chip leaves with the score, before the next
      // activity poll.
      workers: activity ? (tileProgress?.complete ? [] : (workers.get(position) ?? [])) : undefined,
      lastUpdate: updates?.length
        ? { reason: updates[updates.length - 1].reason, at: updates[updates.length - 1].updated_at }
        : null,
    }
  })
}

/** Rejected (or reverted) means it must be sent again. */
function toPreverification(status: SubmissionStatus | undefined): PreverificationState {
  return status === 'pending' || status === 'accepted' ? status : 'needed'
}

function toProgress(
  tile: TeamScore['tiles'][number] | undefined,
  perDrop: boolean,
): Tile['progress'] {
  if (!tile) return null
  return {
    // Progress past the cap gives nothing (087): show the points the card really gives.
    value: perDrop ? tile.points : tile.progress,
    perDrop,
    requirement: tile.requirement,
    complete: tile.complete,
    points: tile.points,
    drops: tile.drops.map((drop) => ({
      name: drop.drop_name,
      count: drop.count,
      progress: drop.progress,
    })),
    remaining: tile.remaining_estimate ?? null,
  }
}

export function matchTile(tile: Tile, search: string, tier: TierFilter): TileMatch {
  const tierMatches = tier === 'all' || tile.tier === tier
  const query = normalizeSearch(search)
  if (!query) return { matches: tierMatches, matchedDrop: null }
  if (normalizeSearch(tile.name).includes(query)) {
    return { matches: tierMatches, matchedDrop: null }
  }
  const drop = tile.drops.find((candidate) =>
    [candidate.name, ...candidate.aliases].some((label) => normalizeSearch(label).includes(query)),
  )
  return {
    matches: tierMatches && drop !== undefined,
    matchedDrop: drop ? { name: drop.name, progressWeight: drop.progress_weight } : null,
  }
}

export function isFiltering(search: string, tier: TierFilter): boolean {
  return tier !== 'all' || normalizeSearch(search) !== ''
}
