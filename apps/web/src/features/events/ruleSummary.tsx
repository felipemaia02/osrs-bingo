import type { ReactNode } from 'react'
import AddPhotoAlternateOutlinedIcon from '@mui/icons-material/AddPhotoAlternateOutlined'
import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined'
import GridViewOutlinedIcon from '@mui/icons-material/GridViewOutlined'
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined'
import PaymentsOutlinedIcon from '@mui/icons-material/PaymentsOutlined'
import PhotoCameraOutlinedIcon from '@mui/icons-material/PhotoCameraOutlined'
import TableRowsOutlinedIcon from '@mui/icons-material/TableRowsOutlined'
import TrendingUpOutlinedIcon from '@mui/icons-material/TrendingUpOutlined'

export interface RuleSummaryItem {
  key: string
  icon: ReactNode
}

const ICON_SX = { fontSize: 18 }

/** The fixed bingo rules every event shares (join wizard, home and rules page). */
const RULE_SUMMARY: RuleSummaryItem[] = [
  { key: 'board', icon: <GridViewOutlinedIcon sx={ICON_SX} /> },
  { key: 'progress', icon: <TrendingUpOutlinedIcon sx={ICON_SX} /> },
  { key: 'preverification', icon: <FactCheckOutlinedIcon sx={ICON_SX} /> },
  { key: 'screenshots', icon: <AddPhotoAlternateOutlinedIcon sx={ICON_SX} /> },
  // DropTracker only screenshots drops above its plugin's minimum value (feature 083).
  { key: 'droptracker', icon: <PhotoCameraOutlinedIcon sx={ICON_SX} /> },
  { key: 'lines', icon: <TableRowsOutlinedIcon sx={ICON_SX} /> },
  { key: 'teams', icon: <GroupsOutlinedIcon sx={ICON_SX} /> },
  { key: 'buyIn', icon: <PaymentsOutlinedIcon sx={ICON_SX} /> },
]

/** Events without a buy-in don't mention it (feature 025 follow-up). */
export function ruleSummary(hasBuyIn: boolean): RuleSummaryItem[] {
  return RULE_SUMMARY.filter((item) => hasBuyIn || item.key !== 'buyIn')
}
