import { AppWindow, AudioLines, Bookmark, CircleUser, Disc3, FolderSync, Globe, Info, Languages, Link2, ListChecks, MicVocal, MonitorPlay, Server, Sparkles, Tags, Users } from 'lucide-react'
import type { ComponentType } from 'react'
import type { Me } from '../../api/client'
import type { TranslationKey } from '../../i18n'
import { client, isDesktop } from '../../lib/desktop'
import { AboutSection } from './AboutSection'
import { AccountSection } from './AccountSection'
import { AISection } from './AISection'
import { ClientSection } from './ClientSection'
import { CollectionSection } from './CollectionSection'
import { FilesSection } from './FilesSection'
import { InterfaceSection } from './InterfaceSection'
import { JobsSection } from './JobsSection'
import { LibrarySection } from './LibrarySection'
import { LyricsSection } from './LyricsSection'
import { NavidromeSection } from './NavidromeSection'
import { OnlineSection } from './OnlineSection'
import { PlaybackSection } from './PlaybackSection'
import { ReleasesSection } from './ReleasesSection'
import { ScrobblingSection } from './ScrobblingSection'
import { UsersSection } from './UsersSection'
import { WritebackSection } from './WritebackSection'

export interface SettingsSection {
  /** last part of the URL: /settings/<id> */
  id: string
  labelKey: Extract<TranslationKey, `settings.${string}.title` | 'settings.llm.group' | 'desktop.about.title' | 'desktop.client.title' | 'library.collection.title'>
  icon: typeof Server
  component: ComponentType
  /** shown to administrators only (the server checks again) */
  admin?: boolean
  /** about accounts or Navidrome, which the desktop client does not have */
  web?: boolean
  /** about the desktop client itself, also when it shows a server elsewhere */
  client?: boolean
}

export interface SettingsGroup {
  /** the heading above its sections in the menu */
  labelKey?: Extract<TranslationKey, 'settings.server.title' | 'settings.libraryGroup'>
  sections: readonly SettingsSection[]
}

/** The settings page is built from this list: add an entry to add a section. */
const GROUPS: readonly SettingsGroup[] = [
  {
    // one's own, or of this browser
    sections: [
      { id: 'account', labelKey: 'settings.account.title', icon: CircleUser, component: AccountSection, web: true },
      { id: 'interface', labelKey: 'settings.interface.title', icon: Languages, component: InterfaceSection },
      { id: 'playback', labelKey: 'settings.playback.title', icon: MonitorPlay, component: PlaybackSection },
      { id: 'scrobbling', labelKey: 'settings.scrobbling.title', icon: AudioLines, component: ScrobblingSection },
      { id: 'client', labelKey: 'desktop.client.title', icon: AppWindow, component: ClientSection, client: true },
    ],
  },
  {
    // for everyone
    labelKey: 'settings.server.title',
    sections: [
      { id: 'server', labelKey: 'settings.navidrome.title', icon: Server, component: NavidromeSection, admin: true, web: true },
      { id: 'online', labelKey: 'settings.online.title', icon: Globe, component: OnlineSection, admin: true },
      { id: 'lyrics', labelKey: 'settings.lyrics.title', icon: MicVocal, component: LyricsSection, admin: true },
      { id: 'ai', labelKey: 'settings.llm.group', icon: Sparkles, component: AISection, admin: true },
      { id: 'collection', labelKey: 'library.collection.title', icon: Bookmark, component: CollectionSection, admin: true },
      { id: 'users', labelKey: 'settings.users.title', icon: Users, component: UsersSection, admin: true, web: true },
    ],
  },
  {
    // work on the albums rather than options
    labelKey: 'settings.libraryGroup',
    sections: [
      { id: 'releases', labelKey: 'settings.releases.title', icon: Disc3, component: ReleasesSection, admin: true },
      { id: 'jobs', labelKey: 'settings.jobs.title', icon: ListChecks, component: JobsSection, admin: true },
      { id: 'library', labelKey: 'settings.library.title', icon: Link2, component: LibrarySection, admin: true },
      { id: 'files', labelKey: 'settings.files.title', icon: Tags, component: FilesSection, admin: true },
      { id: 'writeback', labelKey: 'settings.writeback.title', icon: FolderSync, component: WritebackSection, admin: true },
    ],
  },
  { sections: [{ id: 'about', labelKey: 'desktop.about.title', icon: Info, component: AboutSection, client: true }] },
]

/** The groups with something in them for this user. */
export const visibleGroups = (me: Me): SettingsGroup[] =>
  GROUPS.map((g) => ({ ...g, sections: g.sections.filter((s) => (!s.admin || me.isAdmin) && (!s.web || !isDesktop) && (!s.client || !!client)) })).filter(
    (g) => g.sections.length > 0,
  )
