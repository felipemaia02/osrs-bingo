import { createContext, useContext } from 'react'

/** Team name -> address of its logo, for the podium teams that have one (133). Names don't repeat
 * in an event, and the GP table only knows its teams by name. */
export const TeamLogosContext = createContext<ReadonlyMap<string, string>>(new Map())

export const useTeamLogo = (teamName: string | null) =>
  useContext(TeamLogosContext).get(teamName ?? '')
