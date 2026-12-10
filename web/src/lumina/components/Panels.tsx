// Ported from lumina-lyrics/src/components/Panels.tsx. The library and lyrics
// drawers are replaced by Liner's queue and lyric tools; settings and help
// keep lumina's layout and options.
import { type CSSProperties, type ReactNode } from 'react'
import { FONTS, ensureFont } from '../core/fonts'
import { currentOffsetMs, useStore, DEFAULT_SETTINGS, type FontId, type Settings } from '../core/store'
import { DEFAULT_PALETTE } from '../core/color'
import { STYLES } from '../styles/registry'
import { usePlayer } from '../../store/player'
import { IClose } from './Icons'

export function Drawer({ title, children, wide }: { title: string; children: ReactNode; wide?: boolean }) {
  const set = useStore((s) => s.set)
  return (
    <div className={'drawer' + (wide ? ' wide' : '')} onWheel={(e) => e.stopPropagation()}>
      <div className="drawer-head">
        <h3>{title}</h3>
        <button className="ib" onClick={() => set({ panel: null })} aria-label="关闭">
          <IClose />
        </button>
      </div>
      <div className="drawer-body">{children}</div>
    </div>
  )
}

function Section({ title, children, hint }: { title: string; children: ReactNode; hint?: string }) {
  return (
    <section className="sec">
      <div className="sec-title">
        {title}
        {hint && <span>{hint}</span>}
      </div>
      {children}
    </section>
  )
}

function Slider({
  label,
  value,
  min,
  max,
  step,
  onChange,
  fmt,
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  onChange: (v: number) => void
  fmt?: (v: number) => string
}) {
  return (
    <label className="slider">
      <span className="sl-l">{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(+e.target.value)}
        style={{ '--v': (value - min) / (max - min) } as CSSProperties}
      />
      <span className="sl-v">{fmt ? fmt(value) : value}</span>
    </label>
  )
}

function Toggle({
  label,
  value,
  onChange,
  hint,
}: {
  label: string
  value: boolean
  onChange: (v: boolean) => void
  hint?: string
}) {
  return (
    <button className={'toggle' + (value ? ' on' : '')} onClick={() => onChange(!value)}>
      <span className="tg-l">
        {label}
        {hint && <small>{hint}</small>}
      </span>
      <span className="tg-sw" />
    </button>
  )
}

function Seg<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="seg">
      {options.map(([v, l]) => (
        <button key={v} className={v === value ? 'on' : ''} onClick={() => onChange(v)}>
          {l}
        </button>
      ))}
    </div>
  )
}

const PRESET_COLORS = ['#ff4f9a', '#2aa7ff', '#35e08b', '#ffcc00', '#ff6a3d', '#b26bff', '#00f0ff', '#ffffff']

