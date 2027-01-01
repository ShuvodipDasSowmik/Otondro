import { createContext } from 'react'

/** stage: the chosen workflow stage (number or null); openMath(conceptId) opens the formula dialog. */
export const MlContext = createContext({ stage: null, openMath: () => {} })
