import { motion } from 'motion/react'
import type { CSSProperties, ReactNode } from 'react'
import { hashColor } from '../lib/format'
import { Disc } from './Disc'
import './jewelcase.css'

export type CaseView = 'closed' | 'open' | 'back'

interface Props {
  /** case height in px; width/depth follow the 142 × 125 × 10.4 mm jewel case */
  height: number
  view: CaseView
  albumId: string
  cover?: string
  back?: string
  spine?: string
  discArt?: string
  title: string
  artist: string
  color?: string
  ink?: string
  spinning: boolean
  /** first entrance: start flat so the shared-layout cover can land on it */
  entering?: boolean
  onDisc?: () => void
  onLid?: () => void
  inside?: ReactNode
}

const spring = { type: 'spring', stiffness: 120, damping: 20, mass: 1 } as const

export function JewelCase({
  height: H,
  view,
  albumId,
  cover,
  back,
  spine,
  discArt,
  title,
  artist,
  color,
  ink,
  spinning,
  entering,
  onDisc,
  onLid,
  inside,
}: Props) {
  const W = H * 1.136
  const D = H * 0.083
  const hinge = W - H
  const bg = color || hashColor(albumId)
  const fg = ink || '#f5f3ee'
  const open = view === 'open'

  const body = entering
    ? { rotateX: 0, rotateY: 0, x: 0 }
    : view === 'back'
      ? { rotateX: 6, rotateY: 180, x: 0 }
      : open
        ? { rotateX: 9, rotateY: 0, x: W / 2 }
        : { rotateX: 7, rotateY: -20, x: 0 }

  const vars = { '--W': `${W}px`, '--H': `${H}px`, '--D': `${D}px`, '--hinge': `${hinge}px`, '--case-bg': bg, '--case-ink': fg } as CSSProperties

  return (
    <div className="jc-stage" style={{ ...vars, width: W * 2, height: H * 1.12 }}>
      <motion.div className="jc" initial={false} animate={body} transition={spring} style={{ width: W, height: H }}>
        {/* back of the case: back insert */}
        <div className="jc-face jc-rear">
          {back ? (
            <img src={back} alt="背面" draggable={false} />
          ) : (
            <div className="jc-rear-gen">
              <div className="jc-rear-title">{title}</div>
              <div className="jc-rear-artist">{artist}</div>
            </div>
          )}
        </div>
        {/* edges */}
        <div className="jc-edge jc-left">
          {spine ? <img src={spine} alt="" draggable={false} /> : <span>{artist} · {title}</span>}
        </div>
        <div className="jc-edge jc-right" />
        <div className="jc-edge jc-top" />
        <div className="jc-edge jc-bottom" />
        {/* tray with the disc */}
        <div className="jc-face jc-tray">
          <div className="jc-tray-hinge" />
          <div className="jc-tray-well">
            <div className="jc-tray-teeth" />
            <Disc
              art={discArt ?? cover}
              size={H * 0.95}
              spinning={spinning}
              className={'jc-disc' + (spinning ? ' playing' : '')}
              onClick={open ? onDisc : undefined}
              label="播放这张专辑"
            />
          </div>
        </div>
        {/* lid */}
        <motion.div
          className="jc-lid"
          initial={false}
          animate={{ rotateY: open ? -172 : 0 }}
          transition={{ type: 'spring', stiffness: 70, damping: 15, mass: 1.1, delay: open ? 0.08 : 0 }}
          style={{ z: D / 2 }}
        >
          <div className="jc-face jc-lid-front" onClick={onLid} role={onLid ? 'button' : undefined} aria-label="打开 / 合上">
            <div className="jc-lid-hinge" />
            <motion.div className="jc-cover" layoutId={`cover-${albumId}`} transition={{ type: 'spring', stiffness: 160, damping: 24 }}>
              {cover ? <img src={cover} alt={title} draggable={false} /> : <div className="jc-cover-gen">{title}</div>}
            </motion.div>
            <div className="jc-glare" />
          </div>
          <div className="jc-face jc-lid-in">
            <div className="jc-lid-in-paper">{inside}</div>
            <div className="jc-glare" />
          </div>
        </motion.div>
      </motion.div>
      <div className={'jc-shadow' + (open ? ' open' : '')} />
    </div>
  )
}