export function SettingsPanel() {
  const s = useStore((st) => st.settings)
  const set = useStore((st) => st.setSetting)
  const reset = useStore((st) => st.set)
  const setOffset = useStore((st) => st.setOffset)
  useStore((st) => st.settings.offsets) // re-render when the offset changes
  const offset = currentOffsetMs()
  const pal = usePlayer((st) => st.palette) ?? DEFAULT_PALETTE
  const up =
    <K extends keyof Settings>(k: K) =>
    (v: Settings[K]) =>
      set(k, v)

  return (
    <Drawer title="个性化设置">
      <Section title="视觉风格" hint="数字键 1-0 快速切换">
        <div className="style-grid">
          {STYLES.map((st) => (
            <button
              key={st.id}
              className={'style-card' + (s.style === st.id ? ' on' : '')}
              onClick={() => set('style', st.id)}
              style={{ '--sw': st.swatch } as CSSProperties}
            >
              <span className="sc-sw" />
              <span className="sc-name">
                {st.name}
                <kbd>{st.key}</kbd>
              </span>
              <span className="sc-en">{st.en}</span>
              <span className="sc-desc">{st.desc}</span>
            </button>
          ))}
        </div>
        {s.style === 'ktv' && (
          <div style={{ marginTop: 12 }}>
            <Seg
              value={s.ktvMode}
              options={[
                ['track', '优先伴奏音轨'],
                ['algorithm', '算法消除人声'],
              ]}
              onChange={up('ktvMode')}
            />
          </div>
        )}
        {s.style === 'lab' && (
          <div style={{ marginTop: 12 }}>
            <Seg
              value={s.labMode}
              options={[
                ['particles', '粒子文字'],
                ['liquid', '液态变形'],
                ['kinetic', '动态排版'],
              ]}
              onChange={up('labMode')}
            />
          </div>
        )}
      </Section>

      <Section title="字体" hint="跟随风格 = 每种风格的推荐字体">
        <div className="font-list">
          {(['auto', ...Object.keys(FONTS)] as FontId[]).map((f) => {
            if (f !== 'auto') ensureFont(f)
            return (
              <button
                key={f}
                className={'font-item' + (s.font === f ? ' on' : '')}
                onClick={() => set('font', f)}
                style={{ fontFamily: f === 'auto' ? undefined : FONTS[f].stack }}
              >
                <span className="fi-sample">{f === 'auto' ? '跟随风格' : '光の歌 Lumina'}</span>
                <span className="fi-name">{f === 'auto' ? 'Auto · 每种风格自带字体' : FONTS[f].label}</span>
              </button>
            )
          })}
        </div>
        <Slider
          label="字号"
          value={s.fontScale}
          min={0.6}
          max={1.6}
          step={0.05}
          onChange={up('fontScale')}
          fmt={(v) => `${Math.round(v * 100)}%`}
        />
        <Slider
          label="字重"
          value={s.weight}
          min={-4}
          max={1}
          step={1}
          onChange={up('weight')}
          fmt={(v) => (v > 0 ? `+${v * 100}` : `${v * 100}`)}
        />
        <Toggle label="中西文间距" hint="中日文与英文/数字之间自动留白" value={s.pangu} onChange={up('pangu')} />
      </Section>

      <Section title="色彩">
        <div className="colors">
          <button className={'cdot auto' + (s.accent === null ? ' on' : '')} onClick={() => set('accent', null)} title="跟随封面">
            <span style={{ background: `conic-gradient(${pal.colors.concat(pal.colors[0]).join(',')})` }} />
          </button>
          {[...new Set([pal.vibrant, ...pal.colors.slice(0, 3), ...PRESET_COLORS])].map((c) => (
            <button key={c} className={'cdot' + (s.accent === c ? ' on' : '')} onClick={() => set('accent', c)}>
              <span style={{ background: c }} />
            </button>
          ))}
          <label className="cdot custom" title="自定义颜色">
            <input type="color" value={s.accent ?? pal.vibrant} onChange={(e) => set('accent', e.target.value)} />
            <span>+</span>
          </label>
        </div>
      </Section>

      <Section title="动画与背景">
        <Slider
          label="动画强度"
          value={s.intensity}
          min={0}
          max={2}
          step={0.05}
          onChange={up('intensity')}
          fmt={(v) => `${Math.round(v * 100)}%`}
        />
        <Seg
          value={s.bgMode}
          options={[
            ['auto', '自动'],
            ['cover', '封面'],
            ['palette', '色板流体'],
            ['solid', '纯色'],
          ]}
          onChange={up('bgMode')}
        />
        <Slider
          label="背景压暗"
          value={s.bgDim}
          min={0}
          max={0.9}
          step={0.05}
          onChange={up('bgDim')}
          fmt={(v) => `${Math.round(v * 100)}%`}
        />
        <Toggle label="音频频谱" value={s.showSpectrum} onChange={up('showSpectrum')} />
      </Section>

      <Section title="歌词显示">
        <Toggle label="显示翻译" hint="T" value={s.showTranslation} onChange={up('showTranslation')} />
        <Toggle label="显示罗马音 / 注音" value={s.showRoman} onChange={up('showRoman')} />
      </Section>

      <Section title="同步校准" hint="只对你自己、当前曲目生效">
        <Slider
          label="个人偏移"
          value={offset}
          min={-5000}
          max={5000}
          step={10}
          onChange={(v) => setOffset(v)}
          fmt={(v) => `${v > 0 ? '+' : ''}${(v / 1000).toFixed(2)}s`}
        />
        <div className="row-btns">
          {[-500, -100, -10, 10, 100, 500].map((d) => (
            <button key={d} className="chip" onClick={() => setOffset(offset + d)}>
              {d > 0 ? '+' : ''}
              {d}ms
            </button>
          ))}
          <button className="chip" onClick={() => setOffset(0)}>
            归零
          </button>
        </div>
        <p className="tip">歌词本身不准时，请在「编辑歌词 → 时间校准」里保存，所有人都会生效；这里的偏移叠加在其上，只保存在本浏览器。</p>
        <Toggle label="补偿音频输出延迟" hint="蓝牙耳机时尤其有用" value={s.latencyComp} onChange={up('latencyComp')} />
      </Section>

      <Section title="性能">
        <Seg
          value={s.perf}
          options={[
            ['high', '极致画质'],
            ['balanced', '均衡'],
            ['eco', '省电'],
          ]}
          onChange={up('perf')}
        />
      </Section>
      <button
        className="chip wide"
        onClick={() =>
          reset({
            settings: { ...DEFAULT_SETTINGS, style: s.style, offsets: s.offsets },
          })
        }
      >
        恢复默认设置
      </button>
    </Drawer>
  )
}

export function HelpPanel() {
  const keys: [string, string][] = [
    ['Space', '播放 / 暂停'],
    ['← / →', '后退 / 前进 5 秒'],
    ['↑ / ↓', '上一句 / 下一句'],
    ['1 – 0', '切换十种视觉风格'],
    ['[ / ]', '个人歌词偏移 ∓0.1s（Shift 为 0.01s）'],
    ['Y', '敲击对齐：听到一句开头时按下'],
    ['T', '显示 / 隐藏翻译'],
    ['B', '切换歌词本'],
    ['F', '全屏'],
    ['S / L / P', '设置 / 编辑歌词 / 播放队列'],
    ['M', '静音'],
    ['Esc', '关闭面板 / 收起'],
  ]
  return (
    <Drawer title="快捷键">
      <div className="keys">
        {keys.map(([k, d]) => (
          <div key={k} className="key-row">
            <kbd>{k}</kbd>
            <span>{d}</span>
          </div>
        ))}
      </div>
      <p className="tip">
        歌词支持 LRC、增强 LRC（&lt;mm:ss.xx&gt; 逐字）、网易 YRC / QRC、TTML（Apple Music，含对唱、伴唱、翻译）、SRT、WebVTT 与纯文本。
      </p>
    </Drawer>
  )
}
