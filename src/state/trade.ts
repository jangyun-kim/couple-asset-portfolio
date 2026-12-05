import { createContext, useContext } from 'react'
import type { TradeSource } from '../data/molit'

/** 실거래가를 읽는 곳. 인증키가 없는 빌드에는 없다. */
export const TradeContext = createContext<TradeSource | null>(null)

export const useTrades = () => useContext(TradeContext)
