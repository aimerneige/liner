import { CircleUser, FolderSync, Info, Languages, Link2, MonitorPlay, Server, Tags, Users } from 'lucide-react'
import type { ComponentType } from 'react'
import type { Me } from '../../api/client'
import type { TranslationKey } from '../../i18n'
import { isDesktop } from '../../lib/desktop'
import { AboutSection } from './AboutSection'
import { AccountSection } from './AccountSection'
import { ExportSection } from './ExportSection'
import { FilesSection } from './FilesSection'
import { InterfaceSection } from './InterfaceSection'
import { LibrarySection } from './LibrarySection'
import { PlaybackSection } from './PlaybackSection'
import { ServerSection } from './ServerSection'
import { UsersSection } from './UsersSection'

export interface SettingsSection {
  /** last part of the URL: /settings/<id> */
  id: string
  labelKey: Extract<TranslationKey, `settings.${string}.title` | 'desktop.about.title'>
  icon: typeof Server
  component: ComponentType
  /** shown to administrators only (the server checks again) */
  admin?: boolean
  /** about accounts, which the desktop client does not have */
  accounts?: boolean
  /** about the desktop client itself */
  desktop?: boolean
}

/** The settings page is built from this list: add an entry to add a section. */
export const SECTIONS: readonly SettingsSection[] = [
  { id: 'account', labelKey: 'settings.account.title', icon: CircleUser, component: AccountSection, accounts: true },
  { id: 'interface', labelKey: 'settings.interface.title', icon: Languages, component: InterfaceSection },
  { id: 'playback', labelKey: 'settings.playback.title', icon: MonitorPlay, component: PlaybackSection },
  { id: 'server', labelKey: 'settings.server.title', icon: Server, component: ServerSection, admin: true },
  { id: 'library', labelKey: 'settings.library.title', icon: Link2, component: LibrarySection, admin: true },
  { id: 'users', labelKey: 'settings.users.title', icon: Users, component: UsersSection, admin: true, accounts: true },
  { id: 'files', labelKey: 'settings.files.title', icon: Tags, component: FilesSection, admin: true },
  { id: 'export', labelKey: 'settings.export.title', icon: FolderSync, component: ExportSection, admin: true },
  { id: 'about', labelKey: 'desktop.about.title', icon: Info, component: AboutSection, desktop: true },
]

export const visibleSections = (me: Me) => SECTIONS.filter((s) => (!s.admin || me.isAdmin) && (isDesktop ? !s.accounts : !s.desktop))
